import { useRef, useState } from "react";
import { IconDiagram, IconImage, IconSend } from "./icons";
import { imageFromClipboard, prepareImage, type Anexo } from "./prepareImage";
import { MODELOS } from "../core/modelos";
import { ARQUIVO_MAX_BYTES, ArquivoInvalidoError, EXTENSOES_TEXTO, ehTexto, prepararTexto, type ArquivoTexto } from "../core/arquivos";

const COMANDOS = [
  { id: "clear" as const, nomes: ["/clear", "/limpar"], desc: "limpa a conversa e guarda o que importa na memória" },
  { id: "doc" as const, nomes: ["/doc"], desc: "cria um doc do assunto atual (sem limpar)" },
];

export function Composer(props: {
  valor: string;
  placeholder: string;
  desabilitado: boolean;
  anexo: Anexo | null;
  diagrama: boolean;
  onChange: (v: string) => void;
  onAnexo: (a: Anexo | null) => void;
  onDiagrama: (v: boolean) => void;
  onEnviar: () => void;
  onComando?: (c: "clear" | "doc") => void;
  /** Mostra /rca, /runbook e /mudanca nas sugestões (só no 1:1). */
  modelos?: boolean;
  /** Anexo de texto (log, YAML, Terraform…). Sem essas props, só imagem. */
  arquivo?: ArquivoTexto | null;
  onArquivo?: (a: ArquivoTexto | null) => void;
}) {
  const { valor, placeholder, desabilitado, anexo, diagrama, onChange, onAnexo, onDiagrama, onEnviar, onComando } = props;
  const inputRef = useRef<HTMLInputElement>(null);
  const [arrastando, setArrastando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [processando, setProcessando] = useState(false);

  async function anexar(file: File | null | undefined) {
    if (!file) return;
    setErro(null);
    if (!file.type.startsWith("image/")) {
      if (!props.onArquivo || !ehTexto(file.name, file.type)) {
        setErro(props.onArquivo ? "Tipo de arquivo não suportado (aceita imagem e texto: log, yaml, tf, json…)." : "Aqui só dá para anexar imagem.");
        return;
      }
      if (file.size > ARQUIVO_MAX_BYTES) {
        setErro("Arquivo grande demais (máx. 2 MB).");
        return;
      }
      try {
        props.onArquivo(prepararTexto(file.name, await file.text()));
      } catch (e) {
        setErro(e instanceof ArquivoInvalidoError ? e.message : "Não consegui ler esse arquivo.");
      }
      return;
    }
    setProcessando(true);
    try {
      if (anexo) URL.revokeObjectURL(anexo.previewUrl);
      onAnexo(await prepareImage(file));
    } catch {
      setErro("Não consegui ler essa imagem.");
    } finally {
      setProcessando(false);
    }
  }

  // Não envia enquanto a imagem está sendo reduzida (senão sairia sem ela).
  const podeEnviar = !desabilitado && !processando && (!!valor.trim() || !!anexo || !!props.arquivo);
  const comando = COMANDOS.find((c) => c.nomes.includes(valor.trim().toLowerCase()));
  const digitado = valor.trim().toLowerCase();
  const sugerir = onComando && valor.startsWith("/") && !valor.includes(" ") && !anexo;
  const modelosSugeridos = props.modelos ? MODELOS.filter((m) => m.comando.startsWith(digitado)) : [];

  function submeter() {
    if (comando && onComando) {
      onChange("");
      onComando(comando.id);
      return;
    }
    if (podeEnviar) onEnviar();
  }

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        submeter();
      }}
    >
      {sugerir && (
        <ul className="comandos" role="listbox">
          {COMANDOS.filter((c) => c.nomes.some((n) => n.startsWith(valor.trim().toLowerCase()))).map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  onComando!(c.id);
                }}
              >
                <strong>{c.nomes[0]}</strong> <span>{c.desc}</span>
              </button>
            </li>
          ))}
          {modelosSugeridos.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onChange(`${m.comando} `)}>
                <strong>{m.comando}</strong> <span>{m.desc} (vira doc)</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        className={`composer-caixa ${arrastando ? "arrastando" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => {
          e.preventDefault();
          setArrastando(false);
          void anexar(imageFromClipboard(e) ?? e.dataTransfer.files[0]);
        }}
      >
        {props.arquivo && (
          <div className="anexo anexo-texto">
            <span className="anexo-icone">📄</span>
            <span>
              <strong>{props.arquivo.nome}</strong> · ~{props.arquivo.tokens} tok
              {props.arquivo.cortado ? ` (cortado: ${props.arquivo.linhasOmitidas || "trecho"} linhas omitidas no meio)` : ""}
            </span>
            <button type="button" aria-label="Remover arquivo" onClick={() => props.onArquivo?.(null)}>×</button>
          </div>
        )}
        {anexo && (
          <div className="anexo">
            <img src={anexo.previewUrl} alt="Imagem anexada" />
            <span>~{anexo.tokens} tok</span>
            <button
              type="button"
              aria-label="Remover imagem"
              onClick={() => {
                URL.revokeObjectURL(anexo.previewUrl);
                onAnexo(null);
              }}
            >
              ×
            </button>
          </div>
        )}
        <textarea
          value={valor}
          placeholder={anexo ? "Mensagem opcional sobre a imagem" : placeholder}
          rows={2}
          disabled={desabilitado}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            const f = imageFromClipboard(e);
            if (f) {
              e.preventDefault();
              void anexar(f);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submeter();
            }
          }}
        />
        <div className="composer-rodape">
          <div className="composer-ferramentas">
            <button type="button" className="ferramenta" title={props.onArquivo ? "Anexar imagem ou arquivo de texto (log, yaml, tf…)" : "Anexar imagem (ou cole com Ctrl+V)"} aria-label="Anexar arquivo" onClick={() => inputRef.current?.click()}>
              <IconImage />
            </button>
            <button
              type="button"
              className={`ferramenta ${diagrama ? "ligada" : ""}`}
              title="Pedir um diagrama na resposta (~+150 tokens)"
              aria-pressed={diagrama}
              onClick={() => onDiagrama(!diagrama)}
            >
              <IconDiagram /> <span>Diagrama</span>
            </button>
            <input
              ref={inputRef}
              type="file"
              accept={props.onArquivo ? `image/*,${EXTENSOES_TEXTO.join(",")}` : "image/*"}
              hidden
              onChange={(e) => {
                void anexar(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <small>{erro ?? (processando ? "Preparando imagem…" : "Enter envia · Shift+Enter quebra linha · Ctrl+V cola imagem")}</small>
          </div>
          <button type="submit" className="enviar" disabled={!podeEnviar && !comando} aria-label="Enviar">
            <IconSend />
          </button>
        </div>
      </div>
    </form>
  );
}
