import { describe, expect, it } from "vitest";
import type { AskRequest, ClaudeClient } from "../src/adapters/claude";
import { createMemoryStorage } from "../src/adapters/storage";
import { ARQUIVO_MAX_TOKENS, ArquivoInvalidoError, blocoArquivo, ehTexto, prepararTexto } from "../src/core/arquivos";
import { directKey, loadConversation, sendDirect } from "../src/core/chat";
import { MemoryStore } from "../src/core/memory";
import { createMeteredClient } from "../src/core/metered";
import { agents, groups } from "../src/core/registry";
import { UsageLog } from "../src/core/tokens";

describe("arquivos de texto", () => {
  it("pequeno passa inteiro", () => {
    const a = prepararTexto("app.yaml", "a: 1\r\nb: 2\n");
    expect(a).toMatchObject({ texto: "a: 1\nb: 2", cortado: false });
  });
  it("grande: mantém começo e fim (onde o erro costuma estar), dentro do teto", () => {
    const linhas = Array.from({ length: 5000 }, (_, i) => `2026-12-13 10:00:${i} INFO linha ${i}`);
    linhas.push("ERROR Connection refused upstream 10.0.0.5:8080");
    const a = prepararTexto("app.log", linhas.join("\n"));
    expect(a.cortado).toBe(true);
    expect(a.tokens).toBeLessThanOrEqual(ARQUIVO_MAX_TOKENS + 20);
    expect(a.texto.startsWith("2026-12-13 10:00:0 INFO linha 0")).toBe(true);
    expect(a.texto).toContain("ERROR Connection refused");
    expect(a.texto).toMatch(/\[… \d+ linhas omitidas …\]/);
    expect(a.linhasOmitidas).toBeGreaterThan(4000);
  });
  it("linha única gigante corta por caracteres; binário é recusado", () => {
    expect(prepararTexto("min.json", "x".repeat(50000)).cortado).toBe(true);
    expect(() => prepararTexto("a.bin", "ab\u0000cd")).toThrow(ArquivoInvalidoError);
  });
  it("reconhece texto por tipo ou extensão", () => {
    expect(ehTexto("main.tf", "")).toBe(true);
    expect(ehTexto("x.log", "")).toBe(true);
    expect(ehTexto("foto.png", "image/png")).toBe(false);
    expect(ehTexto("a", "text/plain")).toBe(true);
  });
  it("no chat: vai no contexto como <arquivo>, fica salvo na mensagem e alimenta a busca no cérebro", async () => {
    const storage = createMemoryStorage();
    const reqs: AskRequest[] = [];
    const client: ClaudeClient = { mode: "mock", async ask(r) { reqs.push(r); return { text: "ok", truncated: false }; } };
    const deps = { metered: createMeteredClient(client, new UsageLog()), storage, agents, groups, memory: new MemoryStore(storage) };
    const arquivo = prepararTexto("app.log", "ERROR 502 upstream");
    await sendDirect(deps, "aws", "", undefined, { arquivo });
    expect(reqs[0].messages.at(-1)!.content).toContain('<arquivo nome="app.log">');
    expect(reqs[0].messages.at(-1)!.content).toContain("Analise o arquivo anexado");
    const conv = await loadConversation(storage, directKey("aws"));
    expect(conv.mensagens[0].arquivo?.nome).toBe("app.log");
    await sendDirect(deps, "aws", "e agora?");
    expect(reqs[1].messages[0].content).toContain("ERROR 502 upstream"); // segue no contexto
    expect(blocoArquivo({ nome: 'a"b', texto: "t", cortado: true })).toContain("nome=\"a'b\" cortado=\"sim\"");
  });
});
