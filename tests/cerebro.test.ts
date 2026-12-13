import { describe, expect, it } from "vitest";
import type { AskRequest, ClaudeClient } from "../src/adapters/claude";
import { createMemoryStorage } from "../src/adapters/storage";
import {
  acharNeuronio, aprender, blocoCerebro, buscarCerebro, CEREBRO_MAX_TOKENS, cerebroVazio, estatisticas, marcarUso,
  migrar, NEURONIOS_MAX, nomesRelevantes, parseExtracao, regraExtracao, removerNeuronio, unirNeuronios, vizinhos,
  type Cerebro, type Extracao,
} from "../src/core/cerebro";
import { directKey, sendDirect } from "../src/core/chat";
import { closeTopic } from "../src/core/closing";
import { MemoryStore } from "../src/core/memory";
import { createMeteredClient } from "../src/core/metered";
import { agents, groups } from "../src/core/registry";
import { groupKey, sendGroup } from "../src/core/group";
import { estimateTokens, UsageLog } from "../src/core/tokens";

const ex = (neuronios: Extracao["neuronios"], ligacoes: Extracao["ligacoes"] = []): Extracao => ({ neuronios, ligacoes });

function base(): Cerebro {
  let c = cerebroVazio();
  c = aprender(c, ex(
    [
      { nome: "ALB do Tasy", tipo: "ambiente", resumo: "Application Load Balancer na frente do Tasy, health check em /health" },
      { nome: "Erro 502 no ALB", tipo: "problema", resumo: "Target group sem instâncias saudáveis derruba as requisições" },
      { nome: "Auto Scaling Tasy", tipo: "ambiente", resumo: "Grupo de instâncias EC2 com mínimo de 2 em multi-AZ" },
    ],
    [
      { de: "Erro 502 no ALB", para: "ALB do Tasy", rel: "ocorre em" },
      { de: "ALB do Tasy", para: "Auto Scaling Tasy", rel: "envia para" },
    ],
  ), "aws", 1).cerebro;
  return c;
}

describe("aprender", () => {
  it("cria neurônios e resolve ligações por nome", () => {
    const c = base();
    expect(c.neuronios).toHaveLength(3);
    expect(c.ligacoes).toHaveLength(2);
    const alb = acharNeuronio(c, "ALB do Tasy")!;
    expect(vizinhos(c, alb.id).map((v) => v.n.nome).sort()).toEqual(["Auto Scaling Tasy", "Erro 502 no ALB"]);
  });

  it("mesmo nome atualiza em vez de duplicar", () => {
    const r = aprender(base(), ex([{ nome: "alb do tasy", tipo: "ambiente", resumo: "Agora com WAF na frente" }]), "aws", 2);
    expect(r.cerebro.neuronios).toHaveLength(3);
    expect(r.criados).toHaveLength(0);
    expect(acharNeuronio(r.cerebro, "ALB do Tasy")!.resumo).toBe("Agora com WAF na frente");
  });

  it("neurônio novo sem ligação ganha um 'relacionado' automático (0 tokens)", () => {
    const r = aprender(base(), ex([{ nome: "Health check do ALB", tipo: "decisao", resumo: "health check em /health a cada 10s no ALB do Tasy" }]), "aws", 3);
    const novo = r.criados[0];
    const v = vizinhos(r.cerebro, novo.id);
    expect(v).toHaveLength(1);
    expect(v[0].rel).toBe("relacionado");
  });

  it("ligação para nome desconhecido é ignorada; não liga a si mesmo nem duplica", () => {
    const r = aprender(base(), ex([], [
      { de: "ALB do Tasy", para: "Fantasma", rel: "x" },
      { de: "ALB do Tasy", para: "ALB do Tasy", rel: "x" },
      { de: "ALB do Tasy", para: "Erro 502 no ALB", rel: "repetida" },
    ]), "aws", 4);
    expect(r.ligacoesNovas).toBe(0);
    expect(r.cerebro.ligacoes).toHaveLength(2);
  });

  it("notas parecidas no começo mas diferentes não se fundem", () => {
    let c = cerebroVazio();
    c = aprender(c, ex([{ nome: "Backup do RDS por", tipo: "nota", resumo: "Backup do RDS por snapshot diário às 2h" }]), "aws", 1).cerebro;
    c = aprender(c, ex([{ nome: "Backup do RDS por", tipo: "nota", resumo: "Backup do RDS por réplica cross-region em us-east-1" }]), "aws", 2).cerebro;
    expect(c.neuronios).toHaveLength(2);
  });

  it("poda os menos usados acima do limite", () => {
    let c = cerebroVazio();
    const muitos = Array.from({ length: NEURONIOS_MAX + 10 }, (_, i) => ({ nome: `assunto ${i} zz${i}`, tipo: "conceito" as const, resumo: `r${i}` }));
    for (let i = 0; i < muitos.length; i += 7) c = aprender(c, ex(muitos.slice(i, i + 7)), "aws", i).cerebro;
    expect(c.neuronios.length).toBe(NEURONIOS_MAX);
  });
});

