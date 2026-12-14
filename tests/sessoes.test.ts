import { describe, expect, it } from "vitest";
import type { AskRequest, ClaudeClient } from "../src/adapters/claude";
import { createMemoryStorage } from "../src/adapters/storage";
import { arquivarAntigas, arquivarSessao } from "../src/core/arquivar";
import { directKey, loadConversation, sendDirect } from "../src/core/chat";
import { groupKey, sendGroup } from "../src/core/group";
import { MemoryStore } from "../src/core/memory";
import { createMeteredClient } from "../src/core/metered";
import { agents, groups } from "../src/core/registry";
import { escolherDestino, pontuar, SessoesStore, tituloDe } from "../src/core/sessoes";
import { UsageLog } from "../src/core/tokens";

function setup(reply: (r: AskRequest) => string = () => "ok") {
  const storage = createMemoryStorage();
  const memory = new MemoryStore(storage);
  const reqs: AskRequest[] = [];
  const client: ClaudeClient = { mode: "mock", async ask(r) { reqs.push(r); return { text: reply(r), truncated: false }; } };
  const log = new UsageLog();
  return { storage, memory, reqs, log, deps: { metered: createMeteredClient(client, log), storage, agents, groups, memory } };
}

describe("sessões", () => {
  it("título sai da primeira mensagem (0 tokens)", () => {
    expect(tituloDe("erro 502 no ALB do Native desde ontem à noite, o que pode ser?")).toBe("Erro 502 no ALB do Native desde…");
    expect(tituloDe("/rca queda do banco")).toBe("Queda do banco");
    expect(tituloDe("")).toBe("Nova sessão");
  });

  it("conversas antigas viram 'Conversa anterior' sem copiar nada", async () => {
    const { storage, deps } = setup();
    await sendDirect(deps, "aws", "pergunta antiga");
    const store = new SessoesStore(storage);
    const lista = await store.carregar(agents, groups);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ titulo: "Conversa anterior", chave: directKey("aws"), alvo: { tipo: "agente", id: "aws" } });
  });

  it("cada sessão tem o próprio contexto; o cérebro é compartilhado", async () => {
    const { storage, deps, reqs } = setup();
    const store = new SessoesStore(storage);
    await store.carregar(agents, groups);
    const a = await store.criar({ tipo: "agente", id: "aws" }, "erro 502 no ALB", { projeto: "Native" });
    const b = await store.criar({ tipo: "agente", id: "aws" }, "custo do RDS");
    await sendDirect(deps, "aws", "erro 502 no ALB", undefined, { chave: a.chave });
    await sendDirect(deps, "aws", "custo do RDS", undefined, { chave: b.chave });
    expect(JSON.stringify(reqs[1].messages)).not.toContain("502"); // contexto separado
    expect((await loadConversation(storage, a.chave)).mensagens).toHaveLength(2);
    expect(store.doAlvo({ tipo: "agente", id: "aws" })).toHaveLength(2);
    expect(store.projetos()).toEqual(["Native"]);
  });

  it("grupo também funciona por sessão", async () => {
    const { storage, deps } = setup((r) => (r.system.includes("Escolha quais agentes") ? '{"falam":["aws"],"nivel":"normal"}' : "resposta"));
    await sendGroup(deps, "cloud", "x", undefined, { chave: "conv-sessao-g1" });
    expect((await loadConversation(storage, "conv-sessao-g1")).mensagens.length).toBeGreaterThan(0);
    expect((await loadConversation(storage, groupKey("cloud"))).mensagens).toHaveLength(0);
  });

  it("arquivar manda para o cérebro com doc obrigatório e mantém as mensagens", async () => {
    const { storage, deps, reqs } = setup((r) =>
      r.system.includes("arquiva um assunto")
        ? JSON.stringify({ neuronios: [{ nome: "ALB do Native", tipo: "ambiente", resumo: "ALB na frente do Native" }], ligacoes: [], doc: { titulo: "502 no ALB do Native", conteudo: "Causa: health check.", tags: ["alb"] } })
        : "ok");
    const store = new SessoesStore(storage);
    await store.carregar(agents, groups);
    const s = await store.criar({ tipo: "agente", id: "aws" }, "erro 502 no ALB do Native");
    await sendDirect(deps, "aws", "erro 502 no ALB do Native", undefined, { chave: s.chave });
    await sendDirect(deps, "aws", "resolvi ajustando o health check", undefined, { chave: s.chave });
    const r = await arquivarSessao(deps, store, s);
    expect(reqs.at(-1)!.system).toContain("doc: obrigatório");
    expect(r.doc?.titulo).toBe("502 no ALB do Native");
    expect(store.get(s.id)).toMatchObject({ arquivada: true, docTitulo: "502 no ALB do Native" });
    expect((await loadConversation(storage, s.chave)).mensagens).toHaveLength(4); // não limpa
    expect((await deps.memory.loadCerebro()).neuronios.map((n) => n.nome)).toContain("ALB do Native");
    expect(store.doAlvo({ tipo: "agente", id: "aws" })).toHaveLength(0);
    expect(store.doAlvo({ tipo: "agente", id: "aws" }, true)).toHaveLength(1);
  });

  it("arquiva sozinhas as paradas há 7 dias (até 3 por vez)", async () => {
    const { storage, deps } = setup(() => '{"neuronios":[],"ligacoes":[],"doc":null}');
    const store = new SessoesStore(storage);
    await store.carregar(agents, groups);
    const velho = Date.now() - 10 * 86_400_000;
    for (let i = 0; i < 4; i++) await store.criar({ tipo: "agente", id: "oci" }, `assunto ${i}`, {}, velho + i);
    await store.criar({ tipo: "agente", id: "oci" }, "recente");
    const feitas = await arquivarAntigas(deps, store);
    expect(feitas).toHaveLength(3);
    expect(store.doAlvo({ tipo: "agente", id: "oci" }).map((s) => s.titulo)).toEqual(["Recente", "Assunto 3"]);
  });
});

describe("ADM escolhe o destino", () => {
  it("agente citado ou skill clara: sem chamada (0 tokens)", async () => {
    const { deps, reqs } = setup();
    expect((await escolherDestino(deps, "na OCI o VCN não pinga")).alvo).toEqual({ tipo: "agente", id: "oci" });
    expect((await escolherDestino(deps, "comparar AWS e OCI para o Tasy")).alvo).toEqual({ tipo: "grupo", id: "cloud" });
    expect(reqs).toHaveLength(0);
  });

  it("na dúvida, pergunta ao moderador numa chamada leve", async () => {
    const { deps, reqs } = setup(() => '{"falam":["devops"],"nivel":"normal"}');
    const d = await escolherDestino(deps, "o deploy de ontem quebrou tudo");
    expect(reqs).toHaveLength(1);
    expect(reqs[0].modelTier).toBe("quick");
    expect(d).toMatchObject({ alvo: { tipo: "agente", id: "devops" }, usouModelo: true });
  });

  it("pontuação local usa nome e skills", () => {
    const p = pontuar("custo do rds", [...agents.values()].filter((a) => a.papel === "especialista"));
    expect(p.find((x) => x.id === "aws")!.pontos).toBeGreaterThan(0);
  });
});
