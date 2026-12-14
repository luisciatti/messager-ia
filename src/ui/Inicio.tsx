import { useState } from "react";
import { escolherDestino, type Alvo, type Sessao, type TierSessao } from "../core/sessoes";
import { Avatar } from "./Avatar";
import { IconHash, IconSend } from "./icons";
import { emRodada, type Services } from "./services";
import { useSessoes } from "./useSessoes";

const quando = (ms: number) => {
  const d = Math.floor((Date.now() - ms) / 86_400_000);
  return d <= 0 ? "hoje" : d === 1 ? "ontem" : `${d} dias`;
};

/**
 * Tela inicial (como a do claude.ai). Sem alvo = ADM: ele escolhe o agente se você deixar
 * em "Automático". Com alvo = início do agente/#grupo. Enviar cria uma sessão nova.
 */
export function Inicio({
  services, alvo, abrirSessao,
}: {
  services: Services;
  alvo: Alvo | null;
  abrirSessao: (s: Sessao, primeira: string) => void;
}) {
  useSessoes(services);
  const [texto, setTexto] = useState("");
  const [projeto, setProjeto] = useState("");
  const [novoProjeto, setNovoProjeto] = useState(false);
  const [tier, setTier] = useState<TierSessao>("auto");
  const [escolha, setEscolha] = useState("auto");
  const [status, setStatus] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [verArquivadas, setVerArquivadas] = useState(false);

  const agentes = [...services.agents.values()].filter((a) => a.papel === "especialista");
  const grupos = [...services.groups.values()];
  const nomeAlvo = (a: Alvo) => (a.tipo === "grupo" ? `#${services.groups.get(a.id)?.nome.toLowerCase() ?? a.id}` : services.agents.get(a.id)?.nome ?? a.id);
  const agente = alvo?.tipo === "agente" ? services.agents.get(alvo.id) : undefined;
  const grupo = alvo?.tipo === "grupo" ? services.groups.get(alvo.id) : undefined;

  const recentes = alvo
    ? services.sessoes.doAlvo(alvo, verArquivadas)
    : [...services.sessoes.lista()].filter((s) => verArquivadas || !s.arquivada).sort((a, b) => b.atualizadaEm - a.atualizadaEm).slice(0, 12);

  async function enviar() {
    const t = texto.trim();
    if (!t || ocupado) return;
    setOcupado(true);
    setStatus(null);
    try {
      let destino: Alvo;
      if (alvo) destino = alvo;
      else if (escolha !== "auto") destino = escolha.startsWith("grupo:") ? { tipo: "grupo", id: escolha.slice(6) } : { tipo: "agente", id: escolha };
      else {
        setStatus("ADM escolhendo quem atende…");
        const d = await emRodada(services, "inicio", `ADM: ${t}`, () => escolherDestino(services, t));
        destino = d.alvo;
        setStatus(`ADM encaminhou para ${nomeAlvo(d.alvo)} (${d.motivo}).`);
      }
      const s = await services.sessoes.criar(destino, t, { projeto: projeto.trim() || undefined, tier });
      setTexto("");
      abrirSessao(s, t);
    } catch {
      setStatus("Não consegui criar a sessão agora.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="inicio">
      <div className="inicio-centro">
        <h1 className="inicio-titulo">
          {agente ? <Avatar id={agente.id} label={agente.nome} size={28} /> : grupo ? <IconHash /> : <span className="inicio-marca">✳</span>}
          {agente ? agente.nome : grupo ? `#${grupo.nome.toLowerCase()}` : "No que vamos trabalhar?"}
        </h1>
        <p className="inicio-sub">
          {agente
            ? agente.instrucoes.split("\n")[0].replace(/^Escopo:\s*/i, "")
            : grupo
              ? `${grupo.membros.map((m) => services.agents.get(m)?.nome ?? m).join(", ")} discutem e a síntese responde`
              : "Deixe em Automático e o ADM escolhe o agente certo. Cada mensagem abre uma sessão própria."}
        </p>

        <div className="inicio-caixa">
          <textarea
            autoFocus
            rows={3}
            value={texto}
            placeholder={agente ? `Pergunte a ${agente.nome}… (/rca, /runbook, /mudanca)` : "Descreva a tarefa ou a dúvida…"}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void enviar();
              }
            }}
            aria-label="Primeira mensagem da sessão"
          />
          <div className="inicio-rodape">
            <small>Enter cria a sessão · Shift+Enter quebra linha</small>
            <button className="enviar" onClick={() => void enviar()} disabled={!texto.trim() || ocupado} aria-label="Criar sessão"><IconSend /></button>
          </div>
        </div>

        <div className="inicio-opcoes">
          {novoProjeto ? (
            <input
              className="inicio-novo-projeto"
              autoFocus
              placeholder="Nome do projeto"
              value={projeto}
              onChange={(e) => setProjeto(e.target.value)}
              onBlur={() => setNovoProjeto(false)}
              onKeyDown={(e) => e.key === "Enter" && setNovoProjeto(false)}
              aria-label="Nome do novo projeto"
            />
          ) : (
            <select value={projeto} onChange={(e) => (e.target.value === "__novo" ? (setProjeto(""), setNovoProjeto(true)) : setProjeto(e.target.value))} aria-label="Projeto ou pasta">
              <option value="">📁 Projeto ou pasta</option>
              {[...new Set([...services.sessoes.projetos(), ...(projeto ? [projeto] : [])])].map((p) => <option key={p} value={p}>📁 {p}</option>)}
              <option value="__novo">+ Novo projeto…</option>
            </select>
          )}
          <span className="inicio-espaco" />
          {!alvo && (
            <select value={escolha} onChange={(e) => setEscolha(e.target.value)} aria-label="Quem atende">
              <option value="auto">ADM escolhe</option>
              {agentes.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
              {grupos.map((g) => <option key={g.id} value={`grupo:${g.id}`}>#{g.nome.toLowerCase()}</option>)}
            </select>
          )}
          <select value={tier} onChange={(e) => setTier(e.target.value as TierSessao)} aria-label="Modelo" title="Automático escolhe pelo tipo de pergunta">
            <option value="auto">Automático</option>
            <option value="quick">Rápido</option>
            <option value="default">Padrão</option>
            <option value="complex">Profundo</option>
          </select>
        </div>
        {status && <p className="inicio-status">{status}</p>}

        <div className="inicio-recentes">
          <div className="inicio-recentes-topo">
            <span>{alvo ? "Sessões" : "Recentes"}</span>
            <button className="link" onClick={() => setVerArquivadas((v) => !v)}>{verArquivadas ? "Esconder arquivadas" : "Mostrar arquivadas"}</button>
          </div>
          {recentes.length === 0 && <p className="ajuda">Nenhuma sessão ainda.</p>}
          {recentes.map((s) => (
            <button key={s.id} className="inicio-sessao" onClick={() => abrirSessao(s, "")}>
              <span className="inicio-sessao-titulo">
                {!alvo && <span className="inicio-sessao-alvo">{nomeAlvo(s.alvo)} ›</span>} {s.titulo}
                {s.arquivada && <span className="tag">arquivada</span>}
              </span>
              <span className="inicio-sessao-meta">{s.projeto ? `📁 ${s.projeto} · ` : ""}{quando(s.atualizadaEm)}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
