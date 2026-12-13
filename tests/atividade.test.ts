import { describe, expect, it } from "vitest";
import type { AskRequest, ClaudeClient } from "../src/adapters/claude";
import { createMemoryStorage } from "../src/adapters/storage";
import { Atividades, totaisRodada } from "../src/core/atividade";
import { aprender, cerebroVazio } from "../src/core/cerebro";
import { directKey, sendDirect } from "../src/core/chat";
import { COMPACT_AT } from "../src/core/conversation";
import { groupKey, sendGroup } from "../src/core/group";
import { agentesHoje, calcIndicadores } from "../src/core/indicadores";
import { MemoryStore } from "../src/core/memory";
import { createMeteredClient } from "../src/core/metered";
import { agents, groups } from "../src/core/registry";
import { UsageLog, type UsageEntry } from "../src/core/tokens";

function setup(reply: (r: AskRequest) => string = () => "ok", falhar = false) {
  const client: ClaudeClient = { mode: "mock", async ask(req) { if (falhar) throw new Error("x"); return { text: reply(req), truncated: false }; } };
  const log = new UsageLog();
  const storage = createMemoryStorage();
  const memory = new MemoryStore(storage);
  const atividades = new Atividades();
  const nome = (id: string) => agents.get(id)?.nome ?? id;
  return { atividades, log, memory, deps: { metered: createMeteredClient(client, log, { atividades, nome }), storage, agents, groups, memory, atividades } };
}

describe("Atividades", () => {
  it("rodada com passos, totais e finalização", () => {
    let t = 1000;
    const a = new Atividades(() => t);
    const r = a.iniciar("c1", "pergunta");
    const p = a.passo({ etapa: "resposta", rotulo: "AWS respondendo", inTokens: 100 });
    a.marco("cerebro", "2 neurônio(s)");
    t = 3000;
    a.concluir(p, { outTokens: 50 });
    a.finalizar(r);
    const rod = a.ultimaDe("c1")!;
    expect(rod.passos.map((x) => x.status)).toEqual(["ok", "ok"]);
    expect(totaisRodada(rod)).toEqual({ tokens: 150, chamadas: 1, ms: 2000 });
  });

  it("passo esquecido 'rodando' fecha como erro se a rodada falhar", () => {
    const a = new Atividades();
    const r = a.iniciar("c", "x");
    a.passo({ etapa: "resposta", rotulo: "r" });
    a.finalizar(r, "erro");
    expect(a.ultimaDe("c")!.passos[0].status).toBe("erro");
  });

  it("sem rodada ativa, cria uma avulsa; mantém no máximo 60", () => {
    const a = new Atividades();
    a.marco("guardar");
    expect(a.lista()[0].conversa).toBe("avulsa");
    for (let i = 0; i < 70; i++) a.finalizar(a.iniciar("c", `${i}`));
    expect(a.lista()).toHaveLength(60);
  });

  it("avisa os inscritos", () => {
    const a = new Atividades();
    let n = 0;
    const off = a.subscribe(() => n++);
    a.iniciar("c", "x");
    off();
    a.iniciar("c", "y");
    expect(n).toBe(1);
  });
});

