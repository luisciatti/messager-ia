/**
 * Único ponto do app que fala com o Claude.
 *
 * - "artifact": roda dentro do artifact e usa claude.use("sample"),
 *   consumindo os limites da assinatura.
 * - "mock": desenvolvimento local (vite dev / testes), sem gastar nada.
 *
 * Para migrar para a API no futuro, basta criar outro adapter que
 * implemente ClaudeClient.
 */

export type ModelTier = "quick" | "default" | "complex";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AskRequest {
  /** Instruções do agente (persona, skills, estilo). */
  system: string;
  /** Histórico já recortado/resumido. Deve terminar com role "user". */
  messages: ChatMessage[];
  modelTier?: ModelTier;
  onText?: (fullText: string) => void;
  signal?: AbortSignal;
  /** Imagens desta chamada (já reduzidas). */
  images?: Blob[];
  /** Tokens estimados das imagens, para medição e orçamento. */
  imageTokens?: number;
  /** Ferramentas que o modelo pode chamar (executadas pela página). */
  tools?: { name: string; description: string; inputSchema?: Record<string, unknown>; execute: (input: Record<string, unknown>) => Promise<string> }[];
  /** Consumo das ferramentas nesta chamada, para medir os tokens das voltas extras. */
  toolUsage?: () => { usos: number; tokens: number };
}

export interface AskResult {
  text: string;
  truncated: boolean;
}

export interface ClaudeClient {
  mode: "artifact" | "mock";
  ask(req: AskRequest): Promise<AskResult>;
}

/** O sample não tem campo "system": as instruções vão no início da 1ª msg. */
export function buildInput(req: AskRequest): ChatMessage[] {
  if (req.messages.length === 0 || req.messages.at(-1)!.role !== "user") {
    throw new Error("messages deve terminar com uma mensagem do usuário");
  }
  const [first, ...rest] = req.messages;
  return [
    { role: first.role, content: `<instrucoes>\n${req.system}\n</instrucoes>\n\n${first.content}` },
    ...rest,
  ];
}

type SampleFn = ((
  input: ChatMessage[],
  opts?: {
    modelTier?: ModelTier;
    signal?: AbortSignal;
    cache?: boolean;
    images?: Blob[];
    onText?: (e: { text: string; delta: string }) => void;
    tools?: AskRequest["tools"];
  },
) => Promise<AskResult>) & { limits?: () => Promise<{ images?: boolean }> };

export class ImagesUnsupportedError extends Error {
  constructor() {
    super("Este ambiente não aceita imagens no Claude.");
    this.name = "ImagesUnsupportedError";
  }
}

interface ArtifactRuntime {
  use(name: string): Promise<unknown>;
}

export function createArtifactClient(sample: SampleFn): ClaudeClient {
  return {
    mode: "artifact",
    async ask(req) {
      if (req.images?.length) {
        const lim = await sample.limits?.();
        if (!lim?.images) throw new ImagesUnsupportedError();
      }
      const res = await sample(buildInput(req), {
        modelTier: req.modelTier ?? "default",
        signal: req.signal,
        cache: false,
        images: req.images?.length ? req.images : undefined,
        onText: req.onText ? (e) => req.onText!(e.text) : undefined,
        tools: req.tools?.length ? req.tools : undefined,
      });
      return { text: res.text, truncated: res.truncated };
    },
  };
}

/**
 * Mock que imita cada papel, para testar o fluxo inteiro localmente sem gastar:
 * moderador escolhe por palavra-chave, resumo devolve JSON, síntese junta as falas.
 */
