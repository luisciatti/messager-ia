import { useEffect, useMemo, useRef, useState } from "react";
import { removerNeuronio, TIPOS, unirNeuronios, vizinhos, type Cerebro, type TipoNeuronio } from "../core/cerebro";
import { elementosGrafo } from "../core/grafo";
import type { Services } from "./services";

const ROTULO: Record<TipoNeuronio, string> = {
  ambiente: "Ambiente", decisao: "Decisão", problema: "Problema", conceito: "Conceito", aprendido: "Aprendido", doc: "Doc", nota: "Nota",
};
/** Variável CSS da cor de cada tipo (já definidas no tema, claro e escuro). */
const VAR_TIPO: Record<TipoNeuronio, string> = {
  ambiente: "--t-ambiente", decisao: "--t-decisao", problema: "--t-problema", conceito: "--ciano", aprendido: "--t-aprendido", doc: "--t-doc", nota: "--t-outro",
};

type Cy = import("cytoscape").Core;

/** Resolve a variável CSS para uma cor final (light-dark() só resolve aplicada a uma propriedade). */
function cor(nome: string, el: Element): string {
  const sonda = document.createElement("span");
  sonda.style.color = `var(${nome})`;
  sonda.style.display = "none";
  el.appendChild(sonda);
  const c = getComputedStyle(sonda).color;
  sonda.remove();
  return c || "#888";
}