describe("trajetória real das chamadas (0 tokens a mais)", () => {
  it("1:1: busca no cérebro → resposta com nome do agente e tokens", async () => {
    const { deps, atividades, memory } = setup();
    await memory.saveCerebro(aprender(cerebroVazio(), { neuronios: [{ nome: "ALB do Tasy", tipo: "ambiente", resumo: "ALB na frente do Tasy" }], ligacoes: [] }, "aws", 1).cerebro);
    const id = atividades.iniciar(directKey("aws"), "o ALB do Tasy caiu");
    await sendDirect(deps, "aws", "o ALB do Tasy caiu");
    atividades.finalizar(id);
    const r = atividades.ultimaDe(directKey("aws"))!;
    expect(r.passos.map((p) => p.etapa)).toEqual(["cerebro", "resposta"]);
    expect(r.passos[0].detalhe).toBe("1 neurônio(s)");
    expect(r.passos[1].rotulo).toBe("AWS respondendo");
    expect(r.passos[1].outTokens).toBeGreaterThan(0);
  });

  it("compactação aparece como passo e 'guardar no cérebro'", async () => {
    const { deps, atividades } = setup((r) =>
      r.system.includes("Resuma a conversa") ? '{"resumo":"R","neuronios":[{"nome":"Backup RDS","tipo":"decisao","resumo":"snapshot diário"}],"ligacoes":[]}' : "ok");
    for (let i = 0; i < COMPACT_AT / 2; i++) {
      const id = atividades.iniciar(directKey("oci"), `p${i}`);
      await sendDirect(deps, "oci", `pergunta ${i}`);
      atividades.finalizar(id);
    }
    const etapas = atividades.ultimaDe(directKey("oci"))!.passos.map((p) => p.etapa);
    expect(etapas).toEqual(["cerebro", "resposta", "resumo", "guardar"]);
  });

  it("grupo: moderador, falas em paralelo e síntese na mesma rodada", async () => {
    const { deps, atividades } = setup((r) =>
      r.system.includes("Escolha quais agentes") ? '{"falam":["aws","oci"],"nivel":"normal"}' : r.system.includes("Una as falas") ? "S" : "fala");
    const id = atividades.iniciar(groupKey("cloud"), "multi-cloud?");
    await sendGroup(deps, "cloud", "multi-cloud?");
    atividades.finalizar(id);
    const etapas = atividades.ultimaDe(groupKey("cloud"))!.passos.map((p) => p.etapa);
    expect(etapas[0]).toBe("moderacao");
    expect(etapas.filter((e) => e === "resposta")).toHaveLength(2);
    expect(etapas.at(-1)).toBe("sintese");
    expect(etapas.filter((e) => e === "cerebro")).toHaveLength(1);
  });

  it("falha marca o passo como erro", async () => {
    const { deps, atividades } = setup(undefined, true);
    const id = atividades.iniciar(directKey("aws"), "x");
    await expect(sendDirect(deps, "aws", "x")).rejects.toThrow();
    atividades.finalizar(id, "erro");
    expect(atividades.ultimaDe(directKey("aws"))!.passos.at(-1)!.status).toBe("erro");
  });
});

describe("indicadores (medidos, 0 tokens)", () => {
  const e = (p: Partial<UsageEntry>): UsageEntry => ({ id: 1, at: 100, agentId: "aws", reason: "resposta", tier: "default", inTokens: 100, outTokens: 50, ms: 2000, truncated: false, failed: false, ...p });
  it("tokens, chamadas, tempo médio, aprovação 7 dias e falhas", () => {
    const now = 10 * 86_400_000;
    const ini = now - 1000;
    const entries = [e({ at: ini - 1 }), e({ at: ini + 1 }), e({ at: ini + 2, ms: 4000 }), e({ at: ini + 3, reason: "moderacao", ms: 100 }), e({ at: ini + 4, failed: true, outTokens: 0 })];
    const votos = [
      { id: "a", agentId: "aws", tier: "default" as const, valor: 1 as const, at: now - 1, tokens: 1 },
      { id: "b", agentId: "aws", tier: "default" as const, valor: -1 as const, at: now - 2, tokens: 1 },
      { id: "c", agentId: "aws", tier: "default" as const, valor: -1 as const, at: now - 9 * 86_400_000, tokens: 1 },
    ];
    const i = calcIndicadores(entries, ini, 1000, votos, now);
    expect(i.chamadasHoje).toBe(4);
    expect(i.tokensHoje).toBe(150 * 3 + 100);
    expect(i.msResposta).toBe(3000);
    expect(i.aprovacao).toBe(0.5);
    expect(i.votos).toBe(2);
    expect(i.falhasHoje).toBe(1);
    expect(agentesHoje(entries, ini)[0]).toMatchObject({ agentId: "aws", chamadas: 4 });
  });
  it("sem dados: nada inventado", () => {
    const i = calcIndicadores([], 0, 1000, []);
    expect(i.msResposta).toBeNull();
    expect(i.aprovacao).toBeNull();
  });
});

import { tokensPorHora } from "../src/core/indicadores";
describe("tokensPorHora", () => {
  it("agrupa nas últimas horas, a atual por último", () => {
    const H = 3_600_000;
    const now = 100 * H + 10;
    const mk = (at: number, t: number) => ({ id: 1, at, agentId: "a", reason: "resposta" as const, tier: "default" as const, inTokens: t, outTokens: 0, ms: 1, truncated: false, failed: false });
    expect(tokensPorHora([mk(now - 5, 10), mk(now - H, 7), mk(now - 20 * H, 99)], now, 3)).toEqual([0, 7, 10]);
  });
});