export function mockReply(req: AskRequest): string {
  const last = req.messages.at(-1)?.content ?? "";
  if (req.system.includes('"falam"')) {
    const linhas = [...last.matchAll(/^([a-z0-9_-]+): (.*)$/gm)];
    const pergunta = (last.split("Pergunta:")[1] ?? "").toLowerCase();
    const escolhidos = linhas
      .filter(([, id, skills]) => pergunta.includes(id) || skills.split(", ").some((s) => pergunta.includes(s.split("-")[0])))
      .map(([, id]) => id);
    const falam = escolhidos.length ? escolhidos : linhas.slice(0, 2).map(([, id]) => id);
    const simples = /^\s*(o que (é|e)|qual a diferen|pra que serve|para que serve)/i.test(pergunta.trim());
    return JSON.stringify({ falam, nivel: simples ? "simples" : "normal", motivo: "simulado por palavra-chave" });
  }
  if (req.system.includes("arquiva um assunto")) {
    const forcado = req.system.includes("obrigatório");
    const resolvido = /resolv|funcionou|corrigi|ajustei/i.test(last);
    const doc = forcado || resolvido
      ? { titulo: "(simulado) Erro 502 no ALB", conteudo: "**Causa:** target group sem instâncias saudáveis.\n- Ajustar health check para `/health`\n- Conferir security group do destino", tags: ["alb", "502"] }
      : null;
    return JSON.stringify({
      neuronios: [
        { nome: "ALB do Tasy", tipo: "ambiente", resumo: "(simulado) ALB na frente do Tasy, health check em /health" },
        { nome: "Erro 502 no ALB", tipo: "problema", resumo: "(simulado) target group sem instâncias saudáveis" },
      ],
      ligacoes: [{ de: "Erro 502 no ALB", para: "ALB do Tasy", rel: "ocorre em" }],
      doc,
    });
  }
  if (req.system.includes("Descreva a imagem")) {
    return "(simulado) Print de tela com um painel e uma mensagem de erro.";
  }
  if (req.system.includes("Resuma a conversa")) {
    const assunto = (last.match(/U: (.{3,40})/)?.[1] ?? "assunto da conversa").replace(/[?.!].*$/, "");
    return JSON.stringify({
      resumo: "(simulado) resumo da conversa.",
      neuronios: [{ nome: assunto.split(" ").slice(0, 4).join(" "), tipo: "conceito", resumo: `(simulado) tema discutido: ${assunto}` }],
      ligacoes: [],
    });
  }
  if (req.system.includes("considerando as objeções")) {
    return "(simulado) Síntese revisada: incluí a observação do colega sobre o Free Tier.";
  }
  if (req.system.includes("Revise a resposta final")) {
    return req.system.includes("operação na OCI") ? "(simulado) Falta citar o Free Tier da OCI." : "PASSO";
  }
  if (req.system.includes("Crie cartões de revisão")) {
    const conceitos = [...last.matchAll(/^- ([^:]+):/gm)].map((m) => m[1]);
    return JSON.stringify({ cartoes: conceitos.flatMap((c) => [
      { conceito: c, pergunta: `(simulado) Explique com suas palavras: ${c}.`, resposta: "(simulado) Resposta curta do cartão." },
      { conceito: c, pergunta: `(simulado) Quando você usaria ${c}?`, resposta: "(simulado) Situação típica de uso." },
    ]) });
  }
  if (req.system.includes("Escreva uma RCA")) {
    return "# Instabilidade no acesso ao Tasy\n## Para o cliente\n**O que aconteceu:** (simulado) o sistema ficou lento por [preencher] minutos.\n**Como vamos evitar:** monitoramento reforçado.\n## Checklist interno\n- Causa raiz: target group sem instâncias saudáveis\n- Ação: ajustar health check (responsável: [preencher])";
  }
  if (req.system.includes("Escreva um runbook")) {
    return "# Diagnosticar erro 502 no ALB\n## Objetivo\n(simulado) Restabelecer o tráfego.\n## Passos\n1. Ver saúde do target group\n```bash\naws elbv2 describe-target-health --target-group-arn <arn>\n```\n## Rollback\nNenhum.";
  }
  if (req.system.includes("Escreva um plano de mudança")) {
    return "# Trocar health check do ALB\n## O quê e por quê\n(simulado) Apontar para /health.\n## Rollback\nVoltar o caminho anterior.";
  }
  if (req.system.includes("fontes abaixo")) {
    return "(simulado) Resposta revisada com as fontes: ponto confirmado [1]; detalhe atualizado [2].";
  }
  if (req.system.includes("Una as falas")) {
    const nomes = [...last.matchAll(/^\[([^\]]+)\]:/gm)].map((m) => m[1]);
    return `(simulado) Síntese das falas de ${nomes.join(", ")}. No artifact, o Claude une as posições de verdade.`;
  }
  const pergunta = last.split("\n\n").at(-1) ?? last;
  const img = req.images?.length ? ` Recebi ${req.images.length} imagem(ns).` : "";
  const diagrama = req.system.includes("mermaid") ? "\n\n```mermaid\ngraph LR\n  Usuario --> LB[Load Balancer]\n  LB --> A[App 1]\n  LB --> B[App 2]\n```" : "";
  const codigo = /comando|script|cli|terraform/i.test(pergunta) ? "\n\n```bash\naws elbv2 describe-target-health \\\n  --target-group-arn arn:aws:elasticloadbalancing:...\n```" : "";
  return `(simulado) Resposta de teste para: "${pergunta.slice(0, 120)}".${img} No artifact, o Claude responde de verdade.${diagrama}${codigo}`;
}

export function createMockClient(delayMs = typeof window === "undefined" ? 0 : 500): ClaudeClient {
  return {
    mode: "mock",
    async ask(req) {
      // simula o agente usando uma ferramenta quando a pergunta pede memória
      const ultima = req.messages.at(-1)?.content ?? "";
      const ferramenta = req.tools?.find((t) => t.name === "buscar_cerebro");
      let extra = "";
      if (ferramenta && /lembr|cérebro|cerebro|já vimos|ja vimos|doc /i.test(ultima)) {
        const r = await ferramenta.execute({ consulta: ultima.split("\n").at(-1)!.slice(0, 80) });
        extra = `\n\n(simulado) Consultei o cérebro: ${r.split("\n")[1] ?? r}`;
      }
      const text = mockReply(req) + extra;
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      req.onText?.(text);
      return { text, truncated: false };
    },
  };
}

/** Usa o runtime do artifact se existir; senão cai no mock. */
export async function createClaudeClient(
  runtime: ArtifactRuntime | undefined = (globalThis as { claude?: ArtifactRuntime }).claude,
): Promise<ClaudeClient> {
  if (runtime?.use) {
    const sample = (await runtime.use("sample")) as SampleFn | null;
    if (sample) return createArtifactClient(sample);
  }
  return createMockClient();
}
