/**
 * Conversa e janela de contexto.
 *
 * O histórico completo fica guardado para exibir, mas o Claude só recebe:
 *   resumo (das mensagens antigas) + mensagens depois do ponto compactado.
 * Quando acumulam COMPACT_AT mensagens não resumidas, as mais antigas
 * (todas menos as KEEP_LAST últimas) viram resumo numa chamada "quick".
 */

import type { AskRequest, ChatMessage, ModelTier } from "../adapters/claude";
import type { ImagemSalva } from "./images";
import { parseExtracao, regraExtracao, type Extracao } from "./cerebro";
import { blocoArquivo, type ArquivoTexto } from "./arquivos";

export const KEEP_LAST = 6;
export const COMPACT_AT = 14;
/** Limite de mensagens guardadas para exibição (tamanho do documento). */
export const MAX_STORED = 300;
export const SUMMARY_MAX_WORDS = 120;

export interface StoredMessage {
  role: "user" | "assistant";
  content: string;
  at: number;
  agentId?: string;
  /** Tokens estimados da resposta (só assistant). */
  tokens?: number;
  /** Resposta reaproveitada de uma fixada (0 tokens). */
  reaproveitada?: boolean;
  /** Imagem enviada pelo usuário. No histórico vira só um marcador de texto. */
  imagem?: ImagemSalva;
  /** Tier do modelo que gerou a resposta (para qualidade e roteamento). */
  tier?: ModelTier;
  /** 👍 (1) ou 👎 (-1) do usuário. */
  feedback?: 1 | -1;
  /** Síntese revisada após réplica. */
  replica?: boolean;
  /** Fala individual de agente no grupo: exibida, mas fora do contexto (a síntese já a cobre). */
  interna?: boolean;
  /** Resposta revisada com fontes da web (só metadados; os trechos não ficam salvos). */
  fontes?: { url: string; titulo: string; data?: string }[];
  /** Cérebro nesta resposta: neurônios que entraram no contexto e os que foram criados. */
  cerebro?: { usados: string[]; salvos?: string[] };
  /** Ferramentas que o agente usou nesta resposta (ex.: "abrir_doc: runbook 502"). */
  ferramentas?: string[];
  /** Arquivo de texto anexado (já cortado). Vai no contexto junto com a mensagem. */
  arquivo?: ArquivoTexto;
}

export interface Conversation {
  id: string;
  resumo: string;
  mensagens: StoredMessage[];
  /** Mensagens com índice < compactadoAte já estão no resumo. */
  compactadoAte: number;
  /** /clear: mensagens com índice < limpoAte ficam ocultas e fora do contexto. */
  limpoAte?: number;
  atualizadoEm: number;
}

export function emptyConversation(id: string): Conversation {
  return { id, resumo: "", mensagens: [], compactadoAte: 0, atualizadoEm: 0 };
}

/** Junta mensagens seguidas do mesmo papel e garante que comece com "user". */
function normalize(list: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of list) {
    const last = out.at(-1);
    if (last && last.role === m.role) last.content += `\n\n${m.content}`;
    else out.push({ ...m });
  }
  while (out[0]?.role === "assistant") out.shift();
  return out;
}

export function imageMarker(img: ImagemSalva): string {
  return img.descricao ? `[imagem anexada: ${img.descricao}]` : "[imagem anexada]";
}

export function buildContext(conv: Conversation, userText: string): ChatMessage[] {
  const recent = conv.mensagens
    .slice(conv.compactadoAte)
    .filter((m) => !m.interna)
    .map(({ role, content, imagem, arquivo }) => {
      let c = imagem ? `${imageMarker(imagem)}${content ? `\n${content}` : ""}` : content;
      if (arquivo) c = `${blocoArquivo(arquivo)}\n\n${c}`;
      return { role, content: c };
    });
  const msgs = normalize([...recent, { role: "user", content: userText }]);
  if (conv.resumo) {
    msgs[0] = { ...msgs[0], content: `<resumo_anterior>\n${conv.resumo}\n</resumo_anterior>\n\n${msgs[0].content}` };
  }
  return msgs;
}

