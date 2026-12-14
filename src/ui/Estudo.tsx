import { useEffect, useState } from "react";
import { carregarCartoes, gerarCartoes, LOTE, pendentes, responder, resumoEstudo, salvarCartoes, semCartao, type Cartao, type Nota } from "../core/estudo";
import { emRodada, type Services } from "./services";

/** Aba Estudo: revisão espaçada (Leitner) do que você estudou. Revisar é 0 token. */
export function Estudo({ services }: { services: Services }) {
  const [cartoes, setCartoes] = useState<Cartao[] | null>(null);
  const [novos, setNovos] = useState(0);
  const [mostrar, setMostrar] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function recarregar() {
    const [c, cer] = await Promise.all([carregarCartoes(services.storage), services.memory.loadCerebro()]);
    setCartoes(c);
    setNovos(semCartao(cer, c).length);
  }
  useEffect(() => {
    void recarregar();
  }, [services]);

  if (!cartoes) return <section className="painel"><p className="ajuda">Carregando…</p></section>;
  const fila = pendentes(cartoes);
  const atual = fila[0];
  const r = resumoEstudo(cartoes);

  async function gerar() {
    setGerando(true);
    setMsg(null);
    try {
      const cer = await services.memory.loadCerebro();
      const alvo = semCartao(cer, await carregarCartoes(services.storage));
      const feitos = await emRodada(services, "estudo", "Gerar cartões de estudo", () => gerarCartoes(services, alvo));
      setMsg(feitos.length ? `${feitos.length} cartões novos.` : "Não consegui gerar cartões agora.");
      await recarregar();
    } catch {
      setMsg("Não consegui gerar cartões agora.");
    } finally {
      setGerando(false);
    }
  }

  async function notar(n: Nota) {
    if (!atual) return;
    const lista = cartoes!.map((c) => (c.id === atual.id ? responder(c, n) : c));
    setCartoes(lista);
    setMostrar(false);
    await salvarCartoes(services.storage, lista);
  }

  return (
    <section className="painel estudo">
      <h2>Estudo</h2>
      <p className="ajuda">
        Revisão espaçada do que você estudou: tente lembrar antes de ver a resposta. Acertou, o cartão volta mais tarde; errou,
        volta hoje. Revisar não gasta tokens.
      </p>
      <div className="estudo-numeros">
        <div><strong>{r.hoje}</strong><small>para revisar agora</small></div>
        <div><strong>{r.total}</strong><small>cartões</small></div>
        <div><strong>{r.taxaAcerto === null ? "–" : `${Math.round(r.taxaAcerto * 100)}%`}</strong><small>de acerto</small></div>
        <div className="estudo-caixas" title="Cartões por caixa (1 = revisar sempre, 5 = já fixado)">
          {r.porCaixa.map((n, i) => <span key={i} style={{ height: `${Math.min(100, 12 + n * 8)}%` }} title={`Caixa ${i + 1}: ${n}`} />)}
          <small>caixas 1→5</small>
        </div>
      </div>

      {novos > 0 && (
        <div className="estudo-gerar">
          <span>{novos} conceito(s) do cérebro ainda sem cartão.</span>
          <button onClick={() => void gerar()} disabled={gerando}>
            {gerando ? "Gerando…" : `Gerar cartões (${Math.min(LOTE, novos)}, ~${Math.min(LOTE, novos) * 150} tok)`}
          </button>
        </div>
      )}
      {msg && <p className="ajuda">{msg}</p>}

      {atual ? (
        <div className="cartao-estudo">
          <small className="cartao-conceito">{atual.conceito} · caixa {atual.caixa}</small>
          <p className="cartao-pergunta">{atual.pergunta}</p>
          {mostrar ? (
            <>
              <p className="cartao-resposta">{atual.resposta}</p>
              <div className="cartao-notas">
                <button className="secundario" onClick={() => void notar("errei")}>Errei</button>
                <button className="secundario" onClick={() => void notar("dificil")}>Difícil</button>
                <button onClick={() => void notar("acertei")}>Acertei</button>
              </div>
            </>
          ) : (
            <button onClick={() => setMostrar(true)}>Mostrar resposta</button>
          )}
          <small className="ajuda">{fila.length - 1} na fila depois deste</small>
        </div>
      ) : (
        <p className="estudo-vazio">
          {r.total ? "Nada para revisar agora. Volte mais tarde." : "Ainda não há cartões. Converse sobre algo que está estudando e use /clear: o que você aprendeu vira neurônio e daí cartão."}
        </p>
      )}
    </section>
  );
}
