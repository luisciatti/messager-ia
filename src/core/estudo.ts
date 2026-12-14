/**
 * Modo estudo: revisão espaçada a partir do que você estudou (neurônios "aprendido" e "conceito").
 *
 * Por que assim:
 * - Prática de recuperação (tentar lembrar antes de ver a resposta) fixa mais do que reler
 *   (Roediger & Karpicke, 2006). Espaçar as revisões rende mais do que concentrar
 *   (Cepeda et al., 2006). O sistema de Leitner junta os dois de um jeito simples:
 *   acertou, o cartão sobe de caixa e volta mais tarde; errou, volta para a caixa 1.
 * - Custo: os cartões são gerados uma vez, numa chamada leve para até 5 conceitos
 *   (~150 tokens por conceito). Revisar não gasta nada.
 */
import type { Storage } from "../adapters/storage";
import { BudgetTracker, COMPACTION_BUDGET } from "./budget";
import type { Cerebro, Neuronio } from "./cerebro";
import type { MeteredClient } from "./metered";

export interface Cartao {
  id: string;
  neuronioId: string;
  conceito: string;
  pergunta: string;
  resposta: string;
  /** Caixa de Leitner, 1 a 5. */
  caixa: number;
  proxima: number;
  revisoes: number;
  acertos: number;
  criadoEm: number;
}

export type Nota = "errei" | "dificil" | "acertei";

const DIA = 86_400_000;
/** Intervalo por caixa (dias). */
export const INTERVALOS = [0, 1, 3, 7, 14, 30];
export const LOTE = 5;
export const CARTOES_MAX = 400;
const CHAVE = "estudo";

export function responder(c: Cartao, nota: Nota, now = Date.now()): Cartao {
  const base = { ...c, revisoes: c.revisoes + 1 };
  if (nota === "errei") return { ...base, caixa: 1, proxima: now + 10 * 60_000 }; // volta ainda hoje
  if (nota === "dificil") return { ...base, proxima: now + Math.max(0.5, INTERVALOS[c.caixa] / 2) * DIA };
  const caixa = Math.min(5, c.caixa + 1);
  return { ...base, caixa, acertos: c.acertos + 1, proxima: now + INTERVALOS[caixa] * DIA };
}

export function pendentes(cartoes: Cartao[], now = Date.now()): Cartao[] {
  return cartoes.filter((c) => c.proxima <= now).sort((a, b) => a.proxima - b.proxima || a.caixa - b.caixa);
}

/** Neurônios que ainda não têm cartão. "aprendido" primeiro. */
export function semCartao(c: Cerebro, cartoes: Cartao[]): Neuronio[] {
  const com = new Set(cartoes.map((x) => x.neuronioId));
  return c.neuronios
    .filter((n) => (n.tipo === "aprendido" || n.tipo === "conceito") && !com.has(n.id))
    .sort((a, b) => (a.tipo === b.tipo ? b.atualizadoEm - a.atualizadoEm : a.tipo === "aprendido" ? -1 : 1));
}

export const REGRA_CARTOES =
  'Crie cartões de revisão. Para cada conceito, 2 cartões: pergunta que exija lembrar ou aplicar (não sim/não) e resposta em até 40 palavras. Responda só JSON: {"cartoes":[{"conceito":"nome exato","pergunta":"...","resposta":"..."}]}';

export function parseCartoes(texto: string): { conceito: string; pergunta: string; resposta: string }[] {
  const m = texto.match(/\{[\s\S]*\}/);
  if (!m) return [];
  try {
    const j = JSON.parse(m[0]) as { cartoes?: unknown };
    if (!Array.isArray(j.cartoes)) return [];
    return (j.cartoes as Record<string, unknown>[])
      .filter((c) => c && typeof c.pergunta === "string" && typeof c.resposta === "string" && c.pergunta.trim() && c.resposta.trim())
      .map((c) => ({ conceito: typeof c.conceito === "string" ? c.conceito.trim() : "", pergunta: (c.pergunta as string).trim().slice(0, 300), resposta: (c.resposta as string).trim().slice(0, 500) }));
  } catch {
    return [];
  }
}

export async function carregarCartoes(storage: Storage): Promise<Cartao[]> {
  return (await storage.get<{ cartoes: Cartao[] }>(CHAVE))?.cartoes ?? [];
}

export async function salvarCartoes(storage: Storage, cartoes: Cartao[]): Promise<void> {
  await storage.set(CHAVE, { cartoes: cartoes.slice(-CARTOES_MAX) });
}

/** Gera cartões para até LOTE neurônios, numa chamada leve. */
export async function gerarCartoes(
  deps: { metered: MeteredClient; storage: Storage },
  neuronios: Neuronio[],
  now = Date.now(),
): Promise<Cartao[]> {
  const lote = neuronios.slice(0, LOTE);
  if (!lote.length) return [];
  const res = await deps.metered.ask(
    { system: REGRA_CARTOES, messages: [{ role: "user", content: lote.map((n) => `- ${n.nome}: ${n.resumo}`).join("\n") }], modelTier: "quick" },
    { agentId: "estudo", reason: "estudo" },
    new BudgetTracker(COMPACTION_BUDGET),
  );
  const achados = parseCartoes(res.text);
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  const novos: Cartao[] = achados.map((a, i) => {
    const n = lote.find((x) => norm(x.nome) === norm(a.conceito)) ?? lote[Math.min(lote.length - 1, Math.floor(i / 2))];
    return { id: `${now.toString(36)}-${i}`, neuronioId: n.id, conceito: n.nome, pergunta: a.pergunta, resposta: a.resposta, caixa: 1, proxima: now, revisoes: 0, acertos: 0, criadoEm: now };
  });
  const todos = [...(await carregarCartoes(deps.storage)), ...novos];
  await salvarCartoes(deps.storage, todos);
  return novos;
}

export function resumoEstudo(cartoes: Cartao[], now = Date.now()) {
  const porCaixa = [1, 2, 3, 4, 5].map((k) => cartoes.filter((c) => c.caixa === k).length);
  const revisados = cartoes.filter((c) => c.revisoes > 0);
  const totalRev = revisados.reduce((s, c) => s + c.revisoes, 0);
  const totalAc = revisados.reduce((s, c) => s + c.acertos, 0);
  return { total: cartoes.length, hoje: pendentes(cartoes, now).length, porCaixa, taxaAcerto: totalRev ? totalAc / totalRev : null };
}
