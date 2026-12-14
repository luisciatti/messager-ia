/**
 * Conversa 1:1 com um agente.
 * Orçamento: DIRECT_BUDGET (resposta + eventual compactação).
 */

import type { Storage } from "../adapters/storage";
import { buildSystemPrompt, DIAGRAM_RULE, IMAGE_ONLY_TEXT, type AgentDef } from "./agents";
import { BudgetExceededError, BudgetTracker, DIRECT_BUDGET } from "./budget";
import {
  appendMessages,
  applyCompaction,
  buildContext,
  compactionRequest,
  emptyConversation,
  needsCompaction,
  parseCompaction,
  type Conversation,
} from "./conversation";
import type { ImagemEnvio } from "./images";
import { routeTier } from "./routing";
import type { ModelTier } from "../adapters/claude";
import { memoryBlock, searchDocs, type Fixada, type MemoryStore } from "./memory";
import type { Atividades } from "./atividade";
import { criarFerramentas, FERRAMENTAS_RULE } from "./ferramentas";
import { detectarModelo, separarTitulo } from "./modelos";
import { blocoArquivo, type ArquivoTexto } from "./arquivos";
import type { Doc } from "./memory";
import type { WebSearch } from "./fontes";
import { aprender, blocoCerebro, buscarCerebro, marcarUso, nomesRelevantes, type Neuronio } from "./cerebro";
import type { MeteredClient } from "./metered";
import { estimateTokens } from "./tokens";

export interface ChatDeps {
  metered: MeteredClient;
  storage: Storage;
  agents: Map<string, AgentDef>;
  memory: MemoryStore;
  /** Painel ao vivo (opcional): passos locais como buscar e guardar no cérebro. */
  atividades?: Atividades;
  /** Busca na web para a ferramenta buscar_web (opcional). */
  web?: WebSearch | null;
}

export const directKey = (agentId: string) => `conv-direto-${agentId}`;

export async function loadConversation(storage: Storage, key: string): Promise<Conversation> {
  return (await storage.get<Conversation>(key)) ?? emptyConversation(key);
}

/** System prompt + memória relevante (núcleo sempre; notas só se a busca local achar). */
export interface NeuronioUsado {
  id: string;
  nome: string;
  tipo: Neuronio["tipo"];
  /** true: veio por ligação (vizinho), não por busca direta. */
  viaLigacao: boolean;
}

/**
 * System prompt + memória relevante: núcleo sempre; doc e cérebro só se a busca
 * local achar (0 tokens para buscar; teto de tokens para entrar).
 */
export interface MemoriaSelecionada {
  bloco: string;
  neuroniosUsados: NeuronioUsado[];
  docsUsados: string[];
}

/** Busca local (0 tokens) do que entra no prompt. Uma vez por pergunta, mesmo no grupo. */
export async function selecionarMemoria(deps: ChatDeps, query: string): Promise<MemoriaSelecionada> {
  const [mem, cerebro] = await Promise.all([deps.memory.load(), deps.memory.loadCerebro()]);
  const docs = searchDocs(mem.docs, query);
  const sel = buscarCerebro(cerebro, query, undefined, docs.map((d) => d.id));
  const neuroniosUsados: NeuronioUsado[] = [
    ...sel.sementes.map((n) => ({ id: n.id, nome: n.nome, tipo: n.tipo, viaLigacao: false })),
    ...sel.vizinhos.map((v) => ({ id: v.n.id, nome: v.n.nome, tipo: v.n.tipo, viaLigacao: true })),
  ];
  if (neuroniosUsados.length) {
    void deps.memory.atualizarCerebro((c) => ({ cerebro: marcarUso(c, neuroniosUsados.map((n) => n.id)) })).catch(() => undefined);
  }
  const achou = [neuroniosUsados.length ? `${neuroniosUsados.length} neurônio(s)` : "", docs.length ? `${docs.length} doc` : ""].filter(Boolean).join(" + ");
  deps.atividades?.marco("cerebro", achou || "nada relacionado");
  return { bloco: memoryBlock(mem.nucleo, [], docs, blocoCerebro(sel)), neuroniosUsados, docsUsados: docs.map((d) => d.titulo) };
}

export const comMemoria = (base: string, m: MemoriaSelecionada) => (m.bloco ? `${base}\n${m.bloco}` : base);

/**
 * System prompt + memória relevante: núcleo sempre; doc e cérebro só se a busca
 * local achar (0 tokens para buscar; teto de tokens para entrar).
 */
export async function systemWithMemory(deps: ChatDeps, base: string, query: string) {
  const m = await selecionarMemoria(deps, query);
  return { system: comMemoria(base, m), notasUsadas: m.neuroniosUsados.length, neuroniosUsados: m.neuroniosUsados, docsUsados: m.docsUsados };
}

