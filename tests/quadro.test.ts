import { describe, expect, it } from "vitest";
import type { Cerebro, Neuronio, TipoNeuronio } from "../src/core/cerebro";
import {
  AVULSOS,
  CARD_H,
  CARD_W,
  buscarNoQuadro,
  estadoVazio,
  layoutFoco,
  layoutQuadro,
  moverParaGrupo,
  organizarGrupos,
  parecidos,
  renomearGrupo,
  visaoGeral,
  vizinhanca,
} from "../src/core/quadro";

let t = 1000;
const n = (id: string, nome: string, tipo: TipoNeuronio = "aprendido", extra: Partial<Neuronio> = {}): Neuronio => ({
  id, nome, tipo, resumo: "", criadoEm: ++t, atualizadoEm: t, usos: 0, ...extra,
});
const lig = (de: string, para: string, rel = "usa", peso = 1) => ({ de, para, rel, peso, criadaEm: 1 });

function base(): Cerebro {
  return {
    neuronios: [
      n("tie", "TIE Server", "ambiente"),
      n("native", "Native na AWS", "ambiente"),
      n("catraca", "Catraca Forponto"),
      n("rds", "RDS de PROD", "ambiente"),
      n("custo", "Custo do RDS"),
      n("solto", "Ideia solta", "nota"),
    ],
    ligacoes: [lig("native", "tie"), lig("catraca", "tie"), lig("native", "catraca", "integra"), lig("custo", "rds", "sobre")],
  };
}

describe("grupos do quadro", () => {
  it("agrupa por ligações e deixa o solto em Avulsos", () => {
    const e = organizarGrupos(base(), estadoVazio());
    expect(e.grupoDe.tie).toBe(e.grupoDe.native);
    expect(e.grupoDe.catraca).toBe(e.grupoDe.tie);
    expect(e.grupoDe.rds).toBe(e.grupoDe.custo);
    expect(e.grupoDe.rds).not.toBe(e.grupoDe.tie);
    expect(e.grupoDe.solto).toBe(AVULSOS);
    // nome = o mais central do grupo
    expect(e.grupos[e.grupoDe.tie].nome).toBe("TIE Server");
  });

  it("neurônio novo se junta ao grupo com que se liga e ninguém muda de lugar", () => {
    const c = base();
    const e1 = organizarGrupos(c, estadoVazio());
    const c2: Cerebro = { neuronios: [...c.neuronios, n("porta", "Porta 8080 do TIE")], ligacoes: [...c.ligacoes, lig("porta", "tie")] };
    const e2 = organizarGrupos(c2, e1);
    expect(e2.grupoDe.porta).toBe(e1.grupoDe.tie);
    for (const k of Object.keys(e1.grupoDe)) expect(e2.grupoDe[k]).toBe(e1.grupoDe[k]);
  });

  it("quem saiu do cérebro sai do quadro; grupo vazio some", () => {
    const c = base();
    const e1 = organizarGrupos(c, estadoVazio());
    const g = e1.grupoDe.rds;
    const c2: Cerebro = { neuronios: c.neuronios.filter((x) => x.id !== "rds" && x.id !== "custo"), ligacoes: c.ligacoes.filter((l) => l.de !== "custo") };
    const e2 = organizarGrupos(c2, e1);
    expect(e2.grupoDe.rds).toBeUndefined();
    expect(e2.grupos[g]).toBeUndefined();
  });

  it("arrastar para outra moldura troca o grupo; renomear fica fixo", () => {
    const e1 = organizarGrupos(base(), estadoVazio());
    const e2 = moverParaGrupo(e1, "custo", e1.grupoDe.tie);
    expect(e2.grupoDe.custo).toBe(e1.grupoDe.tie);
    const e3 = renomearGrupo(e2, e1.grupoDe.tie, "Native / TIE (4)");
    expect(e3.grupos[e1.grupoDe.tie]).toMatchObject({ nome: "Native / TIE", manual: true });
    expect(organizarGrupos(base(), e3).grupos[e1.grupoDe.tie].nome).toBe("Native / TIE");
  });
});

