/**
 * Quadro do cérebro (estilo Excalidraw): cartões agrupados por assunto, com setas.
 * Aqui fica só a lógica (0 tokens, testável); o desenho é da UI.
 *
 * Por que assim:
 * - Grupos estáveis: um neurônio novo entra no grupo com que mais se liga e não
 *   "pula" de lugar depois. Quem já viu o quadro acha as coisas onde as deixou.
 * - Quando nada se liga a um grupo, os novos se agrupam entre si por propagação de
 *   rótulos (Raghavan et al. 2007): comunidades sem chamar a IA.
 * - O nome do grupo é o neurônio mais central dele (mais ligações dentro do grupo),
 *   que já é um título legível. Renomear à mão vale para sempre.
 * - Achar com o quadro grande: busca local (o mesmo ranking do cérebro), visão geral
 *   com um bloco por grupo, foco nos vizinhos de 2 passos e filtros por tipo, agente
 *   e período.
 */
import { jaccard, terms } from "./memory";
import { rankear, type Cerebro, type Neuronio, type TipoNeuronio } from "./cerebro";

export const CARD_W = 240;
export const CARD_H = 110;
export const GAP = 48;
export const PAD = 36;
/** Espaço no topo da moldura para o nome não cobrir os cartões. */
export const TOPO = 24;
export const COLS_MAX = 3;
export const LINHA_MAX = 2800;
export const ENTRE_GRUPOS = 120;
export const SETAS_MAX = 600;
export const AVULSOS = "avulsos";

export interface GrupoSalvo {
  nome: string;
  /** Nome dado pelo usuário: não é recalculado. */
  manual?: boolean;
  /** Posição fixada ao arrastar a moldura. */
  x?: number;
  y?: number;
  criadoEm: number;
}

export interface EstadoQuadro {
  versao: 1;
  grupoDe: Record<string, string>;
  grupos: Record<string, GrupoSalvo>;
  /** Posição do cartão dentro da moldura, quando o usuário arrastou. */
  desloc: Record<string, { x: number; y: number }>;
  /** Desenhos livres do usuário (elementos do Excalidraw). Não entram no contexto da IA. */
  desenhos: unknown[];
  vistoEm: number;
  modo?: "geral" | "detalhe";
  /** Pares marcados como "são diferentes" (não sugerir de novo). */
  ignorados?: string[];
}

export const estadoVazio = (): EstadoQuadro => ({ versao: 1, grupoDe: {}, grupos: {}, desloc: {}, desenhos: [], vistoEm: 0 });

/** Grau de cada neurônio dentro do conjunto (para achar o central). */
function grauInterno(c: Cerebro, ids: Set<string>): Map<string, number> {
  const g = new Map<string, number>();
  for (const l of c.ligacoes) {
    if (ids.has(l.de) && ids.has(l.para)) {
      g.set(l.de, (g.get(l.de) ?? 0) + l.peso);
      g.set(l.para, (g.get(l.para) ?? 0) + l.peso);
    }
  }
  return g;
}

export function nomeAuto(c: Cerebro, membros: Neuronio[]): string {
  if (!membros.length) return "Grupo";
  const g = grauInterno(c, new Set(membros.map((m) => m.id)));
  const central = [...membros].sort((a, b) => (g.get(b.id) ?? 0) - (g.get(a.id) ?? 0) || b.usos - a.usos || a.criadoEm - b.criadoEm)[0];
  return central.nome.length > 48 ? `${central.nome.slice(0, 47)}…` : central.nome;
}

/**
 * Mantém os grupos em dia com o cérebro: tira quem sumiu, encaixa os novos.
 * Quem já tinha grupo não muda (a não ser que o usuário arraste).
 */
