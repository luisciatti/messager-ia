import { useState } from "react";
import type { Sessao, TierSessao } from "../core/sessoes";
import type { Services } from "./services";

const TIERS: { v: TierSessao; rotulo: string }[] = [
  { v: "auto", rotulo: "Automático" },
  { v: "quick", rotulo: "Rápido" },
  { v: "default", rotulo: "Padrão" },
  { v: "complex", rotulo: "Profundo" },
];

/** Cabeçalho da sessão: título (clique para renomear), projeto, modelo e arquivar/reabrir. */
export function SessaoTopo({ services, sessao, rotuloAlvo, onArquivar }: { services: Services; sessao: Sessao; rotuloAlvo: string; onArquivar: () => void }) {
  const [editando, setEditando] = useState(false);
  const [titulo, setTitulo] = useState(sessao.titulo);
  const salvar = () => {
    setEditando(false);
    const t = titulo.trim();
    if (t && t !== sessao.titulo) void services.sessoes.atualizar(sessao.id, { titulo: t.slice(0, 90) });
    else setTitulo(sessao.titulo);
  };
  return (
    <div className="sessao-topo">
      <div className="canal-titulo">
        {editando ? (
          <input
            className="sessao-titulo-input"
            autoFocus
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            onBlur={salvar}
            onKeyDown={(e) => {
              if (e.key === "Enter") salvar();
              if (e.key === "Escape") { setTitulo(sessao.titulo); setEditando(false); }
            }}
            aria-label="Título da sessão"
          />
        ) : (
          <h1 onClick={() => setEditando(true)} title="Clique para renomear" className="sessao-titulo">{sessao.titulo}</h1>
        )}
        {sessao.arquivada && <span className="tag">arquivada</span>}
      </div>
      <p className="canal-desc">
        {rotuloAlvo}
        {sessao.projeto && <> · 📁 {sessao.projeto}</>}
        {" · "}
        <select
          className="sessao-tier"
          value={sessao.tier}
          onChange={(e) => void services.sessoes.atualizar(sessao.id, { tier: e.target.value as TierSessao })}
          aria-label="Modelo desta sessão"
          title="Modelo desta sessão (Automático escolhe pela pergunta)"
        >
          {TIERS.map((t) => <option key={t.v} value={t.v}>{t.rotulo}</option>)}
        </select>
        {" · "}
        <button className="link" onClick={onArquivar} title={sessao.arquivada ? "Reabre a sessão para continuar" : "Guarda o assunto no cérebro com um doc de resumo e tira da lista"}>
          {sessao.arquivada ? "Reabrir" : "Arquivar"}
        </button>
        {sessao.docTitulo && <span className="sessao-doc"> · doc: {sessao.docTitulo}</span>}
      </p>
    </div>
  );
}
