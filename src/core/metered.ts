/**
 * Cliente "medido": embrulha o ClaudeClient para que TODA chamada
 * passe pela estimativa de tokens, pelo log de uso e pelo orçamento.
 * O resto do app só deve usar este cliente, nunca o adapter direto.
 */

import { buildInput, type AskRequest, type AskResult, type ClaudeClient } from "../adapters/claude";
import type { BudgetTracker } from "./budget";
import { estimateTokens, type UsageLog, type UsageReason } from "./tokens";
import { ROTULO_ETAPA, type Atividades } from "./atividade";

export interface CallMeta {
  agentId: string;
  groupId?: string;
  reason: UsageReason;
}

export function estimateRequestTokens(req: AskRequest): number {
  return buildInput(req).reduce((sum, m) => sum + estimateTokens(m.content), 0) + (req.imageTokens ?? 0);
}

export interface MeteredClient {
  ask(req: AskRequest, meta: CallMeta, budget?: BudgetTracker): Promise<AskResult>;
}

export interface MeteredOptions {
  now?: () => number;
  /** Painel ao vivo: cada chamada vira um passo da rodada atual (0 tokens). */
  atividades?: Atividades;
  /** Nome legível do agente para o rótulo do passo. */
  nome?: (agentId: string) => string;
}

export function createMeteredClient(
  client: ClaudeClient,
  log: UsageLog,
  opts: MeteredOptions | (() => number) = {},
): MeteredClient {
  const o: MeteredOptions = typeof opts === "function" ? { now: opts } : opts;
  const now = o.now ?? (() => Date.now());
  const rotulo = (meta: CallMeta) =>
    meta.reason === "resposta" ? `${o.nome?.(meta.agentId) ?? meta.agentId} respondendo` : ROTULO_ETAPA[meta.reason];
  return {
    async ask(req, meta, budget) {
      const tier = req.modelTier ?? "default";
      const inTokens = estimateRequestTokens(req);
      budget?.assertCanCall(inTokens); // lança antes de gastar

      const start = now();
      const passo = o.atividades?.passo({ etapa: meta.reason, rotulo: rotulo(meta), agentId: meta.agentId, inTokens, detalhe: tier === "quick" ? "modelo leve" : undefined });
      try {
        const res = await client.ask(req);
        const outTokens = estimateTokens(res.text);
        // cada uso de ferramenta reenvia o contexto + o resultado: entra na conta
        const f = req.toolUsage?.() ?? { usos: 0, tokens: 0 };
        const inTotal = inTokens * (1 + f.usos) + f.tokens;
        budget?.record(inTotal, outTokens);
        log.add({ ...meta, at: start, tier, inTokens: inTotal, outTokens, ms: now() - start, truncated: res.truncated, failed: false });
        if (passo !== undefined) o.atividades!.concluir(passo, { outTokens, inTokens: inTotal, detalhe: f.usos ? `${f.usos} ferramenta(s)` : undefined });
        return res;
      } catch (err) {
        // a entrada já foi enviada: conta no orçamento e no log
        budget?.record(inTokens, 0);
        log.add({ ...meta, at: start, tier, inTokens, outTokens: 0, ms: now() - start, truncated: false, failed: true });
        if (passo !== undefined) o.atividades!.concluir(passo, { status: "erro", outTokens: 0 });
        throw err;
      }
    },
  };
}
