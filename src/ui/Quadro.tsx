/**
 * Quadro do cérebro: cartões por assunto, estilo Excalidraw.
 * Para achar as coisas com o quadro grande (tudo local, 0 tokens):
 * busca (Ctrl+F) que apaga o resto e leva até o item, visão geral com um bloco
 * por grupo, foco nos vizinhos de 2 passos, filtros por tipo, agente e período,
 * e os "novos desde a última visita".
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { removerNeuronio, TIPOS, unirNeuronios, vizinhos, type Cerebro, type TipoNeuronio } from "../core/cerebro";
import {
  aplicarMudancas,
  buscarNoQuadro,
  estadoVazio,
  filtroAtivo,
  ID_CARTAO,
  ID_MOLDURA,
  layoutFoco,
  layoutGeral,
  layoutQuadro,
  organizarGrupos,
  parecidos,
  visaoGeral,
  type ElementoDesenho,
  type EstadoQuadro,
  type Filtro,
  type Layout,
} from "../core/quadro";
import type { Cena } from "./QuadroCanvas";
import type { Services } from "./services";

const QuadroCanvas = lazy(() => import("./QuadroCanvas"));
const CHAVE = "quadro";
const DIA = 86_400_000;
/** Acima disso o quadro abre na visão geral. */
export const GERAL_A_PARTIR = 80;

const ROTULO: Record<TipoNeuronio, string> = {
  ambiente: "Ambiente", decisao: "Decisão", problema: "Problema", conceito: "Conceito", aprendido: "Aprendido", doc: "Doc", nota: "Nota",
};
type Periodo = "tudo" | "novos" | "7" | "30";
type Modo = "geral" | "detalhe";

