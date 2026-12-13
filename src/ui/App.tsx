import { useEffect, useMemo, useState } from "react";
import { Avatar } from "./Avatar";
import { ChatView } from "./ChatView";
import { GroupView } from "./GroupView";
import { IconChart, IconDoc, IconHash, IconMemory, IconMenu } from "./icons";
import { DocsPanel } from "./DocsPanel";
import { AgentForm } from "./AgentForm";
import { MemoryPanel } from "./MemoryPanel";
import { createServices, metaHoje, type Services } from "./services";
import { TokensPanel } from "./TokensPanel";
import { Painel } from "./Painel";
import { Indicadores } from "./Indicadores";
import { aplicarTema, temaSalvo, type Tema } from "./tema";

export function App() {
  const [services, setServices] = useState<Services | null>(null);
  const [selecionado, setSelecionado] = useState("grupo:cloud");
  const [menuAberto, setMenuAberto] = useState(false);
  const [tick, setTick] = useState(0);
  const [tema, setTema] = useState<Tema>(temaSalvo);
  const trocarTema = () => {
    const t: Tema = tema === "escuro" ? "claro" : "escuro";
    aplicarTema(t);
    setTema(t);
  };

  useEffect(() => {
    createServices().then(setServices);
  }, []);

  // Atualiza o medidor da meta a cada nova chamada registrada.
  useEffect(() => (services ? services.log.subscribe(() => setTick((t) => t + 1)) : undefined), [services]);

  const contatos = useMemo(
    () => (services ? [...services.agents.values()].filter((a) => a.papel === "especialista") : []),
    // tick: recalcula quando um agente é criado ou removido
    [services, tick],
  );

  if (!services) return <p className="carregando">Carregando…</p>;

  const ir = (id: string) => {
    setSelecionado(id);
    setMenuAberto(false);
  };
  const item = (id: string) => `item ${selecionado === id ? "ativo" : ""}`;
  const grupoId = selecionado.startsWith("grupo:") ? selecionado.slice(6) : null;
  const agente = services.agents.get(selecionado);
  const mock = services.client.mode === "mock";
  const meta = metaHoje(services);
  const k = (n: number) => (n >= 1000 ? `${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : String(n));

  let principal;
  if (selecionado === "painel") principal = <Painel services={services} onAbrir={ir} />;
  else if (selecionado === "memoria") principal = <MemoryPanel services={services} />;
  else if (selecionado === "tokens") principal = <TokensPanel services={services} />;
  else if (selecionado === "docs") principal = <DocsPanel services={services} />;
  else if (selecionado === "novo-agente")
    principal = (
      <AgentForm
        services={services}
        onCriado={(id) => {
          setTick((t) => t + 1);
          ir(id);
        }}
      />
    );
  else if (grupoId && services.groups.has(grupoId)) principal = <GroupView key={selecionado} services={services} group={services.groups.get(grupoId)!} />;
  else
    principal = (
      <ChatView
        key={(agente ?? contatos[0]).id}
        services={services}
        agent={agente ?? contatos[0]}
        onRemovido={() => {
          setTick((t) => t + 1);
          ir("grupo:cloud");
        }}
      />
    );

  return (
    <div className={`app ${menuAberto ? "menu-aberto" : ""}`}>
      <aside className="lateral">
        <header className="espaco">
          <div className="espaco-topo">
            <strong>Messager de IA</strong>
            <button className="tema-botao" onClick={trocarTema} aria-label={tema === "escuro" ? "Usar tema claro" : "Usar tema escuro"} title={tema === "escuro" ? "Tema claro" : "Tema escuro"}>
              {tema === "escuro" ? "☀" : "☾"}
            </button>
          </div>
          <small>
            <span className={`ponto ${mock ? "ponto-mock" : ""}`} /> {mock ? "Modo simulado" : "Claude conectado"}
          </small>
        </header>

        <nav>
          <button className={item("painel")} onClick={() => ir("painel")}>
            <IconChart /> Painel
          </button>
          <button className={item("memoria")} onClick={() => ir("memoria")}>
            <IconMemory /> Cérebro
          </button>
          <button className={item("docs")} onClick={() => ir("docs")}>
            <IconDoc /> Docs
          </button>
          <button className={item("tokens")} onClick={() => ir("tokens")}>
            <IconChart /> Uso de tokens
          </button>
          <button className={`medidor medidor-${meta.nivel}`} onClick={() => ir("tokens")} title="Uso de hoje contra a meta diária">
            <span className="medidor-barra"><span style={{ width: `${Math.min(100, meta.pct * 100)}%` }} /></span>
            <small>Hoje ~{k(meta.usado)} de {k(meta.meta)}</small>
          </button>

          <h2>Canais</h2>
          {[...services.groups.values()].map((g) => (
            <button key={g.id} className={item(`grupo:${g.id}`)} onClick={() => ir(`grupo:${g.id}`)}>
              <IconHash /> {g.nome.toLowerCase()}
            </button>
          ))}

          <h2>Mensagens diretas</h2>
          {contatos.map((a) => (
            <button key={a.id} className={item(a.id)} onClick={() => ir(a.id)}>
              <span className="dm-avatar">
                <Avatar id={a.id} label={a.nome} size={20} />
                <span className="online" />
              </span>
              {a.nome}
            </button>
          ))}
          <button className={item("novo-agente")} onClick={() => ir("novo-agente")}>
            <span className="mais">+</span> Novo agente
          </button>
        </nav>
      </aside>

      <main className="principal">
        <button className="abrir-menu" onClick={() => setMenuAberto((m) => !m)} aria-label="Abrir menu">
          <IconMenu />
        </button>
        {mock && (
          <p className="faixa faixa-mock">
            Modo simulado: fora do artifact as respostas são de teste e não gastam tokens. Para o Claude de verdade, abra o
            artifact no claude.ai.
          </p>
        )}
        {(grupoId || (!["painel", "memoria", "tokens", "docs", "novo-agente"].includes(selecionado))) && (
          <Indicadores services={services} onAbrir={ir} />
        )}
        {principal}
      </main>
      {menuAberto && <div className="sombra" onClick={() => setMenuAberto(false)} />}
    </div>
  );
}
