import { describe, expect, it } from "vitest";
import { abrir, conversaDaAba, dividir, fechar, INICIAL, remover, substituir } from "../src/ui/workspace";

describe("workspace (abas e tela dividida)", () => {
  it("abre sem duplicar e ativa", () => {
    let w = abrir(INICIAL, "aws");
    w = abrir(w, "aws");
    expect(w.grupos[0]).toEqual({ abas: ["inicio", "aws"], ativa: "aws" });
  });
  it("fechar a ativa passa para a vizinha", () => {
    let w = abrir(abrir(INICIAL, "aws"), "oci");
    w = fechar(w, 0, "oci");
    expect(w.grupos[0].ativa).toBe("aws");
    w = fechar(fechar(w, 0, "aws"), 0, "inicio");
    expect(w.grupos[0]).toEqual({ abas: [], ativa: null });
  });
  it("dividir abre a ativa à direita; dividir de novo junta", () => {
    let w = dividir(abrir(INICIAL, "aws"));
    expect(w.grupos).toHaveLength(2);
    expect(w.grupos[1].ativa).toBe("aws");
    w = abrir(w, "grafo");
    expect(w.grupos[1].abas).toEqual(["aws", "grafo"]);
    w = dividir(w);
    expect(w.grupos).toHaveLength(1);
    expect(w.grupos[0].abas).toEqual(["inicio", "aws", "grafo"]);
  });
  it("grupo da direita vazio some", () => {
    let w = dividir(INICIAL);
    w = fechar(w, 1, "inicio");
    expect(w.grupos).toHaveLength(1);
    expect(w.foco).toBe(0);
  });
  it("remove id de agente apagado de todos os grupos", () => {
    let w = dividir(abrir(INICIAL, "meu-agente"));
    w = remover(w, "meu-agente");
    expect(w.grupos.flatMap((g) => g.abas)).not.toContain("meu-agente");
  });
  it("conversa da aba", () => {
    expect(conversaDaAba("grupo:cloud")).toBe("conv-grupo-cloud");
    expect(conversaDaAba("aws")).toBe("conv-direto-aws");
    expect(conversaDaAba("grafo")).toBeNull();
    expect(conversaDaAba("inicio")).toBeNull();
    expect(conversaDaAba("sessao:x1", (id) => (id === "x1" ? "conv-sessao-x1" : undefined))).toBe("conv-sessao-x1");
  });
});

describe("tela inicial vira sessão", () => {
  it("troca no lugar e ativa", () => {
    const w = substituir(abrir(INICIAL, "aws"), "aws", "sessao:1");
    expect(w.grupos[0]).toEqual({ abas: ["inicio", "sessao:1"], ativa: "sessao:1" });
  });
});