/** Mensagens que contam para o contexto (não compactadas e não internas). */
function contextIndexes(conv: Conversation): number[] {
  const idx: number[] = [];
  for (let i = conv.compactadoAte; i < conv.mensagens.length; i++) if (!conv.mensagens[i].interna) idx.push(i);
  return idx;
}

export function needsCompaction(conv: Conversation): boolean {
  return contextIndexes(conv).length >= COMPACT_AT;
}

/** Índice bruto onde começam as KEEP_LAST últimas mensagens de contexto. */
function compactionCut(conv: Conversation): number {
  const idx = contextIndexes(conv);
  return idx[idx.length - KEEP_LAST] ?? conv.mensagens.length;
}

export function compactionRequest(conv: Conversation, existentes: (trecho: string) => string[] = () => []): AskRequest {
  const end = compactionCut(conv);
  const trecho = conv.mensagens
    .slice(conv.compactadoAte, end)
    .filter((m) => !m.interna)
    .map((m) => `${m.role === "user" ? "U" : "A"}: ${m.content}`)
    .join("\n");
  const anterior = conv.resumo ? `Resumo anterior:\n${conv.resumo}\n\n` : "";
  return {
    // Mesma chamada resume E alimenta o cérebro: sem chamada extra.
    system: [
      `Resuma a conversa em até ${SUMMARY_MAX_WORDS} palavras: fatos, decisões, números e pendências.`,
      regraExtracao(existentes(trecho)),
      'Responda só JSON: {"resumo":"...","neuronios":[...],"ligacoes":[...]}',
    ].join("\n"),
    messages: [{ role: "user", content: `${anterior}Novas mensagens:\n${trecho}` }],
    modelTier: "quick",
  };
}

export interface CompactionResult {
  resumo: string;
  extracao: Extracao;
}

/** Aceita JSON (com ou sem texto em volta); se falhar, usa o texto como resumo. */
export function parseCompaction(text: string): CompactionResult {
  const m = text.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]) as Record<string, unknown>;
      if (typeof j.resumo === "string") return { resumo: j.resumo, extracao: parseExtracao(j) };
    } catch {
      /* cai no fallback */
    }
  }
  return { resumo: text, extracao: { neuronios: [], ligacoes: [] } };
}

export function applyCompaction(conv: Conversation, resumo: string): Conversation {
  return { ...conv, resumo: resumo.trim(), compactadoAte: compactionCut(conv) };
}

/** Acrescenta mensagens respeitando MAX_STORED (corta as mais antigas). */
export function appendMessages(conv: Conversation, ...novas: StoredMessage[]): Conversation {
  let mensagens = [...conv.mensagens, ...novas];
  let compactadoAte = conv.compactadoAte;
  const excesso = mensagens.length - MAX_STORED;
  if (excesso > 0) {
    mensagens = mensagens.slice(excesso);
    compactadoAte = Math.max(0, compactadoAte - excesso);
  }
  const limpoAte = conv.limpoAte ? Math.max(0, conv.limpoAte - Math.max(0, excesso)) : conv.limpoAte;
  return { ...conv, mensagens, compactadoAte, limpoAte, atualizadoEm: Date.now() };
}

/** Mensagens desde o último /clear (as que a tela mostra por padrão). */
export function visibleFrom(conv: Conversation): number {
  return conv.limpoAte ?? 0;
}

/** Zera o contexto: nada antes daqui volta para o Claude; o que importa foi para a memória. */
export function clearConversation(conv: Conversation): Conversation {
  const n = conv.mensagens.length;
  return { ...conv, resumo: "", compactadoAte: n, limpoAte: n, atualizadoEm: Date.now() };
}
