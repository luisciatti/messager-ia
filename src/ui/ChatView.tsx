import { useEffect, useMemo, useState } from "react";
import type { AgentDef } from "../core/agents";
import { ImagesUnsupportedError } from "../adapters/claude";
import { BudgetExceededError } from "../core/budget";
import { directKey, loadConversation, retryLast, sendDirect, useSaved } from "../core/chat";
import { visibleFrom, type Conversation } from "../core/conversation";
import { findFixada, type Fixada } from "../core/memory";
import { Avatar } from "./Avatar";
import { Composer } from "./Composer";
import { IconBroom, IconDoc } from "./icons";
import { useTopic } from "./useTopic";
import { MessageList, type Row } from "./MessageList";
import type { Anexo } from "./prepareImage";
import type { ArquivoTexto } from "../core/arquivos";
import { desfazerUltima, exportarMarkdown } from "../core/historico";
import { copiar } from "./Markdown";
import { emRodada, bloqueioMeta, recarregarAgentes, type Services } from "./services";
import { removeCustomAgent } from "../core/customAgents";
import { votar } from "../core/feedback";
import { precisaFontes, SemFontesError, ultimaResposta, verificarNaWeb } from "../core/fontes";
import { useWeb } from "./useWeb";
import type { Sessao } from "../core/sessoes";
import { SessaoTopo } from "./SessaoTopo";
import { arquivarSessao } from "../core/arquivar";
import { WebSearchError } from "../adapters/webSearch";

