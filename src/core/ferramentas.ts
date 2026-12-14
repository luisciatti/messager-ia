/**
 * Ferramentas que o agente pode chamar durante a resposta (capacidade `tools` do sample).
 *
 * Por que assim (custo x qualidade):
 * - O cérebro continua entrando de forma automática e barata (busca local, teto de ~300
 *   tokens). As ferramentas servem para ir além disso, só quando o agente precisa: buscar
 *   outro assunto no cérebro, abrir um doc inteiro ou ir à web. É a ideia do Self-RAG
 *   (Asai et al. 2023): recuperar sob demanda rende mais do que recuperar sempre.
 * - Cada uso custa uma volta a mais (o contexto é reenviado com o resultado). Por isso há
 *   um limite de 2 usos por pergunta e os resultados vêm cortados.
 * - Todo uso vira um passo no painel e entra na conta de tokens.
 */
import { blocoCerebro, buscarCerebro } from "./cerebro";
import type { ChatDeps } from "./chat";
import { blocoFontes, montarConsultas, type Fonte, type WebSearch } from "./fontes";
import { searchDocs } from "./memory";
import { estimateTokens } from "./tokens";

export const MAX_USOS = 2;
export const DOC_MAX_CHARS = 2000;

export interface Ferramenta {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (input: Record<string, unknown>) => Promise<string>;
}

export interface UsoFerramenta {
  nome: string;
  entrada: string;
  tokens: number;
}

export interface KitFerramentas {
  ferramentas: Ferramenta[];
  usos: UsoFerramenta[];
  fontes: Fonte[];
  /** Para o cliente medido: quantas voltas extras e quantos tokens os resultados somaram. */
  consumo: () => { usos: number; tokens: number };
}

export const FERRAMENTAS_RULE =
  "Ferramentas: buscar_cerebro, abrir_doc e buscar_web. Use só se o contexto acima não bastar (no máximo 2). Ao usar um doc, cite o título.";

const texto = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");

export function criarFerramentas(deps: ChatDeps & { web?: WebSearch | null }, agentId: string): KitFerramentas {
  const usos: UsoFerramenta[] = [];
  const fontes: Fonte[] = [];

  function embrulhar(nome: string, rotulo: string, fn: (entrada: string) => Promise<string>, campo: string): Ferramenta["execute"] {
    return async (input) => {
      const entrada = texto(input?.[campo]);
      if (usos.length >= MAX_USOS) return "Limite de buscas desta pergunta atingido. Responda com o que já tem.";
      if (!entrada) return `Informe "${campo}".`;
      const passo = deps.atividades?.passo({ etapa: "ferramenta", rotulo: `${rotulo}: ${entrada.slice(0, 40)}`, agentId, inTokens: 0, outTokens: 0 });
      try {
        const r = await fn(entrada);
        const tokens = estimateTokens(r);
        usos.push({ nome, entrada, tokens });
        if (passo !== undefined) deps.atividades!.concluir(passo, { detalhe: `~${tokens} tok de resultado` });
        return r;
      } catch {
        if (passo !== undefined) deps.atividades!.concluir(passo, { status: "erro" });
        return "A ferramenta falhou. Responda com o que já tem e diga que não conseguiu consultar.";
      }
    };
  }

  const ferramentas: Ferramenta[] = [
    {
      name: "buscar_cerebro",
      description: "Busca no cérebro do usuário (fatos do ambiente dele, decisões, problemas já vistos, o que ele estudou) e traz os neurônios ligados.",
      inputSchema: { type: "object", properties: { consulta: { type: "string", description: "palavras-chave" } }, required: ["consulta"] },
      execute: embrulhar("buscar_cerebro", "Agente buscou no cérebro", async (q) => {
        const bloco = blocoCerebro(buscarCerebro(await deps.memory.loadCerebro(), q));
        return bloco || "Nada no cérebro sobre isso.";
      }, "consulta"),
    },
    {
      name: "abrir_doc",
      description: "Abre um doc da base do usuário (runbooks, soluções, RCAs) pelo título ou assunto.",
      inputSchema: { type: "object", properties: { titulo: { type: "string", description: "título ou assunto do doc" } }, required: ["titulo"] },
      execute: embrulhar("abrir_doc", "Agente abriu doc", async (q) => {
        const { docs } = await deps.memory.load();
        const d = searchDocs(docs, q, Number.MAX_SAFE_INTEGER, 1)[0];
        if (!d) return docs.length ? `Nenhum doc sobre isso. Docs existentes: ${docs.slice(-10).map((x) => x.titulo).join("; ")}` : "A base de docs está vazia.";
        const corpo = d.conteudo.length > DOC_MAX_CHARS ? `${d.conteudo.slice(0, DOC_MAX_CHARS)}…` : d.conteudo;
        return `[${d.titulo}]\n${corpo}`;
      }, "titulo"),
    },
  ];

  if (deps.web) {
    const web = deps.web;
    ferramentas.push({
      name: "buscar_web",
      description: "Busca na web (documentação oficial e fontes recentes). Use para preço, versão, limite ou algo que muda.",
      inputSchema: { type: "object", properties: { consulta: { type: "string", description: "o que procurar" } }, required: ["consulta"] },
      execute: embrulhar("buscar_web", "Agente buscou na web", async (q) => {
        const achadas = await web.buscar(q, montarConsultas(q));
        for (const f of achadas) if (!fontes.some((x) => x.url === f.url)) fontes.push(f);
        if (!achadas.length) return "A busca não trouxe fontes úteis.";
        const base = fontes.length - achadas.length;
        return `${blocoFontes(achadas).replace(/^\[(\d+)\]/gm, (_, n) => `[${base + Number(n)}]`)}\nCite como [n].`;
      }, "consulta"),
    });
  }

  return { ferramentas, usos, fontes, consumo: () => ({ usos: usos.length, tokens: usos.reduce((s, u) => s + u.tokens, 0) }) };
}
