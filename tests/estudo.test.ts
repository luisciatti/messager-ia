import { describe, expect, it } from "vitest";
import type { ClaudeClient } from "../src/adapters/claude";
import { createMemoryStorage } from "../src/adapters/storage";
import { aprender, cerebroVazio } from "../src/core/cerebro";
import { carregarCartoes, gerarCartoes, INTERVALOS, parseCartoes, pendentes, responder, resumoEstudo, semCartao, type Cartao } from "../src/core/estudo";
import { createMeteredClient } from "../src/core/metered";
import { UsageLog } from "../src/core/tokens";

const DIA = 86_400_000;
const c0: Cartao = { id: "1", neuronioId: "n", conceito: "ALB", pergunta: "p", resposta: "r", caixa: 1, proxima: 0, revisoes: 0, acertos: 0, criadoEm: 0 };

describe("Leitner", () => {
  it("acertar sobe de caixa e espaça; errar volta à caixa 1 ainda hoje", () => {
    let c = responder(c0, "acertei", 0);
    expect(c.caixa).toBe(2);
    expect(c.proxima).toBe(INTERVALOS[2] * DIA);
    c = responder({ ...c, caixa: 5 }, "acertei", 0);
    expect(c.caixa).toBe(5);
    const e = responder({ ...c0, caixa: 4 }, "errei", 0);
    expect(e.caixa).toBe(1);
    expect(e.proxima).toBeLessThan(DIA);
    const d = responder({ ...c0, caixa: 3 }, "dificil", 0);
    expect(d.caixa).toBe(3);
    expect(d.proxima).toBe(3.5 * DIA);
  });
  it("pendentes e resumo", () => {
    const lista = [{ ...c0, id: "a", proxima: 5 }, { ...c0, id: "b", proxima: 99 }, { ...c0, id: "c", proxima: 1, revisoes: 2, acertos: 1 }];
    expect(pendentes(lista, 10).map((c) => c.id)).toEqual(["c", "a"]);
    expect(resumoEstudo(lista, 10)).toMatchObject({ total: 3, hoje: 2, taxaAcerto: 0.5 });
  });
});

describe("gerar cartões", () => {
  it("só aprendido/conceito sem cartão, aprendido primeiro", () => {
    const cer = aprender(cerebroVazio(), { neuronios: [
      { nome: "ALB do Tasy", tipo: "ambiente", resumo: "x" },
      { nome: "Load balancer L7", tipo: "aprendido", resumo: "estudou ALB" },
      { nome: "Health check", tipo: "conceito", resumo: "y" },
    ], ligacoes: [] }, "aws", 1).cerebro;
    expect(semCartao(cer, []).map((n) => n.nome)).toEqual(["Load balancer L7", "Health check"]);
  });
  it("uma chamada leve gera e salva os cartões", async () => {
    const storage = createMemoryStorage();
    const cer = aprender(cerebroVazio(), { neuronios: [{ nome: "Load balancer L7", tipo: "aprendido", resumo: "ALB x NLB" }], ligacoes: [] }, "aws", 1).cerebro;
    let n = 0;
    const client: ClaudeClient = { mode: "mock", async ask(r) { n++; expect(r.modelTier).toBe("quick"); return { text: JSON.stringify({ cartoes: [{ conceito: "load balancer l7", pergunta: "Q1", resposta: "R1" }, { conceito: "Load balancer L7", pergunta: "Q2", resposta: "R2" }] }), truncated: false }; } };
    const log = new UsageLog();
    const novos = await gerarCartoes({ metered: createMeteredClient(client, log), storage }, cer.neuronios);
    expect(n).toBe(1);
    expect(novos.map((c) => c.neuronioId)).toEqual([cer.neuronios[0].id, cer.neuronios[0].id]);
    expect(await carregarCartoes(storage)).toHaveLength(2);
    expect(log.totalsBy("reason").estudo.calls).toBe(1);
  });
  it("parse tolera lixo", () => {
    expect(parseCartoes("nada")).toEqual([]);
    expect(parseCartoes('{"cartoes":[{"pergunta":"","resposta":"x"},{"pergunta":"p","resposta":"r"}]}')).toHaveLength(1);
  });
});