export function organizarGrupos(c: Cerebro, e: EstadoQuadro, agora = Date.now()): EstadoQuadro {
  const existe = new Set(c.neuronios.map((n) => n.id));
  const grupoDe: Record<string, string> = {};
  for (const [n, g] of Object.entries(e.grupoDe)) if (existe.has(n) && e.grupos[g]) grupoDe[n] = g;
  const desloc: EstadoQuadro["desloc"] = {};
  for (const [n, d] of Object.entries(e.desloc)) if (grupoDe[n]) desloc[n] = d;

  // vizinhança com pesos
  const viz = new Map<string, Map<string, number>>();
  const somar = (a: string, b: string, p: number) => {
    if (!viz.has(a)) viz.set(a, new Map());
    viz.get(a)!.set(b, (viz.get(a)!.get(b) ?? 0) + p);
  };
  for (const l of c.ligacoes) {
    if (!existe.has(l.de) || !existe.has(l.para) || l.de === l.para) continue;
    somar(l.de, l.para, l.peso);
    somar(l.para, l.de, l.peso);
  }

  // propagação de rótulos: fixos = quem já tem grupo; os novos começam com o próprio id
  const novos = c.neuronios.filter((n) => !grupoDe[n.id]).sort((a, b) => a.criadoEm - b.criadoEm || a.id.localeCompare(b.id));
  const rotulo = new Map<string, string>();
  for (const [n, g] of Object.entries(grupoDe)) rotulo.set(n, g);
  for (const n of novos) rotulo.set(n.id, `novo:${n.id}`);
  for (let it = 0; it < 12; it++) {
    let mudou = false;
    for (const n of novos) {
      const soma = new Map<string, number>();
      for (const [v, p] of viz.get(n.id) ?? []) {
        const r = rotulo.get(v)!;
        // grupos que já existem pesam um pouco mais: o novo prefere "se juntar"
        soma.set(r, (soma.get(r) ?? 0) + p * (r.startsWith("novo:") ? 1 : 1.2));
      }
      if (!soma.size) continue;
      const atual = rotulo.get(n.id)!;
      let melhor = atual;
      let melhorP = soma.get(atual) ?? 0;
      for (const [r, p] of [...soma].sort((a, b) => a[0].localeCompare(b[0]))) {
        if (p > melhorP) {
          melhor = r;
          melhorP = p;
        }
      }
      if (melhor !== atual) {
        rotulo.set(n.id, melhor);
        mudou = true;
      }
    }
    if (!mudou) break;
  }

  const grupos: Record<string, GrupoSalvo> = {};
  for (const g of new Set(Object.values(grupoDe))) grupos[g] = e.grupos[g];
  const porRotulo = new Map<string, Neuronio[]>();
  for (const n of novos) {
    const r = rotulo.get(n.id)!;
    if (!r.startsWith("novo:")) {
      grupoDe[n.id] = r;
      continue;
    }
    if (!porRotulo.has(r)) porRotulo.set(r, []);
    porRotulo.get(r)!.push(n);
  }
  for (const [r, membros] of porRotulo) {
    if (membros.length === 1 && !viz.get(membros[0].id)?.size) {
      grupoDe[membros[0].id] = AVULSOS;
      grupos[AVULSOS] ??= e.grupos[AVULSOS] ?? { nome: "Avulsos", manual: true, criadoEm: agora };
      continue;
    }
    const id = `g-${r.slice(5)}`;
    for (const m of membros) grupoDe[m.id] = id;
    grupos[id] = { nome: "", criadoEm: Math.min(...membros.map((m) => m.criadoEm)) };
  }

  // nomes automáticos acompanham quem entrou
  const porGrupo = membrosPorGrupo(c, grupoDe);
  for (const [g, info] of Object.entries(grupos)) {
    if (!porGrupo.get(g)?.length) {
      delete grupos[g];
      continue;
    }
    if (!info.manual) grupos[g] = { ...info, nome: nomeAuto(c, porGrupo.get(g)!) };
  }
  return { ...e, grupoDe, grupos, desloc };
}

export function membrosPorGrupo(c: Cerebro, grupoDe: Record<string, string>): Map<string, Neuronio[]> {
  const m = new Map<string, Neuronio[]>();
  for (const n of [...c.neuronios].sort((a, b) => a.criadoEm - b.criadoEm || a.id.localeCompare(b.id))) {
    const g = grupoDe[n.id];
    if (!g) continue;
    if (!m.has(g)) m.set(g, []);
    m.get(g)!.push(n);
  }
  return m;
}

