import { useEffect, useMemo, useRef, useState } from "react";
import { rankear, type Cerebro } from "../core/cerebro";
import { terms } from "../core/memory";
import type { Services } from "./services";

export interface Comando {
  id: string;
  rotulo: string;
  dica?: string;
  atalho?: string;
  executar: () => void;
}

/** Paleta de comandos (Ctrl+K): tudo pelo teclado. Busca local, 0 tokens. */
export function Paleta({ services, comandos, abrirNeuronio, fechar }: { services: Services; comandos: Comando[]; abrirNeuronio: (id: string) => void; fechar: () => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const [cerebro, setCerebro] = useState<Cerebro | null>(null);
  const caixa = useRef<HTMLInputElement>(null);
  useEffect(() => {
    caixa.current?.focus();
    void services.memory.loadCerebro().then(setCerebro).catch(() => undefined);
  }, [services]);

  const itens = useMemo<Comando[]>(() => {
    const t = [...terms(q)];
    const filtrados = t.length
      ? comandos.filter((c) => {
          const alvo = terms(`${c.rotulo} ${c.dica ?? ""}`);
          return t.every((x) => [...alvo].some((a) => a.startsWith(x)));
        })
      : comandos;
    const neuronios = cerebro && q.trim()
      ? rankear(cerebro, q).slice(0, 6).map(({ n }) => ({ id: `n-${n.id}`, rotulo: `Cérebro: ${n.nome}`, dica: n.resumo, executar: () => abrirNeuronio(n.id) }))
      : [];
    return [...filtrados, ...neuronios].slice(0, 40);
  }, [q, comandos, cerebro, abrirNeuronio]);

  useEffect(() => {
    setI(0);
  }, [q]);

  function tecla(e: React.KeyboardEvent) {
    if (e.key === "Escape") fechar();
    else if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(itens.length - 1, x + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
    else if (e.key === "Enter" && itens[i]) { e.preventDefault(); fechar(); itens[i].executar(); }
  }

  return (
    <div className="vs-paleta-fundo" onMouseDown={fechar}>
      <div className="vs-paleta" role="dialog" aria-label="Paleta de comandos" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={caixa}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={tecla}
          placeholder="Digite um comando, uma conversa ou algo do cérebro"
          aria-label="Comando"
          aria-activedescendant={itens[i] ? `cmd-${i}` : undefined}
        />
        <ul role="listbox">
          {itens.map((c, n) => (
            <li key={c.id} id={`cmd-${n}`} role="option" aria-selected={n === i}>
              <button className={n === i ? "ativo" : ""} onMouseEnter={() => setI(n)} onClick={() => { fechar(); c.executar(); }}>
                <span className="vs-cmd-rotulo">{c.rotulo}</span>
                {c.dica && <span className="vs-cmd-dica">{c.dica}</span>}
                {c.atalho && <kbd>{c.atalho}</kbd>}
              </button>
            </li>
          ))}
          {itens.length === 0 && <li className="vs-vazio">Nenhum comando encontrado.</li>}
        </ul>
      </div>
    </div>
  );
}