describe("layout", () => {
  it("cartões não se sobrepõem e ficam dentro da moldura", () => {
    const c = base();
    const e = organizarGrupos(c, estadoVazio());
    const l = layoutQuadro(c, e);
    for (const g of l.grupos) {
      const dentro = l.cartoes.filter((k) => k.grupo === g.id);
      expect(dentro.length).toBe(g.qtd);
      for (const k of dentro) {
        expect(k.x).toBeGreaterThanOrEqual(g.x);
        expect(k.x + CARD_W).toBeLessThanOrEqual(g.x + g.w);
        expect(k.y + CARD_H).toBeLessThanOrEqual(g.y + g.h);
      }
    }
    for (let i = 0; i < l.cartoes.length; i++)
      for (let j = i + 1; j < l.cartoes.length; j++) {
        const a = l.cartoes[i];
        const b = l.cartoes[j];
        const sobrepoe = a.x < b.x + CARD_W && b.x < a.x + CARD_W && a.y < b.y + CARD_H && b.y < a.y + CARD_H;
        expect(sobrepoe).toBe(false);
      }
    // molduras também não
    for (let i = 0; i < l.grupos.length; i++)
      for (let j = i + 1; j < l.grupos.length; j++) {
        const a = l.grupos[i];
        const b = l.grupos[j];
        expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
      }
  });

  it("posição arrastada é respeitada; filtro esconde e reempacota", () => {
    const c = base();
    const e = organizarGrupos(c, estadoVazio());
    const g = e.grupoDe.tie;
    const e2 = { ...e, desloc: { tie: { x: 500, y: 400 } }, grupos: { ...e.grupos, [g]: { ...e.grupos[g], x: 3000, y: 50 } } };
    const k = layoutQuadro(c, e2).cartoes.find((x) => x.n.id === "tie")!;
    expect([k.x, k.y]).toEqual([3500, 450]);
    const so = layoutQuadro(c, e2, { tipos: new Set(["ambiente"]) });
    expect(so.cartoes.map((x) => x.n.id).sort()).toEqual(["native", "rds", "tie"]);
    expect(so.grupos[0].x).toBe(0); // filtrado não usa posições salvas
  });

  it("setas: só as do Claude por padrão; automáticas quando pedidas", () => {
    const c = base();
    c.ligacoes.push(lig("solto", "rds", "relacionado", 0.5));
    const e = organizarGrupos(c, estadoVazio());
    expect(layoutQuadro(c, e).setas.some((s) => s.auto)).toBe(false);
    expect(layoutQuadro(c, e, {}, { automaticas: true }).setas.some((s) => s.auto)).toBe(true);
  });

  it("marca os novos desde a última visita", () => {
    const c = base();
    const e = organizarGrupos(c, estadoVazio());
    const corte = c.neuronios[3].criadoEm;
    const novos = layoutQuadro(c, e, {}, { novosDesde: corte }).cartoes.filter((k) => k.novo).map((k) => k.n.id);
    expect(novos.sort()).toEqual(["custo", "solto"]);
  });
});

describe("achar com o quadro grande", () => {
  it("visão geral: um bloco por grupo com contagem e destaques", () => {
    const c = base();
    const e = organizarGrupos(c, estadoVazio());
    const v = visaoGeral(c, e);
    const tie = v.grupos.find((g) => g.id === e.grupoDe.tie)!;
    expect(tie.qtd).toBe(3);
    expect(tie.destaques[0]).toBe("TIE Server");
    expect(v.grupos).toHaveLength(3);
  });

  it("busca acha neurônios e grupos sem gastar tokens", () => {
    const c = base();
    const e = renomearGrupo(organizarGrupos(c, estadoVazio()), "", "x");
    const r = buscarNoQuadro(c, e, "rds");
    expect(r.neuronios.map((x) => x.id)).toContain("rds");
    expect(r.grupos.some((g) => g.nome.includes("RDS"))).toBe(true);
    expect(buscarNoQuadro(c, e, "  ").neuronios).toHaveLength(0);
  });

  it("foco: vizinhos até 2 passos, no centro o escolhido", () => {
    const c = base();
    const d = vizinhanca(c, "catraca");
    expect(d.get("catraca")).toBe(0);
    expect(d.get("tie")).toBe(1);
    expect(d.has("rds")).toBe(false);
    const l = layoutFoco(c, "catraca");
    const centro = l.cartoes.find((k) => k.n.id === "catraca")!;
    expect(centro.x).toBe(-CARD_W / 2);
  });

  it("sugere juntar parecidos", () => {
    const c: Cerebro = { neuronios: [n("a", "Erro 502 no ALB"), n("b", "Erro 502 ALB do Native"), n("c", "Backup do Oracle")], ligacoes: [] };
    const p = parecidos(c);
    expect(p).toHaveLength(1);
    expect([p[0].a.id, p[0].b.id].sort()).toEqual(["a", "b"]);
  });
});

import { aplicarMudancas, layoutGeral } from "../src/core/quadro";