/** Usuário arrastou o cartão para outra moldura: ele muda de grupo (posição recomeça). */
export function moverParaGrupo(e: EstadoQuadro, neuronio: string, grupo: string): EstadoQuadro {
  if (!e.grupos[grupo] || e.grupoDe[neuronio] === grupo) return e;
  const desloc = { ...e.desloc };
  delete desloc[neuronio];
  return { ...e, grupoDe: { ...e.grupoDe, [neuronio]: grupo }, desloc };
}

export function renomearGrupo(e: EstadoQuadro, grupo: string, nome: string): EstadoQuadro {
  const g = e.grupos[grupo];
  const limpo = nome.replace(/\s*\(\d+\)\s*$/, "").trim();
  if (!g || !limpo || limpo === g.nome) return e;
  return { ...e, grupos: { ...e.grupos, [grupo]: { ...g, nome: limpo, manual: true } } };
}

// ---------- filtros e layout ----------

export interface Filtro {
  tipos?: Set<TipoNeuronio>;
  agente?: string;
  /** Só o que foi criado ou atualizado depois disso. */
  desde?: number;
}

export const filtroAtivo = (f: Filtro) => !!(f.agente || f.desde || (f.tipos && f.tipos.size < 7));

export function passaFiltro(n: Neuronio, f: Filtro): boolean {
  if (f.tipos && !f.tipos.has(n.tipo)) return false;
  if (f.agente && n.agentId !== f.agente) return false;
  if (f.desde && Math.max(n.criadoEm, n.atualizadoEm) < f.desde) return false;
  return true;
}

export interface CartaoLayout {
  n: Neuronio;
  x: number;
  y: number;
  grupo?: string;
  novo: boolean;
}
export interface GrupoLayout {
  id: string;
  nome: string;
  x: number;
  y: number;
  w: number;
  h: number;
  qtd: number;
}
export interface SetaLayout {
  de: string;
  para: string;
  rel: string;
  auto: boolean;
}
export interface Layout {
  grupos: GrupoLayout[];
  cartoes: CartaoLayout[];
  setas: SetaLayout[];
}

/** Posição padrão do i-ésimo cartão dentro da moldura (relativa à origem dela). */
export function slot(i: number, cols: number): { x: number; y: number } {
  return { x: PAD + (i % cols) * (CARD_W + GAP), y: PAD + TOPO + Math.floor(i / cols) * (CARD_H + GAP) };
}

function setasEntre(c: Cerebro, ids: Set<string>, automaticas: boolean): SetaLayout[] {
  const vistas = new Set<string>();
  const out: SetaLayout[] = [];
  // as do Claude primeiro (são as que explicam algo); automáticas só se pedidas
  for (const l of [...c.ligacoes].sort((a, b) => b.peso - a.peso)) {
    if (!ids.has(l.de) || !ids.has(l.para) || l.de === l.para) continue;
    const auto = l.peso < 1;
    if (auto && !automaticas) continue;
    const k = [l.de, l.para].sort().join("|");
    if (vistas.has(k)) continue;
    vistas.add(k);
    out.push({ de: l.de, para: l.para, rel: l.rel, auto });
    if (out.length >= SETAS_MAX) break;
  }
  return out;
}

/**
 * Molduras em linhas; cartões em grade de até 3 colunas. Com filtro, tudo é
 * reempacotado (posições salvas valem só no quadro completo).
 */
