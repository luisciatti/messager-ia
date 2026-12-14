/**
 * Atividade dos agentes ao vivo (trajetória de cada pergunta).
 *
 * Custo: 0 tokens. São eventos locais emitidos pelo próprio app: cada chamada
 * ao Claude (pelo cliente medido) e cada passo local (buscar e guardar no cérebro,
 * buscar na web). Fica só em memória na sessão; o histórico de consumo de longo
 * prazo continua no log de uso.
 */
import type { UsageReason } from "./tokens";

export type Etapa = UsageReason | "cerebro" | "guardar" | "web" | "ferramenta";
export type StatusPasso = "rodando" | "ok" | "erro";

export interface Passo {
  id: number;
  etapa: Etapa;
  rotulo: string;
  agentId?: string;
  status: StatusPasso;
  inicio: number;
  fim?: number;
  inTokens?: number;
  outTokens?: number;
  /** Ex.: "3 neurônios", "+2 salvos", "3 fontes". */
  detalhe?: string;
}

export interface Rodada {
  id: number;
  /** Conversa (chave de storage) a que pertence. */
  conversa: string;
  titulo: string;
  inicio: number;
  fim?: number;
  status: StatusPasso;
  passos: Passo[];
}

export const RODADAS_MAX = 60;

export const ROTULO_ETAPA: Record<Etapa, string> = {
  resposta: "Respondendo",
  moderacao: "Moderador escolhendo quem fala",
  sintese: "Sintetizando as falas",
  resumo: "Compactando e arquivando",
  visao: "Lendo a imagem",
  fontes: "Revisando com as fontes",
  estudo: "Gerando cartões de estudo",
  cerebro: "Buscando no cérebro",
  guardar: "Guardando no cérebro",
  web: "Buscando na web",
  ferramenta: "Agente usando ferramenta",
};

export class Atividades {
  private rodadas: Rodada[] = [];
  private atual: Rodada | null = null;
  private seq = 0;
  private ouvintes = new Set<() => void>();

  constructor(private now: () => number = () => Date.now()) {}

  subscribe(fn: () => void): () => void {
    this.ouvintes.add(fn);
    return () => this.ouvintes.delete(fn);
  }

  private avisar() {
    for (const f of this.ouvintes) f();
  }

  lista(): readonly Rodada[] {
    return this.rodadas;
  }

  ultimaDe(conversa: string): Rodada | undefined {
    for (let i = this.rodadas.length - 1; i >= 0; i--) if (this.rodadas[i].conversa === conversa) return this.rodadas[i];
    return undefined;
  }

  /** Começa a rodada de uma pergunta. Passos seguintes entram nela até finalizar. */
  iniciar(conversa: string, titulo: string): number {
    const r: Rodada = { id: ++this.seq, conversa, titulo: titulo.slice(0, 120) || "(imagem)", inicio: this.now(), status: "rodando", passos: [] };
    this.rodadas = [...this.rodadas, r].slice(-RODADAS_MAX);
    this.atual = r;
    this.avisar();
    return r.id;
  }

  finalizar(id: number, status: StatusPasso = "ok") {
    const r = this.rodadas.find((x) => x.id === id);
    if (!r) return;
    r.fim = this.now();
    // passo que ficou "rodando" (erro no meio) não fica girando para sempre
    for (const p of r.passos) if (p.status === "rodando") Object.assign(p, { status: status === "ok" ? "ok" : "erro", fim: r.fim });
    r.status = status;
    if (this.atual?.id === id) this.atual = null;
    this.rodadas = [...this.rodadas];
    this.avisar();
  }

  /** Abre um passo. Sem rodada ativa, cria uma avulsa (ex.: compactação fora de uma pergunta). */
  passo(p: Omit<Passo, "id" | "inicio" | "status"> & { status?: StatusPasso }): number {
    if (!this.atual) this.iniciar("avulsa", ROTULO_ETAPA[p.etapa]);
    const novo: Passo = { status: "rodando", ...p, id: ++this.seq, inicio: this.now() };
    if (novo.status !== "rodando") novo.fim = novo.inicio;
    this.atual!.passos = [...this.atual!.passos, novo];
    this.rodadas = [...this.rodadas];
    this.avisar();
    return novo.id;
  }

  concluir(id: number, patch: Partial<Pick<Passo, "status" | "outTokens" | "detalhe" | "inTokens">> = {}) {
    for (const r of this.rodadas) {
      const i = r.passos.findIndex((p) => p.id === id);
      if (i < 0) continue;
      r.passos = r.passos.map((p) => (p.id === id ? { ...p, status: "ok", ...patch, fim: this.now() } : p));
      this.rodadas = [...this.rodadas];
      this.avisar();
      return;
    }
  }

  /** Passo instantâneo (local, 0 tokens). */
  marco(etapa: Etapa, detalhe?: string, agentId?: string) {
    return this.passo({ etapa, rotulo: ROTULO_ETAPA[etapa], detalhe, agentId, status: "ok", inTokens: 0, outTokens: 0 });
  }
}

export function totaisRodada(r: Rodada) {
  let tokens = 0;
  let chamadas = 0;
  for (const p of r.passos) {
    tokens += (p.inTokens ?? 0) + (p.outTokens ?? 0);
    if (p.etapa !== "cerebro" && p.etapa !== "guardar" && p.etapa !== "web" && p.etapa !== "ferramenta") chamadas++;
  }
  return { tokens, chamadas, ms: (r.fim ?? Date.now()) - r.inicio };
}
