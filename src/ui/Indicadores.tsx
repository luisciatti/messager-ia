import { useEffect, useState } from "react";
import { estatisticas } from "../core/cerebro";
import { loadFeedback, type FeedbackItem } from "../core/feedback";
import { calcIndicadores, tokensPorHora } from "../core/indicadores";
import { inicioDoDia } from "../core/settings";
import type { Services } from "./services";

export const kfmt = (n: number) => (n >= 1000 ? `${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : String(n));

/** Faixa de indicadores no topo (0 tokens). */
export function Indicadores({ services, onAbrir }: { services: Services; onAbrir?: (alvo: "tokens" | "memoria" | "painel") => void }) {
  const [, setV] = useState(0);
  const [votos, setVotos] = useState<FeedbackItem[]>([]);
  const [cer, setCer] = useState({ neuronios: 0, ligacoes: 0 });

  useEffect(() => {
    const atualizar = () => {
      setV((x) => x + 1);
      void loadFeedback(services.storage).then(setVotos).catch(() => undefined);
      void services.memory.loadCerebro().then((c) => setCer(estatisticas(c))).catch(() => undefined);
    };
    atualizar();
    const a = services.log.subscribe(atualizar);
    const b = services.atividades.subscribe(() => setV((x) => x + 1));
    return () => {
      a();
      b();
    };
  }, [services]);

  const horas = tokensPorHora(services.log.entries(), Date.now(), 12);
  const maxH = Math.max(1, ...horas);
  const i = calcIndicadores(services.log.entries(), inicioDoDia(), services.config.metaDiaria, votos);
  const nivel = i.pctMeta >= 1 ? "estourado" : i.pctMeta >= 0.8 ? "alerta" : "ok";
  const rodando = services.atividades.lista().some((r) => r.status === "rodando");

  return (
    <div className="indicadores" role="group" aria-label="Indicadores">
      <button className={`kpi kpi-${nivel}`} onClick={() => onAbrir?.("tokens")} title="Tokens estimados hoje contra a meta diária">
        <span className="kpi-rotulo">Tokens hoje</span>
        <span className="kpi-valor">{kfmt(i.tokensHoje)}</span>
        <span className="kpi-sub">{Math.round(i.pctMeta * 100)}% de {kfmt(i.meta)}</span>
        <svg className="kpi-spark" viewBox="0 0 120 18" preserveAspectRatio="none" aria-hidden="true">
          {horas.map((h, n) => {
            const alt = h ? Math.max(2, (h / maxH) * 18) : 1;
            return <rect key={n} className={n === horas.length - 1 ? "agora" : ""} x={n * 10 + 1} y={18 - alt} width={8} height={alt} rx={1} />;
          })}
        </svg>
      </button>
      <button className="kpi" onClick={() => onAbrir?.("painel")} title="Chamadas ao Claude hoje">
        <span className="kpi-rotulo">Chamadas</span>
        <span className="kpi-valor">{i.chamadasHoje}</span>
        <span className="kpi-sub">{i.falhasHoje ? `${i.falhasHoje} falha(s)` : rodando ? "agentes trabalhando…" : "sem falhas"}</span>
      </button>
      <button className="kpi" onClick={() => onAbrir?.("painel")} title="Tempo médio das respostas de hoje">
        <span className="kpi-rotulo">Tempo médio</span>
        <span className="kpi-valor">{i.msResposta === null ? "–" : `${(i.msResposta / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}s`}</span>
        <span className="kpi-sub">por resposta</span>
      </button>
      <button className="kpi" onClick={() => onAbrir?.("tokens")} title="Votos 👍/👎 dos últimos 7 dias">
        <span className="kpi-rotulo">Aprovação</span>
        <span className="kpi-valor">{i.aprovacao === null ? "–" : `${Math.round(i.aprovacao * 100)}%`}</span>
        <span className="kpi-sub">{i.votos} voto(s) em 7 dias</span>
      </button>
      <button className="kpi" onClick={() => onAbrir?.("memoria")} title="Tamanho do cérebro">
        <span className="kpi-rotulo">Cérebro</span>
        <span className="kpi-valor">{cer.neuronios}</span>
        <span className="kpi-sub">{cer.ligacoes} ligações</span>
      </button>
    </div>
  );
}