export function ChatView({
  services, agent, onRemovido, chave: chaveProp, sessao, inicial, onInicialUsado,
}: {
  services: Services;
  agent: AgentDef;
  onRemovido?: () => void;
  /** Conversa (sessão). Padrão: a conversa geral do agente. */
  chave?: string;
  sessao?: Sessao;
  /** Primeira mensagem vinda da tela inicial: é enviada assim que a sessão abre. */
  inicial?: string;
  onInicialUsado?: () => void;
}) {
  const chave = chaveProp ?? directKey(agent.id);
  const custom = (agent as { custom?: boolean }).custom === true;
  const [confirmar, setConfirmar] = useState(false);

  async function excluir() {
    if (!confirmar) {
      setConfirmar(true);
      return;
    }
    await removeCustomAgent(services.storage, agent.id);
    await recarregarAgentes(services);
    onRemovido?.();
  }
  const [conv, setConv] = useState<Conversation | null>(null);
  const [texto, setTexto] = useState("");
  const [enviado, setEnviado] = useState<string | null>(null);
  const [parcial, setParcial] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sugestao, setSugestao] = useState<Fixada | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [anexo, setAnexo] = useState<Anexo | null>(null);
  const [arquivo, setArquivo] = useState<ArquivoTexto | null>(null);
  const [arquivoEnviado, setArquivoEnviado] = useState<ArquivoTexto | null>(null);
  const [diagrama, setDiagrama] = useState(false);
  const [anexoEnviado, setAnexoEnviado] = useState<Anexo | null>(null);
  const [mostrarAntigas, setMostrarAntigas] = useState(false);
  const topico = useTopic(services, chave, agent.id, setConv);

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


  useEffect(() => {
    let vivo = true;
    loadConversation(services.storage, chave).then((c) => vivo && setConv(c));
    return () => {
      vivo = false;
    };
  }, [services, chave]);

  // mensagem vinda da tela inicial: envia uma vez, assim que a conversa carregar
  const [inicialFeito, setInicialFeito] = useState(false);
  useEffect(() => {
    if (!inicial || inicialFeito || !conv) return;
    setInicialFeito(true);
    onInicialUsado?.();
    if (!conv.mensagens.length) void enviar(true, inicial);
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

  const enviando = parcial !== null;

  async function enviar(ignorarFixada = false, forcado?: string) {
    const t = (forcado ?? texto).trim();
    if ((!t && !anexo && !arquivo) || enviando) return;
    setErro(null);
    setAviso(null);
    const bloqueio = bloqueioMeta(services);
    if (bloqueio) {
      setErro(bloqueio);
      return;
    }
    if (!ignorarFixada && !anexo && !arquivo && !t.startsWith("/")) {
      const f = findFixada((await services.memory.load()).fixadas, agent.id, t);
      if (f) {
        setSugestao(f);
        return;
      }
    }
    setSugestao(null);
    setEnviado(t);
    setTexto("");
    const img = anexo;
    setAnexoEnviado(img);
    setAnexo(null);
    const arq = arquivo;
    setArquivoEnviado(arq);
    setArquivo(null);
    setParcial("");
    try {
      const url = img ? await services.images.save(img.blob, img.thumb) : undefined;
      const r = await emRodada(services, chave, t, () => sendDirect(services, agent.id, t, setParcial, {
        imagem: img ? { blob: img.blob, tokens: img.tokens, url } : undefined,
        diagrama,
        arquivo: arq ?? undefined,
        chave,
        forcarTier: sessao && sessao.tier !== "auto" ? sessao.tier : undefined,
      }));
      if (sessao) void services.sessoes.tocar(sessao.id);
      setConv(r.conversa);
      setDiagrama(false);
      if (img) URL.revokeObjectURL(img.previewUrl);
      // os neurônios usados já aparecem na própria resposta; aqui só o que não aparece lá
      if (r.docSalvo) {
        setAviso(`Doc salvo: "${r.docSalvo.titulo}". Está em Docs e no cérebro.`);
        return;
      }
      const partes = [
        ...r.docsUsados.map((d) => `consultou o doc "${d}"`),
        r.salvos.length ? `+${r.salvos.length} neurônio(s) salvo(s)` : "",
      ].filter(Boolean);
      if (partes.length) setAviso(`Cérebro: ${partes.join(", ")}.`);
    } catch (e) {
      setTexto(t);
      setAnexo(img);
      setArquivo(arq);
      setErro(
        e instanceof BudgetExceededError || e instanceof ImagesUnsupportedError
          ? e.message
          : "Não consegui falar com o agente. Tente de novo.",
      );
    } finally {
      setParcial(null);
      setEnviado(null);
      setAnexoEnviado(null);
      setArquivoEnviado(null);
    }
  }

  async function refazer() {
    if (enviando || !conv) return;
    setErro(null);
    setAviso(null);
    // mostra a pergunta de novo como pendente, sem a resposta antiga
    setEnviado(conv.mensagens.at(-2)?.content ?? "");
    setConv({ ...conv, mensagens: conv.mensagens.slice(0, -2) });
    setParcial("");
    try {
      const r = await emRodada(services, chave, "Refazer no modelo padrão", () => retryLast(services, agent.id, "default", setParcial, chave));
      setConv(r.conversa);
    } catch {
      setErro("Não consegui refazer agora.");
      setConv(await loadConversation(services.storage, chave));
    } finally {
      setParcial(null);
      setEnviado(null);
    }
  }

  const webOk = useWeb(services);
  const [verificando, setVerificando] = useState(false);
  async function verificar() {
    if (enviando || verificando || !services.web) return;
    setErro(null);
    setAviso("Buscando fontes na web…");
    setVerificando(true);
    try {
      const web = services.web;
      const r = await emRodada(services, chave, "Verificar na web", () => verificarNaWeb({ ...services, web }, chave));
      setConv(r.conversa);
      setAviso(`Resposta revisada com ${r.fontes.length} fonte(s).`);
    } catch (e) {
      setAviso(null);
      setErro(e instanceof BudgetExceededError || e instanceof SemFontesError || e instanceof WebSearchError ? e.message : "Não consegui verificar agora.");
    } finally {
      setVerificando(false);
    }
  }

  async function editar() {
    if (enviando || !conv) return;
    const r = desfazerUltima(conv);
    if (!r) {
      setAviso("Essa pergunta já entrou no resumo da conversa e não dá mais para editar.");
      return;
    }
    await services.storage.set(chave, r.conv);
    setConv(r.conv);
    setTexto(r.pergunta.content);
    setArquivo(r.pergunta.arquivo ?? null);
    setAviso("Pergunta de volta na caixa de texto: ajuste e envie de novo.");
  }

  async function exportar() {
    if (!conv) return;
    const titulo = `Conversa com ${agent.nome} (${new Date().toLocaleDateString("pt-BR")})`;
    const md = exportarMarkdown(conv, titulo, (id) => services.agents.get(id ?? "")?.nome ?? agent.nome);
    const copiou = await copiar(md);
    await services.memory.addDoc({ titulo, conteudo: md, tags: ["conversa"], agentId: agent.id, criadaEm: Date.now() });
    setAviso(`${copiou ? "Copiada em markdown e salva" : "Salva"} em Docs como "${titulo}".`);
  }

  async function usarFixada(f: Fixada) {
    setConv(await useSaved(services, agent.id, texto.trim(), f, chave));
    setTexto("");
    setSugestao(null);
    setAviso("Resposta reaproveitada: 0 tokens.");
  }

  const inicio = conv && !mostrarAntigas ? visibleFrom(conv) : 0;
  const rows = useMemo<Row[]>(() => {
    if (!conv) return [];
    const ultimaPergunta = conv.mensagens.map((m) => m.role).lastIndexOf("user");
    return conv.mensagens.slice(inicio).map((m, j) => {
      const i = j + inicio;
      const deUsuario = m.role === "user";
      const row: Row = {
        key: `${i}-${m.at}`,
        autorId: deUsuario ? "voce" : agent.id,
        autorNome: deUsuario ? "Você" : agent.nome,
        at: m.at,
        texto: m.content,
        tokens: deUsuario ? undefined : m.tokens,
        reaproveitada: m.reaproveitada,
        imagemUrl: m.imagem?.url,
        imagemTokens: m.imagem?.tokens,
        feedback: m.feedback,
        leve: !deUsuario && m.tier === "quick",
        fontes: m.fontes,
        cerebro: m.cerebro,
        ferramentas: m.ferramentas,
        arquivo: m.arquivo ? { nome: m.arquivo.nome, tokens: m.arquivo.tokens, cortado: m.arquivo.cortado, texto: m.arquivo.texto } : undefined,
      };
      if (deUsuario && i === ultimaPergunta) row.onEditar = () => void editar();
      if (!deUsuario && !m.reaproveitada) {
        row.onVoto = async (v) => setConv(await votar(services.storage, chave, conv, i, v));
      }
      if (!deUsuario && m.tier === "quick" && i === conv.mensagens.length - 1 && !conv.mensagens[i - 1]?.imagem) {
        row.onRefazer = () => void refazer();
      }
      if (webOk && !verificando && !m.fontes && ultimaResposta(conv)?.iResposta === i) {
        const pergunta = conv.mensagens[i - 1]?.content ?? "";
        row.onVerificar = () => void verificar();
        row.verificarDestaque = precisaFontes(pergunta);
      }
      if (!deUsuario && !m.reaproveitada) {
        row.onPin = async () => {
          const pergunta = [...conv.mensagens.slice(0, i)].reverse().find((x) => x.role === "user");
          if (!pergunta) return;
          await services.memory.fixar({ agentId: agent.id, pergunta: pergunta.content, resposta: m.content, criadaEm: Date.now() });
          setAviso("Resposta fixada na memória.");
        };
      }
      return row;
    });
  }, [conv, agent, services, inicio, webOk, verificando]);

  const pendentes: Row[] = enviando
    ? [
        {
          key: "p-user", autorId: "voce", autorNome: "Você", at: Date.now(), texto: enviado ?? "", pendente: true,
          imagemUrl: anexoEnviado?.thumb, imagemTokens: anexoEnviado?.tokens,
          arquivo: arquivoEnviado ?? undefined,
        },
        { key: "p-agent", autorId: agent.id, autorNome: agent.nome, at: Date.now(), texto: parcial || "digitando…", pendente: !parcial },
      ]
    : [];

  return (
    <div className="area-canal">
    <section className="canal">
      <header className="canal-topo">
        {sessao ? (
          <SessaoTopo services={services} sessao={sessao} rotuloAlvo={agent.nome} onArquivar={() => void alternarArquivo()} />
        ) : (
          <>
            <div className="canal-titulo">
              <Avatar id={agent.id} label={agent.nome} size={24} />
              <h1>{agent.nome}</h1>
            </div>
            <p className="canal-desc">{agent.skills.join(" · ")}</p>
          </>
        )}
        <div className="canal-acoes">
          <button onClick={() => void comando("doc")} disabled={topico.ocupado || enviando} title="Cria um doc do assunto atual (/doc)">
            <IconDoc /> Gerar doc
          </button>
          <button onClick={() => void comando("clear")} disabled={topico.ocupado || enviando} title="Limpa a conversa e guarda o que importa na memória (/clear)">
            <IconBroom /> Limpar
          </button>
          <button onClick={() => void exportar()} disabled={!conv?.mensagens.length} title="Copia a conversa em markdown e salva em Docs (0 tokens)">
            <IconDoc /> Exportar
          </button>
          {custom && (
            <button onClick={() => void excluir()} onBlur={() => setConfirmar(false)} className={confirmar ? "perigo" : ""}>
              {confirmar ? "Confirmar exclusão" : "Excluir agente"}
            </button>
          )}
        </div>
      </header>

      <MessageList
        rows={[...rows, ...pendentes]}
        ocultas={conv ? { n: visibleFrom(conv), mostrando: mostrarAntigas, alternar: () => setMostrarAntigas((v) => !v) } : undefined}
        vazio={
          <>
            <Avatar id={agent.id} label={agent.nome} size={56} />
            <h2>Conversa com {agent.nome}</h2>
            <p>{agent.instrucoes.split("\n")[0]}</p>
          </>
        }
      />

      {sugestao && (
        <div className="faixa faixa-sugestao">
          <p>
            Resposta fixada em {new Date(sugestao.criadaEm).toLocaleDateString("pt-BR")} para algo parecido:{" "}
            <em>"{sugestao.pergunta}"</em>
          </p>
          <div className="faixa-acoes">
            <button onClick={() => void usarFixada(sugestao)}>Usar (0 tokens)</button>
            <button className="secundario" onClick={() => void enviar(true)}>Perguntar mesmo assim</button>
          </div>
        </div>
      )}
      {aviso && <p className="faixa faixa-aviso">{aviso}</p>}
      {erro && <p className="faixa faixa-erro">{erro}</p>}

      <Composer
        valor={texto}
        placeholder={`Pergunte a ${agent.nome}, ou digite / para comandos`}
        desabilitado={enviando || topico.ocupado}
        anexo={anexo}
        arquivo={arquivo}
        onArquivo={setArquivo}
        diagrama={diagrama}
        onAnexo={setAnexo}
        onDiagrama={setDiagrama}
        onChange={(v) => {
          setTexto(v);
          setSugestao(null);
        }}
        onEnviar={() => void enviar()}
        onComando={(c) => void comando(c)}
        modelos
      />
    </section>
    </div>
  );
}
