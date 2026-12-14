import { describe, expect, it } from "vitest";
import { createMemoryStorage } from "../src/adapters/storage";
import { appendMessages, emptyConversation, type Conversation } from "../src/core/conversation";
import { buscarConversas, desfazerUltima, exportarMarkdown } from "../src/core/historico";

const conv = (): Conversation =>
  appendMessages(emptyConversation("c"),
    { role: "user", content: "erro 502 no ALB", at: 1 },
    { role: "assistant", content: "veja o target group", at: 2, agentId: "aws" },
    { role: "user", content: "e o health check?", at: 3 },
    { role: "assistant", content: "use /health", at: 4, agentId: "aws" },
  );

describe("editar e reenviar", () => {
  it("tira a última pergunta e a resposta", () => {
    const r = desfazerUltima(conv())!;
    expect(r.pergunta.content).toBe("e o health check?");
    expect(r.conv.mensagens).toHaveLength(2);
  });
  it("não mexe no que já foi resumido", () => {
    expect(desfazerUltima({ ...conv(), compactadoAte: 4 })).toBeNull();
  });
});

describe("busca global (0 tokens)", () => {
  it("acha em várias conversas, com trecho, mais recentes primeiro", async () => {
    const storage = createMemoryStorage();
    await storage.set("conv-direto-aws", conv());
    await storage.set("conv-direto-oci", appendMessages(emptyConversation("o"), { role: "user", content: "502 no load balancer da OCI", at: 10 }));
    const r = await buscarConversas(storage, ["conv-direto-aws", "conv-direto-oci"], "502");
    expect(r.map((a) => a.conversa)).toEqual(["conv-direto-oci", "conv-direto-aws"]);
    expect(r[0].trecho).toContain("502");
    expect(await buscarConversas(storage, ["conv-direto-aws"], "502 health")).toHaveLength(0); // todos os termos na mesma mensagem
    expect(await buscarConversas(storage, ["conv-direto-aws"], "")).toHaveLength(0);
  });
});

describe("exportar", () => {
  it("markdown com quem falou e o conteúdo", () => {
    const md = exportarMarkdown(conv(), "Conversa com AWS", () => "AWS");
    expect(md.startsWith("# Conversa com AWS")).toBe(true);
    expect(md).toContain("**Você**");
    expect(md).toContain("**AWS**");
    expect(md).toContain("use /health");
  });
});