describe("buscarCerebro (0 tokens)", () => {
  it("acha sementes e traz vizinhos pelas ligações", () => {
    const sel = buscarCerebro(base(), "estou com erro 502");
    expect(sel.sementes[0].nome).toBe("Erro 502 no ALB");
    expect(sel.vizinhos.map((v) => v.n.nome)).toContain("ALB do Tasy");
    const bloco = blocoCerebro(sel);
    expect(bloco).toContain("ocorre em ↔ Erro 502 no ALB");
  });

  it("pergunta sem relação não injeta nada", () => {
    expect(blocoCerebro(buscarCerebro(base(), "receita de bolo de cenoura"))).toBe("");
  });

  it("respeita o teto de tokens mesmo com cérebro grande", () => {
    let c = base();
    for (let i = 0; i < 30; i++) {
      c = aprender(c, ex([{ nome: `ALB regra ${i}`, tipo: "decisao", resumo: `regra ${i} do ALB do Tasy ${"detalhe ".repeat(15)}` }], [{ de: `ALB regra ${i}`, para: "ALB do Tasy", rel: "regra de" }]), "aws", 10 + i).cerebro;
    }
    const bloco = blocoCerebro(buscarCerebro(c, "ALB do Tasy regras"));
    expect(estimateTokens(bloco)).toBeLessThanOrEqual(CEREBRO_MAX_TOKENS + 30);
  });

  it("conceito já estudado vira dica para não reexplicar", () => {
    const c = aprender(base(), ex([{ nome: "Load balancer camada 7", tipo: "aprendido", resumo: "estudou ALB x NLB, roteamento por path" }]), "aws", 5).cerebro;
    expect(blocoCerebro(buscarCerebro(c, "load balancer camada 7 path"))).toContain("já estudou");
  });

  it("não repete doc que já entra inteiro", () => {
    const c = aprender(cerebroVazio(), ex([{ nome: "Runbook 502", tipo: "doc", resumo: "passos do 502" }]), "aws", 1, { docId: "d1" }).cerebro;
    expect(buscarCerebro(c, "runbook 502", undefined, ["d1"]).sementes).toHaveLength(0);
  });
});

describe("extração", () => {
  it("regra curta, com os nomes existentes para reaproveitar", () => {
    const r = regraExtracao(nomesRelevantes(base(), "erro 502 no alb"));
    expect(r).toContain("Erro 502 no ALB");
    expect(estimateTokens(r)).toBeLessThan(140);
  });

  it("parse tolera lixo e tipo inválido", () => {
    const e = parseExtracao({ neuronios: [{ nome: "X", tipo: "outro", resumo: 3 }, { nome: "" }, null], ligacoes: [{ de: "X" }, { de: "X", para: "Y" }] });
    expect(e.neuronios).toEqual([{ nome: "X", tipo: "conceito", resumo: "" }]);
    expect(e.ligacoes).toEqual([{ de: "X", para: "Y", rel: "relacionado" }]);
  });
});

describe("edição e migração", () => {
  it("remover leva junto as ligações; unir migra as ligações", () => {
    const c = base();
    const alb = acharNeuronio(c, "ALB do Tasy")!;
    const erro = acharNeuronio(c, "Erro 502 no ALB")!;
    expect(removerNeuronio(c, alb.id).ligacoes).toHaveLength(0);
    const u = unirNeuronios(c, erro.id, alb.id);
    expect(u.neuronios).toHaveLength(2);
    expect(u.ligacoes.every((l) => l.de !== erro.id && l.para !== erro.id)).toBe(true);
    expect(marcarUso(c, [alb.id]).neuronios.find((n) => n.id === alb.id)!.usos).toBe(1);
  });

  it("notas e docs antigos viram neurônios na primeira carga", async () => {
    const storage = createMemoryStorage();
    const memory = new MemoryStore(storage);
    await memory.addNotas([{ texto: "Tasy PROD usa ALB com health check em /health", agentId: "aws", criadaEm: 1 }]);
    await memory.addDoc({ titulo: "Erro 502 no ALB do Tasy", conteudo: "Health check apontava para /", tags: [], agentId: "aws", criadaEm: 2 });
    const c = await memory.loadCerebro();
    expect(estatisticas(c).porTipo).toEqual({ doc: 1, nota: 1 });
    expect(c.ligacoes.length).toBe(1); // ligadas por semelhança
    expect(migrar([], []).neuronios).toHaveLength(0);
  });
});

