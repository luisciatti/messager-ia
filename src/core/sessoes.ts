/**
 * Sessões: uma conversa por tarefa, embaixo de um agente (ou do #grupo).
 *
 * Por que assim:
 * - Organização: você vai direto à sessão do assunto, sem misturar tudo numa conversa só.
 * - Tokens e qualidade: cada sessão começa com o contexto vazio (é como um /clear
 *   automático por assunto), e o cérebro é compartilhado entre todas.
 * - Arquivar manda o assunto para o cérebro com um doc de resumo obrigatório, para achar
 *   "certinho" depois. Sessões paradas há 7 dias são arquivadas sozinhas.
 */
import type { Storage } from "../adapters/storage";
import type { ModelTier } from "../adapters/claude";
import type { AgentDef } from "./agents";
import { buildSystemPrompt } from "./agents";
import { directKey, loadConversation } from "./chat";
import type { GroupDef } from "./groups";
import { groupKey, MODERATOR_ID, parseModerator } from "./group";
import type { MeteredClient } from "./metered";
import { terms } from "./memory";

export type Alvo = { tipo: "agente" | "grupo"; id: string };
export type TierSessao = "auto" | ModelTier;

export interface Sessao {
  id: string;
  alvo: Alvo;
  titulo: string;
  /** Chave da conversa no storage. */
  chave: string;
  projeto?: string;
  tier: TierSessao;
  criadaEm: number;
  atualizadaEm: number;
  arquivada?: boolean;
  arquivadaEm?: number;
  /** Doc gerado ao arquivar. */
  docTitulo?: string;
}

export const ARQUIVAR_APOS_DIAS = 7;
export const AUTO_ARQUIVAR_POR_VEZ = 3;
const CHAVE = "sessoes";
const DIA = 86_400_000;

/** Título a partir da primeira mensagem (0 tokens). */
export function tituloDe(texto: string): string {
  const limpo = texto.replace(/^\/[a-zçã]+\s*/i, "").replace(/\s+/g, " ").trim();
  if (!limpo) return "Nova sessão";
  const palavras = limpo.split(" ");
  const t = palavras.slice(0, 7).join(" ").replace(/[?.!,;:]+$/, "");
  const final = palavras.length > 7 ? `${t}…` : t;
  return final.charAt(0).toUpperCase() + final.slice(1);
}

export class SessoesStore {
  private itens: Sessao[] = [];
  private ouvintes = new Set<() => void>();
  constructor(private storage: Storage) {}

  subscribe(fn: () => void): () => void {
    this.ouvintes.add(fn);
    return () => this.ouvintes.delete(fn);
  }
  private avisar() {
    for (const f of this.ouvintes) f();
  }

  lista(): readonly Sessao[] {
    return this.itens;
  }
  get(id: string): Sessao | undefined {
    return this.itens.find((s) => s.id === id);
  }
  doAlvo(alvo: Alvo, incluirArquivadas = false): Sessao[] {
    return this.itens
      .filter((s) => s.alvo.tipo === alvo.tipo && s.alvo.id === alvo.id && (incluirArquivadas || !s.arquivada))
      .sort((a, b) => b.atualizadaEm - a.atualizadaEm);
  }
  projetos(): string[] {
    return [...new Set(this.itens.map((s) => s.projeto).filter((p): p is string => !!p))].sort((a, b) => a.localeCompare(b));
  }

  /** Carrega; na primeira vez, as conversas antigas viram sessões "Conversa anterior". */
  async carregar(agents: Map<string, AgentDef>, groups: Map<string, GroupDef>): Promise<Sessao[]> {
    const salvo = await this.storage.get<{ itens: Sessao[] }>(CHAVE);
    if (salvo) {
      this.itens = salvo.itens ?? [];
    } else {
      const migradas: Sessao[] = [];
      const alvos: { alvo: Alvo; chave: string }[] = [
        ...[...groups.keys()].map((id) => ({ alvo: { tipo: "grupo" as const, id }, chave: groupKey(id) })),
        ...[...agents.values()].filter((a) => a.papel === "especialista").map((a) => ({ alvo: { tipo: "agente" as const, id: a.id }, chave: directKey(a.id) })),
      ];
      for (const { alvo, chave } of alvos) {
        const conv = await loadConversation(this.storage, chave);
        if (!conv.mensagens.length) continue;
        const ultima = conv.mensagens.at(-1)!.at;
        migradas.push({ id: `antiga-${alvo.id}`, alvo, chave, titulo: "Conversa anterior", tier: "auto", criadaEm: conv.mensagens[0].at, atualizadaEm: ultima });
      }
      this.itens = migradas;
      await this.salvar();
    }
    this.avisar();
    return this.itens;
  }

  private async salvar() {
    await this.storage.set(CHAVE, { itens: this.itens });
  }

