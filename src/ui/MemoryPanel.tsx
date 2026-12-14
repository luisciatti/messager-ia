import { useEffect, useState } from "react";
import { NUCLEO_MAX_TOKENS, nucleoTokens, type Memoria } from "../core/memory";
import type { Services } from "./services";
import { Grafo } from "./Grafo";
import { estatisticas, rankear, removerNeuronio, vizinhos, type Cerebro } from "../core/cerebro";

const data = (ms: number) => new Date(ms).toLocaleDateString("pt-BR");

export function MemoryPanel({ services, inicial = "grafo" }: { services: Services; inicial?: "grafo" | "lista" }) {
  const [mem, setMem] = useState<Memoria | null>(null);
  const [nucleo, setNucleo] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [cerebro, setCerebro] = useState<Cerebro | null>(null);
  const [filtro, setFiltro] = useState("");
  const [aba, setAba] = useState<"grafo" | "lista">(inicial);

  async function recarregar() {
    const [m, c] = await Promise.all([services.memory.load(), services.memory.loadCerebro()]);
    setMem(m);
    setCerebro(c);
    setNucleo(m.nucleo.join("\n"));
  }

  async function removerN(id: string) {
    await services.memory.atualizarCerebro((c) => ({ cerebro: removerNeuronio(c, id) }));
    await recarregar();
  }

  useEffect(() => {
    void recarregar();
  }, [services]);

  const fatos = nucleo.split("\n");
  const tokens = nucleoTokens(fatos.map((f) => f.trim()).filter(Boolean));

  async function salvar() {
    setMsg(null);
    try {
      await services.memory.saveNucleo(fatos);
      setMsg("Núcleo salvo.");
      await recarregar();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  if (!mem) return <section className="painel"><p>Carregando…</p></section>;

  return (
    <section className="painel">
      <div className="cerebro-topo">
        <h2>Cérebro e memória</h2>
        <div className="abas-seg" role="tablist">
          <button role="tab" aria-selected={aba === "grafo"} className={aba === "grafo" ? "ativa" : ""} onClick={() => setAba("grafo")}>Grafo</button>
          <button role="tab" aria-selected={aba === "lista"} className={aba === "lista" ? "ativa" : ""} onClick={() => { setAba("lista"); void recarregar(); }}>Lista e núcleo</button>
        </div>
      </div>
      {aba === "grafo" ? <Grafo services={services} /> : <>

      <h3>Núcleo do ambiente</h3>
      <p className="ajuda">
        Vai em toda conversa: o que os agentes precisam saber sempre. Um fato por linha, curto (ex.: "Tasy roda na OCI",
        "região principal sa-saopaulo-1").
      </p>
      <textarea rows={5} value={nucleo} onChange={(e) => setNucleo(e.target.value)} />
      <div className="linha">
        <span className={tokens > NUCLEO_MAX_TOKENS ? "alerta" : "ajuda"}>
          ~{tokens}/{NUCLEO_MAX_TOKENS} tokens por chamada
        </span>
        <button onClick={() => void salvar()} disabled={tokens > NUCLEO_MAX_TOKENS}>Salvar</button>
      </div>
      {msg && <p className="ajuda">{msg}</p>}

      <CerebroLista cerebro={cerebro} filtro={filtro} setFiltro={setFiltro} remover={(id) => void removerN(id)} />

      <h3>Respostas fixadas ({mem.fixadas.length})</h3>
      <p className="ajuda">Oferecidas para reaproveitar quando você pergunta algo parecido (0 tokens).</p>
      {mem.fixadas.length === 0 && <p className="ajuda">Use o 📌 numa resposta para fixar.</p>}
      <ul className="itens">
        {[...mem.fixadas].reverse().map((f) => (
          <li key={f.id}>
            <span><strong>{f.pergunta}</strong></span>
            <small>{f.agentId} · {data(f.criadaEm)}</small>
            <button
              className="remover"
              aria-label="Remover fixada"
              onClick={() => void services.memory.removeFixada(f.id).then(recarregar)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      </>}
    </section>
  );
}

const TIPO_ROTULO: Record<string, string> = {
  ambiente: "ambiente", decisao: "decisão", problema: "problema", conceito: "conceito", aprendido: "aprendido", doc: "doc", nota: "nota",
};

function CerebroLista({ cerebro, filtro, setFiltro, remover }: { cerebro: Cerebro | null; filtro: string; setFiltro: (s: string) => void; remover: (id: string) => void }) {
  if (!cerebro) return null;
  const st = estatisticas(cerebro);
  const lista = filtro.trim()
    ? rankear(cerebro, filtro).map((x) => x.n)
    : [...cerebro.neuronios].sort((a, b) => b.atualizadoEm - a.atualizadoEm);
  return (
    <>
      <h3>Cérebro ({st.neuronios} neurônios · {st.ligacoes} ligações)</h3>
      <p className="ajuda">
        Cresce sozinho quando você usa <code>/clear</code> ou quando a conversa fica longa, sem chamada extra. Em cada
        pergunta, uma busca local (0 tokens) escolhe os neurônios relevantes e os vizinhos ligados a eles. No máximo ~300
        tokens entram no prompt.
      </p>
      <input className="filtro" placeholder="Buscar no cérebro" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
      {lista.length === 0 && <p className="ajuda">{filtro ? "Nada encontrado." : "Vazio por enquanto. Converse e use /clear ao fechar um assunto."}</p>}
      <ul className="itens neuronios">
        {lista.slice(0, 100).map((n) => {
          const viz = vizinhos(cerebro, n.id);
          return (
            <li key={n.id}>
              <span>
                <span className={`tipo tipo-${n.tipo}`}>{TIPO_ROTULO[n.tipo]}</span> <strong>{n.nome}</strong>
                {n.resumo && <> · {n.resumo}</>}
              </span>
              <small>
                {viz.length ? `ligado a ${viz.slice(0, 3).map((v) => v.n.nome).join(", ")}${viz.length > 3 ? ` +${viz.length - 3}` : ""}` : "solto"}
                {" · "}usado {n.usos}x · {data(n.atualizadoEm)}
              </small>
              <button className="remover" aria-label={`Remover ${n.nome}`} onClick={() => remover(n.id)}>×</button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
