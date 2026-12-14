/**
 * Dados do grafo do cérebro para desenhar (0 tokens: tudo local).
 * O desenho em si (Cytoscape) fica na UI; aqui só a transformação, testável.
 */
import { rankear, type Cerebro, type TipoNeuronio } from "./cerebro";

export interface NoGrafo {
  id: string;
  label: string;
  tipo: TipoNeuronio;
  /** Tamanho visual: cresce com usos e ligações (log, para não explodir). */
  tamanho: number;
  grau: number;
  destaque: boolean;
}
export interface ArestaGrafo {
  id: string;
  source: string;
  target: string;
  rel: string;
  auto: boolean;
}

export function elementosGrafo(c: Cerebro, tipos: Set<TipoNeuronio>, busca = ""): { nos: NoGrafo[]; arestas: ArestaGrafo[] } {
  const visiveis = c.neuronios.filter((n) => tipos.has(n.tipo));
  const ids = new Set(visiveis.map((n) => n.id));
  const arestas: ArestaGrafo[] = c.ligacoes
    .filter((l) => ids.has(l.de) && ids.has(l.para))
    .map((l, i) => ({ id: `e${i}-${l.de}-${l.para}`, source: l.de, target: l.para, rel: l.rel, auto: l.peso < 1 }));
  const grau = new Map<string, number>();
  for (const a of arestas) {
    grau.set(a.source, (grau.get(a.source) ?? 0) + 1);
    grau.set(a.target, (grau.get(a.target) ?? 0) + 1);
  }
  const achados = busca.trim() ? new Set(rankear({ neuronios: visiveis, ligacoes: [] }, busca).map((x) => x.n.id)) : null;
  const nos: NoGrafo[] = visiveis.map((n) => {
    const g = grau.get(n.id) ?? 0;
    return {
      id: n.id,
      label: n.nome,
      tipo: n.tipo,
      grau: g,
      tamanho: Math.round(18 + 7 * Math.log2(1 + n.usos + g)),
      destaque: achados ? achados.has(n.id) : false,
    };
  });
  return { nos, arestas };
}
