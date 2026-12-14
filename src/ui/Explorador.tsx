import { useEffect, useState } from "react";
import { rankear, TIPOS, type Cerebro, type TipoNeuronio } from "../core/cerebro";
import { Avatar } from "./Avatar";
import { IconChevron, IconHash, IconPlus } from "./icons";
import type { Services } from "./services";
import { useAtividades } from "./useAtividades";
import { buscarConversas, type Achado } from "../core/historico";
import { useSessoes } from "./useSessoes";
import type { Alvo, Sessao } from "../core/sessoes";

const TIPO_PLURAL: Record<TipoNeuronio, string> = {
  ambiente: "ambiente", decisao: "decisões", problema: "problemas", conceito: "conceitos", aprendido: "aprendido", doc: "docs", nota: "notas",
};
const VAR_TIPO: Record<TipoNeuronio, string> = {
  ambiente: "--t-ambiente", decisao: "--t-decisao", problema: "--t-problema", conceito: "--ciano", aprendido: "--t-aprendido", doc: "--t-doc", nota: "--t-outro",
};

function useCerebro(services: Services): Cerebro | null {
  const v = useAtividades(services); // recarrega quando algo é guardado
  const [c, setC] = useState<Cerebro | null>(null);
  useEffect(() => {
    void services.memory.loadCerebro().then(setC).catch(() => undefined);
  }, [services, v]);
  return c;
}

function Secao({ titulo, children, inicial = true }: { titulo: string; children: React.ReactNode; inicial?: boolean }) {
  const [aberta, setAberta] = useState(inicial);
  return (
    <div className="vs-secao">
      <button className="vs-secao-titulo" onClick={() => setAberta(!aberta)} aria-expanded={aberta}>
        <IconChevron aberto={aberta} /> {titulo}
      </button>
      {aberta && <div className="vs-secao-corpo">{children}</div>}
    </div>
  );
}

const MAX_NA_PASTA = 5;

/** Um agente (ou #grupo) como pasta: clicar abre o início dele; a seta mostra as sessões. */
function Pasta({ services, alvo, aba, ativa, abrir, rotulo }: { services: Services; alvo: Alvo; aba: string; ativa: string | null; abrir: (id: string) => void; rotulo: React.ReactNode }) {
  useSessoes(services);
  const sessoes = services.sessoes.doAlvo(alvo);
  // null = automático: aberta quando há sessões
  const [escolha, setAberta] = useState<boolean | null>(null);
  const aberta = escolha ?? sessoes.length > 0;
  return (
    <div>
      <div className={`vs-item vs-pasta ${ativa === aba ? "ativo" : ""}`}>
        <button className="vs-pasta-seta" onClick={() => setAberta((a) => !a)} aria-expanded={aberta} aria-label={aberta ? "Recolher sessões" : "Mostrar sessões"}>
          <IconChevron aberto={aberta} />
        </button>
        <button className="vs-pasta-nome" onClick={() => abrir(aba)} title="Abrir o início (nova sessão)">{rotulo}</button>
        {sessoes.length > 0 && <span className="vs-contagem">{sessoes.length}</span>}
      </div>
      {aberta &&
        sessoes.slice(0, MAX_NA_PASTA).map((s) => (
          <button key={s.id} className={`vs-item vs-folha ${ativa === `sessao:${s.id}` ? "ativo" : ""}`} onClick={() => abrir(`sessao:${s.id}`)} title={s.titulo}>
            {s.titulo}
          </button>
        ))}
      {aberta && sessoes.length > MAX_NA_PASTA && (
        <button className="vs-item vs-folha vs-ver-todas" onClick={() => abrir(aba)}>ver todas ({sessoes.length})</button>
      )}
    </div>
  );
}

function Projetos({ services, ativa, abrir }: { services: Services; ativa: string | null; abrir: (id: string) => void }) {
  useSessoes(services);
  const projetos = services.sessoes.projetos();
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  if (!projetos.length) return null;
  const nomeAlvo = (s: Sessao) => (s.alvo.tipo === "grupo" ? `#${s.alvo.id}` : services.agents.get(s.alvo.id)?.nome ?? s.alvo.id);
  return (
    <Secao titulo="Projetos">
      {projetos.map((p) => {
        const sessoes = services.sessoes.lista().filter((s) => s.projeto === p && !s.arquivada).sort((a, b) => b.atualizadaEm - a.atualizadaEm);
        const aberto = abertos.has(p);
        return (
          <div key={p}>
            <button className="vs-item" onClick={() => setAbertos((x) => { const n = new Set(x); if (n.has(p)) n.delete(p); else n.add(p); return n; })} aria-expanded={aberto}>
              <IconChevron aberto={aberto} /> 📁 {p} <span className="vs-contagem">{sessoes.length}</span>
            </button>
            {aberto && sessoes.map((s) => (
              <button key={s.id} className={`vs-item vs-folha ${ativa === `sessao:${s.id}` ? "ativo" : ""}`} onClick={() => abrir(`sessao:${s.id}`)} title={s.titulo}>
                {nomeAlvo(s)} › {s.titulo}
              </button>
            ))}
          </div>
        );
      })}
    </Secao>
  );
}

