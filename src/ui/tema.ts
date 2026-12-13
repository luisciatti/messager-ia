/**
 * Tema claro/escuro. Escuro é o padrão (estilo painel de operação).
 * A escolha fica no navegador de quem usa (localStorage, que pode falhar: tudo em try/catch).
 */
export type Tema = "escuro" | "claro";
const CHAVE = "messager-tema";

export function temaSalvo(): Tema {
  try {
    return localStorage.getItem(CHAVE) === "claro" ? "claro" : "escuro";
  } catch {
    return "escuro";
  }
}

export function aplicarTema(t: Tema) {
  document.documentElement.dataset.theme = t === "claro" ? "light" : "dark";
  try {
    localStorage.setItem(CHAVE, t);
  } catch {
    /* sem armazenamento: vale só nesta visita */
  }
}