function setup(reply: (r: AskRequest) => string) {
  const requests: AskRequest[] = [];
  const client: ClaudeClient = { mode: "mock", async ask(req) { requests.push(req); return { text: reply(req), truncated: false }; } };
  const storage = createMemoryStorage();
  const memory = new MemoryStore(storage);
  return { requests, memory, deps: { metered: createMeteredClient(client, new UsageLog()), storage, agents, groups, memory } };
}

describe("fluxo", () => {
  it("/clear cria neurônios + ligações; a próxima pergunta parecida usa o cérebro", async () => {
    const { deps, requests, memory } = setup((r) =>
      r.system.includes("arquiva um assunto")
        ? JSON.stringify({ neuronios: [{ nome: "ALB do Tasy", tipo: "ambiente", resumo: "ALB na frente do Tasy" }, { nome: "Erro 502 no ALB", tipo: "problema", resumo: "TG sem instância saudável" }], ligacoes: [{ de: "Erro 502 no ALB", para: "ALB do Tasy", rel: "ocorre em" }], doc: null })
        : "ok");
    await sendDirect(deps, "aws", "502 no ALB do Tasy");
    await sendDirect(deps, "aws", "ajustei e resolveu");
    const r = await closeTopic(deps, directKey("aws"), "aws", "clear");
    expect(r.criados.map((n) => n.nome)).toEqual(["ALB do Tasy", "Erro 502 no ALB"]);
    expect((await memory.loadCerebro()).ligacoes).toHaveLength(1);

    requests.length = 0;
    const s = await sendDirect(deps, "aws", "voltou o erro 502");
    expect(requests[0].system).toContain("Erro 502 no ALB");
    expect(requests[0].system).toContain("ALB do Tasy"); // veio pela ligação
    expect(s.neuroniosUsados.map((n) => n.viaLigacao)).toEqual([false, true]);
    expect(s.conversa.mensagens.at(-1)!.cerebro?.usados).toEqual(["Erro 502 no ALB", "ALB do Tasy"]);
  });

  it("/clear manda ao Claude os nomes existentes relevantes (para ligar, não duplicar)", async () => {
    const { deps, requests, memory } = setup(() => '{"neuronios":[],"ligacoes":[],"doc":null}');
    await memory.saveCerebro(base());
    await sendDirect(deps, "aws", "o ALB do Tasy deu 502 de novo");
    await sendDirect(deps, "aws", "resolvi");
    requests.length = 0;
    await closeTopic(deps, directKey("aws"), "aws", "clear");
    expect(requests[0].system).toContain("Existentes (reuse o nome exato)");
    expect(requests[0].system).toContain("ALB do Tasy");
  });

  it("grupo: busca no cérebro uma vez só para todos os falantes", async () => {
    const { deps, memory } = setup((r) =>
      r.system.includes("Escolha quais agentes") ? '{"falam":["aws","oci"],"nivel":"normal"}' : r.system.includes("Una as falas") ? "SINTESE" : "fala");
    await memory.saveCerebro(base());
    const r = await sendGroup(deps, "cloud", "erro 502 no ALB, e na OCI?");
    const c = await memory.loadCerebro();
    expect(acharNeuronio(c, "Erro 502 no ALB")!.usos).toBe(1);
    expect(r.conversa.mensagens.at(-1)!.cerebro?.usados.length).toBeGreaterThan(0);
    expect(groupKey("cloud")).toBeTruthy();
  });
});

describe("doc x problema", () => {
  it("doc com nome parecido não engole o neurônio do problema; liga com 'documenta'", () => {
    let c = base();
    c = aprender(c, ex([{ nome: "Erro 502 no ALB", tipo: "doc", resumo: "runbook" }]), "aws", 9, { docId: "d1", forcarTipo: "doc", documenta: ["Erro 502 no ALB"] }).cerebro;
    expect(c.neuronios.filter((n) => n.nome === "Erro 502 no ALB")).toHaveLength(2);
    const doc = c.neuronios.find((n) => n.tipo === "doc")!;
    expect(vizinhos(c, doc.id).map((v) => [v.n.tipo, v.rel])).toEqual([["problema", "documenta"]]);
    expect(c.neuronios.find((n) => n.tipo === "problema")!.docId).toBeUndefined();
  });
  it("conceito genérico vira tipo específico quando reaparece", () => {
    let c = aprender(cerebroVazio(), ex([{ nome: "Erro 502", tipo: "conceito", resumo: "a" }]), "aws", 1).cerebro;
    c = aprender(c, ex([{ nome: "Erro 502", tipo: "problema", resumo: "b" }]), "aws", 2).cerebro;
    expect(c.neuronios[0].tipo).toBe("problema");
  });
});
