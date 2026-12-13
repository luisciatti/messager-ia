/**
 * Cérebro: memória em grafo (neurônios + ligações).
 *
 * Por que assim (custo x qualidade):
 * - Notas que se ligam umas às outras, ao estilo Zettelkasten (A-MEM, Xu et al. 2025):
 *   cada fato novo se conecta ao que já existe, e a memória vira uma rede navegável.
 * - Extração SEM chamada extra: os neurônios e as ligações saem no mesmo JSON da
 *   compactação e do /clear (o GraphRAG da Microsoft gasta 1 chamada por trecho;
 *   aqui são ~40-80 tokens de saída a mais numa chamada que já ia acontecer).
 * - Busca local em 2 passos (0 tokens): sementes por relevância lexical e depois os
 *   vizinhos no grafo, como no HippoRAG (Gutiérrez et al. 2024): relações de vários
 *   passos sem buscar várias vezes.
 * - Teto de ~300 tokens no prompt: contexto pequeno e escolhido rende mais que
 *   contexto grande ("context rot", Chroma 2025).
 * - Ligação "relacionado" automática por semelhança (local, 0 tokens) para nenhum
 *   neurônio novo ficar solto.
 */
import { jaccard, terms, type Doc, type Nota } from "./memory";
import { estimateTokens } from "./tokens";

export type TipoNeuronio = "ambiente" | "decisao" | "problema" | "conceito" | "aprendido" | "doc" | "nota";
export const TIPOS: TipoNeuronio[] = ["ambiente", "decisao", "problema", "conceito", "aprendido", "doc", "nota"];

export interface Neuronio {
  id: string;
  nome: string;
  tipo: TipoNeuronio;
  resumo: string;
  agentId?: string;
  /** Doc de origem (tipo "doc"): o conteúdo completo continua nos docs. */
  docId?: string;
  criadoEm: number;
  atualizadoEm: number;
  /** Quantas vezes entrou no contexto (painel e descarte dos menos úteis). */
  usos: number;
}

export interface Ligacao {
  de: string;
  para: string;
  rel: string;
  /** 1 = vinda do Claude; 0.5 = semelhança automática. */
  peso: number;
  criadaEm: number;
}

export interface Cerebro {
  neuronios: Neuronio[];
  ligacoes: Ligacao[];
}

export const NEURONIOS_MAX = 400;
export const LIGACOES_MAX = 1500;
export const CEREBRO_MAX_TOKENS = 300;
export const SEMENTES = 3;
export const VIZINHOS = 4;
export const SIMILAR_NOME = 0.6;
export const SIMILAR_AUTO = 0.25;
export const EXTRAI_MAX = 4;
export const EXISTENTES_NO_PROMPT = 8;
export const REL_AUTO = "relacionado";

export const cerebroVazio = (): Cerebro => ({ neuronios: [], ligacoes: [] });

