import { describe, expect, it } from "vitest";
import { aprender, cerebroVazio, TIPOS, type TipoNeuronio } from "../src/core/cerebro";
import { elementosGrafo } from "../src/core/grafo";

const c = aprender(cerebroVazio(), {
  neuronios: [
    { nome: "ALB do Tasy", tipo: "ambiente", resumo: "ALB na frente" },
    { nome: "Erro 502 no ALB", tipo: "problema", resumo: "TG sem instância" },
    { nome: "Load balancer L7", tipo: "aprendido", resumo: "estudou ALB" },
  ],
  ligacoes: [{ de: "Erro 502 no ALB", para: "ALB do Tasy", rel: "ocorre em" }],
}, "aws", 1).cerebro;

describe("elementosGrafo", () => {
  it("nós e arestas; automáticas marcadas; tamanho cresce com ligações", () => {
    const g = elementosGrafo(c, new Set(TIPOS));
    expect(g.nos).toHaveLength(3);
    expect(g.arestas.length).toBeGreaterThanOrEqual(1);
    const alb = g.nos.find((n) => n.label === "ALB do Tasy")!;
    const isolado = elementosGrafo({ ...c, ligacoes: [] }, new Set(TIPOS)).nos.find((n) => n.label === "ALB do Tasy")!;
    expect(alb.tamanho).toBeGreaterThan(isolado.tamanho);
    expect(g.arestas.find((a) => a.rel === "ocorre em")!.auto).toBe(false);
  });

  it("filtro por tipo tira o nó e as arestas dele", () => {
    const sem = new Set<TipoNeuronio>(TIPOS.filter((t) => t !== "problema"));
    const g = elementosGrafo(c, sem);
    expect(g.nos.map((n) => n.tipo)).not.toContain("problema");
    expect(g.arestas.every((a) => g.nos.some((n) => n.id === a.source) && g.nos.some((n) => n.id === a.target))).toBe(true);
  });

  it("busca destaca os achados", () => {
    const g = elementosGrafo(c, new Set(TIPOS), "502");
    expect(g.nos.filter((n) => n.destaque).map((n) => n.label)).toEqual(["Erro 502 no ALB"]);
  });
});
