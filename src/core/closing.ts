/**
 * Fechamento de assunto (/clear e /doc).
 *
 * Uma chamada "quick" lê o trecho desde o último /clear e devolve, num JSON só:
 * - notas duráveis (fatos/decisões do ambiente);
 * - um doc SÓ se algo foi resolvido ou decidido e servirá de referência.
 * Depois o contexto é zerado: o próximo assunto começa leve (menos tokens e
 * menos "context rot"), e o que importa continua acessível pela memória.
 */

import { BudgetTracker, COMPACTION_BUDGET } from "./budget";
import { loadConversation, type ChatDeps } from "./chat";
import { clearConversation, visibleFrom, type Conversation } from "./conversation";
import type { Doc } from "./memory";
import { aprender, nomesRelevantes, parseExtracao, regraExtracao, type Extracao, type Neuronio } from "./cerebro";
import { estimateTokens } from "./tokens";

/** Teto do trecho enviado no fechamento (mantém o fim, que é onde está a conclusão). */
export const CLOSING_MAX_TOKENS = 1500;
/** Respostas antigas do agente entram encurtadas; as últimas, inteiras (é onde costuma estar a solução). */
export const CLOSING_FULL_LAST = 2;
export const CLOSING_OLD_REPLY_CHARS = 300;
export const CLOSING_AGENT_ID = "memoria";
export const CLOSING_MIN_TOKENS = 10;

const BASE = "Você arquiva um assunto encerrado de uma conversa técnica no cérebro do usuário.";
const DOC_AUTO =
  'doc: só se um problema foi RESOLVIDO ou um procedimento/decisão foi DEFINIDO e servirá de referência. Pergunta conceitual genérica (ex.: "o que é load balancer") NÃO vira doc: use null.';
const DOC_FORCADO = "doc: obrigatório, sintetizando o assunto.";
const FORMATO =
  'Formato do doc: título curto; conteúdo em markdown até 120 palavras (problema, solução ou passos, cuidados); até 4 tags. Responda só JSON: {"neuronios":[...],"ligacoes":[...],"doc":{"titulo":"...","conteudo":"...","tags":["..."]} ou null}';

/**
 * Trecho do fechamento, sem duplicar: o que já foi compactado entra só pelo
 * resumo; depois vêm as mensagens ainda não resumidas.
 */
export function closingTranscript(conv: Conversation): string {
  const inicio = Math.max(visibleFrom(conv), conv.compactadoAte);
  const msgs = conv.mensagens.slice(inicio).filter((m) => !m.interna);
  const respostas = msgs.map((m, i) => (m.role === "assistant" ? i : -1)).filter((i) => i >= 0);
  const inteiras = new Set(respostas.slice(-CLOSING_FULL_LAST));
  const linhas = msgs.map((m, i) => {
    let texto = m.content;
    if (m.role === "assistant" && !inteiras.has(i) && texto.length > CLOSING_OLD_REPLY_CHARS) {
      texto = `${texto.slice(0, CLOSING_OLD_REPLY_CHARS)}…`;
    }
    return `${m.role === "user" ? "U" : "A"}: ${m.imagem ? "[imagem] " : ""}${texto}`;
  });
  let texto = linhas.join("\n");
  const maxChars = CLOSING_MAX_TOKENS * 3.5;
  if (texto.length > maxChars) texto = `[…início omitido]\n${texto.slice(-maxChars)}`;
  return conv.resumo ? `Resumo anterior: ${conv.resumo}\n\n${texto}` : texto;
}

export interface ClosingResult {
  extracao: Extracao;
  doc: { titulo: string; conteudo: string; tags: string[] } | null;
}
const VAZIO: ClosingResult = { extracao: { neuronios: [], ligacoes: [] }, doc: null };