export function layoutQuadro(c: Cerebro, e: EstadoQuadro, f: Filtro = {}, opts: { novosDesde?: number; automaticas?: boolean } = {}): Layout {
  const filtrado = filtroAtivo(f);
  const porGrupo = membrosPorGrupo(c, e.grupoDe);
  const ordem = [...porGrupo.keys()].sort((a, b) => (e.grupos[a]?.criadoEm ?? 0) - (e.grupos[b]?.criadoEm ?? 0) || a.localeCompare(b));
  const grupos: GrupoLayout[] = [];
  const cartoes: CartaoLayout[] = [];
  let cx = 0;
  let cy = 0;
  let alturaLinha = 0;
  for (const g of ordem) {
    const membros = porGrupo.get(g)!.filter((n) => passaFiltro(n, f));
    if (!membros.length) continue;
    const cols = Math.min(COLS_MAX, membros.length);
    const rel = membros.map((n, i) => (!filtrado && e.desloc[n.id]) || slot(i, cols));
    const w = Math.max(...rel.map((p) => p.x + CARD_W)) + PAD;
    const h = Math.max(...rel.map((p) => p.y + CARD_H)) + PAD;
    const salvo = e.grupos[g];
    let x: number;
    let y: number;
    if (!filtrado && salvo?.x !== undefined && salvo.y !== undefined) {
      x = salvo.x;
      y = salvo.y;
    } else {
      if (cx > 0 && cx + w > LINHA_MAX) {
        cx = 0;
        cy += alturaLinha + ENTRE_GRUPOS;
        alturaLinha = 0;
      }
      x = cx;
      y = cy;
      cx += w + ENTRE_GRUPOS;
      alturaLinha = Math.max(alturaLinha, h);
    }
    grupos.push({ id: g, nome: salvo?.nome || "Grupo", x, y, w, h, qtd: membros.length });
    membros.forEach((n, i) =>
      cartoes.push({ n, x: x + rel[i].x, y: y + rel[i].y, grupo: g, novo: !!opts.novosDesde && n.criadoEm > opts.novosDesde }),
    );
  }
  const ids = new Set(cartoes.map((k) => k.n.id));
  return { grupos, cartoes, setas: setasEntre(c, ids, !!opts.automaticas) };
}

// ---------- achar com o quadro grande ----------

export interface ResumoGrupo {
  id: string;
  nome: string;
  qtd: number;
  novos: number;
  destaques: string[];
  atualizadoEm: number;
  porTipo: Partial<Record<TipoNeuronio, number>>;
}

/** Visão geral: um bloco por grupo (poucos elementos, mesmo com o cérebro cheio). */
export function visaoGeral(c: Cerebro, e: EstadoQuadro, f: Filtro = {}, novosDesde = 0): { grupos: ResumoGrupo[]; ligacoes: { de: string; para: string; qtd: number }[] } {
  const porGrupo = membrosPorGrupo(c, e.grupoDe);
  const grupos: ResumoGrupo[] = [];
  for (const [g, todos] of porGrupo) {
    const membros = todos.filter((n) => passaFiltro(n, f));
    if (!membros.length) continue;
    const grau = grauInterno(c, new Set(membros.map((m) => m.id)));
    const destaques = [...membros]
      .sort((a, b) => (grau.get(b.id) ?? 0) - (grau.get(a.id) ?? 0) || b.usos - a.usos)
      .slice(0, 3)
      .map((n) => n.nome);
    grupos.push({
      id: g,
      nome: e.grupos[g]?.nome || "Grupo",
      qtd: membros.length,
      novos: novosDesde ? membros.filter((n) => n.criadoEm > novosDesde).length : 0,
      destaques,
      atualizadoEm: Math.max(...membros.map((n) => n.atualizadoEm)),
      porTipo: membros.reduce<Partial<Record<TipoNeuronio, number>>>((acc, n) => ({ ...acc, [n.tipo]: (acc[n.tipo] ?? 0) + 1 }), {}),
    });
  }
  const visiveis = new Set(grupos.map((g) => g.id));
  const cont = new Map<string, number>();
  for (const l of c.ligacoes) {
    const a = e.grupoDe[l.de];
    const b = e.grupoDe[l.para];
    if (!a || !b || a === b || !visiveis.has(a) || !visiveis.has(b) || l.peso < 1) continue;
    const k = [a, b].sort().join("|");
    cont.set(k, (cont.get(k) ?? 0) + 1);
  }
  const ligacoes = [...cont].map(([k, qtd]) => {
    const [de, para] = k.split("|");
    return { de, para, qtd };
  });
  return { grupos, ligacoes };
}

