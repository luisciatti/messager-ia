# Messager de IA

Um "WhatsApp de IA": cada contato é um agente especializado (AWS, OCI, DevOps…)
e os grupos fazem os agentes colaborarem até chegar numa conclusão.

Roda como **artifact no Claude**, usando a assinatura (sem chave de API).

## Princípios

- **Tokens em primeiro lugar**: toda funcionalidade é avaliada pelo custo em tokens.
- **Adapters isolados**: só `src/adapters/claude.ts` fala com o Claude; só
  `src/adapters/storage.ts` fala com o banco.
- **Agentes versionados**: personas ficam em `agents/` como arquivos no git.

## Estrutura

```
agents/          personas dos agentes (versionadas)
groups/          configuração dos grupos
src/ui/          telas
src/core/        orquestrador, contexto, estilo, tokens
src/adapters/    Claude (artifact/mock) e storage
tests/           testes (Vitest)
```

## Rodando local

```bash
npm install
npm run dev        # usa o Claude em modo mock, sem gastar tokens
npm test
npm run build      # gera dist/ para publicar no artifact
```

## Funcionalidades

- **Quadro do cérebro** (`src/core/quadro.ts`, `src/ui/Quadro.tsx`): o cérebro desenhado
  estilo Excalidraw, com cartões por neurônio, molduras por assunto e setas. O grafo em
  rede continua disponível em "Rede".
  - Os grupos se formam sozinhos pelas ligações (propagação de rótulos, 0 tokens) e são
    estáveis: um neurônio novo entra no grupo com que mais se liga e ninguém muda de lugar.
  - Você pode arrastar cartões e molduras, soltar um cartão em outra moldura (ele muda de
    grupo), renomear a moldura e desenhar à vontade. Tudo fica salvo, e os desenhos não
    entram no contexto da IA.
  - Para achar as coisas com o quadro grande: busca com Ctrl+F (apaga o resto e leva até o
    item), **Visão geral** (uma grade de grupos, que abre direto quando há mais de 80 itens),
    **Foco** (o item e o que se liga a ele, até 2 passos), filtros por tipo, agente e período,
    "novos desde a última visita" e sugestões de **Parecidos** para juntar.
  - O Excalidraw só é baixado ao abrir o quadro (cerca de 400 KB comprimidos). As fontes
    vão junto no build, porque a CDN dele não abre dentro do artifact.
- **Sessões** (`src/core/sessoes.ts`): uma conversa por tarefa, embaixo de cada agente ou
  do #grupo, com projeto e modelo próprios. A tela **Início (ADM)** cria a sessão e, em
  "ADM escolhe", decide o agente: pelo nome ou pelas skills, sem gastar tokens, e na dúvida
  numa chamada leve do moderador. Clicar num agente abre o início dele. Arquivar guarda o
  assunto no cérebro com um doc de resumo obrigatório, e as mensagens ficam para reabrir.
  Sessões paradas há 7 dias são arquivadas sozinhas, no máximo 3 por abertura.

- **Interface estilo VS Code**: barra de atividades, explorador (conversas e cérebro em
  árvore), abas com tela dividida (Ctrl+\), painel inferior de atividade em formato de log
  (Ctrl+J), barra de status com os indicadores, paleta de comandos (Ctrl+K) e temas
  Dark/Light Modern. As abas abertas ficam salvas no navegador.

- **Chat 1:1** com AWS, OCI e DevOps, com histórico compactado automaticamente.
- **Grupo Cloud**: moderador escolhe quem fala, `@menção` chama direto, `PASSO`
  descarta quem não tem nada novo, síntese une as falas.
- **Memória**: núcleo do ambiente (sempre no prompt, até ~100 tokens) e respostas
  fixadas 📌 reaproveitáveis com 0 tokens.
- **Cérebro** (`src/core/cerebro.ts`): memória em grafo, com neurônios (ambiente, decisão,
  problema, conceito, aprendido, doc) e ligações entre eles. Cresce na compactação e no
  `/clear`, no mesmo JSON dessas chamadas (sem chamada extra). Em cada pergunta, uma busca
  local (0 tokens) acha até 3 neurônios e os vizinhos ligados a eles, com teto de ~300 tokens.
  Cada resposta mostra quais neurônios usou e quais salvou. Na aba Cérebro, um grafo
  interativo (Cytoscape, o mesmo que já vem com o Mermaid; carrega só ao abrir a aba)
  mostra os neurônios por tipo, com busca e filtros. Ao clicar num neurônio, aparecem a
  vizinhança, as relações e as opções de unir ou remover. Notas e docs antigos viram
  neurônios na primeira carga.
