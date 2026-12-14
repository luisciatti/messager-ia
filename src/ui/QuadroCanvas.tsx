/**
 * O desenho do quadro com o Excalidraw. Este arquivo é carregado só quando o
 * quadro abre (import dinâmico): quem não usa o quadro não baixa nada disso.
 */
import { useEffect, useRef, useState } from "react";
import { CaptureUpdateAction, convertToExcalidrawElements, Excalidraw } from "@excalidraw/excalidraw";
import "@excalidraw/excalidraw/index.css";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { TipoNeuronio } from "../core/cerebro";
import { CARD_H, CARD_W, setaEntre, ID_CARTAO, ID_MOLDURA, ID_SETA, type ElementoDesenho, type Layout } from "../core/quadro";

// fontes servidas junto com o app (a CDN padrão do Excalidraw não abre dentro do artifact)
(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = new URL("./excalidraw/", document.baseURI).href;

export const ROTULO: Record<TipoNeuronio, string> = {
  ambiente: "Ambiente", decisao: "Decisão", problema: "Problema", conceito: "Conceito", aprendido: "Aprendido", doc: "Doc", nota: "Nota",
};
/** Cores da paleta do próprio Excalidraw (no tema escuro ele mesmo inverte). */
const COR: Record<TipoNeuronio, { fundo: string; traco: string }> = {
  ambiente: { fundo: "#a5d8ff", traco: "#1971c2" },
  decisao: { fundo: "#b2f2bb", traco: "#2f9e44" },
  problema: { fundo: "#ffc9c9", traco: "#e03131" },
  conceito: { fundo: "#99e9f2", traco: "#0c8599" },
  aprendido: { fundo: "#ffec99", traco: "#f08c00" },
  doc: { fundo: "#d0bfff", traco: "#6741d9" },
  nota: { fundo: "#e9ecef", traco: "#868e96" },
};

export type Cena = { modo: "detalhe" | "foco"; layout: Layout; destaque: Set<string> | null; desenhos: unknown[]; centro?: string };

const corta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

type Esqueleto = Parameters<typeof convertToExcalidrawElements>[0] extends readonly (infer T)[] | null ? T : never;

function montar(cena: Cena): Esqueleto[] {
  const out: Esqueleto[] = [];
  const { layout } = cena;
  const ids = new Set(layout.cartoes.map((k) => k.n.id));
  for (const k of layout.cartoes) {
    const cor = COR[k.n.tipo];
    const apagado = cena.destaque && !cena.destaque.has(k.n.id);
    const topo = `${ROTULO[k.n.tipo].toUpperCase()}${k.novo ? "  ★ novo" : ""}`;
    const texto = [topo, corta(k.n.nome, 46), k.n.resumo ? corta(k.n.resumo, 44) : ""].filter(Boolean).join("\n");
    out.push({
      type: "rectangle", id: ID_CARTAO + k.n.id, x: k.x, y: k.y, width: CARD_W, height: CARD_H,
      backgroundColor: cor.fundo, strokeColor: k.n.id === cena.centro || k.novo ? cor.traco : "#495057",
      strokeWidth: k.n.id === cena.centro ? 4 : k.novo ? 3 : 1, fillStyle: "solid", roundness: { type: 3 },
      opacity: apagado ? 20 : 100, customData: { neuronio: k.n.id },
      label: { text: texto, fontSize: 15, textAlign: "left", verticalAlign: "top" },
    } as Esqueleto);
  }
  layout.setas.forEach((s, i) => {
    if (!ids.has(s.de) || !ids.has(s.para)) return;
    const a = layout.cartoes.find((k) => k.n.id === s.de)!;
    const b = layout.cartoes.find((k) => k.n.id === s.para)!;
    const r = setaEntre({ x: a.x, y: a.y, w: CARD_W, h: CARD_H }, { x: b.x, y: b.y, w: CARD_W, h: CARD_H });
    const apagado = cena.destaque && !(cena.destaque.has(s.de) && cena.destaque.has(s.para));
    out.push({
      type: "arrow", id: `${ID_SETA}${i}`, x: r.x, y: r.y, width: Math.abs(r.dx), height: Math.abs(r.dy), points: [[0, 0], [r.dx, r.dy]],
      strokeColor: s.auto ? "#adb5bd" : "#495057", strokeStyle: s.auto ? "dashed" : "solid", opacity: apagado ? 15 : s.auto ? 60 : 90,
      start: { id: ID_CARTAO + s.de }, end: { id: ID_CARTAO + s.para },
      // rótulo só no foco (lá há espaço); no quadro a relação aparece no painel ao lado
      label: cena.modo === "foco" && !s.auto && s.rel ? { text: corta(s.rel, 24), fontSize: 14 } : undefined,
    } as Esqueleto);
  });
  for (const g of layout.grupos) {
    out.push({
      type: "frame", id: ID_MOLDURA + g.id, x: g.x, y: g.y, width: g.w, height: g.h, name: `${g.nome} (${g.qtd})`,
      children: layout.cartoes.filter((k) => k.grupo === g.id).map((k) => ID_CARTAO + k.n.id),
    } as Esqueleto);
  }
  return out;
}

export interface Props {
  cena: Cena;
  /** Muda quando é preciso redesenhar (dados ou modo); arrastar não redesenha. */
  versao: string;
  escuro: boolean;
  /** Elementos a mostrar e selecionar depois do desenho. `pedido` muda a cada pedido. */
  irPara: { ids: string[]; pedido: number } | null;
  onSelecao: (id: string | null) => void;
  onMudancas: (els: readonly ElementoDesenho[]) => void;
  /** Posições logo depois de desenhar (base para saber o que o usuário arrastou). */
  onDesenhado: (base: Map<string, { x: number; y: number }>) => void;
  /** Quando muda (troca de visão, foco, filtro), a tela se ajusta para mostrar tudo. */
  enquadrar: string;
}

export default function QuadroCanvas({ cena, versao, escuro, irPara, onSelecao, onMudancas, onDesenhado, enquadrar }: Props) {
  const ultimoEnquadre = useRef<string | null>(null);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const ultimaSel = useRef<string | null>(null);
  const desenhando = useRef(false);
  const espera = useRef<number | undefined>(undefined);
  const cb = useRef({ onSelecao, onMudancas, onDesenhado });
  cb.current = { onSelecao, onMudancas, onDesenhado };
  const primeiro = useRef(true);
  const [pronto, setPronto] = useState(false);

  // redesenha a cena inteira
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    window.clearTimeout(espera.current); // mudança pendente é da cena antiga
    desenhando.current = true;
    const gerados = convertToExcalidrawElements(montar(cena), { regenerateIds: false });
    const desenhos = cena.modo === "detalhe" ? (cena.desenhos as typeof gerados) : [];
    a.updateScene({ elements: [...gerados, ...desenhos], captureUpdate: CaptureUpdateAction.NEVER });
    if (primeiro.current || ultimoEnquadre.current !== enquadrar) {
      primeiro.current = false;
      ultimoEnquadre.current = enquadrar;
      if (!irPara?.ids.length || Date.now() - irPara.pedido > 1500) a.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.85 });
    }
    const base = new Map<string, { x: number; y: number }>();
    for (const el of a.getSceneElements()) if (el.id.startsWith("q-")) base.set(el.id, { x: el.x, y: el.y });
    cb.current.onDesenhado(base);
    window.setTimeout(() => (desenhando.current = false), 50);
  }, [versao, pronto]);

  useEffect(() => {
    const a = api.current;
    if (!a || !irPara?.ids.length) return;
    const t = window.setTimeout(() => {
      const els = a.getSceneElements().filter((el) => irPara.ids.includes(el.id));
      if (!els.length) return;
      // uma moldura: cabe na tela; um cartão: centraliza perto do tamanho real
      const moldura = els.length === 1 && els[0].type === "frame";
      if (moldura) a.scrollToContent(els, { fitToViewport: true, viewportZoomFactor: 0.85, animate: true, duration: 400 });
      else {
        // o cartão ocupa o tamanho dele na tela (zoom perto de 100%)
        const st = a.getAppState();
        const fator = Math.min(1, Math.max(CARD_W / st.width, CARD_H / st.height) * 1.05);
        a.scrollToContent(els, { fitToViewport: true, viewportZoomFactor: fator, animate: true, duration: 400 });
      }
      if (els.length === 1) a.updateScene({ appState: { selectedElementIds: { [els[0].id]: true } }, captureUpdate: CaptureUpdateAction.NEVER });
    }, 80);
    return () => window.clearTimeout(t);
  }, [irPara?.pedido, pronto]);

  return (
    <div className="quadro-tela" data-testid="quadro-tela">
      <Excalidraw
        excalidrawAPI={(a) => {
          api.current = a;
          (window as unknown as { quadroApi?: ExcalidrawImperativeAPI }).quadroApi = a; // para testes de interface
          // o Excalidraw termina de iniciar depois de entregar a API; desenhar antes disso é apagado
          // e a fonte de traço à mão precisa estar carregada antes de medir os textos
          // (senão a quebra de linha é calculada com outra fonte e o texto vaza do cartão)
          // (a fonte só é registrada quando o Excalidraw termina de iniciar; pedir antes não espera nada)
          const t = window.setInterval(() => {
            if (a.getAppState().isLoading) return;
            window.clearInterval(t);
            const amostra = "AaBbÇçÃãÉéÍíÓóÚúÂâÊêÔô 0123456789 ,.;:/()-★•…";
            const fonte = Promise.race([document.fonts.load("16px Excalifont", amostra).catch(() => undefined), new Promise((r) => window.setTimeout(r, 2500))]);
            void fonte.then(() => window.setTimeout(() => setPronto(true), 30));
          }, 50);
        }}
        theme={escuro ? "dark" : "light"}
        langCode="pt-BR"
        initialData={{ appState: { viewBackgroundColor: "transparent", currentItemFontFamily: 5 } }}
        UIOptions={{
          canvasActions: { loadScene: false, saveToActiveFile: false, clearCanvas: false, toggleTheme: false, changeViewBackgroundColor: false, export: false, saveAsImage: true },
          tools: { image: false },
        }}
        onChange={(els, appState) => {
          const sel = Object.keys(appState.selectedElementIds ?? {});
          const s = sel.length === 1 ? sel[0] : null;
          if (s !== ultimaSel.current) {
            ultimaSel.current = s;
            cb.current.onSelecao(s);
          }
          if (desenhando.current) return;
          window.clearTimeout(espera.current);
          // lê a cena na hora (não a de quando o timer começou)
          espera.current = window.setTimeout(() => {
            const atual = api.current?.getSceneElementsIncludingDeleted() ?? els;
            cb.current.onMudancas(atual as unknown as ElementoDesenho[]);
          }, 500);
        }}
      />
    </div>
  );
}
