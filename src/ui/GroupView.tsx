import { useEffect, useMemo, useState } from "react";
import { ImagesUnsupportedError } from "../adapters/claude";
import { BudgetExceededError } from "../core/budget";
import { loadConversation } from "../core/chat";
import { visibleFrom, type Conversation } from "../core/conversation";
import { groupKey, sendGroup, type GroupEvent } from "../core/group";
import { requestReplica } from "../core/replica";
import type { GroupDef } from "../core/groups";
import { Avatar } from "./Avatar";
import { Composer } from "./Composer";
import { IconBroom, IconDoc, IconHash } from "./icons";
import { useTopic } from "./useTopic";
import { MessageList, type Row, type ThreadItem } from "./MessageList";
import type { Anexo } from "./prepareImage";
import { emRodada, bloqueioMeta, type Services } from "./services";
import { votar } from "../core/feedback";
import { desfazerUltima, exportarMarkdown } from "../core/historico";
import { copiar } from "./Markdown";
import { precisaFontes, SemFontesError, ultimaResposta, verificarNaWeb } from "../core/fontes";
import { useWeb } from "./useWeb";
import type { Sessao } from "../core/sessoes";
import { SessaoTopo } from "./SessaoTopo";
import { arquivarSessao } from "../core/arquivar";
import { WebSearchError } from "../adapters/webSearch";

interface Progresso {
  falantes?: string[];
  viaMencao?: boolean;
  falas: { agentId: string; texto: string; passou: boolean }[];
  sintese?: string;
}