/** Grafo interativo do cérebro. Cytoscape carrega só ao abrir esta aba (já vem no build pelo Mermaid). */
export function Grafo({ services, foco, abrirQuadro }: { services: Services; foco?: string; abrirQuadro?: (neuronio?: string) => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Cy | null>(null);
  const [cerebro, setCerebro] = useState<Cerebro | null>(null);
  const [tipos, setTipos] = useState<Set<TipoNeuronio>>(new Set(TIPOS));
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<string | null>(foco ?? null);
  useEffect(() => {
    if (foco) setSel(foco);
  }, [foco]);
  const [unirCom, setUnirCom] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pronto, setPronto] = useState(0);
  const [tema, setTema] = useState(document.documentElement.dataset.theme);
  // trocar o tema redesenha com as cores novas
  useEffect(() => {
    const obs = new MutationObserver(() => setTema(document.documentElement.dataset.theme));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  const recarregar = () => services.memory.loadCerebro().then(setCerebro);
  useEffect(() => {
    void recarregar();
  }, [services]);

  // busca só destaca (não redesenha nem embaralha o layout)
  const dados = useMemo(() => (cerebro ? elementosGrafo(cerebro, tipos) : null), [cerebro, tipos]);
  const achados = useMemo(() => (cerebro && busca.trim() ? elementosGrafo(cerebro, tipos, busca).nos.filter((n) => n.destaque).map((n) => n.id) : []), [cerebro, tipos, busca]);

  // (re)desenha quando os dados mudam
  useEffect(() => {
    if (!dados || !caixa.current) return;
    let vivo = true;
    void import("cytoscape")
      .then(({ default: cytoscape }) => {
        if (!vivo || !caixa.current) return;
        const el = caixa.current;
        cyRef.current?.destroy();
        const texto = cor("--texto", el);
        const borda = cor("--borda-forte", el);
        const fundo = cor("--fundo", el);
        const acento = cor("--acento", el);
        const cy = cytoscape({
          container: el,
          elements: [
            ...dados.nos.map((n) => ({ data: { ...n, cor: cor(VAR_TIPO[n.tipo], el) } })),
            ...dados.arestas.map((a) => ({ data: a, classes: a.auto ? "auto" : "" })),
          ],
          style: [
            {
              selector: "node",
              style: {
                "background-color": "data(cor)",
                width: "data(tamanho)",
                height: "data(tamanho)",
                label: "data(label)",
                color: texto,
                "font-size": 11,
                "text-valign": "bottom",
                "text-margin-y": 4,
                "text-outline-color": fundo,
                "text-outline-width": 2,
                "text-max-width": "120px",
                "text-wrap": "ellipsis",
                "border-width": 2,
                "border-color": fundo,
              },
            },
            { selector: "edge", style: { width: 1.5, "line-color": borda, "curve-style": "bezier", opacity: 0.8 } },
            { selector: "edge.auto", style: { "line-style": "dashed", opacity: 0.5 } },
            { selector: "edge.mostrar", style: { label: "data(rel)", "font-size": 10, color: texto, "text-background-color": fundo, "text-background-opacity": 1, "text-background-padding": "2px", "line-color": acento, opacity: 1, width: 2 } },
            { selector: "node.achado", style: { "border-color": acento, "border-width": 4 } },
            { selector: "node:selected", style: { "border-color": acento, "border-width": 4 } },
            { selector: ".apagado", style: { opacity: 0.15 } },
          ],
          layout: { name: "cose", animate: false, padding: 40, nodeRepulsion: () => 20000, idealEdgeLength: () => 130, nodeOverlap: 40, randomize: true },
          minZoom: 0.2,
          maxZoom: 3,
          wheelSensitivity: 0.3,
        });
        cy.on("tap", "node", (ev) => setSel(ev.target.id()));
        cy.on("tap", (ev) => {
          if (ev.target === cy) setSel(null);
        });
        cyRef.current = cy;
        (el as HTMLDivElement & { cy?: Cy }).cy = cy; // acesso para testes de interface
        setPronto((v) => v + 1);
      })
      .catch(() => setErro("Não consegui carregar o desenho do grafo. A lista continua disponível."));
    return () => {
      vivo = false;
    };
  }, [dados, tema]);

  useEffect(() => () => cyRef.current?.destroy(), []);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.nodes().removeClass("achado");
    for (const id of achados) cy.getElementById(id).addClass("achado");
  }, [achados, pronto]);

  // destaca a vizinhança do selecionado
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().removeClass("apagado mostrar");
    cy.nodes().unselect();
    if (!sel) return;
    const n = cy.getElementById(sel);
    if (!n.nonempty()) return;
    n.select();
    const viz = n.closedNeighborhood();
    cy.elements().not(viz).addClass("apagado");
    n.connectedEdges().addClass("mostrar");
  }, [sel, pronto]);

  if (!cerebro) return <p className="ajuda">Carregando…</p>;
  const neuronio = sel ? cerebro.neuronios.find((n) => n.id === sel) : undefined;
  const viz = neuronio ? vizinhos(cerebro, neuronio.id) : [];

  const alternar = (t: TipoNeuronio) =>
    setTipos((s) => {
      const n = new Set(s);
      if (n.has(t)) n.delete(t);
      else n.add(t);
      return n;
    });

  async function remover(id: string) {
    await services.memory.atualizarCerebro((c) => ({ cerebro: removerNeuronio(c, id) }));
    setSel(null);
    await recarregar();
  }
  async function unir(origem: string, destino: string) {
    await services.memory.atualizarCerebro((c) => ({ cerebro: unirNeuronios(c, origem, destino) }));
    setUnirCom("");
    setSel(destino);
    await recarregar();
  }

  const contagem = (t: TipoNeuronio) => cerebro.neuronios.filter((n) => n.tipo === t).length;

  return (
    <div className="grafo-area">
      <div className="grafo-barra">
        <input className="filtro grafo-busca" placeholder="Buscar no cérebro" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="grafo-tipos" role="group" aria-label="Filtrar por tipo">
          {TIPOS.filter((t) => contagem(t) > 0).map((t) => (
            <button key={t} className={`tipo-filtro ${tipos.has(t) ? "ligado" : ""}`} onClick={() => alternar(t)} aria-pressed={tipos.has(t)}>
              <span className="bolinha" style={{ background: `var(${VAR_TIPO[t]})` }} /> {ROTULO[t]} {contagem(t)}
            </button>
          ))}
        </div>
        <button className="link" onClick={() => cyRef.current?.fit(undefined, 30)}>Centralizar</button>
        {abrirQuadro && <button className="link" onClick={() => abrirQuadro(sel ?? undefined)}>Ver como quadro</button>}
      </div>
      {erro && <p className="faixa faixa-erro">{erro}</p>}
      <div className="grafo-corpo">
        <div className="grafo-tela" ref={caixa} aria-label="Grafo do cérebro" role="img" />
        {cerebro.neuronios.length === 0 && (
          <p className="grafo-vazio">O cérebro está vazio. Converse e use /clear ao fechar um assunto: os neurônios e as ligações aparecem aqui.</p>
        )}
        {neuronio && (
          <aside className="grafo-detalhe">
            <span className={`tipo tipo-${neuronio.tipo}`}>{ROTULO[neuronio.tipo]}</span>
            <h3>{neuronio.nome}</h3>
            {neuronio.resumo && <p>{neuronio.resumo}</p>}
            <small className="ajuda">usado {neuronio.usos}x · criado {new Date(neuronio.criadoEm).toLocaleDateString("pt-BR")}</small>
            <h4>Ligações ({viz.length})</h4>
            <ul className="grafo-ligacoes">
              {viz.map((v) => (
                <li key={v.n.id}>
                  <button className="link" onClick={() => setSel(v.n.id)}>{v.n.nome}</button>
                  <small> · {v.rel}{v.peso < 1 ? " (automática)" : ""}</small>
                </li>
              ))}
              {viz.length === 0 && <li className="ajuda">Nenhuma.</li>}
            </ul>
            <div className="grafo-acoes">
              <select value={unirCom} onChange={(e) => setUnirCom(e.target.value)} aria-label="Unir com outro neurônio">
                <option value="">Unir com…</option>
                {cerebro.neuronios.filter((n) => n.id !== neuronio.id).sort((a, b) => a.nome.localeCompare(b.nome)).map((n) => (
                  <option key={n.id} value={n.id}>{n.nome}</option>
                ))}
              </select>
              <button disabled={!unirCom} onClick={() => void unir(neuronio.id, unirCom)} title="Junta este neurônio no escolhido, mantendo as ligações">Unir</button>
              <button className="secundario" onClick={() => void remover(neuronio.id)}>Remover</button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