- **Painel ao vivo** (`src/core/atividade.ts`, 0 tokens): ao lado do chat, cada pergunta
  mostra a trajetória (buscar no cérebro, moderador, quem respondeu, síntese, compactação,
  guardar no cérebro, busca na web), com tokens e tempo de cada passo. No topo ficam os
  indicadores medidos: tokens hoje e meta, chamadas, tempo médio, aprovação 👍 e tamanho
  do cérebro. A aba Painel junta os agentes do dia e as últimas rodadas.
- **Uso de tokens**: consumo estimado por agente, motivo e conversa (hoje / 7 dias).
- **🔎 Verificar na web**: sob demanda, busca no conector Parallel Search do usuário
  (capacidade `mcp` do artifact), recorta 3 fontes (~600 caracteres cada) e revisa a
  última resposta com citações [n]. ~1 mil tokens por verificação; o botão fica em
  destaque quando a pergunta fala de preço, versão, limite ou "atual". Sem o conector,
  o botão não aparece.

- **Ferramentas dos agentes** (`src/core/ferramentas.ts`): no 1:1 o agente pode chamar
  `buscar_cerebro`, `abrir_doc` e `buscar_web` quando o contexto automático não basta.
  O limite é de 2 usos por pergunta, com resultados cortados. Cada uso aparece no painel e
  na resposta, e entra na conta de tokens (o contexto reenviado mais o resultado).

- **Modelos de trabalho** (`src/core/modelos.ts`): `/rca` gera uma parte para o cliente
  (sem jargão) e um checklist interno; `/runbook` gera passos com comandos, validação e
  rollback; `/mudanca` gera o plano de mudança. Onde falta dado, o texto marca [preencher].
  O resultado vira doc e neurônio automaticamente.

- **Modo estudo** (`src/core/estudo.ts`): os neurônios "aprendido" e "conceito" viram
  cartões de revisão espaçada no sistema de Leitner (5 caixas: 1, 3, 7, 14 e 30 dias). Os
  cartões são gerados numa chamada leve para até 5 conceitos; revisar não gasta tokens. A
  barra de status mostra quantos estão para revisar.

- **Anexar texto** (`src/core/arquivos.ts`): logs, YAML, Terraform e JSON são lidos no
  navegador. Até ~1.500 tokens vão inteiros; acima disso ficam o começo e o fim, onde
  costuma estar o erro, com as linhas omitidas marcadas. Disponível no 1:1.

- **No dia a dia**: editar e reenviar a última pergunta, busca global (cérebro e todas as
  conversas, `Ctrl+Shift+F`) e exportar a conversa em markdown (copia e salva em Docs).
  Tudo sem gastar tokens.

## Tokens

Toda chamada ao Claude passa por `src/core/metered.ts`:

- **Estimativa**: ~3,5 caracteres por token (o artifact não devolve a contagem real).
- **Log de uso**: agente, grupo, motivo (resposta, moderação, síntese, resumo), tier e duração.
- **Orçamento por mensagem**: 1:1 até 2 chamadas e ~6 mil tokens; grupo até 5 chamadas
  e ~8 mil tokens. Se passar, a chamada nem é feita.

Regras de economia adotadas (baseadas em pesquisa, ver PRs):

1. 1:1 por padrão; grupo só quando a pergunta pede várias especialidades.
2. Moderador no tier `quick` escolhe quem fala.
3. Agentes recebem resumo das falas dos colegas, não o texto inteiro.
4. Agente pode responder "PASSO" se não tiver nada novo; falas internas até 60 palavras.
5. Estilo caveman entre agentes; síntese para o usuário em linguagem normal.
6. Skills carregadas só quando usadas; histórico compactado após N mensagens.

Veja o [CONTRIBUTING.md](CONTRIBUTING.md) para branches, commits e PRs.
