/**
 * Indicadores do painel (0 tokens: tudo vem do log local, dos votos e do cérebro).
 * Só números medidos: nada de "economia" estimada que não dá para comprovar.
 */
import type { FeedbackItem } from "./feedback";
import type { UsageEntry } from "./tokens";

export interface Indicadores {
  tokensHoje: number;
  meta: number;
  pctMeta: number;
  chamadasHoje: number;
  /** Tempo médio das respostas de hoje (ms), null sem respostas. */
  msResposta: number | null;
  /** Fração de 👍 nos últimos 7 dias (null sem votos). */
  aprovacao: number | null;
  votos: number;
  falhasHoje: number;
}

export interface AgenteHoje {
  agentId: string;
  chamadas: number;
  tokens: number;
  msMedio: number;
}

const DIA = 86_400_000;

export function calcIndicadores(entries: readonly UsageEntry[], inicioDia: number, meta: number, votos: FeedbackItem[], now = Date.now()): Indicadores {
  const hoje = entries.filter((e) => e.at >= inicioDia);
  const tokensHoje = hoje.reduce((s, e) => s + e.inTokens + e.outTokens, 0);
  const resp = hoje.filter((e) => e.reason === "resposta" && !e.failed);
  const recentes = votos.filter((v) => v.at >= now - 7 * DIA);
  const up = recentes.filter((v) => v.valor === 1).length;
  return {
    tokensHoje,
    meta,
    pctMeta: meta > 0 ? tokensHoje / meta : 0,
    chamadasHoje: hoje.length,
    msResposta: resp.length ? Math.round(resp.reduce((s, e) => s + e.ms, 0) / resp.length) : null,
    aprovacao: recentes.length ? up / recentes.length : null,
    votos: recentes.length,
    falhasHoje: hoje.filter((e) => e.failed).length,
  };
}

export function agentesHoje(entries: readonly UsageEntry[], inicioDia: number): AgenteHoje[] {
  const m = new Map<string, { chamadas: number; tokens: number; ms: number }>();
  for (const e of entries) {
    if (e.at < inicioDia) continue;
    const a = m.get(e.agentId) ?? { chamadas: 0, tokens: 0, ms: 0 };
    a.chamadas++;
    a.tokens += e.inTokens + e.outTokens;
    a.ms += e.ms;
    m.set(e.agentId, a);
  }
  return [...m.entries()]
    .map(([agentId, a]) => ({ agentId, chamadas: a.chamadas, tokens: a.tokens, msMedio: Math.round(a.ms / a.chamadas) }))
    .sort((a, b) => b.tokens - a.tokens);
}

/** Tokens por hora nas últimas `n` horas (a última posição é a hora atual). */
export function tokensPorHora(entries: readonly UsageEntry[], now: number, n = 12): number[] {
  const H = 3_600_000;
  const fimHora = Math.floor(now / H) * H + H;
  const out = new Array<number>(n).fill(0);
  for (const e of entries) {
    const idx = n - 1 - Math.floor((fimHora - 1 - e.at) / H);
    if (idx >= 0 && idx < n) out[idx] += e.inTokens + e.outTokens;
  }
  return out;
}
