import { describe, expect, it } from "vitest";
import type { AskRequest, ClaudeClient } from "../src/adapters/claude";
import { createMemoryStorage } from "../src/adapters/storage";
import { Atividades } from "../src/core/atividade";
import { aprender, cerebroVazio } from "../src/core/cerebro";
import { directKey, sendDirect } from "../src/core/chat";
import { criarFerramentas, MAX_USOS } from "../src/core/ferramentas";
import type { WebSearch } from "../src/core/fontes";
import { MemoryStore } from "../src/core/memory";
import { createMeteredClient } from "../src/core/metered";
import { agents, groups } from "../src/core/registry";
import { UsageLog } from "../src/core/tokens";

async function setup(chamar?: (req: AskRequest) => Promise<void>) {
  const storage = createMemoryStorage();
  const memory = new MemoryStore(storage);
  await memory.saveCerebro(aprender(cerebroVazio(), { neuronios: [{ nome: "ALB do Tasy", tipo: "ambiente", resumo: "ALB na frente do Tasy" }], ligacoes: [] }, "aws", 1).cerebro);
  await memory.addDoc({ titulo: "Runbook erro 502 no ALB", conteudo: "1. Ver target health\n2. Ajustar health check", tags: [], agentId: "aws", criadaEm: 1 });
  const requests: AskRequest[] = [];
  const client: ClaudeClient = { mode: "mock", async ask(req) { requests.push(req); await chamar?.(req); return { text: "ok", truncated: false }; } };
  const log = new UsageLog();
  const atividades = new Atividades();
  const web: WebSearch = { async buscar() { return [{ url: "https://docs.aws.amazon.com/x", titulo: "AWS docs", trecho: "preço por hora" }]; } };
  return { requests, log, atividades, memory, deps: { metered: createMeteredClient(client, log, { atividades }), storage, agents, groups, memory, atividades, web } };
}

describe("ferramentas do agente", () => {
  it("buscar_cerebro, abrir_doc e buscar_web devolvem texto curto", async () => {
    const { deps } = await setup();
    const kit = criarFerramentas(deps, "aws");
    expect(kit.ferramentas.map((f) => f.name)).toEqual(["buscar_cerebro", "abrir_doc", "buscar_web"]);
    expect(await kit.ferramentas[0].execute({ consulta: "alb tasy" })).toContain("ALB do Tasy");
    expect(await kit.ferramentas[1].execute({ titulo: "502" })).toContain("Ajustar health check");
    // limite de usos por pergunta
    expect(await kit.ferramentas[2].execute({ consulta: "preço alb" })).toContain("Limite");
    expect(kit.consumo().usos).toBe(MAX_USOS);
    const kit2 = criarFerramentas(deps, "aws");
    expect(await kit2.ferramentas[2].execute({ consulta: "preço alb" })).toContain("[1] AWS docs");
    expect(kit2.fontes).toHaveLength(1);
  });

  it("sem web, a ferramenta de web não aparece; entrada vazia pede o campo", async () => {
    const { deps } = await setup();
    const kit = criarFerramentas({ ...deps, web: null }, "aws");
    expect(kit.ferramentas.map((f) => f.name)).not.toContain("buscar_web");
    expect(await kit.ferramentas[0].execute({})).toContain("consulta");
    expect(kit.consumo().usos).toBe(0);
  });

  it("no chat: ferramentas vão no pedido, o uso entra nos tokens, no painel e na mensagem", async () => {
    const { deps, requests, log, atividades } = await setup(async (req) => {
      await req.tools!.find((t) => t.name === "abrir_doc")!.execute({ titulo: "502" });
    });
    const id = atividades.iniciar(directKey("aws"), "x");
    const r = await sendDirect(deps, "aws", "como resolvo o 502?");
    atividades.finalizar(id);
    expect(requests[0].system).toContain("Ferramentas: buscar_cerebro");
    const e = log.entries()[0];
    const base = requests[0].messages.reduce((s, m) => s + m.content.length, 0);
    expect(e.inTokens).toBeGreaterThan(base / 3.5 * 1.5); // voltou o contexto + resultado
    expect(atividades.ultimaDe(directKey("aws"))!.passos.some((p) => p.etapa === "ferramenta")).toBe(true);
    expect(r.conversa.mensagens.at(-1)!.ferramentas).toEqual(["abrir_doc: 502"]);
  });

  it("pode desligar as ferramentas", async () => {
    const { deps, requests } = await setup();
    await sendDirect(deps, "aws", "oi", undefined, { ferramentas: false });
    expect(requests[0].tools).toBeUndefined();
  });
});
