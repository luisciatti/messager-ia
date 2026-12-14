/**
 * Modelos de trabalho: /rca, /runbook e /mudanca.
 *
 * O formato do seu processo vai embutido no comando, então você não precisa reexplicar a
 * cada vez. O agente usa o cérebro e os docs como em qualquer pergunta, e o resultado vira
 * doc automaticamente (0 token a mais), entrando no cérebro para as próximas perguntas.
 * Onde falta dado, o modelo marca [preencher] em vez de inventar.
 */
export type IdModelo = "rca" | "runbook" | "mudanca";

export interface ModeloTrabalho {
  id: IdModelo;
  comando: string;
  nome: string;
  desc: string;
  regra: string;
}

const COMUM = "Comece com uma linha '# <título curto>'. Onde faltar dado (horário, impacto, nome de recurso), escreva [preencher] em vez de inventar. Ignore o limite de 120 palavras: até ~350.";

export const MODELOS: ModeloTrabalho[] = [
  {
    id: "rca",
    comando: "/rca",
    nome: "RCA",
    desc: "análise de incidente: parte para o cliente (sem jargão) e checklist interno",
    regra: `Escreva uma RCA em duas partes. "## Para o cliente": linguagem simples, sem jargão nem siglas, tom calmo, com O que aconteceu, Impacto, Causa (em termos simples), O que foi feito e Como vamos evitar. "## Checklist interno": causa raiz técnica, linha do tempo, evidências e ações corretivas com responsável. ${COMUM}`,
  },
  {
    id: "runbook",
    comando: "/runbook",
    nome: "Runbook",
    desc: "procedimento passo a passo com comandos, validação e rollback",
    regra: `Escreva um runbook com ## Objetivo, ## Pré-requisitos, ## Passos (numerados, comandos exatos em blocos de código, nomes de recurso como <placeholder>), ## Validação e ## Rollback. ${COMUM}`,
  },
  {
    id: "mudanca",
    comando: "/mudanca",
    nome: "Plano de mudança",
    desc: "o quê e por quê, risco, janela, plano, validação, rollback e comunicação",
    regra: `Escreva um plano de mudança com ## O quê e por quê, ## Risco e impacto, ## Janela e duração, ## Plano, ## Validação, ## Rollback e ## Comunicação. ${COMUM}`,
  },
];

/** "/rca o banco caiu às 3h" → modelo + descrição. */
export function detectarModelo(texto: string): { modelo: ModeloTrabalho; descricao: string } | null {
  const m = texto.trim().match(/^(\/[a-zçã]+)\s*([\s\S]*)$/i);
  if (!m) return null;
  const cmd = m[1].toLowerCase().replace("ç", "c").replace("ã", "a");
  const modelo = MODELOS.find((x) => x.comando === cmd);
  return modelo ? { modelo, descricao: m[2].trim() } : null;
}

/** Título do doc: a linha "# ..." da resposta; senão o começo da descrição. */
export function separarTitulo(resposta: string, modelo: ModeloTrabalho, descricao: string): { titulo: string; conteudo: string } {
  const linhas = resposta.trim().split("\n");
  const h = linhas[0]?.match(/^#\s+(.+)/);
  const base = h ? h[1].trim() : descricao.slice(0, 60) || modelo.nome;
  const titulo = base.toLowerCase().startsWith(modelo.nome.toLowerCase()) ? base : `${modelo.nome}: ${base}`;
  return { titulo: titulo.slice(0, 90), conteudo: (h ? linhas.slice(1) : linhas).join("\n").trim() };
}
