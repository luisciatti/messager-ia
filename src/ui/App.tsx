import { useCallback, useEffect, useMemo, useState } from "react";
import { AgentForm } from "./AgentForm";
import { Avatar } from "./Avatar";
import { BarraStatus } from "./BarraStatus";
import { ChatView } from "./ChatView";
import { DocsPanel } from "./DocsPanel";
import { BuscaLateral, Explorador } from "./Explorador";
import { Grafo } from "./Grafo";
import { Quadro } from "./Quadro";
import { GroupView } from "./GroupView";
import { IconBook, IconBrain, IconChart, IconChats, IconClose, IconDoc, IconHash, IconMemory, IconMenu, IconMoon, IconPanel, IconSearch, IconSplit, IconSun } from "./icons";
import { MemoryPanel } from "./MemoryPanel";
import { Painel } from "./Painel";
import { PainelInferior } from "./PainelInferior";
import { Paleta, type Comando } from "./Paleta";
import { createServices, type Services } from "./services";
import { aplicarTema, temaSalvo, type Tema } from "./tema";
import { TokensPanel } from "./TokensPanel";
import { Estudo } from "./Estudo";
import { Inicio } from "./Inicio";
import { useSessoes } from "./useSessoes";
import { arquivarAntigas } from "../core/arquivar";
import type { Sessao } from "../core/sessoes";
import { emRodada } from "./services";
import { abrir as abrirAba, substituir, carregar, conversaDaAba, dividir, fechar as fecharAba, remover, salvar, type Workspace } from "./workspace";

type Visao = "explorador" | "busca";
const FIXAS: Record<string, string> = { inicio: "Início", estudo: "Estudo", quadro: "Quadro do cérebro", grafo: "Grafo (rede)", memoria: "Cérebro: lista", painel: "Painel", docs: "Docs", tokens: "Uso de tokens", "novo-agente": "Novo agente" };

export function App() {
  const [services, setServices] = useState<Services | null>(null);
  useEffect(() => {
    createServices().then(setServices);
  }, []);
  if (!services) return <p className="carregando">Carregando…</p>;
  return <Workbench services={services} />;
}

