import { agentesHoje } from "../core/indicadores";
import { inicioDoDia } from "../core/settings";
import { Avatar } from "./Avatar";
import { Indicadores, kfmt } from "./Indicadores";
import { RodadaCartao } from "./Trajetoria";
import type { Services } from "./services";
import { useAtividades } from "./useAtividades";

/** Painel geral: indicadores, quem trabalhou hoje e as últimas rodadas de todas as conversas. */
export function Painel({ services, onAbrir }: { services: Services; onAbrir: (alvo: string) => void }) {
  useAtividades(services);
  const nome = (id: string) =>
    services.agents.get(id)?.nome ?? ({ memoria: "Memória (/clear e compactação)", visao: "Visão (imagens)", sintetizador: "Síntese", moderador: "Moderador" } as Record<string, string>)[id] ?? id;
  const conversaNome = (k: string) => {
    const se = services.sessoes.lista().find((x) => x.chave === k);
    if (se) return se.titulo;
    if (k.startsWith("conv-direto-")) return nome(k.slice("conv-direto-".length));
    if (k.startsWith("conv-grupo-")) return `#${k.slice("conv-grupo-".length)}`;
    return k === "avulsa" ? "outras" : k;
  };
  const agentes = agentesHoje(services.log.entries(), inicioDoDia());
  const rodadas = [...services.atividades.lista()].reverse().slice(0, 15);

  return (
    <section className="painel painel-dash">
      <h2>Painel</h2>
      <Indicadores services={services} onAbrir={onAbrir} />

      <div className="dash-grid">
        <div className="dash-bloco">
          <h3>Agentes hoje</h3>
          {agentes.length === 0 && <p className="ajuda">Ninguém trabalhou hoje ainda.</p>}
          <ul className="agentes-hoje">
            {agentes.map((a) => (
              <li key={a.agentId}>
                <Avatar id={a.agentId} label={nome(a.agentId)} size={22} />
                <span className="ag-nome">{nome(a.agentId)}</span>
                <span className="ag-num">{a.chamadas}×</span>
                <span className="ag-num">~{kfmt(a.tokens)} tok</span>
                <span className="ag-num">{(a.msMedio / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}s</span>
              </li>
            ))}
          </ul>
          <button className="link" onClick={() => onAbrir("tokens")}>Ver uso de tokens detalhado</button>
        </div>

        <div className="dash-bloco">
          <h3>Últimas rodadas</h3>
          <p className="ajuda">Cada pergunta e o caminho que ela fez nesta sessão.</p>
          {rodadas.length === 0 && <p className="ajuda">Nada nesta sessão ainda.</p>}
          {rodadas.map((r, idx) => (
            <div key={r.id} className="rodada-conversa">
              <small>{conversaNome(r.conversa)} · {new Date(r.inicio).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</small>
              <RodadaCartao r={r} aberta={idx === 0} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
