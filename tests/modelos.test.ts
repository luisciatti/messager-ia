import { describe, expect, it } from "vitest";
import type { AskRequest, ClaudeClient } from "../src/adapters/claude";
import { createMemoryStorage } from "../src/adapters/storage";
import { sendDirect } from "../src/core/chat";
import { detectarModelo, MODELOS, separarTitulo } from "../src/core/modelos";
import { MemoryStore } from "../src/core/memory";
import { createMeteredClient } from "../src/core/metered";
import { agents, groups } from "../src/core/registry";
import { estimateTokens, UsageLog } from "../src/core/tokens";

describe("modelos de trabalho", () => {
  it("detecta o comando e a descrição", () => {
    expect(detectarModelo("/rca queda do ALB às 3h")).toMatchObject({ modelo: { id: "rca" }, descricao: "queda do ALB às 3h" });
    expect(detectarModelo("/mudança trocar health check")?.modelo.id).toBe("mudanca");
    expect(detectarModelo("/RUNBOOK")?.modelo.id).toBe("runbook");
    expect(detectarModelo("/clear")).toBeNull();
    expect(detectarModelo("como faço rca?")).toBeNull();
  });
  it("título vem do '# ...' da resposta", () => {
    const m = MODELOS[1];
    expect(separarTitulo("# Diagnosticar 502\n## Passos\n1. x", m, "d")).toEqual({ titulo: "Runbook: Diagnosticar 502", conteudo: "## Passos\n1. x" });
    expect(separarTitulo("sem título", m, "restart do app").titulo).toBe("Runbook: restart do app");
  });
  it("regras curtas e sem invenção", () => {
    for (const m of MODELOS) {
      expect(m.regra).toContain("[preencher]");
      expect(estimateTokens(m.regra)).toBeLessThan(160);
    }
    expect(MODELOS[0].regra).toContain("sem jargão");
  });
  it("no chat: regra no prompt, nunca modelo leve, e vira doc + neurônio", async () => {
    const storage = createMemoryStorage();
    const memory = new MemoryStore(storage);
    const reqs: AskRequest[] = [];
    const client: ClaudeClient = { mode: "mock", async ask(r) { reqs.push(r); return { text: "# Queda do ALB\n## Para o cliente\nTexto", truncated: false }; } };
    const deps = { metered: createMeteredClient(client, new UsageLog()), storage, agents, groups, memory };
    const r = await sendDirect(deps, "aws", "/rca o que é queda do ALB");
    expect(reqs[0].system).toContain("Escreva uma RCA");
    expect(reqs[0].modelTier).not.toBe("quick");
    expect(r.docSalvo).toMatchObject({ titulo: "RCA: Queda do ALB", tags: ["rca"] });
    expect((await memory.load()).docs).toHaveLength(1);
    expect((await memory.loadCerebro()).neuronios.find((n) => n.tipo === "doc")?.nome).toBe("RCA: Queda do ALB");
  });
});