export interface ResultadoBusca {
  neuronios: Neuronio[];
  grupos: { id: string; nome: string; qtd: number }[];
}

/** Busca local (0 tokens): neurônios pelo ranking do cérebro e grupos pelo nome. */
export function buscarNoQuadro(c: Cerebro, e: EstadoQuadro, q: string, max = 8): ResultadoBusca {
  if (!q.trim()) return { neuronios: [], grupos: [] };
  const neuronios = rankear(c, q).slice(0, max).map((x) => x.n);
  const t = terms(q);
  const porGrupo = membrosPorGrupo(c, e.grupoDe);
  const grupos = Object.entries(e.grupos)
    .map(([id, g]) => ({ id, nome: g.nome, qtd: porGrupo.get(id)?.length ?? 0, s: jaccard(t, terms(g.nome)) + (g.nome.toLowerCase().includes(q.trim().toLowerCase()) ? 1 : 0) }))
    .filter((g) => g.s > 0 && g.qtd > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 4)
    .map(({ id, nome, qtd }) => ({ id, nome, qtd }));
  return { neuronios, grupos };
}

/** Vizinhança até `profundidade` passos, mais ligados primeiro, com teto. */
export function vizinhanca(c: Cerebro, id: string, profundidade = 2, max = 30): Map<string, number> {
  const dist = new Map<string, number>([[id, 0]]);
  let fronteira = [id];
  for (let d = 1; d <= profundidade && dist.size < max; d++) {
    const prox: { id: string; p: number }[] = [];
    const set = new Set(fronteira);
    for (const l of c.ligacoes) {
      if (set.has(l.de) && !dist.has(l.para)) prox.push({ id: l.para, p: l.peso });
      else if (set.has(l.para) && !dist.has(l.de)) prox.push({ id: l.de, p: l.peso });
    }
    prox.sort((a, b) => b.p - a.p);
    fronteira = [];
    for (const x of prox) {
      if (dist.size >= max) break;
      if (dist.has(x.id)) continue;
      dist.set(x.id, d);
      fronteira.push(x.id);
    }
  }
  return dist;
}

/** Foco: o neurônio no centro e os vizinhos em anéis (1 e 2 passos). */
export function layoutFoco(c: Cerebro, id: string, opts: { novosDesde?: number } = {}): Layout {
  const dist = vizinhanca(c, id);
  const porId = new Map(c.neuronios.map((n) => [n.id, n]));
  const aneis: string[][] = [[], [], []];
  for (const [n, d] of dist) aneis[d].push(n);
  const cartoes: CartaoLayout[] = [];
  const raio = [0, 330, 620];
  for (let d = 0; d < 3; d++) {
    const r = aneis[d];
    r.forEach((n, i) => {
      const ang = (2 * Math.PI * i) / Math.max(1, r.length) - Math.PI / 2 + d * 0.3;
      const neur = porId.get(n);
      if (!neur) return;
      cartoes.push({
        n: neur,
        x: Math.round(raio[d] * Math.cos(ang) - CARD_W / 2),
        y: Math.round(raio[d] * Math.sin(ang) - CARD_H / 2),
        novo: !!opts.novosDesde && neur.criadoEm > opts.novosDesde,
      });
    });
  }
  return { grupos: [], cartoes, setas: setasEntre(c, new Set(dist.keys()), true) };
}

