import { useState } from "react";
import { totaisRodada, type Passo, type Rodada } from "../core/atividade";
import type { Services } from "./services";
import { useAtividades } from "./useAtividades";

const seg = (ms: number) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}s`);
const tok = (n: number) => (n >= 1000 ? `${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : String(n));

function IconeStatus({ s }: { s: Passo["status"] }) {
  if (s === "rodando") return <span className="st st-rodando" aria-label="rodando" />;
  if (s === "erro") return <span className="st st-erro" aria-label="erro">!</span>;
  return <span className="st st-ok" aria-label="ok">✓</span>;
}

export function PassoLinha({ p }: { p: Passo }) {
  const t = (p.inTokens ?? 0) + (p.outTokens ?? 0);
  const local = p.etapa === "cerebro" || p.etapa === "guardar" || p.etapa === "web";
  return (
    <li className={`passo passo-${p.status}`}>
      <IconeStatus s={p.status} />
      <div className="passo-corpo">
        <span className="passo-rotulo">{p.rotulo}</span>
        {p.detalhe && <span className="passo-detalhe">{p.detalhe}</span>}
      </div>
      <span className="passo-num" title={local ? "Passo local, não gasta tokens" : `entrada ~${p.inTokens ?? 0} · saída ~${p.outTokens ?? 0}`}>
        {local ? "0 tok" : p.status === "rodando" ? `~${tok(p.inTokens ?? 0)} →` : `${tok(t)} tok`}
        {p.fim && !local ? ` · ${seg(p.fim - p.inicio)}` : ""}
      </span>
    </li>
  );
}

export function RodadaCartao({ r, aberta = true }: { r: Rodada; aberta?: boolean }) {
  const [abrir, setAbrir] = useState(aberta);
  const t = totaisRodada(r);
  return (
    <div className={`rodada rodada-${r.status}`}>
      <button className="rodada-topo" onClick={() => setAbrir((a) => !a)} aria-expanded={abrir}>
        <IconeStatus s={r.status} />
        <span className="rodada-titulo">{r.titulo}</span>
      </button>
      {abrir && <ol className="passos">{r.passos.map((p) => <PassoLinha key={p.id} p={p} />)}</ol>}
      <div className="rodada-rodape">
        {t.chamadas} chamada{t.chamadas === 1 ? "" : "s"} · ~{tok(t.tokens)} tok · {seg(t.ms)}
      </div>
    </div>
  );
}

/** Painel lateral: o que os agentes estão fazendo nesta conversa, ao vivo. */
export function Trajetoria({ services, conversa }: { services: Services; conversa: string }) {
  useAtividades(services);
  const [aberto, setAberto] = useState(true);
  const minhas = services.atividades.lista().filter((r) => r.conversa === conversa);
  const atual = minhas.at(-1);
  const anteriores = minhas.slice(-4, -1).reverse();
  if (!aberto) {
    return (
      <button className="trajetoria-fechada" onClick={() => setAberto(true)} title="Mostrar atividade dos agentes">
        Atividade
      </button>
    );
  }
  return (
    <aside className="trajetoria" aria-label="Atividade dos agentes">
      <header>
        <strong>Agora</strong>
        <button className="fechar" onClick={() => setAberto(false)} aria-label="Esconder atividade">×</button>
      </header>
      {!atual && <p className="ajuda">Mande uma mensagem e acompanhe aqui cada passo: busca no cérebro, quem responde, tokens e tempo.</p>}
      {atual && <RodadaCartao key={atual.id} r={atual} />}
      {anteriores.length > 0 && (
        <>
          <h3>Antes</h3>
          {anteriores.map((r) => <RodadaCartao key={r.id} r={r} aberta={false} />)}
        </>
      )}
    </aside>
  );
}
