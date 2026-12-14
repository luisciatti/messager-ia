/**
 * Estado do workspace estilo VS Code: abas abertas em até 2 grupos (tela dividida).
 * Funções puras (testáveis); a escolha fica no navegador de quem usa.
 */
export interface Grupo {
  abas: string[];
  ativa: string | null;
}
export interface Workspace {
  grupos: Grupo[];
  foco: number;
}

export const INICIAL: Workspace = { grupos: [{ abas: ["inicio"], ativa: "inicio" }], foco: 0 };
const CHAVE = "messager-workspace";

/** Abre (ou só ativa, se já aberta) uma aba no grupo em foco. */
export function abrir(w: Workspace, id: string, grupo = w.foco): Workspace {
  const grupos = w.grupos.map((g, i) => (i === grupo ? { abas: g.abas.includes(id) ? g.abas : [...g.abas, id], ativa: id } : g));
  return { grupos, foco: grupo };
}

export function fechar(w: Workspace, grupo: number, id: string): Workspace {
  const g = w.grupos[grupo];
  if (!g) return w;
  const idx = g.abas.indexOf(id);
  const abas = g.abas.filter((a) => a !== id);
  const ativa = g.ativa === id ? abas[Math.min(idx, abas.length - 1)] ?? null : g.ativa;
  let grupos = w.grupos.map((x, i) => (i === grupo ? { abas, ativa } : x));
  // grupo da direita vazio some (volta a uma coluna)
  if (grupos.length > 1 && abas.length === 0) grupos = grupos.filter((_, i) => i !== grupo);
  const foco = Math.min(w.foco, grupos.length - 1);
  return { grupos, foco };
}

/** Divide a tela: a aba ativa abre também à direita (ou volta a uma coluna). */
export function dividir(w: Workspace): Workspace {
  if (w.grupos.length > 1) {
    const [a, b] = w.grupos;
    const abas = [...a.abas, ...b.abas.filter((x) => !a.abas.includes(x))];
    return { grupos: [{ abas, ativa: a.ativa }], foco: 0 };
  }
  const ativa = w.grupos[0].ativa ?? "grafo";
  return { grupos: [w.grupos[0], { abas: [ativa], ativa }], foco: 1 };
}

/** Tira de todas as abas um id que deixou de existir (ex.: agente removido). */
export function remover(w: Workspace, id: string): Workspace {
  let r = w;
  for (let i = r.grupos.length - 1; i >= 0; i--) if (r.grupos[i].abas.includes(id)) r = fechar(r, i, id);
  return r.grupos[0].abas.length ? r : INICIAL;
}

export function carregar(validos: (id: string) => boolean): Workspace {
  try {
    const w = JSON.parse(localStorage.getItem(CHAVE) ?? "null") as Workspace | null;
    if (!w?.grupos?.length) return INICIAL;
    const grupos = w.grupos
      .slice(0, 2)
      .map((g) => {
        const abas = g.abas.filter(validos);
        return { abas, ativa: g.ativa && abas.includes(g.ativa) ? g.ativa : abas[0] ?? null };
      })
      .filter((g) => g.abas.length);
    return grupos.length ? { grupos, foco: Math.min(w.foco ?? 0, grupos.length - 1) } : INICIAL;
  } catch {
    return INICIAL;
  }
}

export function salvar(w: Workspace) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(w));
  } catch {
    /* sem armazenamento: vale só nesta visita */
  }
}

/** Chave de conversa de uma aba (para o painel de atividade), ou null. */
export function conversaDaAba(id: string | null, chaveDaSessao?: (sessaoId: string) => string | undefined): string | null {
  if (!id) return null;
  if (id.startsWith("sessao:")) return chaveDaSessao?.(id.slice(7)) ?? null;
  if (id === "inicio") return null;
  if (id.startsWith("grupo:")) return `conv-grupo-${id.slice(6)}`;
  if (["grafo", "memoria", "painel", "docs", "tokens", "novo-agente", "estudo"].includes(id)) return null;
  return `conv-direto-${id}`;
}

/** A tela inicial vira a sessão criada, na mesma posição (como no claude.ai). */
export function substituir(w: Workspace, antigo: string, novo: string): Workspace {
  const gi = w.grupos.findIndex((g) => g.abas.includes(antigo));
  if (gi < 0) return abrir(w, novo);
  const grupos = w.grupos.map((g, i) => {
    if (i !== gi) return g;
    const abas = g.abas.includes(novo) ? g.abas.filter((a) => a !== antigo) : g.abas.map((a) => (a === antigo ? novo : a));
    return { abas, ativa: novo };
  });
  return { grupos, foco: gi };
}
