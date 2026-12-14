/**
 * O básico do dia a dia: editar e reenviar a última pergunta, buscar em todas as
 * conversas e exportar uma conversa. Tudo local (0 tokens).
 */
import type { Storage } from "../adapters/storage";
import { loadConversation } from "./chat";
import { visibleFrom, type Conversation, type StoredMessage } from "./conversation";
import { terms } from "./memory";

/**
 * Tira a última pergunta do usuário e tudo que veio depois, para editar e reenviar.
 * Não mexe no que já foi resumido (está no resumo e não dá para "desresumir").
 */
export function desfazerUltima(conv: Conversation): { conv: Conversation; pergunta: StoredMessage } | null {
  for (let i = conv.mensagens.length - 1; i >= 0; i--) {
    if (conv.mensagens[i].role !== "user") continue;
    if (i < conv.compactadoAte || i < visibleFrom(conv)) return null;
    return { conv: { ...conv, mensagens: conv.mensagens.slice(0, i), atualizadoEm: Date.now() }, pergunta: conv.mensagens[i] };
  }
  return null;
}

export interface Achado {
  conversa: string;
  indice: number;
  at: number;
  role: StoredMessage["role"];
  agentId?: string;
  trecho: string;
  score: number;
}

/** Trecho em volta do primeiro termo encontrado. */
function trechoEm(texto: string, q: Set<string>): string {
  const norm = texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  let pos = -1;
  for (const t of q) {
    const p = norm.indexOf(t);
    if (p >= 0 && (pos < 0 || p < pos)) pos = p;
  }
  const ini = Math.max(0, pos - 50);
  const corte = texto.slice(ini, ini + 160).replace(/\s+/g, " ").trim();
  return `${ini > 0 ? "…" : ""}${corte}${ini + 160 < texto.length ? "…" : ""}`;
}

/** Busca em todas as conversas: todos os termos precisam aparecer na mensagem. */
export async function buscarConversas(storage: Storage, chaves: string[], consulta: string, max = 30): Promise<Achado[]> {
  const q = terms(consulta);
  if (!q.size) return [];
  const achados: Achado[] = [];
  for (const k of chaves) {
    const conv = await loadConversation(storage, k);
    conv.mensagens.forEach((m, i) => {
      if (m.interna) return;
      const t = terms(`${m.content} ${m.arquivo?.nome ?? ""}`);
      let hits = 0;
      for (const x of q) if ([...t].some((y) => y.startsWith(x))) hits++;
      if (hits < q.size) return;
      achados.push({ conversa: k, indice: i, at: m.at, role: m.role, agentId: m.agentId, trecho: trechoEm(m.content, q), score: hits + (m.role === "assistant" ? 0.1 : 0) });
    });
  }
  return achados.sort((a, b) => b.at - a.at).slice(0, max);
}

/** Conversa em markdown (para copiar ou salvar como doc). */
export function exportarMarkdown(conv: Conversation, titulo: string, nome: (agentId?: string) => string): string {
  const linhas = [`# ${titulo}`, ""];
  if (conv.resumo) linhas.push(`> Resumo das mensagens anteriores: ${conv.resumo}`, "");
  for (const m of conv.mensagens.slice(visibleFrom(conv))) {
    if (m.interna) continue;
    const quem = m.role === "user" ? "Você" : nome(m.agentId);
    const hora = new Date(m.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    linhas.push(`**${quem}** · ${hora}`, "");
    if (m.arquivo) linhas.push(`_(arquivo anexado: ${m.arquivo.nome})_`, "");
    linhas.push(m.content || "_(imagem)_", "");
  }
  return linhas.join("\n").trim();
}