export function Quadro({ services, foco, abrir }: { services: Services; foco?: string; abrir: (id: string, neuronio?: string) => void }) {
  const [cerebro, setCerebro] = useState<Cerebro | null>(null);
  const [estado, setEstado] = useState<EstadoQuadro | null>(null);
  const estadoRef = useRef<EstadoQuadro | null>(null);
  const [estrutura, setEstrutura] = useState(0);
  const [novosDesde, setNovosDesde] = useState(0);
  const [modo, setModo] = useState<Modo>("detalhe");
  const [focoEm, setFocoEm] = useState<string | null>(null);
  const [tipos, setTipos] = useState<Set<TipoNeuronio>>(new Set(TIPOS));
  const [agente, setAgente] = useState("");
  const [periodo, setPeriodo] = useState<Periodo>("tudo");
  const [automaticas, setAutomaticas] = useState(false);
  const [busca, setBusca] = useState("");
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [verParecidos, setVerParecidos] = useState(false);
  const [unirCom, setUnirCom] = useState("");
  const [irPara, setIrPara] = useState<{ ids: string[]; pedido: number } | null>(null);
  const [escuro, setEscuro] = useState(document.documentElement.dataset.theme !== "light");
  const campoBusca = useRef<HTMLInputElement>(null);
  const salvarEspera = useRef<number | undefined>(undefined);

  useEffect(() => {
    const obs = new MutationObserver(() => setEscuro(document.documentElement.dataset.theme !== "light"));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  const gravar = useCallback(
    (e: EstadoQuadro, estrutural: boolean) => {
      estadoRef.current = e;
      setEstado(e);
      if (estrutural) setEstrutura((v) => v + 1);
      window.clearTimeout(salvarEspera.current);
      salvarEspera.current = window.setTimeout(() => void services.storage.set(CHAVE, e), 600);
    },
    [services],
  );

  // carrega; o que entrou no cérebro desde a última visita fica marcado como novo
  useEffect(() => {
    let vivo = true;
    void Promise.all([services.memory.loadCerebro(), services.storage.get<EstadoQuadro>(CHAVE)]).then(([c, salvo]) => {
      if (!vivo) return;
      const antes = salvo?.versao === 1 ? salvo : estadoVazio();
      setNovosDesde(antes.vistoEm || 0);
      const e = { ...organizarGrupos(c, antes), vistoEm: Date.now() };
      setCerebro(c);
      setModo(antes.modo ?? (c.neuronios.length > GERAL_A_PARTIR ? "geral" : "detalhe"));
      gravar(e, true);
    });
    const parar = services.memory.onCerebro((c) => {
      setCerebro(c);
      const atual = estadoRef.current;
      if (atual) gravar(organizarGrupos(c, atual), true);
    });
    return () => {
      vivo = false;
      parar();
    };
  }, [services, gravar]);

  // aberto a partir de um neurônio (paleta, explorador): leva até ele
  useEffect(() => {
    if (!foco || !estado) return;
    setFocoEm(null);
    setModo("detalhe");
    limparFiltros();
    setSel(foco);
    setIrPara({ ids: [ID_CARTAO + foco], pedido: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco, !!estado]);

  const filtro: Filtro = useMemo(() => {
    const desde = periodo === "novos" ? novosDesde || 1 : periodo === "7" ? Date.now() - 7 * DIA : periodo === "30" ? Date.now() - 30 * DIA : undefined;
    return { tipos: tipos.size < TIPOS.length ? tipos : undefined, agente: agente || undefined, desde };
  }, [tipos, agente, periodo, novosDesde]);
  const filtrado = filtroAtivo(filtro);

  const resultado = useMemo(() => (cerebro && estado ? buscarNoQuadro(cerebro, estado, busca) : { neuronios: [], grupos: [] }), [cerebro, estado, busca]);
  const destaque = useMemo(() => {
    if (!cerebro || !estado || !busca.trim()) return null;
    // na busca, os 30 mais relevantes ficam acesos; o resto apaga (o layout não mexe)
    const ids = new Set(buscarNoQuadro(cerebro, estado, busca, 30).neuronios.map((n) => n.id));
    for (const g of resultado.grupos) for (const [n, gg] of Object.entries(estado.grupoDe)) if (gg === g.id) ids.add(n);
    if (modo === "geral" && !focoEm) return new Set([...ids].map((n) => estado.grupoDe[n]).filter(Boolean));
    return ids;
  }, [cerebro, estado, busca, resultado, modo, focoEm]);

  const layoutRef = useRef<Layout | null>(null);
  const cena: Cena | null = useMemo(() => {
    const e = estadoRef.current;
    if (!cerebro || !e) return null;
    if (focoEm && cerebro.neuronios.some((n) => n.id === focoEm)) {
      layoutRef.current = null;
      return { modo: "foco", layout: layoutFoco(cerebro, focoEm, { novosDesde }), destaque: null, desenhos: [], centro: focoEm };
    }
    if (modo === "geral") return null;
    const layout = layoutQuadro(cerebro, e, filtro, { novosDesde, automaticas });
    layoutRef.current = filtrado ? null : layout; // mudanças no desenho só valem no quadro completo
    return { modo: "detalhe", layout, destaque, desenhos: e.desenhos };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cerebro, estrutura, modo, focoEm, filtro, automaticas, destaque, novosDesde]);

  // visão geral: grade de grupos (HTML: legível com qualquer tamanho e nem carrega o desenho)
  const geral = useMemo(() => {
    if (!cerebro || !estado || modo !== "geral" || focoEm) return null;
    const g = layoutGeral(visaoGeral(cerebro, estado, filtro, novosDesde));
    const nomes = new Map(g.blocos.map((b) => [b.id, b.nome]));
    const ligados = new Map<string, { nome: string; qtd: number }[]>();
    for (const l of g.ligacoes) {
      for (const [x, y] of [[l.de, l.para], [l.para, l.de]]) {
        if (!ligados.has(x)) ligados.set(x, []);
        ligados.get(x)!.push({ nome: nomes.get(y) ?? "", qtd: l.qtd });
      }
    }
    const blocos = destaque ? [...g.blocos].sort((a, b) => Number(destaque.has(b.id)) - Number(destaque.has(a.id))) : g.blocos;
    return { blocos, ligados };
  }, [cerebro, estado, modo, focoEm, filtro, novosDesde, destaque]);
  const versao = `${estrutura}|${modo}|${focoEm}|${JSON.stringify([...(filtro.tipos ?? [])])}|${agente}|${periodo}|${automaticas}|${[...(destaque ?? [])].join(",")}|${cerebro?.neuronios.length}|${cerebro?.ligacoes.length}`;

  const baseRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const onDesenhado = useCallback((b: Map<string, { x: number; y: number }>) => (baseRef.current = b), []);
  const onMudancas = useCallback(
    (els: readonly ElementoDesenho[]) => {
      const e = estadoRef.current;
      const l = layoutRef.current;
      if (!e || !l) return;
      const r = aplicarMudancas(e, els, l, baseRef.current);
      if (r.mudou) gravar(r.estado, r.estrutural);
    },
    [gravar],
  );

  const onSelecao = useCallback(
    (id: string | null) => {
      if (!id) return setSel(null);
      if (id.startsWith(ID_CARTAO)) return setSel(id.slice(ID_CARTAO.length));
    },
    [],
  );

  // Ctrl+F vai para a busca do quadro
  useEffect(() => {
    const f = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "f") {
        ev.preventDefault();
        ev.stopPropagation();
        campoBusca.current?.focus();
        setBuscaAberta(true);
      }
    };
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, []);

  function limparFiltros() {
    setTipos(new Set(TIPOS));
    setAgente("");
    setPeriodo("tudo");
  }

  function irParaNeuronio(id: string) {
    setFocoEm(null);
    setModo("detalhe");
    if (cerebro && filtrado) {
      const n = cerebro.neuronios.find((x) => x.id === id);
      if (n && (filtro.tipos && !filtro.tipos.has(n.tipo) || (filtro.agente && n.agentId !== filtro.agente) || (filtro.desde && Math.max(n.criadoEm, n.atualizadoEm) < filtro.desde))) limparFiltros();
    }
    setSel(id);
    setBuscaAberta(false);
    setIrPara({ ids: [ID_CARTAO + id], pedido: Date.now() });
  }
  function irParaGrupo(id: string) {
    setFocoEm(null);
    setModo("detalhe");
    setBuscaAberta(false);
    setIrPara({ ids: [ID_MOLDURA + id], pedido: Date.now() });
  }
  function trocarModo(m: Modo) {
    setFocoEm(null);
    if (m === "geral") setSel(null);
    setModo(m);
    const e = estadoRef.current;
    if (e) gravar({ ...e, modo: m }, false);
  }

  async function remover(id: string) {
    await services.memory.atualizarCerebro((c) => ({ cerebro: removerNeuronio(c, id) }));
    setSel(null);
  }
  async function unir(origem: string, destino: string) {
    await services.memory.atualizarCerebro((c) => ({ cerebro: unirNeuronios(c, origem, destino) }));
    setUnirCom("");
    setSel(destino);
  }
  function ignorarPar(a: string, b: string) {
    const e = estadoRef.current;
    if (e) gravar({ ...e, ignorados: [...(e.ignorados ?? []), [a, b].sort().join("|")] }, false);
  }

  if (!cerebro || !estado) return <p className="ajuda">Carregando o quadro…</p>;

  const ignorados = new Set(estado.ignorados ?? []);
  const pares = parecidos(cerebro, 20).filter((p) => !ignorados.has([p.a.id, p.b.id].sort().join("|"))).slice(0, 8);
  const novos = cerebro.neuronios.filter((n) => n.criadoEm > novosDesde && novosDesde > 0).length;
  const qtdGrupos = Object.keys(estado.grupos).length;
  const neuronio = sel ? cerebro.neuronios.find((n) => n.id === sel) : undefined;
  const viz = neuronio ? vizinhos(cerebro, neuronio.id) : [];
  const grupoDoSel = neuronio ? estado.grupos[estado.grupoDe[neuronio.id]]?.nome : undefined;
  const agentes = [...new Set(cerebro.neuronios.map((n) => n.agentId).filter((a): a is string => !!a))];
  const nomeAgente = (id: string) => services.agents.get(id)?.nome ?? id;
  const contagem = (t: TipoNeuronio) => cerebro.neuronios.filter((n) => n.tipo === t).length;
  // com todos ligados, clicar num tipo mostra só ele (o jeito mais rápido de achar)
  const alternar = (t: TipoNeuronio) =>
    setTipos((s) => {
      if (s.size === TIPOS.length) return new Set([t]);
      const n = new Set(s);
      if (n.has(t)) n.delete(t);
      else n.add(t);
      return n.size ? n : new Set(TIPOS);
    });

  const temResultado = resultado.neuronios.length + resultado.grupos.length > 0;

  return (
    <div className="quadro-area">
      <div className="quadro-barra">
        <div className="quadro-busca">
          <input
            ref={campoBusca}
            className="filtro"
            placeholder="Buscar no quadro (Ctrl+F)"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setBuscaAberta(true);
            }}
            onFocus={() => setBuscaAberta(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setBusca("");
                setBuscaAberta(false);
              }
              if (e.key === "Enter") {
                if (resultado.neuronios[0]) irParaNeuronio(resultado.neuronios[0].id);
                else if (resultado.grupos[0]) irParaGrupo(resultado.grupos[0].id);
              }
            }}
            aria-label="Buscar no quadro"
          />
          {buscaAberta && busca.trim() && (
            <ul className="quadro-resultados" role="listbox">
              {resultado.grupos.map((g) => (
                <li key={`g-${g.id}`}>
                  <button onMouseDown={(e) => e.preventDefault()} onClick={() => irParaGrupo(g.id)}>
                    <span className="quadro-res-tipo">Grupo</span> {g.nome} <small>{g.qtd}</small>
                  </button>
                </li>
              ))}
              {resultado.neuronios.map((n) => (
                <li key={n.id}>
                  <button onMouseDown={(e) => e.preventDefault()} onClick={() => irParaNeuronio(n.id)}>
                    <span className={`quadro-res-tipo tipo-${n.tipo}`}>{ROTULO[n.tipo]}</span> {n.nome}
                    <small>{estado.grupos[estado.grupoDe[n.id]]?.nome}</small>
                  </button>
                </li>
              ))}
              {!temResultado && <li className="ajuda">Nada encontrado.</li>}
            </ul>
          )}
        </div>
        <div className="quadro-modos" role="group" aria-label="Visão">
          <button className={modo === "geral" && !focoEm ? "ligado" : ""} onClick={() => trocarModo("geral")} aria-pressed={modo === "geral" && !focoEm}>Visão geral</button>
          <button className={modo === "detalhe" && !focoEm ? "ligado" : ""} onClick={() => trocarModo("detalhe")} aria-pressed={modo === "detalhe" && !focoEm}>Detalhe</button>
          <button onClick={() => abrir("grafo", sel ?? undefined)} title="O grafo de antes, em forma de rede">Rede</button>
        </div>
        <select value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)} aria-label="Período">
          <option value="tudo">Todo o período</option>
          <option value="novos">Novos desde a última visita</option>
          <option value="7">Últimos 7 dias</option>
          <option value="30">Últimos 30 dias</option>
        </select>
        {agentes.length > 1 && (
          <select value={agente} onChange={(e) => setAgente(e.target.value)} aria-label="Agente">
            <option value="">Todos os agentes</option>
            {agentes.map((a) => <option key={a} value={a}>{nomeAgente(a)}</option>)}
          </select>
        )}
        <label className="quadro-check" title="Ligações por semelhança, criadas sozinhas">
          <input type="checkbox" checked={automaticas} onChange={(e) => setAutomaticas(e.target.checked)} /> Ligações automáticas
        </label>
        {pares.length > 0 && (
          <button className={`quadro-parecidos-botao ${verParecidos ? "ligado" : ""}`} onClick={() => setVerParecidos((v) => !v)}>
            Parecidos ({pares.length})
          </button>
        )}
      </div>
      <div className="quadro-tipos" role="group" aria-label="Filtrar por tipo">
        {TIPOS.filter((t) => contagem(t) > 0).map((t) => (
          <button key={t} className={`tipo-filtro ${tipos.has(t) ? "ligado" : ""}`} onClick={() => alternar(t)} aria-pressed={tipos.has(t)}>
            <span className={`bolinha bolinha-${t}`} /> {ROTULO[t]} {contagem(t)}
          </button>
        ))}
        <span className="quadro-status">
          {cerebro.neuronios.length} itens · {qtdGrupos} grupos
          {novos > 0 && (
            <>
              {" · "}
              <button className="link" onClick={() => setPeriodo("novos")}>{novos} novo{novos > 1 ? "s" : ""} desde a última visita</button>
            </>
          )}
          {filtrado && (
            <>
              {" · "}
              <button className="link" onClick={limparFiltros}>Limpar filtros</button>
            </>
          )}
        </span>
      </div>
      {focoEm && (
        <div className="quadro-faixa">
          Focando em <b>{cerebro.neuronios.find((n) => n.id === focoEm)?.nome}</b> e no que se liga a ele (até 2 passos).
          <button className="link" onClick={() => setFocoEm(null)}>Voltar ao quadro</button>
        </div>
      )}
      <div className="quadro-corpo">
        {geral && cerebro.neuronios.length > 0 ? (
          <div className="quadro-geral" role="list" aria-label="Grupos do cérebro">
            {geral.blocos.map((b) => (
              <button
                key={b.id}
                role="listitem"
                className={`quadro-bloco ${destaque && !destaque.has(b.id) ? "apagado" : ""} ${b.novos ? "tem-novos" : ""}`}
                onClick={() => irParaGrupo(b.id)}
                title="Abrir este grupo no quadro"
              >
                <span className="quadro-bloco-topo">
                  <b>{b.nome}</b>
                  <small>{b.qtd}</small>
                </span>
                <span className="quadro-bloco-tipos">
                  {TIPOS.filter((t) => b.porTipo[t]).map((t) => (
                    <span key={t} title={ROTULO[t]}><span className={`bolinha bolinha-${t}`} /> {b.porTipo[t]}</span>
                  ))}
                  {b.novos > 0 && <span className="quadro-novo">★ {b.novos} novo{b.novos > 1 ? "s" : ""}</span>}
                </span>
                <ul>
                  {b.destaques.map((d) => <li key={d}>{d}</li>)}
                </ul>
                {!!geral.ligados.get(b.id)?.length && (
                  <small className="quadro-bloco-liga">
                    ligado a {geral.ligados.get(b.id)!.sort((x, y) => y.qtd - x.qtd).slice(0, 2).map((x) => x.nome).join(", ")}
                  </small>
                )}
              </button>
            ))}
            {geral.blocos.length === 0 && <p className="ajuda">Nenhum grupo com esses filtros.</p>}
          </div>
        ) : !cena || cerebro.neuronios.length === 0 ? (
          <p className="grafo-vazio">O cérebro está vazio. Converse e use /clear ao fechar um assunto (ou arquive uma sessão): os cartões aparecem aqui, já agrupados por assunto.</p>
        ) : (
          <Suspense fallback={<p className="ajuda quadro-carregando">Carregando o desenho…</p>}>
            <QuadroCanvas cena={cena} versao={versao} escuro={escuro} irPara={irPara} onSelecao={onSelecao} onMudancas={onMudancas} onDesenhado={onDesenhado} enquadrar={`${modo}|${focoEm}|${agente}|${periodo}|${[...tipos].join()}`} />
          </Suspense>
        )}
        {verParecidos && (
          <aside className="quadro-lateral">
            <h3>Parecem o mesmo assunto</h3>
            <p className="ajuda">Juntar deixa o cérebro mais limpo, e a busca acha melhor. As ligações dos dois são mantidas.</p>
            <ul className="quadro-pares">
              {pares.map((p) => (
                <li key={`${p.a.id}|${p.b.id}`}>
                  <button className="link" onClick={() => irParaNeuronio(p.a.id)}>{p.a.nome}</button>
                  <span className="ajuda"> e </span>
                  <button className="link" onClick={() => irParaNeuronio(p.b.id)}>{p.b.nome}</button>
                  <div className="quadro-pares-acoes">
                    <button onClick={() => (p.a.usos >= p.b.usos ? unir(p.b.id, p.a.id) : unir(p.a.id, p.b.id))}>Juntar</button>
                    <button className="secundario" onClick={() => ignorarPar(p.a.id, p.b.id)}>São diferentes</button>
                  </div>
                </li>
              ))}
            </ul>
          </aside>
        )}
        {neuronio && !verParecidos && (
          <aside className="quadro-lateral">
            <span className={`tipo tipo-${neuronio.tipo}`}>{ROTULO[neuronio.tipo]}</span>
            <h3>{neuronio.nome}</h3>
            {grupoDoSel && <small className="ajuda">Grupo: {grupoDoSel}</small>}
            {neuronio.resumo && <p>{neuronio.resumo}</p>}
            <small className="ajuda">
              usado {neuronio.usos}x · criado {new Date(neuronio.criadoEm).toLocaleDateString("pt-BR")}
              {neuronio.agentId ? ` · ${nomeAgente(neuronio.agentId)}` : ""}
            </small>
            <div className="grafo-acoes">
              <button onClick={() => setFocoEm(neuronio.id)} title="Mostra só ele e o que se liga a ele">Focar</button>
              {neuronio.docId && <button className="secundario" onClick={() => abrir("docs")}>Abrir docs</button>}
            </div>
            <h4>Ligações ({viz.length})</h4>
            <ul className="grafo-ligacoes">
              {viz.map((v) => (
                <li key={v.n.id}>
                  <button className="link" onClick={() => (focoEm ? setSel(v.n.id) : irParaNeuronio(v.n.id))}>{v.n.nome}</button>
                  <small> · {v.rel}{v.peso < 1 ? " (automática)" : ""}</small>
                </li>
              ))}
              {viz.length === 0 && <li className="ajuda">Nenhuma.</li>}
            </ul>
            <div className="grafo-acoes">
              <select value={unirCom} onChange={(e) => setUnirCom(e.target.value)} aria-label="Juntar com outro">
                <option value="">Juntar com…</option>
                {cerebro.neuronios.filter((n) => n.id !== neuronio.id).sort((a, b) => a.nome.localeCompare(b.nome)).map((n) => (
                  <option key={n.id} value={n.id}>{n.nome}</option>
                ))}
              </select>
              <button disabled={!unirCom} onClick={() => void unir(neuronio.id, unirCom)}>Juntar</button>
              <button className="secundario" onClick={() => void remover(neuronio.id)}>Remover</button>
            </div>
            <p className="ajuda quadro-dica">Dica: arraste o cartão para outra moldura para mudar de grupo. Clique duas vezes no nome da moldura para renomear.</p>
          </aside>
        )}
      </div>
    </div>
  );
}