describe("mudanças feitas no desenho", () => {
  const prep = () => {
    const c = base();
    const e = organizarGrupos(c, estadoVazio());
    const l = layoutQuadro(c, e);
    const els = [
      ...l.grupos.map((g) => ({ id: `q-g-${g.id}`, x: g.x, y: g.y, name: `${g.nome} (${g.qtd})`, type: "frame" })),
      ...l.cartoes.map((k) => ({ id: `q-n-${k.n.id}`, x: k.x, y: k.y, frameId: `q-g-${k.grupo}` })),
      { id: "txt1", x: 0, y: 0, containerId: "q-n-tie" },
    ];
    return { c, e, l, els };
  };

  it("sem mexer, nada muda", () => {
    const { e, l, els } = prep();
    expect(aplicarMudancas(e, els, l).mudou).toBe(false);
  });

  it("arrastar cartão guarda a posição relativa à moldura", () => {
    const { e, l, els } = prep();
    const k = l.cartoes.find((x) => x.n.id === "native")!;
    const g = l.grupos.find((x) => x.id === k.grupo)!;
    const r = aplicarMudancas(e, els.map((el) => (el.id === "q-n-native" ? { ...el, x: g.x + 60, y: g.y + 300 } : el)), l);
    expect(r.estado.desloc.native).toEqual({ x: 60, y: 300 });
    expect(r.estrutural).toBe(true); // passou da borda: moldura cresce
  });

  it("arrastar a moldura leva os cartões junto sem fixá-los", () => {
    const { e, l, els } = prep();
    const g = l.grupos[0];
    const moved = els.map((el) => {
      if (el.id === `q-g-${g.id}`) return { ...el, x: el.x + 500 };
      if ("frameId" in el && el.frameId === `q-g-${g.id}`) return { ...el, x: el.x + 500 };
      return el;
    });
    const r = aplicarMudancas(e, moved, l);
    expect(r.estado.grupos[g.id].x).toBe(g.x + 500);
    expect(Object.keys(r.estado.desloc)).toHaveLength(0);
  });

  it("soltar em outra moldura muda de grupo; renomear moldura vale", () => {
    const { e, l, els } = prep();
    const gTie = e.grupoDe.tie;
    const r = aplicarMudancas(
      e,
      els.map((el) => (el.id === "q-n-custo" ? { ...el, frameId: `q-g-${gTie}` } : el.id === `q-g-${gTie}` ? { ...el, name: "Integrações (3)" } : el)),
      l,
    );
    expect(r.estado.grupoDe.custo).toBe(gTie);
    expect(r.estado.grupos[gTie].nome).toBe("Integrações");
    expect(Object.keys(r.estado.desloc)).toHaveLength(0);
    expect(r.estrutural).toBe(true);
  });

  it("moldura ajustada pelo Excalidraw ao desenhar não conta como arrastada", () => {
    const { e, l, els } = prep();
    const ajustados = els.map((el) => (el.id.startsWith("q-g-") ? { ...el, x: el.x + 26, y: el.y + 50 } : el));
    const base = new Map(ajustados.map((el) => [el.id, { x: el.x, y: el.y }]));
    expect(aplicarMudancas(e, ajustados, l, base).mudou).toBe(false);
    // e um cartão arrastado depois disso conta certo
    const k = l.cartoes.find((x) => x.n.id === "tie")!;
    const g = l.grupos.find((x) => x.id === k.grupo)!;
    const r = aplicarMudancas(e, ajustados.map((el) => (el.id === "q-n-tie" ? { ...el, x: el.x + 10, y: el.y + 5 } : el)), l, base);
    expect(r.estado.desloc.tie).toEqual({ x: k.x - g.x + 10, y: k.y - g.y + 5 });
    expect(Object.values(r.estado.grupos).some((x) => x.x !== undefined)).toBe(false);
  });

  it("desenhos livres são guardados; textos dos cartões não", () => {
    const { e, l, els } = prep();
    const r = aplicarMudancas(e, [...els, { id: "seta-minha", x: 1, y: 2, type: "arrow" }, { id: "apagado", x: 0, y: 0, isDeleted: true }], l);
    expect((r.estado.desenhos as { id: string }[]).map((d) => d.id)).toEqual(["seta-minha"]);
  });

  it("visão geral desenhada: recém-mexidos primeiro, sem sobrepor", () => {
    const { c, e } = prep();
    const g = layoutGeral(visaoGeral(c, e));
    expect(g.blocos[0].atualizadoEm).toBeGreaterThanOrEqual(g.blocos[1].atualizadoEm);
    expect(new Set(g.blocos.map((b) => `${b.x},${b.y}`)).size).toBe(g.blocos.length);
  });
});

import { setaEntre } from "../src/core/quadro";
describe("setas", () => {
  it("vai da borda de um cartão até a borda do outro", () => {
    const s = setaEntre({ x: 0, y: 0, w: 100, h: 50 }, { x: 300, y: 0, w: 100, h: 50 }, 0);
    expect(s).toEqual({ x: 100, y: 25, dx: 200, dy: 0 });
  });
});