function Workbench({ services }: { services: Services }) {
  const [tick, setTick] = useState(0);
  const valido = useCallback(
    (id: string) =>
      id in FIXAS ||
      (id.startsWith("sessao:") && !!services.sessoes.get(id.slice(7))) ||
      (id.startsWith("grupo:") && services.groups.has(id.slice(6))) ||
      services.agents.get(id)?.papel === "especialista",
    [services, tick],
  );
  const [ws, setWs] = useState<Workspace>(() => carregar(valido));
  const [visao, setVisao] = useState<Visao | null>("explorador");
  const [painel, setPainel] = useState(true);
  const [paleta, setPaleta] = useState(false);
  const [menu, setMenu] = useState(false);
  const [foco, setFoco] = useState<string | undefined>();
  const [tema, setTema] = useState<Tema>(temaSalvo);

  useEffect(() => {
    salvar(ws);
  }, [ws]);
  useSessoes(services);

  // primeira mensagem vinda da tela inicial, entregue à sessão quando ela abrir
  const [iniciais, setIniciais] = useState<Record<string, string>>({});
  const abrirSessao = useCallback((s: Sessao, primeira: string, origem?: string) => {
    if (primeira) setIniciais((x) => ({ ...x, [s.id]: primeira }));
    // criou a partir de uma tela inicial: a sessão ocupa o lugar dela
    setWs((w) => (primeira && origem ? substituir(w, origem, `sessao:${s.id}`) : abrirAba(w, `sessao:${s.id}`)));
    setMenu(false);
  }, []);

  // sessões paradas há 7 dias vão para o cérebro (no máximo 3 por abertura)
  useEffect(() => {
    if (!services.sessoes.paraArquivar().length) return;
    void emRodada(services, "avulsa", "Arquivar sessões paradas há 7 dias", () => arquivarAntigas(services, services.sessoes)).catch(() => undefined);
  }, [services]);

  const abrir = useCallback((id: string, neuronio?: string) => {
    if (neuronio) setFoco(neuronio);
    setWs((w) => abrirAba(w, id));
    setMenu(false);
  }, []);
  const trocarTema = () => {
    const t: Tema = tema === "escuro" ? "claro" : "escuro";
    aplicarTema(t);
    setTema(t);
  };

  const grupoFoco = ws.grupos[ws.foco] ?? ws.grupos[0];
  // conversa "ativa": a do grupo em foco; se ele mostra outra coisa (ex.: grafo), a do outro grupo
  const ativaConversa = [grupoFoco, ...ws.grupos].map((g) => g?.ativa ?? null).find((id) => conversaDaAba(id, (x) => services.sessoes.get(x)?.chave)) ?? null;
  const ativa = ativaConversa ?? grupoFoco?.ativa ?? null;
  const chaveDaSessao = (id: string) => services.sessoes.get(id)?.chave;
  const conversaAtiva = conversaDaAba(ativaConversa, chaveDaSessao);

  const nomeAlvo = (s: Sessao) => (s.alvo.tipo === "grupo" ? `#${services.groups.get(s.alvo.id)?.nome.toLowerCase() ?? s.alvo.id}` : services.agents.get(s.alvo.id)?.nome ?? s.alvo.id);
  const nomeAba = (id: string) => {
    if (FIXAS[id]) return FIXAS[id];
    if (id.startsWith("sessao:")) {
      const se = services.sessoes.get(id.slice(7));
      return se ? `${nomeAlvo(se)} › ${se.titulo.length > 28 ? `${se.titulo.slice(0, 28)}…` : se.titulo}` : "Sessão";
    }
    if (id.startsWith("grupo:")) return services.groups.get(id.slice(6))?.nome.toLowerCase() ?? id;
    return services.agents.get(id)?.nome ?? id;
  };
  const iconeAba = (id: string) => {
    if (id === "inicio") return <span className="inicio-marca-peq">✳</span>;
    if (id.startsWith("sessao:")) {
      const se = services.sessoes.get(id.slice(7));
      if (se?.alvo.tipo === "agente") return <Avatar id={se.alvo.id} label={nomeAlvo(se)} size={14} />;
      return <IconHash />;
    }
    if (id.startsWith("grupo:")) return <IconHash />;
    if (id === "grafo" || id === "quadro") return <IconBrain />;
    if (id === "estudo") return <IconBook />;
    if (id === "memoria") return <IconMemory />;
    if (id === "painel" || id === "tokens") return <IconChart />;
    if (id === "docs") return <IconDoc />;
    if (services.agents.has(id)) return <Avatar id={id} label={nomeAba(id)} size={14} />;
    return null;
  };

  const comandos = useMemo<Comando[]>(() => {
    const lista: Comando[] = [{ id: "inicio", rotulo: "Nova sessão (ADM escolhe o agente)", atalho: "Ctrl+N", executar: () => abrir("inicio") }];
    for (const se of [...services.sessoes.lista()].sort((a, b) => b.atualizadaEm - a.atualizadaEm).slice(0, 60)) {
      lista.push({ id: `s-${se.id}`, rotulo: `${nomeAlvo(se)} › ${se.titulo}`, dica: `${se.projeto ? `📁 ${se.projeto} · ` : ""}${se.arquivada ? "arquivada" : "sessão"}`, executar: () => abrir(`sessao:${se.id}`) });
    }
    for (const g of services.groups.values()) lista.push({ id: `g-${g.id}`, rotulo: `Nova sessão no #${g.nome.toLowerCase()}`, dica: "canal", executar: () => abrir(`grupo:${g.id}`) });
    for (const a of services.agents.values()) if (a.papel === "especialista") lista.push({ id: `a-${a.id}`, rotulo: `Nova sessão com ${a.nome}`, dica: a.skills.join(", "), executar: () => abrir(a.id) });
    if (conversaAtiva) {
      lista.push({ id: "clear", rotulo: "/clear: arquivar no cérebro e limpar a conversa", dica: nomeAba(ativa!), executar: () => window.dispatchEvent(new CustomEvent("messager-comando", { detail: { conversa: conversaAtiva, comando: "clear" } })) });
      lista.push({ id: "doc", rotulo: "/doc: gerar doc do assunto atual", dica: nomeAba(ativa!), executar: () => window.dispatchEvent(new CustomEvent("messager-comando", { detail: { conversa: conversaAtiva, comando: "doc" } })) });
    }
    lista.push(
      { id: "quadro", rotulo: "Abrir quadro do cérebro", executar: () => abrir("quadro") },
      { id: "grafo", rotulo: "Abrir grafo do cérebro (rede)", executar: () => abrir("grafo") },
      { id: "estudo", rotulo: "Estudar: revisar cartões", dica: "revisão espaçada", executar: () => abrir("estudo") },
      { id: "lista", rotulo: "Abrir cérebro em lista e núcleo do ambiente", executar: () => abrir("memoria") },
      { id: "painel", rotulo: "Abrir painel dos agentes", executar: () => abrir("painel") },
      { id: "docs", rotulo: "Abrir docs", executar: () => abrir("docs") },
      { id: "tokens", rotulo: "Abrir uso de tokens e meta diária", executar: () => abrir("tokens") },
      { id: "novo", rotulo: "Criar novo agente", executar: () => abrir("novo-agente") },
      { id: "dividir", rotulo: ws.grupos.length > 1 ? "Juntar a tela dividida" : "Dividir a tela", atalho: "Ctrl+\\", executar: () => setWs(dividir) },
      { id: "painel-inf", rotulo: painel ? "Esconder painel de atividade" : "Mostrar painel de atividade", atalho: "Ctrl+J", executar: () => setPainel((p) => !p) },
      { id: "lateral", rotulo: visao ? "Esconder barra lateral" : "Mostrar barra lateral", atalho: "Ctrl+B", executar: () => setVisao((v) => (v ? null : "explorador")) },
      { id: "busca", rotulo: "Buscar no cérebro e nas conversas", atalho: "Ctrl+Shift+F", executar: () => setVisao("busca") },
      { id: "tema", rotulo: tema === "escuro" ? "Usar tema claro" : "Usar tema escuro", executar: trocarTema },
    );
    return lista;
  }, [services, tick, conversaAtiva, ativa, ws.grupos.length, painel, visao, tema]);

  // atalhos de teclado
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "k" || k === "p") { e.preventDefault(); setPaleta(true); }
      else if (k === "n" && e.altKey === false && e.shiftKey === false) { e.preventDefault(); setWs((w) => abrirAba(w, "inicio")); }
      else if (k === "j") { e.preventDefault(); setPainel((p) => !p); }
      else if (k === "b") { e.preventDefault(); setVisao((v) => (v ? null : "explorador")); }
      else if (k === "\\") { e.preventDefault(); setWs(dividir); }
      else if (e.shiftKey && k === "f") { e.preventDefault(); setVisao("busca"); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const conteudo = (id: string) => {
    if (id === "inicio") return <Inicio services={services} alvo={null} abrirSessao={(s, t) => abrirSessao(s, t, id)} />;
    if (id.startsWith("sessao:")) {
      const se = services.sessoes.get(id.slice(7));
      if (!se) return null;
      const usar = () => setIniciais((x) => { const n = { ...x }; delete n[se.id]; return n; });
      if (se.alvo.tipo === "grupo") {
        const g = services.groups.get(se.alvo.id);
        return g ? <GroupView key={id} services={services} group={g} chave={se.chave} sessao={se} inicial={iniciais[se.id]} onInicialUsado={usar} /> : null;
      }
      const ag = services.agents.get(se.alvo.id);
      return ag ? (
        <ChatView
          key={id} services={services} agent={ag} chave={se.chave} sessao={se} inicial={iniciais[se.id]} onInicialUsado={usar}
          onRemovido={() => { setTick((t) => t + 1); setWs((w) => remover(remover(w, id), ag.id)); }}
        />
      ) : null;
    }
    if (id === "quadro") return <section className="quadro-painel"><Quadro services={services} foco={foco} abrir={abrir} /></section>;
    if (id === "grafo") return <section className="painel"><Grafo services={services} foco={foco} abrirQuadro={(n) => abrir("quadro", n)} /></section>;
    if (id === "estudo") return <Estudo services={services} />;
    if (id === "memoria") return <MemoryPanel services={services} inicial="lista" />;
    if (id === "painel") return <Painel services={services} onAbrir={(x) => abrir(x === "memoria" || x === "grafo" ? "quadro" : x)} />;
    if (id === "tokens") return <TokensPanel services={services} />;
    if (id === "docs") return <DocsPanel services={services} />;
    if (id === "novo-agente")
      return <AgentForm services={services} onCriado={(novo) => { setTick((t) => t + 1); setWs((w) => abrirAba(fecharAba(w, w.foco, "novo-agente"), novo)); }} />;
    if (id.startsWith("grupo:")) {
      return services.groups.has(id.slice(6)) ? <Inicio key={id} services={services} alvo={{ tipo: "grupo", id: id.slice(6) }} abrirSessao={(s, t) => abrirSessao(s, t, id)} /> : null;
    }
    return services.agents.has(id) ? <Inicio key={id} services={services} alvo={{ tipo: "agente", id }} abrirSessao={(s, t) => abrirSessao(s, t, id)} /> : null;
  };

  const botaoAtividade = (v: Visao, rotulo: string, icone: React.ReactNode) => (
    <button className={`vs-ab ${visao === v ? "ativo" : ""}`} onClick={() => setVisao((x) => (x === v ? null : v))} aria-label={rotulo} title={rotulo} aria-pressed={visao === v}>
      {icone}
    </button>
  );

  return (
    <div className={`vs-app ${visao ? "" : "sem-lateral"} ${menu ? "menu-aberto" : ""}`}>
      <nav className="vs-atividade" aria-label="Barra de atividades">
        {botaoAtividade("explorador", "Explorador (Ctrl+B)", <IconChats />)}
        {botaoAtividade("busca", "Buscar no cérebro e nas conversas (Ctrl+Shift+F)", <IconSearch />)}
        <button className="vs-ab" onClick={() => abrir("quadro")} aria-label="Quadro do cérebro" title="Quadro do cérebro"><IconBrain /></button>
        <button className="vs-ab" onClick={() => abrir("estudo")} aria-label="Estudo" title="Estudo (revisão espaçada)"><IconBook /></button>
        <button className="vs-ab" onClick={() => abrir("painel")} aria-label="Painel dos agentes" title="Painel dos agentes"><IconChart /></button>
        <button className="vs-ab" onClick={() => abrir("docs")} aria-label="Docs" title="Docs"><IconDoc /></button>
        <span className="vs-ab-espaco" />
        <button className="vs-ab" onClick={trocarTema} aria-label={tema === "escuro" ? "Usar tema claro" : "Usar tema escuro"} title={tema === "escuro" ? "Tema claro" : "Tema escuro"}>
          {tema === "escuro" ? <IconSun /> : <IconMoon />}
        </button>
      </nav>

      {visao && (
        <aside className="vs-lateral" aria-label={visao === "busca" ? "Busca" : "Explorador"}>
          {visao === "busca" ? <BuscaLateral services={services} abrir={abrir} /> : <Explorador services={services} ativa={grupoFoco?.ativa ?? null} abrir={abrir} />}
        </aside>
      )}

      <main className="vs-editor">
        <button className="vs-menu" onClick={() => setMenu((m) => !m)} aria-label="Abrir menu"><IconMenu /></button>
        <div className={`vs-grupos ${ws.grupos.length > 1 ? "dividido" : ""}`}>
          {ws.grupos.map((g, gi) => (
            <section key={gi} className={`vs-grupo ${gi === ws.foco ? "foco" : ""}`} onMouseDown={() => gi !== ws.foco && setWs((w) => ({ ...w, foco: gi }))}>
              <div className="vs-abas" role="tablist">
                {g.abas.map((id) => (
                  <div key={id} className={`vs-aba ${g.ativa === id ? "ativa" : ""}`} role="tab" aria-selected={g.ativa === id}>
                    <button className="vs-aba-nome" onClick={() => setWs((w) => abrirAba(w, id, gi))} title={nomeAba(id)}>
                      {iconeAba(id)} {nomeAba(id)}
                    </button>
                    <button className="vs-aba-fechar" onClick={() => setWs((w) => fecharAba(w, gi, id))} aria-label={`Fechar ${nomeAba(id)}`}>
                      <IconClose />
                    </button>
                  </div>
                ))}
                <span className="vs-abas-espaco" />
                {gi === ws.grupos.length - 1 && (
                  <>
                    <button className="vs-icone" onClick={() => setWs(dividir)} aria-label="Dividir a tela (Ctrl+\)" title="Dividir a tela (Ctrl+\)"><IconSplit /></button>
                    <button className={`vs-icone ${painel ? "ligado" : ""}`} onClick={() => setPainel((p) => !p)} aria-label="Painel de atividade (Ctrl+J)" title="Painel de atividade (Ctrl+J)"><IconPanel /></button>
                  </>
                )}
              </div>
              <div className="vs-conteudo">
                {g.ativa ? conteudo(g.ativa) : (
                  <div className="vs-boas-vindas">
                    <IconBrain />
                    <h2>Messager de IA</h2>
                    <p>Abra uma conversa no explorador ou use <kbd>Ctrl+K</kbd>.</p>
                  </div>
                )}
              </div>
            </section>
          ))}
        </div>
        {painel && <PainelInferior services={services} conversa={conversaAtiva} fecharPainel={() => setPainel(false)} />}
      </main>

      <BarraStatus services={services} abrir={abrir} paleta={() => setPaleta(true)} />
      {paleta && (
        <Paleta services={services} comandos={comandos} abrirNeuronio={(n) => abrir("quadro", n)} fechar={() => setPaleta(false)} />
      )}
      {menu && <div className="sombra" onClick={() => setMenu(false)} />}
    </div>
  );
}