/** Pares que parecem o mesmo assunto, para sugerir "juntar" (0 tokens). */
export function parecidos(c: Cerebro, max = 8): { a: Neuronio; b: Neuronio; score: number }[] {
  const ns = c.neuronios;
  const nomes = ns.map((n) => terms(n.nome));
  const textos = ns.map((n) => terms(`${n.nome} ${n.resumo}`));
  const out: { a: Neuronio; b: Neuronio; score: number }[] = [];
  for (let i = 0; i < ns.length; i++) {
    for (let j = i + 1; j < ns.length; j++) {
      if ((ns[i].tipo === "doc") !== (ns[j].tipo === "doc")) continue;
      const sn = jaccard(nomes[i], nomes[j]);
      const st = jaccard(textos[i], textos[j]);
      const score = Math.max(sn, st * 0.9);
      if (sn >= 0.34 || st >= 0.45) out.push({ a: ns[i], b: ns[j], score });
    }
  }
  return out.sort((x, y) => y.score - x.score).slice(0, max);
}

// ---------- visão geral desenhada ----------

export const GERAL_W = 380;
export const GERAL_H = 200;
export const GERAL_COLS = 5;
export const GERAL_GAP = 90;

export interface BlocoGeral extends ResumoGrupo {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Grupos mais mexidos recentemente primeiro: o que você está usando fica à mão. */
export function layoutGeral(v: ReturnType<typeof visaoGeral>): { blocos: BlocoGeral[]; ligacoes: { de: string; para: string; qtd: number }[] } {
  const blocos = [...v.grupos]
    .sort((a, b) => b.atualizadoEm - a.atualizadoEm || a.id.localeCompare(b.id))
    .map((g, i) => ({ ...g, x: (i % GERAL_COLS) * (GERAL_W + GERAL_GAP), y: Math.floor(i / GERAL_COLS) * (GERAL_H + GERAL_GAP), w: GERAL_W, h: GERAL_H }));
  return { blocos, ligacoes: v.ligacoes };
}

// ---------- o que o usuário mexeu no desenho ----------

/** O mínimo de um elemento do Excalidraw que interessa aqui. */
export interface ElementoDesenho {
  id: string;
  x: number;
  y: number;
  isDeleted?: boolean;
  frameId?: string | null;
  containerId?: string | null;
  name?: string | null;
  type?: string;
}

export const ID_CARTAO = "q-n-";
export const ID_MOLDURA = "q-g-";
export const ID_BLOCO = "q-r-";
export const ID_SETA = "q-l-";
export const ehGerado = (el: ElementoDesenho) => el.id.startsWith("q-") || !!el.containerId?.startsWith("q-");

/**
 * Lê as mudanças do desenho (só no quadro completo, sem filtro): molduras e
 * cartões arrastados, cartão solto em outra moldura (muda de grupo), moldura
 * renomeada e desenhos livres. `estrutural` = precisa redesenhar.
 */
export function aplicarMudancas(
  e: EstadoQuadro,
  elementos: readonly ElementoDesenho[],
  layout: Layout,
  /** Posições logo depois de desenhar (o Excalidraw ajusta as molduras). Sem isso, usa o layout. */
  base: ReadonlyMap<string, { x: number; y: number }> = new Map(),
): { estado: EstadoQuadro; estrutural: boolean; mudou: boolean } {
  let estado = e;
  let estrutural = false;
  const vivos = elementos.filter((el) => !el.isDeleted);
  const porId = new Map(vivos.map((el) => [el.id, el]));
  const grupoL = new Map(layout.grupos.map((g) => [g.id, g]));
  const cartaoL = new Map(layout.cartoes.map((k) => [k.n.id, k]));
  const grupos = { ...estado.grupos };
  let gruposMudaram = false;
  /** Quanto a moldura andou desde o desenho. */
  const deltaMoldura = (g: string) => {
    const el = porId.get(ID_MOLDURA + g);
    const lg = grupoL.get(g);
    if (!el || !lg) return { x: 0, y: 0 };
    const b = base.get(ID_MOLDURA + g) ?? lg;
    return { x: el.x - b.x, y: el.y - b.y };
  };

  for (const el of vivos) {
    if (!el.id.startsWith(ID_MOLDURA)) continue;
    const g = el.id.slice(ID_MOLDURA.length);
    const lg = grupoL.get(g);
    if (!lg || !grupos[g]) continue;
    const d = deltaMoldura(g);
    if (Math.abs(d.x) > 1 || Math.abs(d.y) > 1) {
      grupos[g] = { ...grupos[g], x: Math.round(lg.x + d.x), y: Math.round(lg.y + d.y) };
      gruposMudaram = true;
    }
  }
  if (gruposMudaram) estado = { ...estado, grupos };
  for (const el of vivos) {
    if (!el.id.startsWith(ID_MOLDURA) || !el.name) continue;
    const g = el.id.slice(ID_MOLDURA.length);
    const novo = renomearGrupo(estado, g, el.name);
    if (novo !== estado) {
      estado = novo;
      estrutural = true;
    }
  }

  let trocouGrupo = false;
  // cartão solto em outra moldura: muda de grupo. Nesse caso nada mais é fixado
  // agora (o Excalidraw mexe nos vizinhos ao encaixar; o quadro é redesenhado).
  for (const el of vivos) {
    if (!el.id.startsWith(ID_CARTAO)) continue;
    const nid = el.id.slice(ID_CARTAO.length);
    const k = cartaoL.get(nid);
    const destino = el.frameId?.startsWith(ID_MOLDURA) ? el.frameId.slice(ID_MOLDURA.length) : null;
    if (k?.grupo && destino && destino !== k.grupo && estado.grupos[destino]) {
      estado = moverParaGrupo(estado, nid, destino);
      estrutural = true;
      trocouGrupo = true;
    }
  }

  const desloc = { ...estado.desloc };
  let deslocMudou = false;
  for (const el of trocouGrupo ? [] : vivos) {
    if (!el.id.startsWith(ID_CARTAO)) continue;
    const nid = el.id.slice(ID_CARTAO.length);
    const k = cartaoL.get(nid);
    if (!k?.grupo) continue;
    const lg = grupoL.get(k.grupo)!;
    const b = base.get(el.id) ?? k;
    const dm = deltaMoldura(k.grupo);
    // o quanto o cartão andou por conta própria (fora o movimento da moldura)
    const mv = { x: el.x - b.x - dm.x, y: el.y - b.y - dm.y };
    const antes = { x: k.x - lg.x, y: k.y - lg.y };
    const rel = { x: Math.round(antes.x + mv.x), y: Math.round(antes.y + mv.y) };
    if (Math.abs(mv.x) > 1 || Math.abs(mv.y) > 1) {
      desloc[nid] = rel;
      deslocMudou = true;
      // saiu pela borda da moldura: redesenha para ela crescer
      if (rel.x < 0 || rel.y < 0 || rel.x + CARD_W > lg.w + 4 || rel.y + CARD_H > lg.h + 4) estrutural = true;
    }
  }
  if (deslocMudou) estado = { ...estado, desloc };

  const desenhos = vivos.filter((el) => !ehGerado(el));
  const desenhosMudaram = JSON.stringify(desenhos) !== JSON.stringify(estado.desenhos);
  if (desenhosMudaram) estado = { ...estado, desenhos };

  return { estado, estrutural, mudou: estado !== e };
}

/** Seta de borda a borda entre dois retângulos (centro a centro, cortada nas bordas). */
export function setaEntre(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
  folga = 8,
): { x: number; y: number; dx: number; dy: number } {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const vx = cb.x - ca.x;
  const vy = cb.y - ca.y;
  const corte = (r: { w: number; h: number }) => {
    if (!vx && !vy) return 0;
    const tx = vx ? r.w / 2 / Math.abs(vx) : Infinity;
    const ty = vy ? r.h / 2 / Math.abs(vy) : Infinity;
    return Math.min(tx, ty);
  };
  const len = Math.hypot(vx, vy) || 1;
  const ta = corte(a) + folga / len;
  const tb = 1 - corte(b) - folga / len;
  const x = ca.x + vx * ta;
  const y = ca.y + vy * ta;
  return { x: Math.round(x), y: Math.round(y), dx: Math.round(vx * (tb - ta)), dy: Math.round(vy * (tb - ta)) };
}
