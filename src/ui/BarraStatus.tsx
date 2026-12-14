import { useEffect, useState } from "react";
import { estatisticas } from "../core/cerebro";
import { carregarCartoes, pendentes } from "../core/estudo";
import { loadFeedback, type FeedbackItem } from "../core/feedback";
import { calcIndicadores } from "../core/indicadores";
import { inicioDoDia } from "../core/settings";
import type { Services } from "./services";
import { useAtividades } from "./useAtividades";

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : String(n));

/** Barra de status (como a do VS Code): os indicadores medidos, sempre à vista. 0 tokens. */
export function BarraStatus({ services, abrir, paleta }: { services: Services; abrir: (id: string) => void; paleta: () => void }) {
  useAtividades(services);
  const [, setV] = useState(0);
  const [votos, setVotos] = useState<FeedbackItem[]>([]);
  const [cer, setCer] = useState({ neuronios: 0, ligacoes: 0 });
  const [revisar, setRevisar] = useState(0);
  useEffect(() => {
    const atualizar = () => {
      setV((x) => x + 1);
      void loadFeedback(services.storage).then(setVotos).catch(() => undefined);
      void services.memory.loadCerebro().then((c) => setCer(estatisticas(c))).catch(() => undefined);
      void carregarCartoes(services.storage).then((c) => setRevisar(pendentes(c).length)).catch(() => undefined);
    };
    atualizar();
    return services.log.subscribe(atualizar);
  }, [services]);

  const i = calcIndicadores(services.log.entries(), inicioDoDia(), services.config.metaDiaria, votos);
  const nivel = i.pctMeta >= 1 ? "estourado" : i.pctMeta >= 0.8 ? "alerta" : "ok";
  const rodando = services.atividades.lista().some((r) => r.status === "rodando");
  const mock = services.client.mode === "mock";

  return (
    <footer className="vs-status">
      <span className={`vs-st ${mock ? "vs-st-mock" : ""}`} title={mock ? "Fora do artifact as respostas são de teste e não gastam tokens. Abra o artifact no claude.ai para usar o Claude." : "Usando sua assinatura do Claude"}>
        ● {mock ? "Modo simulado" : "Claude conectado"}
      </span>
      {rodando && <span className="vs-st vs-st-rodando">⟳ agentes trabalhando…</span>}
      <button className={`vs-st vs-st-${nivel}`} onClick={() => abrir("tokens")} title="Tokens estimados hoje contra a meta diária">
        {k(i.tokensHoje)} / {k(i.meta)} tok
      </button>
      <button className="vs-st" onClick={() => abrir("painel")} title="Chamadas e tempo médio de resposta hoje">
        {i.chamadasHoje} chamadas{i.msResposta !== null ? ` · ${(i.msResposta / 1000).toFixed(1).replace(".", ",")}s` : ""}
        {i.falhasHoje ? ` · ${i.falhasHoje} falha(s)` : ""}
      </button>
      <button className="vs-st" onClick={() => abrir("quadro")} title="Tamanho do cérebro">
        🧠 {cer.neuronios} · {cer.ligacoes} lig.
      </button>
      {revisar > 0 && (
        <button className="vs-st" onClick={() => abrir("estudo")} title="Cartões de estudo para revisar">📚 {revisar} para revisar</button>
      )}
      {i.aprovacao !== null && (
        <button className="vs-st" onClick={() => abrir("tokens")} title="Votos 👍/👎 dos últimos 7 dias">
          👍 {Math.round(i.aprovacao * 100)}%
        </button>
      )}
      <button className="vs-st vs-st-direita" onClick={paleta} title="Paleta de comandos">
        Ctrl+K comandos
      </button>
    </footer>
  );
}