export function GroupView({
  services, group, chave: chaveProp, sessao, inicial, onInicialUsado,
}: {
  services: Services;
  group: GroupDef;
  chave?: string;
  sessao?: Sessao;
  inicial?: string;
  onInicialUsado?: () => void;
}) {
  const chave = chaveProp ?? groupKey(group.id);
  const [conv, setConv] = useState<Conversation | null>(null);
  const [texto, setTexto] = useState("");
  const [enviado, setEnviado] = useState<string | null>(null);
  const [prog, setProg] = useState<Progresso | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [anexo, setAnexo] = useState<Anexo | null>(null);
  const [anexoEnviado, setAnexoEnviado] = useState<Anexo | null>(null);
  const [diagrama, setDiagrama] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [mostrarAntigas, setMostrarAntigas] = useState(false);
  const topico = useTopic(services, chave, "sintetizador", setConv, group.id);

  const [revisando, setRevisando] = useState(false);

  async function replica() {
    if (prog || revisando) return;
    setErro(null);
    setAviso("Agentes revisando a resposta…");
    setRevisando(true);
    try {
      const r = await emRodada(services, chave, "Pedir réplica", () => requestReplica(services, group.id, chave));
      setConv(r.conversa);
      setAviso(
        r.revisou
          ? `Réplica: ${r.objecoes.map((o) => nome(o.agentId)).join(", ")} apontou ajuste; síntese revisada.`
          : "Réplica: todos confirmaram a resposta. Nada mudou.",
      );
    } catch (e) {
      setAviso(null);
      setErro(e instanceof BudgetExceededError ? e.message : "Não consegui pedir a réplica agora.");
    } finally {
      setRevisando(false);
    }
  }

  const webOk = useWeb(services);
  async function verificar() {
    if (prog || revisando || !services.web) return;
    setErro(null);
    setAviso("Buscando fontes na web…");
    setRevisando(true);
    try {
      const web = services.web;
      const r = await emRodada(services, chave, "Verificar na web", () => verificarNaWeb({ ...services, web }, chave, group.id));
      setConv(r.conversa);
      setAviso(`Resposta revisada com ${r.fontes.length} fonte(s).`);
    } catch (e) {
      setAviso(null);
      setErro(e instanceof BudgetExceededError || e instanceof SemFontesError || e instanceof WebSearchError ? e.message : "Não consegui verificar agora.");
    } finally {
      setRevisando(false);
    }
  }

  async function editar() {
    if (prog || !conv) return;
    const r = desfazerUltima(conv);
    if (!r) {
      setAviso("Essa pergunta já entrou no resumo da conversa e não dá mais para editar.");
      return;
    }
    await services.storage.set(chave, r.conv);
    setConv(r.conv);
    setTexto(r.pergunta.content);
    setAviso("Pergunta de volta na caixa de texto: ajuste e envie de novo.");
  }

  async function exportar() {
    if (!conv) return;
    const titulo = `#${group.nome.toLowerCase()} (${new Date().toLocaleDateString("pt-BR")})`;
    const md = exportarMarkdown(conv, titulo, (id) => nome(id ?? "sintetizador"));
    const copiou = await copiar(md);
    await services.memory.addDoc({ titulo: `Conversa ${titulo}`, conteudo: md, tags: ["conversa"], agentId: "sintetizador", criadaEm: Date.now() });
    setAviso(`${copiou ? "Copiada em markdown e salva" : "Salva"} em Docs.`);
  }

  async function comando(c: "clear" | "doc") {
    setErro(null);
    setAviso(c === "clear" ? "Arquivando e limpando…" : "Gerando doc…");
    setAviso(await emRodada(services, chave, c === "clear" ? "/clear: arquivar e limpar" : "/doc: gerar doc", () => topico.executar(c)));
    setMostrarAntigas(false);
  }
  // comandos vindos da paleta (Ctrl+K) para esta conversa
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ conversa: string; comando: "clear" | "doc" }>).detail;
      if (d?.conversa === chave) void comando(d.comando);
    };
    window.addEventListener("messager-comando", on);
    return () => window.removeEventListener("messager-comando", on);
  });

  const nome = (id: string) => services.agents.get(id)?.nome ?? (id === "sintetizador" ? "Síntese" : id === "visao" ? "Visão" : id);

  useEffect(() => {
    let vivo = true;
    loadConversation(services.storage, chave).then((c) => vivo && setConv(c));
    return () => {
      vivo = false;
    };
  }, [services, chave]);

  const [inicialFeito, setInicialFeito] = useState(false);
  useEffect(() => {
    if (!inicial || inicialFeito || !conv) return;
    setInicialFeito(true);
    onInicialUsado?.();
    if (!conv.mensagens.length) void enviar(inicial);
  }, [inicial, inicialFeito, conv]);

  async function alternarArquivo() {
    if (!sessao) return;
    if (sessao.arquivada) {
      await services.sessoes.atualizar(sessao.id, { arquivada: false });
      setAviso("Sessão reaberta.");
      return;
    }
    setAviso("Arquivando: guardando o assunto no cérebro…");
    try {
      const r = await emRodada(services, chave, "Arquivar sessão", () => arquivarSessao(services, services.sessoes, sessao));
      setAviso(r.doc ? `Arquivada. Resumo salvo no doc "${r.doc.titulo}" e no cérebro.` : "Arquivada (não havia conteúdo para resumir).");
    } catch {
      setAviso("Não consegui arquivar agora.");
    }
  }

  function onEvent(e: GroupEvent) {
    setProg((p) => {
      const base = p ?? { falas: [] };
      if (e.tipo === "falantes") return { ...base, falantes: e.ids, viaMencao: e.viaMencao };
      if (e.tipo === "fala") return { ...base, falas: [...base.falas, e] };
      return { ...base, sintese: e.texto };
    });
  }

  async function enviar(forcado?: string) {
    const t = (forcado ?? texto).trim();
    if ((!t && !anexo) || prog) return;
    setErro(null);
    setAviso(null);
    const bloqueio = bloqueioMeta(services);
    if (bloqueio) {
      setErro(bloqueio);
      return;
    }
    setEnviado(t);
    setTexto("");
    const img = anexo;
    setAnexoEnviado(img);
    setAnexo(null);
    setProg({ falas: [] });
    try {
      const url = img ? await services.images.save(img.blob, img.thumb) : undefined;
      const r = await emRodada(services, chave, t, () => sendGroup(services, group.id, t, onEvent, {
        chave,
        forcarTier: sessao && sessao.tier !== "auto" ? sessao.tier : undefined,
        imagem: img ? { blob: img.blob, tokens: img.tokens, url } : undefined,
        diagrama,
      }));
      setConv(r.conversa);
      if (sessao) void services.sessoes.tocar(sessao.id);
      setDiagrama(false);
      if (img) URL.revokeObjectURL(img.previewUrl);
    } catch (e) {
      setTexto(t);
      setAnexo(img);
      setErro(
        e instanceof BudgetExceededError || e instanceof ImagesUnsupportedError
          ? e.message
          : "O grupo não conseguiu responder. Tente de novo.",
      );
    } finally {
      setProg(null);
      setEnviado(null);
      setAnexoEnviado(null);
    }
  }

  // Falas internas viram "thread" da mensagem final que vem logo depois delas.
  const inicio = conv && !mostrarAntigas ? visibleFrom(conv) : 0;
  const rows = useMemo<Row[]>(() => {
    if (!conv) return [];
    const out: Row[] = [];
    let pend: ThreadItem[] = [];
    const ultimaPergunta = conv.mensagens.map((m) => m.role).lastIndexOf("user");
    conv.mensagens.forEach((m, i) => {
      if (i < inicio) return;
      if (m.interna) {
        pend.push({ autorId: m.agentId ?? "", autorNome: nome(m.agentId ?? ""), texto: m.content, tokens: m.tokens });
        return;
      }
      const deUsuario = m.role === "user";
      out.push({
        key: `${i}-${m.at}`,
        autorId: deUsuario ? "voce" : m.agentId ?? "sintetizador",
        autorNome: deUsuario ? "Você" : m.replica ? "Síntese revisada" : nome(m.agentId ?? "sintetizador"),
        at: m.at,
        texto: m.content,
        tokens: deUsuario ? undefined : m.tokens,
        thread: pend.length ? pend : undefined,
        imagemUrl: m.imagem?.url,
        imagemTokens: m.imagem?.tokens,
        feedback: m.feedback,
        leve: !deUsuario && m.tier === "quick",
        fontes: m.fontes,
        cerebro: m.cerebro,
        onEditar: deUsuario && i === ultimaPergunta ? () => void editar() : undefined,
        onVoto: deUsuario ? undefined : async (v) => setConv(await votar(services.storage, chave, conv, i, v)),
      });
      pend = [];
    });
    // "Pedir réplica" só na última resposta final.
    const ultima = out.at(-1);
    if (ultima && ultima.autorId !== "voce") {
      ultima.onReplica = () => void replica();
      const alvo = ultimaResposta(conv);
      if (webOk && !revisando && alvo && !conv.mensagens[alvo.iResposta].fontes) {
        ultima.onVerificar = () => void verificar();
        ultima.verificarDestaque = precisaFontes(conv.mensagens[alvo.iPergunta].content);
      }
    }
    return out;
  }, [conv, services, inicio, webOk, revisando, prog]);

  const status = prog
    ? prog.falantes
      ? `${prog.viaMencao ? "Chamados por @menção" : "Moderador chamou"}: ${prog.falantes.map(nome).join(", ")}`
      : "Moderador escolhendo quem responde…"
    : null;

  const extra = prog ? (
    <>
      <article className="vc-msg vc-user pendente">
        <header className="vc-cab"><Avatar id="voce" label="Eu" size={18} /><strong>Você</strong></header>
        <div className="vc-corpo">
          {anexoEnviado && <img className="msg-img" src={anexoEnviado.thumb} alt="Imagem enviada" />}
          {enviado && <p className="vc-texto-user">{enviado}</p>}
        </div>
      </article>
      <p className="vc-status"><span className="st st-rodando" aria-hidden="true" /> {status}</p>
      {prog.falas.map((f) => (
        <article key={f.agentId} className="vc-msg vc-fala">
          <header className="vc-cab"><Avatar id={f.agentId} label={nome(f.agentId)} size={16} /><strong>{nome(f.agentId)}</strong><span className="vc-meta">fala interna</span></header>
          <div className="vc-corpo"><p>{f.passou ? "PASSO: nada novo a acrescentar." : f.texto}</p></div>
        </article>
      ))}
      {prog.sintese !== undefined && (
        <article className="vc-msg vc-agente">
          <header className="vc-cab"><Avatar id="sintetizador" label="Síntese" size={18} /><strong>Síntese</strong></header>
          <div className="vc-corpo"><p>{prog.sintese || "escrevendo…"}</p></div>
        </article>
      )}
    </>
  ) : undefined;

  return (
    <div className="area-canal">
    <section className="canal">
      <header className="canal-topo">
        {sessao ? (
          <SessaoTopo services={services} sessao={sessao} rotuloAlvo={`#${group.nome.toLowerCase()} · ${group.membros.map(nome).join(", ")}`} onArquivar={() => void alternarArquivo()} />
        ) : (
          <>
        <div className="canal-titulo">
          <IconHash />
          <h1>{group.nome.toLowerCase()}</h1>
          <span className="membros">
            {group.membros.map((id) => <Avatar key={id} id={id} label={nome(id)} size={20} />)}
            <small>{group.membros.length}</small>
          </span>
        </div>
        <p className="canal-desc">
          {group.membros.map(nome).join(", ")} · use @{group.membros[0]} para chamar alguém direto
        </p>
          </>
        )}
        <div className="canal-acoes">
          <button onClick={() => void comando("doc")} disabled={topico.ocupado || !!prog} title="Cria um doc do assunto atual (/doc)">
            <IconDoc /> Gerar doc
          </button>
          <button onClick={() => void comando("clear")} disabled={topico.ocupado || !!prog} title="Limpa a conversa e guarda o que importa na memória (/clear)">
            <IconBroom /> Limpar
          </button>
          <button onClick={() => void exportar()} disabled={!conv?.mensagens.length} title="Copia a conversa em markdown e salva em Docs (0 tokens)">
            <IconDoc /> Exportar
          </button>
        </div>
      </header>

      <MessageList
        rows={rows}
        ocultas={conv ? { n: visibleFrom(conv), mostrando: mostrarAntigas, alternar: () => setMostrarAntigas((v) => !v) } : undefined}
        extra={extra}
        vazio={
          <>
            <span className="vazio-icone"><IconHash /></span>
            <h2>Este é o início de #{group.nome.toLowerCase()}</h2>
            <p>
              O moderador escolhe quem responde. Use @{group.membros.join(", @")} para chamar direto e economizar uma
              chamada.
            </p>
          </>
        }
      />

      {aviso && <p className="faixa faixa-aviso">{aviso}</p>}
      {erro && <p className="faixa faixa-erro">{erro}</p>}

      <Composer
        valor={texto}
        placeholder={`Pergunte ao #${group.nome.toLowerCase()} (use @aws para chamar alguém), ou / para comandos`}
        desabilitado={!!prog || topico.ocupado || revisando}
        anexo={anexo}
        diagrama={diagrama}
        onAnexo={setAnexo}
        onDiagrama={setDiagrama}
        onChange={setTexto}
        onEnviar={() => void enviar()}
        onComando={(c) => void comando(c)}
      />
    </section>
    </div>
  );
}
