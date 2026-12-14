/**
 * Anexar arquivos de texto (logs, YAML, Terraform, saída de comando).
 *
 * O arquivo é lido no navegador e só um trecho entra no Claude: até ~1.500 tokens.
 * Se passar disso, ficam o começo (30%) e o fim (70%), porque em log o erro costuma
 * estar no fim e o cabeçalho diz o contexto. O corte fica marcado no texto para o
 * agente saber que há linhas omitidas.
 */
import { estimateTokens } from "./tokens";

export const ARQUIVO_MAX_TOKENS = 1500;
export const ARQUIVO_MAX_BYTES = 2 * 1024 * 1024;
export const EXTENSOES_TEXTO = [".txt", ".log", ".yaml", ".yml", ".json", ".tf", ".tfvars", ".sh", ".ps1", ".py", ".conf", ".cfg", ".ini", ".md", ".csv", ".xml", ".sql", ".env.example", ".properties", ".toml", ".hcl"];

export interface ArquivoTexto {
  nome: string;
  texto: string;
  tokens: number;
  cortado: boolean;
  linhasOmitidas: number;
}

export function ehTexto(nome: string, tipo: string): boolean {
  const n = nome.toLowerCase();
  return tipo.startsWith("text/") || tipo === "application/json" || tipo === "application/x-yaml" || EXTENSOES_TEXTO.some((e) => n.endsWith(e));
}

export class ArquivoInvalidoError extends Error {}

export function prepararTexto(nome: string, conteudo: string, maxTokens = ARQUIVO_MAX_TOKENS): ArquivoTexto {
  if (conteudo.includes("\u0000")) throw new ArquivoInvalidoError("Esse arquivo não parece ser texto.");
  const limpo = conteudo.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trimEnd();
  if (estimateTokens(limpo) <= maxTokens) return { nome, texto: limpo, tokens: estimateTokens(limpo), cortado: false, linhasOmitidas: 0 };

  const linhas = limpo.split("\n");
  const maxChars = maxTokens * 3.5;
  const cabeca: string[] = [];
  const cauda: string[] = [];
  let usadoC = 0;
  for (const l of linhas) {
    if (usadoC + l.length + 1 > maxChars * 0.3) break;
    cabeca.push(l);
    usadoC += l.length + 1;
  }
  let usadoT = 0;
  for (let i = linhas.length - 1; i >= cabeca.length; i--) {
    const l = linhas[i];
    if (usadoT + l.length + 1 > maxChars * 0.7) break;
    cauda.unshift(l);
    usadoT += l.length + 1;
  }
  // linha gigante (ex.: JSON minificado): corta por caracteres
  if (!cabeca.length && !cauda.length) {
    const t = `${limpo.slice(0, maxChars * 0.3)}\n[… trecho omitido …]\n${limpo.slice(-maxChars * 0.7)}`;
    return { nome, texto: t, tokens: estimateTokens(t), cortado: true, linhasOmitidas: 0 };
  }
  const omitidas = linhas.length - cabeca.length - cauda.length;
  const texto = `${cabeca.join("\n")}\n[… ${omitidas} linhas omitidas …]\n${cauda.join("\n")}`;
  return { nome, texto, tokens: estimateTokens(texto), cortado: true, linhasOmitidas: omitidas };
}

export function blocoArquivo(a: Pick<ArquivoTexto, "nome" | "texto" | "cortado">): string {
  return `<arquivo nome="${a.nome.replace(/"/g, "'")}"${a.cortado ? ' cortado="sim"' : ""}>\n${a.texto}\n</arquivo>`;
}