/** Compacta se precisar; extrai notas na mesma chamada. Falha não derruba a conversa. */
export async function maybeCompact(
  deps: ChatDeps,
  conv: Conversation,
  agentId: string,
  budget: BudgetTracker,
  groupId?: string,
): Promise<{ conv: Conversation; compactou: boolean; criados?: Neuronio[] }> {
  if (!needsCompaction(conv)) return { conv, compactou: false };
  try {
    const cerebro = await deps.memory.loadCerebro();
    const req = compactionRequest(conv, (trecho) => nomesRelevantes(cerebro, trecho));
    const res = await deps.metered.ask(req, { agentId, groupId, reason: "resumo" }, budget);
    const { resumo, extracao } = parseCompaction(res.text);
    const at = Date.now();
    let criados: Neuronio[] = [];
    if (extracao.neuronios.length) {
      const ap = await deps.memory.atualizarCerebro((c) => aprender(c, extracao, agentId, at));
      criados = ap.criados;
      deps.atividades?.marco("guardar", `+${ap.criados.length} novo(s), ${ap.atualizados.length} atualizado(s), ${ap.ligacoesNovas} ligação(ões)`, agentId);
    }
    return { conv: applyCompaction(conv, resumo), compactou: true, criados };
  } catch (e) {
    // sem orçamento ou falha: tenta de novo na próxima mensagem
    if (!(e instanceof BudgetExceededError)) console.warn("compactação falhou", e);
    return { conv, compactou: false };
  }
}

export interface SendResult {
  conversa: Conversation;
  resposta: string;
  compactou: boolean;
  notasUsadas: number;
  docsUsados: string[];
  neuroniosUsados: NeuronioUsado[];
  /** Neurônios novos criados pela compactação desta mensagem. */
  salvos: string[];
  /** Doc criado por /rca, /runbook ou /mudanca. */
  docSalvo?: Doc;
}

/** Marca na última resposta visível os neurônios que a compactação acabou de criar. */
export function anotarSalvos(conv: Conversation, criados?: Neuronio[]): Conversation {
  if (!criados?.length) return conv;
  let i = conv.mensagens.length - 1;
  while (i >= 0 && !(conv.mensagens[i].role === "assistant" && !conv.mensagens[i].interna)) i--;
  if (i < 0) return conv;
  const mensagens = conv.mensagens.slice();
  const m = mensagens[i];
  mensagens[i] = { ...m, cerebro: { usados: m.cerebro?.usados ?? [], salvos: criados.map((n) => n.nome) } };
  return { ...conv, mensagens };
}

export interface SendOptions {
  imagem?: ImagemEnvio;
  /** Pede um diagrama Mermaid na resposta (só quando o usuário liga). */
  diagrama?: boolean;
  /** Ignora o roteamento (ex.: "refazer no modelo padrão"). */
  forcarTier?: ModelTier;
  /** Agente pode usar ferramentas (cérebro, docs, web). Padrão: sim. */
  ferramentas?: boolean;
  /** Arquivo de texto anexado (já cortado com teto de tokens). */
  arquivo?: ArquivoTexto;
  /** Chave da conversa (sessão). Padrão: a conversa geral do agente/grupo. */
  chave?: string;
}

export type SendResultModelo = { docSalvo?: Doc };