const novoId = (at: number) => `${at.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const limpa = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const norm = (s: string) => [...terms(s)].sort().join(" ");

/** Mesmo nome (normalizado) ou nome muito parecido. */
export function acharNeuronio(c: Cerebro, nome: string): Neuronio | undefined {
  const n = norm(nome);
  if (!n) return undefined;
  const exato = c.neuronios.find((x) => norm(x.nome) === n);
  if (exato) return exato;
  const t = terms(nome);
  let best: { x: Neuronio; s: number } | undefined;
  for (const x of c.neuronios) {
    const s = jaccard(t, terms(x.nome));
    if (s >= SIMILAR_NOME && (!best || s > best.s)) best = { x, s };
  }
  return best?.x;
}

/** Notas (nome = primeiras palavras) comparam pelo texto todo, para não fundir fatos diferentes. */
function acharIgual(c: Cerebro, e: NeuronioExtraido): Neuronio | undefined {
  if (e.tipo !== "nota") {
    // doc só se funde com doc (e vice-versa): o doc DOCUMENTA o problema, não é o problema
    const mesmoGrupo = { ...c, neuronios: c.neuronios.filter((x) => (x.tipo === "doc") === (e.tipo === "doc")) };
    return acharNeuronio(mesmoGrupo, e.nome);
  }
  const t = terms(e.resumo);
  return c.neuronios.find((x) => jaccard(t, terms(x.resumo)) >= 0.8);
}

const textoDe = (n: Neuronio) => `${n.nome} ${n.nome} ${n.resumo}`; // nome pesa 2x

export function vizinhos(c: Cerebro, id: string): { n: Neuronio; rel: string; peso: number; saida: boolean }[] {
  const porId = new Map(c.neuronios.map((n) => [n.id, n]));
  const out: { n: Neuronio; rel: string; peso: number; saida: boolean }[] = [];
  for (const l of c.ligacoes) {
    if (l.de === id && porId.has(l.para)) out.push({ n: porId.get(l.para)!, rel: l.rel, peso: l.peso, saida: true });
    else if (l.para === id && porId.has(l.de)) out.push({ n: porId.get(l.de)!, rel: l.rel, peso: l.peso, saida: false });
  }
  return out;
}

/** Ranking lexical tipo BM25 simplificado (termos raros pesam mais). */
export function rankear(c: Cerebro, query: string): { n: Neuronio; score: number }[] {
  const q = terms(query);
  if (!q.size || !c.neuronios.length) return [];
  const sets = c.neuronios.map((n) => terms(textoDe(n)));
  const df = new Map<string, number>();
  for (const s of sets) for (const t of s) if (q.has(t)) df.set(t, (df.get(t) ?? 0) + 1);
  const total = c.neuronios.length;
  return c.neuronios
    .map((n, i) => {
      let score = 0;
      for (const t of q) if (sets[i].has(t)) score += Math.log(1 + total / df.get(t)!);
      return { n, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.n.atualizadoEm - a.n.atualizadoEm);
}

export interface Selecao {
  sementes: Neuronio[];
  /** Vizinhos trazidos pelas ligações, com a relação que os trouxe. */
  vizinhos: { n: Neuronio; rel: string; de: Neuronio }[];
}

const linhaTokens = (n: Neuronio) => estimateTokens(`- ${n.nome}: ${n.resumo}`) + 2;

/**
 * Passo 1: até SEMENTES neurônios relevantes. Passo 2: vizinhos mais fortes das
 * sementes (até VIZINHOS). Tudo dentro do teto de tokens. `excluirDocs` evita
 * repetir um doc que já entra inteiro no prompt.
 */
export function buscarCerebro(c: Cerebro, query: string, maxTokens = CEREBRO_MAX_TOKENS, excluirDocs: string[] = []): Selecao {
  const fora = (n: Neuronio) => !!n.docId && excluirDocs.includes(n.docId);
  const sementes: Neuronio[] = [];
  let usado = 0;
  for (const { n } of rankear(c, query)) {
    if (sementes.length >= SEMENTES) break;
    if (fora(n)) continue;
    const t = linhaTokens(n);
    if (usado + t > maxTokens) continue;
    sementes.push(n);
    usado += t;
  }
  const escolhidos = new Set(sementes.map((n) => n.id));
  const candidatos = sementes
    .flatMap((s) => vizinhos(c, s.id).map((v) => ({ ...v, de: s })))
    .filter((v) => !escolhidos.has(v.n.id) && !fora(v.n))
    .sort((a, b) => b.peso - a.peso || b.n.usos - a.n.usos || b.n.atualizadoEm - a.n.atualizadoEm);
  const viz: Selecao["vizinhos"] = [];
  for (const v of candidatos) {
    if (viz.length >= VIZINHOS) break;
    if (escolhidos.has(v.n.id)) continue;
    const t = linhaTokens(v.n) + 3;
    if (usado + t > maxTokens) continue;
    viz.push({ n: v.n, rel: v.rel, de: v.de });
    escolhidos.add(v.n.id);
    usado += t;
  }
  return { sementes, vizinhos: viz };
}

const rotulo: Partial<Record<TipoNeuronio, string>> = { aprendido: "já estudou", decisao: "decisão", problema: "problema" };

/** Bloco compacto para o prompt. Vazio se nada foi selecionado. */
export function blocoCerebro(sel: Selecao): string {
  if (!sel.sementes.length) return "";
  const linha = (n: Neuronio) => `- ${n.nome}${rotulo[n.tipo] ? ` (${rotulo[n.tipo]})` : ""}: ${n.resumo}`;
  const partes = sel.sementes.map(linha);
  for (const v of sel.vizinhos) partes.push(`${linha(v.n)} [${v.rel} ↔ ${v.de.nome}]`);
  const aprendeu = [...sel.sementes, ...sel.vizinhos.map((v) => v.n)].some((n) => n.tipo === "aprendido");
  const dica = aprendeu ? "\nO que ele já estudou: parta disso, sem reexplicar o básico." : "";
  return `Cérebro do usuário (pode estar desatualizado):\n${partes.join("\n")}${dica}`;
}

/** Nomes existentes mais ligados ao texto, para o Claude conectar em vez de duplicar. */
export function nomesRelevantes(c: Cerebro, texto: string, n = EXISTENTES_NO_PROMPT): string[] {
  return rankear(c, texto).slice(0, n).map((x) => x.n.nome);
}

// ---------------------------------------------------------------- extração

export interface NeuronioExtraido {
  nome: string;
  tipo: TipoNeuronio;
  resumo: string;
}
export interface LigacaoExtraida {
  de: string;
  para: string;
  rel: string;
}
export interface Extracao {
  neuronios: NeuronioExtraido[];
  ligacoes: LigacaoExtraida[];
}

/** Regra curta que vai junto no prompt da compactação e do /clear. */
export function regraExtracao(existentes: string[]): string {
  return [
    `neuronios: até ${EXTRAI_MAX} itens duráveis {"nome":"2-5 palavras","tipo":"ambiente|decisao|problema|conceito|aprendido","resumo":"até 20 palavras"}; aprendido = conceito que o usuário estudou; [] se nada.`,
    `ligacoes: até ${EXTRAI_MAX} {"de":"nome","para":"nome","rel":"1-2 palavras"} entre neurônios novos ou existentes.`,
    existentes.length ? `Existentes (reuse o nome exato): ${existentes.join("; ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Lê neuronios/ligacoes do JSON; aceita "notas" antigas como neurônios do tipo nota. */
export function parseExtracao(j: Record<string, unknown>): Extracao {
  const neuronios: NeuronioExtraido[] = [];
  if (Array.isArray(j.neuronios)) {
    for (const x of j.neuronios as Record<string, unknown>[]) {
      if (!x || typeof x.nome !== "string" || !x.nome.trim()) continue;
      const tipo = TIPOS.includes(x.tipo as TipoNeuronio) ? (x.tipo as TipoNeuronio) : "conceito";
      neuronios.push({ nome: limpa(x.nome, 60), tipo, resumo: limpa(typeof x.resumo === "string" ? x.resumo : "", 200) });
    }
  }
  if (Array.isArray(j.notas)) {
    for (const t of j.notas) if (typeof t === "string" && t.trim()) neuronios.push(neuronioDeTexto(t, "nota"));
  }
  const ligacoes: LigacaoExtraida[] = [];
  if (Array.isArray(j.ligacoes)) {
    for (const x of j.ligacoes as Record<string, unknown>[]) {
      if (!x || typeof x.de !== "string" || typeof x.para !== "string") continue;
      ligacoes.push({ de: limpa(x.de, 60), para: limpa(x.para, 60), rel: limpa(typeof x.rel === "string" && x.rel ? x.rel : REL_AUTO, 30) });
    }
  }
  return { neuronios: neuronios.slice(0, EXTRAI_MAX + 3), ligacoes: ligacoes.slice(0, EXTRAI_MAX + 2) };
}

/** Nome curto a partir de um texto (primeiras palavras), para notas antigas. */
export function neuronioDeTexto(texto: string, tipo: TipoNeuronio): NeuronioExtraido {
  const palavras = texto.replace(/\s+/g, " ").trim().split(" ");
  return { nome: limpa(palavras.slice(0, 5).join(" ").replace(/[.,;:]$/, ""), 60), tipo, resumo: limpa(texto, 200) };
}

export interface Aprendizado {
  cerebro: Cerebro;
  criados: Neuronio[];
  atualizados: Neuronio[];
  ligacoesNovas: number;
}

function ligar(lista: Ligacao[], de: string, para: string, rel: string, peso: number, at: number): boolean {
  if (de === para) return false;
  const existente = lista.find((l) => (l.de === de && l.para === para) || (l.de === para && l.para === de));
  if (existente) {
    if (peso > existente.peso) Object.assign(existente, { rel, peso });
    return false;
  }
  lista.push({ de, para, rel, peso, criadaEm: at });
  return true;
}

/** Descarta os menos úteis (menos usos, mais antigos) e as ligações órfãs. */
function podar(c: Cerebro): Cerebro {
  let neuronios = c.neuronios;
  if (neuronios.length > NEURONIOS_MAX) {
    neuronios = [...neuronios].sort((a, b) => b.usos - a.usos || b.atualizadoEm - a.atualizadoEm).slice(0, NEURONIOS_MAX);
  }
  const ids = new Set(neuronios.map((n) => n.id));
  let ligacoes = c.ligacoes.filter((l) => ids.has(l.de) && ids.has(l.para));
  if (ligacoes.length > LIGACOES_MAX) ligacoes = [...ligacoes].sort((a, b) => b.peso - a.peso || b.criadaEm - a.criadaEm).slice(0, LIGACOES_MAX);
  return { neuronios, ligacoes };
}

/**
 * Junta a extração ao cérebro: mesmo nome atualiza; nome novo cria; ligações
 * resolvem nomes; neurônio novo sem ligação ganha uma "relacionado" automática.
 */
export function aprender(
  atual: Cerebro,
  ex: Extracao,
  agentId: string,
  at: number,
  extra: Partial<Pick<Neuronio, "docId">> & { forcarTipo?: TipoNeuronio; documenta?: string[] } = {},
): Aprendizado {
  const neuronios = atual.neuronios.map((n) => ({ ...n }));
  const ligacoes = atual.ligacoes.map((l) => ({ ...l }));
  const c: Cerebro = { neuronios, ligacoes };
  const criados: Neuronio[] = [];
  const atualizados: Neuronio[] = [];
  const tocados = new Set<string>();

  for (const e of ex.neuronios) {
    const igual = acharIgual(c, extra.forcarTipo ? { ...e, tipo: extra.forcarTipo } : e);
    if (igual) {
      if (e.resumo) igual.resumo = e.resumo;
      // tipo genérico (nota/conceito) dá lugar ao mais específico
      if ((igual.tipo === "nota" || igual.tipo === "conceito") && e.tipo !== "nota" && e.tipo !== "doc") igual.tipo = e.tipo;
      igual.atualizadoEm = at;
      if (extra.docId) igual.docId = extra.docId;
      if (!tocados.has(igual.id)) atualizados.push(igual);
      tocados.add(igual.id);
    } else {
      const n: Neuronio = {
        id: novoId(at),
        nome: e.nome,
        tipo: extra.forcarTipo ?? e.tipo,
        resumo: e.resumo,
        agentId,
        docId: extra.docId,
        criadoEm: at,
        atualizadoEm: at,
        usos: 0,
      };
      neuronios.push(n);
      criados.push(n);
      tocados.add(n.id);
    }
  }

  let ligacoesNovas = 0;
  for (const l of ex.ligacoes) {
    const de = acharNeuronio(c, l.de);
    const para = acharNeuronio(c, l.para);
    if (de && para && ligar(ligacoes, de.id, para.id, l.rel, 1, at)) ligacoesNovas++;
  }

  // doc → neurônios do assunto que ele documenta (por id: nomes podem coincidir)
  if (extra.documenta?.length) {
    const naoDocs = { ...c, neuronios: neuronios.filter((x) => x.tipo !== "doc") };
    for (const d of [...criados, ...atualizados].filter((x) => x.tipo === "doc")) {
      for (const nome of extra.documenta) {
        const alvo = acharNeuronio(naoDocs, nome);
        if (alvo && ligar(ligacoes, d.id, alvo.id, "documenta", 1, at)) ligacoesNovas++;
      }
    }
  }

  // ninguém fica solto: liga ao mais parecido (0 tokens)
  for (const n of criados) {
    if (ligacoes.some((l) => l.de === n.id || l.para === n.id)) continue;
    const t = terms(textoDe(n));
    let best: { x: Neuronio; s: number } | undefined;
    for (const x of neuronios) {
      if (x.id === n.id) continue;
      const s = jaccard(t, terms(textoDe(x)));
      if (s >= SIMILAR_AUTO && (!best || s > best.s)) best = { x, s };
    }
    if (best && ligar(ligacoes, n.id, best.x.id, REL_AUTO, 0.5, at)) ligacoesNovas++;
  }

  return { cerebro: podar(c), criados, atualizados, ligacoesNovas };
}

/** Marca uso (para o painel e para a poda). */
export function marcarUso(c: Cerebro, ids: string[]): Cerebro {
  if (!ids.length) return c;
  const s = new Set(ids);
  return { ...c, neuronios: c.neuronios.map((n) => (s.has(n.id) ? { ...n, usos: n.usos + 1 } : n)) };
}

export function removerNeuronio(c: Cerebro, id: string): Cerebro {
  return { neuronios: c.neuronios.filter((n) => n.id !== id), ligacoes: c.ligacoes.filter((l) => l.de !== id && l.para !== id) };
}

/** Une `origem` em `destino`: ligações migram, resumo do destino fica. */
export function unirNeuronios(c: Cerebro, origem: string, destino: string): Cerebro {
  if (origem === destino) return c;
  const ligacoes: Ligacao[] = [];
  for (const l of c.ligacoes) {
    const de = l.de === origem ? destino : l.de;
    const para = l.para === origem ? destino : l.para;
    ligar(ligacoes, de, para, l.rel, l.peso, l.criadaEm);
  }
  const o = c.neuronios.find((n) => n.id === origem);
  const neuronios = c.neuronios
    .filter((n) => n.id !== origem)
    .map((n) => (n.id === destino && o ? { ...n, usos: n.usos + o.usos, docId: n.docId ?? o.docId } : n));
  return { neuronios, ligacoes };
}

/** Primeira carga: notas e docs atuais viram neurônios (sem gastar tokens). */
export function migrar(notas: Nota[], docs: Doc[]): Cerebro {
  let c = cerebroVazio();
  for (const d of [...docs].sort((a, b) => a.criadaEm - b.criadaEm)) {
    const resumo = d.conteudo.replace(/[#*`>-]/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 25).join(" ");
    c = aprender(c, { neuronios: [{ nome: limpa(d.titulo, 60), tipo: "doc", resumo }], ligacoes: [] }, d.agentId, d.criadaEm, { docId: d.id, forcarTipo: "doc" }).cerebro;
  }
  for (const n of [...notas].sort((a, b) => a.criadaEm - b.criadaEm)) {
    c = aprender(c, { neuronios: [neuronioDeTexto(n.texto, "nota")], ligacoes: [] }, n.agentId, n.criadaEm).cerebro;
  }
  return c;
}

export function estatisticas(c: Cerebro) {
  const porTipo: Record<string, number> = {};
  for (const n of c.neuronios) porTipo[n.tipo] = (porTipo[n.tipo] ?? 0) + 1;
  const ligados = new Set(c.ligacoes.flatMap((l) => [l.de, l.para]));
  return { neuronios: c.neuronios.length, ligacoes: c.ligacoes.length, soltos: c.neuronios.filter((n) => !ligados.has(n.id)).length, porTipo };
}