/** Lateral "Explorador": conversas e o cérebro em árvore, agrupado por tipo. */
export function Explorador({ services, ativa, abrir }: { services: Services; ativa: string | null; abrir: (id: string, foco?: string) => void }) {
  const cerebro = useCerebro(services);
  const [abertos, setAbertos] = useState<Set<string>>(new Set(["ambiente", "problema"]));
  const contatos = [...services.agents.values()].filter((a) => a.papel === "especialista");
  const item = (id: string) => `vs-item ${ativa === id ? "ativo" : ""}`;

  return (
    <>
      <header className="vs-lateral-titulo">Explorador</header>
      <button className={item("inicio")} onClick={() => abrir("inicio")}>
        <span className="inicio-marca-peq">✳</span> Início (ADM)
      </button>
      <Secao titulo="Agentes">
        {[...services.groups.values()].map((g) => (
          <Pasta key={g.id} services={services} alvo={{ tipo: "grupo", id: g.id }} aba={`grupo:${g.id}`} ativa={ativa} abrir={abrir} rotulo={<><IconHash /> {g.nome.toLowerCase()}</>} />
        ))}
        {contatos.map((a) => (
          <Pasta key={a.id} services={services} alvo={{ tipo: "agente", id: a.id }} aba={a.id} ativa={ativa} abrir={abrir} rotulo={<><Avatar id={a.id} label={a.nome} size={16} /> {a.nome}</>} />
        ))}
        <button className={item("novo-agente")} onClick={() => abrir("novo-agente")}>
          <IconPlus /> Novo agente
        </button>
      </Secao>
      <Projetos services={services} ativa={ativa} abrir={abrir} />
      <Secao titulo={`Cérebro${cerebro ? ` (${cerebro.neuronios.length})` : ""}`}>
        {cerebro && cerebro.neuronios.length === 0 && <p className="vs-vazio">Vazio. Use /clear ao fechar um assunto.</p>}
        {cerebro &&
          TIPOS.map((t) => {
            const lista = cerebro.neuronios.filter((n) => n.tipo === t).sort((a, b) => b.usos - a.usos || a.nome.localeCompare(b.nome));
            if (!lista.length) return null;
            const aberto = abertos.has(t);
            return (
              <div key={t}>
                <button
                  className="vs-item"
                  onClick={() => setAbertos((s) => { const n = new Set(s); if (n.has(t)) n.delete(t); else n.add(t); return n; })}
                  aria-expanded={aberto}
                >
                  <IconChevron aberto={aberto} />
                  <span className="bolinha" style={{ background: `var(${VAR_TIPO[t]})` }} /> {TIPO_PLURAL[t]}
                  <span className="vs-contagem">{lista.length}</span>
                </button>
                {aberto &&
                  lista.slice(0, 50).map((n) => (
                    <button key={n.id} className="vs-item vs-folha" onClick={() => abrir("quadro", n.id)} title={n.resumo}>
                      {n.nome}
                    </button>
                  ))}
              </div>
            );
          })}
        <button className="vs-item" onClick={() => abrir("quadro")}>Abrir quadro</button>
        <button className="vs-item" onClick={() => abrir("grafo")}>Abrir grafo (rede)</button>
        <button className="vs-item" onClick={() => abrir("memoria")}>Lista e núcleo</button>
      </Secao>
    </>
  );
}

/** Lateral "Busca": procura no cérebro e em todas as conversas (0 tokens, busca local). */
export function BuscaLateral({ services, abrir }: { services: Services; abrir: (id: string, foco?: string) => void }) {
  const cerebro = useCerebro(services);
  const [q, setQ] = useState("");
  const [conversas, setConversas] = useState<Achado[]>([]);
  const achados = cerebro && q.trim() ? rankear(cerebro, q).slice(0, 15) : [];

  useEffect(() => {
    if (!q.trim()) {
      setConversas([]);
      return;
    }
    let vivo = true;
    const t = setTimeout(() => {
      const chaves = [
        ...[...services.groups.keys()].map((g) => `conv-grupo-${g}`),
        ...[...services.agents.values()].filter((a) => a.papel === "especialista").map((a) => `conv-direto-${a.id}`),
        ...services.sessoes.lista().map((x) => x.chave),
      ].filter((k, i, todas) => todas.indexOf(k) === i);
      void buscarConversas(services.storage, chaves, q).then((r) => vivo && setConversas(r));
    }, 200);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [q, services]);

  const sessaoDe = (k: string) => services.sessoes.lista().find((x) => x.chave === k);
  const abaDe = (k: string) => {
    const se = sessaoDe(k);
    if (se) return `sessao:${se.id}`;
    return k.startsWith("conv-grupo-") ? `grupo:${k.slice(11)}` : k.slice(12);
  };
  const nomeDe = (k: string) => {
    const se = sessaoDe(k);
    if (se) return se.titulo;
    return k.startsWith("conv-grupo-") ? `#${k.slice(11)}` : services.agents.get(k.slice(12))?.nome ?? k;
  };

  return (
    <>
      <header className="vs-lateral-titulo">Buscar</header>
      <div className="vs-busca">
        <input autoFocus placeholder="ALB, backup, 502…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar no cérebro e nas conversas" />
      </div>
      {q && achados.length === 0 && conversas.length === 0 && <p className="vs-vazio">Nada encontrado.</p>}
      {achados.length > 0 && <p className="vs-busca-sec">Cérebro ({achados.length})</p>}
      {achados.map(({ n }) => (
        <button key={n.id} className="vs-item vs-resultado" onClick={() => abrir("quadro", n.id)}>
          <span className="bolinha" style={{ background: `var(${VAR_TIPO[n.tipo]})` }} />
          <span>
            <strong>{n.nome}</strong>
            <small>{n.resumo}</small>
          </span>
        </button>
      ))}
      {conversas.length > 0 && <p className="vs-busca-sec">Conversas ({conversas.length})</p>}
      {conversas.map((a) => (
        <button key={`${a.conversa}-${a.indice}`} className="vs-item vs-resultado" onClick={() => abrir(abaDe(a.conversa))}>
          <span>
            <strong>{nomeDe(a.conversa)} · {a.role === "user" ? "você" : "resposta"} · {new Date(a.at).toLocaleDateString("pt-BR")}</strong>
            <small>{a.trecho}</small>
          </span>
        </button>
      ))}
    </>
  );
}