export async function sendDirect(
  deps: ChatDeps,
  agentId: string,
  texto: string,
  onText?: (t: string) => void,
  opts: SendOptions = {},
): Promise<SendResult> {
  const agent = deps.agents.get(agentId);
  if (!agent) throw new Error(`agente desconhecido: ${agentId}`);

  const key = opts.chave ?? directKey(agentId);
  let conv = await loadConversation(deps.storage, key);
  const budget = new BudgetTracker(DIRECT_BUDGET);
  // /rca, /runbook, /mudanca: o formato do processo entra na regra; o resultado vira doc
  const modelo = detectarModelo(texto);
  const usarFerramentas = opts.ferramentas !== false;
  const kit = usarFerramentas ? criarFerramentas(deps, agentId) : null;
  const base = buildSystemPrompt(agent, "direto") + (opts.diagrama ? `\n${DIAGRAM_RULE}` : "") + (kit ? `\n${FERRAMENTAS_RULE}` : "") + (modelo ? `\n${modelo.modelo.regra}` : "");
  const consulta = modelo ? modelo.descricao : texto || (opts.arquivo ? `${opts.arquivo.nome} ${opts.arquivo.texto.slice(-500)}` : "");
  const { system, notasUsadas, docsUsados, neuroniosUsados } = await systemWithMemory(deps, base, consulta);
  const semTexto = opts.imagem ? IMAGE_ONLY_TEXT : opts.arquivo ? "Analise o arquivo anexado: aponte o que importa (erros, riscos) e o próximo passo." : "";
  const pergunta = opts.arquivo ? `${blocoArquivo(opts.arquivo)}\n\n${texto || semTexto}` : texto || semTexto;
  const roteado = opts.forcarTier ?? routeTier(texto, agent.tier, { imagem: !!opts.imagem, diagrama: opts.diagrama });
  const tier = modelo && roteado === "quick" ? "default" : roteado; // documento de trabalho nunca no modelo leve

  const res = await deps.metered.ask(
    {
      system,
      messages: buildContext(conv, pergunta),
      modelTier: tier,
      onText,
      images: opts.imagem ? [opts.imagem.blob] : undefined,
      imageTokens: opts.imagem?.tokens,
      tools: kit?.ferramentas,
      toolUsage: kit?.consumo,
    },
    { agentId, reason: "resposta" },
    budget,
  );

  const now = Date.now();
  conv = appendMessages(
    conv,
    {
      role: "user",
      content: texto,
      at: now,
      imagem: opts.imagem ? { url: opts.imagem.url, tokens: opts.imagem.tokens } : undefined,
      arquivo: opts.arquivo,
    },
    {
      role: "assistant", content: res.text, at: now, agentId, tokens: estimateTokens(res.text), tier,
      cerebro: neuroniosUsados.length ? { usados: neuroniosUsados.map((n) => n.nome) } : undefined,
      fontes: kit?.fontes.length ? kit.fontes.map(({ url, titulo, data }) => ({ url, titulo, data })) : undefined,
      ferramentas: kit?.usos.length ? kit.usos.map((u) => `${u.nome}: ${u.entrada}`) : undefined,
    },
  );

  let docSalvo: Doc | undefined;
  if (modelo && res.text.trim()) {
    const { titulo, conteudo } = separarTitulo(res.text, modelo.modelo, modelo.descricao);
    docSalvo = await deps.memory.addDoc({ titulo, conteudo, tags: [modelo.modelo.id], agentId, criadaEm: now });
    const d = docSalvo;
    await deps.memory.atualizarCerebro((c) =>
      aprender(c, { neuronios: [{ nome: d.titulo, tipo: "doc", resumo: modelo.descricao.slice(0, 160) || d.titulo }], ligacoes: [] }, agentId, now, { docId: d.id, forcarTipo: "doc" }),
    );
    deps.atividades?.marco("guardar", `doc "${d.titulo}" salvo`, agentId);
  }

  const c = await maybeCompact(deps, conv, agentId, budget);
  const conversa = anotarSalvos(c.conv, c.criados);
  await deps.storage.set(key, conversa);
  return { conversa, resposta: res.text, compactou: c.compactou, notasUsadas, docsUsados, neuroniosUsados, salvos: c.criados?.map((n) => n.nome) ?? [], docSalvo };
}

/** Reaproveita uma resposta fixada: nenhuma chamada ao Claude. */
export async function useSaved(deps: ChatDeps, agentId: string, texto: string, fixada: Fixada, chave?: string): Promise<Conversation> {
  const key = chave ?? directKey(agentId);
  const now = Date.now();
  const conv = appendMessages(
    await loadConversation(deps.storage, key),
    { role: "user", content: texto, at: now },
    { role: "assistant", content: fixada.resposta, at: now, agentId, tokens: 0, reaproveitada: true },
  );
  await deps.storage.set(key, conv);
  return conv;
}

/** Desfaz a última troca (pergunta + resposta) e pergunta de novo no tier pedido. */
export async function retryLast(
  deps: ChatDeps,
  agentId: string,
  tier: ModelTier,
  onText?: (t: string) => void,
  chave?: string,
): Promise<SendResult> {
  const key = chave ?? directKey(agentId);
  const conv = await loadConversation(deps.storage, key);
  const n = conv.mensagens.length;
  const pergunta = conv.mensagens[n - 2];
  if (n < 2 || pergunta.role !== "user" || conv.mensagens[n - 1].role !== "assistant" || pergunta.imagem) {
    throw new Error("nada para refazer");
  }
  await deps.storage.set(key, { ...conv, mensagens: conv.mensagens.slice(0, -2), compactadoAte: Math.min(conv.compactadoAte, n - 2) });
  return sendDirect(deps, agentId, pergunta.content, onText, { forcarTier: tier, chave: key, arquivo: pergunta.arquivo });
}
