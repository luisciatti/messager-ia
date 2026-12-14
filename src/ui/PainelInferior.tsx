import { useEffect, useRef, useState } from "react";
import { totaisRodada, type Rodada } from "../core/atividade";
import { IconClose } from "./icons";
import type { Services } from "./services";
import { useAtividades } from "./useAtividades";

const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR");
const seg = (ms: number) => (ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1).replace(".", ",")}s`);

function Linhas({ rodadas, nome }: { rodadas: readonly Rodada[]; nome: (k: string) => string }) {
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fim.current?.scrollIntoView({ block: "end" });
  }, [rodadas]);
  if (!rodadas.length) return <p className="vs-log-vazio">Nada ainda. Mande uma mensagem e acompanhe aqui cada passo dos agentes.</p>;
  return (
    <div className="vs-log">
      {rodadas.map((r) => {
        const t = totaisRodada(r);
        return (
          <div key={r.id} className="vs-log-rodada">
            <div className="vs-log-cab">
              <span className="vs-log-hora">[{hora(r.inicio)}]</span> <span className="vs-log-conv">{nome(r.conversa)}</span> {r.titulo}
            </div>
            {r.passos.map((p) => {
              const local = p.etapa === "cerebro" || p.etapa === "guardar" || p.etapa === "web";
              const tok = (p.inTokens ?? 0) + (p.outTokens ?? 0);
              return (
                <div key={p.id} className={`vs-log-linha vs-log-${p.status}`}>
                  <span className="vs-log-icone">{p.status === "rodando" ? "…" : p.status === "erro" ? "✗" : "✓"}</span>
                  {p.rotulo}
                  {p.detalhe && <span className="vs-log-det"> ({p.detalhe})</span>}
                  <span className="vs-log-num">
                    {local ? "0 tok" : p.status === "rodando" ? `~${p.inTokens ?? 0} tok →` : `${tok} tok`}
                    {p.fim && !local ? ` · ${seg(p.fim - p.inicio)}` : ""}
                  </span>
                </div>
              );
            })}
            {r.status !== "rodando" && (
              <div className="vs-log-total">
                └ {t.chamadas} chamada(s) · ~{t.tokens} tok · {seg(t.ms)}
              </div>
            )}
          </div>
        );
      })}
      <div ref={fim} />
    </div>
  );
}

/** Painel inferior (como o terminal): atividade da conversa ativa e saída de tudo. */
export function PainelInferior({ services, conversa, fecharPainel }: { services: Services; conversa: string | null; fecharPainel: () => void }) {
  useAtividades(services);
  const [aba, setAba] = useState<"atividade" | "saida">("atividade");
  const nome = (k: string) => {
    const se = services.sessoes.lista().find((x) => x.chave === k);
    if (se) return se.titulo;
    if (k === "inicio") return "ADM";
    if (k.startsWith("conv-direto-")) return services.agents.get(k.slice(12))?.nome ?? k.slice(12);
    if (k.startsWith("conv-grupo-")) return `#${k.slice(11)}`;
    return "outras";
  };
  const todas = services.atividades.lista();
  const lista = aba === "saida" ? todas.slice(-30) : todas.filter((r) => r.conversa === conversa).slice(-10);
  return (
    <section className="vs-painel" aria-label="Painel">
      <header className="vs-painel-abas" role="tablist">
        <button role="tab" aria-selected={aba === "atividade"} className={aba === "atividade" ? "ativa" : ""} onClick={() => setAba("atividade")}>
          Atividade
        </button>
        <button role="tab" aria-selected={aba === "saida"} className={aba === "saida" ? "ativa" : ""} onClick={() => setAba("saida")}>
          Saída
        </button>
        <span className="vs-painel-dica">{aba === "atividade" ? (conversa ? nome(conversa) : "abra uma conversa") : "todas as conversas desta sessão"}</span>
        <button className="vs-icone" onClick={fecharPainel} aria-label="Fechar painel (Ctrl+J)" title="Fechar painel (Ctrl+J)">
          <IconClose />
        </button>
      </header>
      <Linhas rodadas={lista} nome={nome} />
    </section>
  );
}
