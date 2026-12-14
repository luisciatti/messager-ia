/**
 * Arquivar uma sessão: o assunto vai para o cérebro (neurônios + ligações) com um doc de
 * resumo obrigatório, numa chamada leve (a mesma do /clear). As mensagens continuam lá:
 * dá para reabrir e seguir de onde parou.
 */
import type { ChatDeps } from "./chat";
import { closeTopic } from "./closing";
import { SYNTH_ID } from "./group";
import type { Sessao, SessoesStore } from "./sessoes";

export async function arquivarSessao(deps: ChatDeps, store: SessoesStore, s: Sessao, now = Date.now()) {
  const agentId = s.alvo.tipo === "agente" ? s.alvo.id : SYNTH_ID;
  const r = await closeTopic(deps, s.chave, agentId, "arquivar", s.alvo.tipo === "grupo" ? s.alvo.id : undefined);
  await store.atualizar(s.id, { arquivada: true, arquivadaEm: now, docTitulo: r.doc?.titulo });
  return r;
}

/** Arquiva as sessões paradas há 7 dias (no máximo 3 por vez, para não pesar). */
export async function arquivarAntigas(deps: ChatDeps, store: SessoesStore, now = Date.now()) {
  const feitas: string[] = [];
  for (const s of store.paraArquivar(now)) {
    try {
      await arquivarSessao(deps, store, s, now);
      feitas.push(s.titulo);
    } catch {
      /* tenta de novo na próxima abertura */
    }
  }
  return feitas;
}
