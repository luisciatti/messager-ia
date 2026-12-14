import { Fragment, useEffect, useId, useState } from "react";
import { parseMarkdown, type Inline } from "../core/markdown";

function Inl({ inl }: { inl: Inline[] }) {
  return (
    <>
      {inl.map((x, i) =>
        x.t === "b" ? <strong key={i}>{x.v}</strong>
        : x.t === "i" ? <em key={i}>{x.v}</em>
        : x.t === "code" ? <code key={i}>{x.v}</code>
        : <Fragment key={i}>{x.v}</Fragment>,
      )}
    </>
  );
}

// Mermaid empacotado no build, mas em chunk separado: só é baixado
// quando aparece o primeiro diagrama (não pesa na abertura do app).
type MermaidApi = {
  initialize(cfg: Record<string, unknown>): void;
  render(id: string, code: string): Promise<{ svg: string }>;
};
let mermaidPromise: Promise<MermaidApi> | null = null;
function loadMermaid(): Promise<MermaidApi> {
  mermaidPromise ??= import("mermaid").then((m) => {
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    // htmlLabels false: rótulos em <text> SVG, que renderizam dentro de <img>.
    const api = m.default as unknown as MermaidApi;
    api.initialize({ startOnLoad: false, securityLevel: "strict", htmlLabels: false, flowchart: { htmlLabels: false }, theme: dark ? "dark" : "neutral" });
    return api;
  });
  return mermaidPromise;
}

function Mermaid({ code }: { code: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let vivo = true;
    loadMermaid()
      .then((m) => m.render(`mmd${id}`, code))
      .then((r) => vivo && setSvg(r.svg))
      .catch(() => vivo && setFalhou(true));
    return () => {
      vivo = false;
    };
  }, [code, id]);
  if (falhou) return <pre className="md-code"><code>{code}</code></pre>;
  if (!svg) return <div className="md-diagrama carregando-diagrama">Desenhando diagrama…</div>;
  // Exibido como <img>: SVG em imagem não executa script nem acessa a página.
  return (
    <div className="md-diagrama">
      <img alt="Diagrama gerado pelo agente" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} />
    </div>
  );
}

/** Copia para a área de transferência (pode falhar em alguns contextos: avisa sem quebrar). */
export async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/** Bloco de código como no VS Code: linguagem no topo e botão de copiar. */
function Codigo({ code, lang }: { code: string; lang?: string }) {
  const [estado, setEstado] = useState<"" | "ok" | "erro">("");
  return (
    <div className="md-bloco">
      <div className="md-bloco-topo">
        <span>{lang || "texto"}</span>
        <button
          type="button"
          onClick={async () => {
            setEstado((await copiar(code)) ? "ok" : "erro");
            setTimeout(() => setEstado(""), 1500);
          }}
          aria-label="Copiar código"
        >
          {estado === "ok" ? "Copiado" : estado === "erro" ? "Não deu para copiar" : "Copiar"}
        </button>
      </div>
      <pre className="md-code"><code>{code}</code></pre>
    </div>
  );
}

export function Markdown({ texto }: { texto: string }) {
  const blocks = parseMarkdown(texto);
  return (
    <div className="md">
      {blocks.map((b, i) => {
        switch (b.t) {
          case "p":
            return <p key={i}><Inl inl={b.inl} /></p>;
          case "h":
            return <p key={i} className="md-h"><Inl inl={b.inl} /></p>;
          case "ul":
            return <ul key={i}>{b.items.map((it, j) => <li key={j}><Inl inl={it} /></li>)}</ul>;
          case "ol":
            return <ol key={i}>{b.items.map((it, j) => <li key={j}><Inl inl={it} /></li>)}</ol>;
          case "code":
            return b.lang === "mermaid" ? <Mermaid key={i} code={b.code} /> : <Codigo key={i} code={b.code} lang={b.lang} />;
        }
      })}
    </div>
  );
}