export function parseClosing(text: string): ClosingResult {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return VAZIO;
  try {
    const j = JSON.parse(m[0]) as Record<string, unknown>;
    const d = j.doc as { titulo?: unknown; conteudo?: unknown; tags?: unknown } | null | undefined;
    const doc =
      d && typeof d.titulo === "string" && typeof d.conteudo === "string" && d.titulo.trim() && d.conteudo.trim()
        ? { titulo: d.titulo.trim(), conteudo: d.conteudo.trim(), tags: Array.isArray(d.tags) ? d.tags.map(String).slice(0, 4) : [] }
        : null;
    return { extracao: parseExtracao(j), doc };
  } catch {
    return VAZIO;
  }
}

export interface CloseResult {
  conversa: Conversation;
  /** Neurônios criados ou atualizados no cérebro. */
  neuronios: number;
  criados: Neuronio[];
  doc?: Doc;
  /** false quando não havia o que arquivar (nenhuma chamada feita). */
  chamou: boolean;
}

/**
 * modo "clear": arquiva (doc só se relevante) e limpa.
 * modo "doc": força o doc e NÃO limpa.
 */
export async function closeTopic(
  deps: ChatDeps,
  key: string,
  agentId: string,
  modo: "clear" | "doc" | "arquivar",
  groupId?: string,
): Promise<CloseResult> {
  const conv = await loadConversation(deps.storage, key);
  const novas = conv.mensagens.slice(visibleFrom(conv)).filter((m) => !m.interna);
  // /clear só chama o Claude se houver conversa de verdade (evita gastar com "oi"/"ok").
  // /doc é pedido explícito: basta ter alguma mensagem.
  // arquivar: guarda no cérebro com doc obrigatório (para achar "certinho" depois), sem limpar
  const temConteudo =
    modo === "doc"
      ? novas.some((m) => m.role === "user")
      : novas.length >= 2 && estimateTokens(novas.map((m) => m.content).join(" ")) >= CLOSING_MIN_TOKENS;

  let neuronios = 0;
  let criados: Neuronio[] = [];
  let doc: Doc | undefined;
  if (temConteudo) {
    const transcript = closingTranscript(conv);
    const existentes = nomesRelevantes(await deps.memory.loadCerebro(), transcript);
    const res = await deps.metered.ask(
      {
        system: [BASE, regraExtracao(existentes), modo === "clear" ? DOC_AUTO : DOC_FORCADO, FORMATO].join("\n"),
        messages: [{ role: "user", content: transcript }],
        modelTier: "quick",
      },
      { agentId: CLOSING_AGENT_ID, groupId, reason: "resumo" },
      new BudgetTracker(COMPACTION_BUDGET),
    );
    const r = parseClosing(res.text);
    const at = Date.now();
    if (r.doc) doc = await deps.memory.addDoc({ ...r.doc, agentId, criadaEm: at });
    const docAtual = doc;
    if (r.extracao.neuronios.length || docAtual) {
      const ap = await deps.memory.atualizarCerebro((c) => {
        let a = aprender(c, r.extracao, agentId, at);
        if (docAtual) {
          // o doc vira neurônio e se liga aos neurônios deste mesmo assunto
          const resumo = docAtual.conteudo.replace(/[#*`>-]/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 25).join(" ");
          const nomes = r.extracao.neuronios.map((n) => n.nome);
          const comDoc = aprender(
            a.cerebro,
            { neuronios: [{ nome: docAtual.titulo, tipo: "doc", resumo }], ligacoes: [] },
            agentId,
            at,
            { docId: docAtual.id, forcarTipo: "doc", documenta: nomes },
          );
          a = { ...comDoc, criados: [...a.criados, ...comDoc.criados], atualizados: [...a.atualizados, ...comDoc.atualizados] };
        }
        return a;
      });
      criados = ap.criados;
      neuronios = ap.criados.length + ap.atualizados.length;
      deps.atividades?.marco("guardar", `+${ap.criados.length} novo(s), ${ap.atualizados.length} atualizado(s), ${ap.ligacoesNovas} ligação(ões)`, agentId);
    }
  }

  const conversa = modo === "clear" ? clearConversation(conv) : conv;
  if (modo === "clear") await deps.storage.set(key, conversa);
  return { conversa, neuronios, criados, doc, chamou: temConteudo };
}
