import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

// Fontes do Excalidraw (quadro do cérebro) vão junto no build: a CDN padrão dele
// não abre dentro do artifact. Só as latinas (~400 KB, baixadas sob demanda);
// a chinesa (Xiaolai, 13 MB) fica de fora.
const FONTES = resolve("node_modules/@excalidraw/excalidraw/dist/prod/fonts");
function fontesExcalidraw() {
  return {
    name: "fontes-excalidraw",
    apply: "build" as const,
    closeBundle() {
      if (!existsSync(FONTES)) return;
      for (const f of readdirSync(FONTES)) {
        if (f === "Xiaolai") continue;
        cpSync(resolve(FONTES, f), resolve("dist/excalidraw/fonts", f), { recursive: true });
      }
    },
  };
}

// base "./" para o build funcionar quando publicado como artifact.
// Mermaid (diagramas) é carregado por import() dinâmico: o bundler o separa
// em arquivos próprios, baixados só quando aparece o primeiro diagrama.
export default defineConfig({
  base: "./",
  plugins: [react(), fontesExcalidraw()],
  build: { chunkSizeWarningLimit: 2500 },
  // o Excalidraw lê process.env.IS_PREACT
  define: { "process.env.IS_PREACT": JSON.stringify("false") },
});