  async criar(alvo: Alvo, primeira: string, extra: { projeto?: string; tier?: TierSessao } = {}, now = Date.now()): Promise<Sessao> {
    const id = `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const s: Sessao = { id, alvo, chave: `conv-sessao-${id}`, titulo: tituloDe(primeira), projeto: extra.projeto || undefined, tier: extra.tier ?? "auto", criadaEm: now, atualizadaEm: now };
    this.itens = [...this.itens, s];
    await this.salvar();
    this.avisar();
    return s;
  }

  async atualizar(id: string, patch: Partial<Omit<Sessao, "id" | "chave">>): Promise<Sessao | undefined> {
    let alterada: Sessao | undefined;
    this.itens = this.itens.map((s) => (s.id === id ? (alterada = { ...s, ...patch }) : s));
    await this.salvar();
    this.avisar();
    return alterada;
  }

  tocar(id: string, now = Date.now()) {
    return this.atualizar(id, { atualizadaEm: now, arquivada: false });
  }

  /** Abertas e paradas há mais de 7 dias (as mais antigas primeiro). */
  paraArquivar(now = Date.now()): Sessao[] {
    return this.itens
      .filter((s) => !s.arquivada && now - s.atualizadaEm > ARQUIVAR_APOS_DIAS * DIA)
      .sort((a, b) => a.atualizadaEm - b.atualizadaEm)
      .slice(0, AUTO_ARQUIVAR_POR_VEZ);
  }
}

// ------------------------------------------------------------------ ADM: escolher o destino

export interface Destino {
  alvo: Alvo;
  motivo: string;
  /** true se precisou perguntar ao moderador (1 chamada leve). */
  usouModelo: boolean;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Pontuação local por nome e skills do agente (0 tokens). */
export function pontuar(texto: string, agentes: AgentDef[]): { id: string; pontos: number; citado: boolean }[] {
  const t = terms(texto);
  const bruto = norm(texto);
  return agentes.map((a) => {
    const citado = new RegExp(`\\b(${norm(a.id)}|${norm(a.nome)})\\b`).test(bruto);
    let pontos = citado ? 5 : 0;
    for (const sk of a.skills) for (const parte of norm(sk).split(/[-\s]/)) if (parte.length > 1 && t.has(parte)) pontos++;
    return { id: a.id, pontos, citado };
  });
}

/**
 * ADM: escolhe quem atende. Regra local primeiro (nome citado ou skills); se ficar em
 * dúvida, o moderador decide numa chamada leve. Mais de um agente → #grupo.
 */
export async function escolherDestino(
  deps: { metered: MeteredClient; agents: Map<string, AgentDef>; groups: Map<string, GroupDef> },
  texto: string,
): Promise<Destino> {
  const agentes = [...deps.agents.values()].filter((a) => a.papel === "especialista");
  const grupo = [...deps.groups.values()][0];
  const p = pontuar(texto, agentes).sort((a, b) => b.pontos - a.pontos);
  const citados = p.filter((x) => x.citado);
  if (citados.length === 1) return { alvo: { tipo: "agente", id: citados[0].id }, motivo: "agente citado na mensagem", usouModelo: false };
  if (citados.length > 1 && grupo) return { alvo: { tipo: "grupo", id: grupo.id }, motivo: "mais de um agente citado", usouModelo: false };
  if (p[0]?.pontos > 0 && p[0].pontos >= (p[1]?.pontos ?? 0) + 2) return { alvo: { tipo: "agente", id: p[0].id }, motivo: "assunto bate com as skills do agente", usouModelo: false };

  const mod = deps.agents.get(MODERATOR_ID);
  if (mod) {
    const lista = agentes.map((a) => `${a.id}: ${a.skills.join(", ")}`).join("\n");
    try {
      const r = await deps.metered.ask(
        { system: buildSystemPrompt(mod, "grupo"), messages: [{ role: "user", content: `Agentes:\n${lista}\n\nPergunta: ${texto.slice(0, 600)}` }], modelTier: "quick" },
        { agentId: MODERATOR_ID, reason: "moderacao" },
      );
      const falam = parseModerator(r.text, agentes.map((a) => a.id), 3);
      if (falam.length === 1) return { alvo: { tipo: "agente", id: falam[0] }, motivo: "escolhido pelo ADM", usouModelo: true };
      if (falam.length > 1 && grupo) return { alvo: { tipo: "grupo", id: grupo.id }, motivo: "assunto de mais de uma área", usouModelo: true };
    } catch {
      /* cai no padrão abaixo */
    }
  }
  if (p[0]?.pontos > 0) return { alvo: { tipo: "agente", id: p[0].id }, motivo: "assunto mais próximo", usouModelo: true };
  return grupo ? { alvo: { tipo: "grupo", id: grupo.id }, motivo: "sem área clara: o grupo decide", usouModelo: true } : { alvo: { tipo: "agente", id: agentes[0].id }, motivo: "padrão", usouModelo: true };
}
