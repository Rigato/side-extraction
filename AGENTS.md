# AGENTS.md — Side Extraction

## 1. Projeto e Documentação
* **Stack:** TypeScript (strict) + Phaser 3.90 + React 19/Tailwind 4 + Vite 7 + Vitest 3 (Node 22), jogo 2D lateral *extraction shooter* de tema industrial subterrâneo sombrio.
* **Caminhos canônicos deste checkout:** `./AGENTS.md`, `./GEMINI.md`, `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md`, `./docs/old/brainstorm_finalizado_side_extraction.md` e `./art-raw/`. **Não renomear** esses arquivos; prompts, planos e subagentes devem usar exatamente estes caminhos.
* **Docs:** Todos os documentos ficam em `./docs/` (usar sempre caminho relativo). A raiz de `./docs/` mantém apenas o **GDD**, a **Especificação Técnica** e documentos de planejamento/pendências **ativos** do Planejador Master (ex.: `./docs/pendencias-arte-ia.md`). Planos já executados, handoffs, relatórios e documentos obsoletos devem ser movidos para `./docs/old/` **sem apagar**.
* **Fontes da Verdade:** `./docs/gdd-preliminar.md` e `./docs/especificacao-tecnica.md`. **Nunca altere** esses arquivos sem aprovação explícita do usuário; o Planejador Master pode propor mudanças, mas a edição só ocorre com autorização.

## 2. Papéis e Divisão de Fluxos
* **Antigravity — Planejador Master + Diretor de Arte/Technical Artist:**
  * **Planejamento mestre:** define e mantém roadmap, ondas/WPs, prioridades, critérios de aceite, contratos de assets e documentos ativos de planejamento/pendências em `./docs/` (planos, handoffs, `pendencias-arte-ia.md`), coordenando escopo de produto e orientando as frentes de implementação.
  * **Arte/Tech Art:** atua exclusivamente em `./art-raw/**`, `./scripts/assets/**`, `./public/assets/**` e `./public/assets/asset_catalog.json`.
  * **Não altera:** `./src/**`, `./tests/**`, `./scripts/smoke/**` nem arquivos de build/configuração na raiz.
* **OpenCode — Engenharia de Código e Orquestração:**
  * Atua em `./src/**`, `./tests/**`, `./scripts/smoke/**` e nos arquivos de build/configuração na raiz (`package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `tailwind.config.*`, `postcss.config.*`, `.gitignore`, `vitest.config.*`).
  * Executa o plano do Planejador Master por orquestração de subagentes, integra as frentes, roda os gates de validação, revisa `git status`, commita e faz push/deploy.
  * Pode criar/atualizar documentação de apoio ou aplicar atualizações em `docs/` apenas quando explicitamente solicitado/autorizado pelo usuário.
  * **Não altera arte:** não cria/edita `art-raw/**`, `scripts/assets/**`, PNGs nem `public/assets/asset_catalog.json`.
* **Integração:** exclusivamente via `./public/assets/asset_catalog.json`.
* **Fronteira de arte:** o OpenCode não cria scripts de processamento de imagem nem estrutura em `./art-raw/` ou `./scripts/assets/`. O bootstrap do catálogo já foi concluído; hoje o catálogo é território exclusivo do Antigravity. No fechamento de uma etapa, o OpenCode pode incluir no commit/push o lote de arte já publicado e aprovado pelo Antigravity (sem modificar seu conteúdo), quando o código depende dele.

## 3. Fluxo de Trabalho e Orquestração
1. **Planejamento:** o Antigravity (Planejador Master) elabora o plano/onda com escopo, responsabilidades, contratos de assets e critérios de aceite, mantendo documentos ativos em `./docs/`. Ao concluir a onda, o plano consumido vai para `./docs/old/`.
2. **Leitura e arquitetura:** o Orquestrador (OpenCode) delega leitura/mapeamento do código a subagentes antes de implementar, para identificar arquivos, contratos e riscos.
3. **Implementação:** o Orquestrador delega leitura, arquitetura, implementação e testes a subagentes com posse de arquivos delimitada (evitando conflitos em arquivos quentes). Quando atuar em modo orquestrador, o OpenCode **não implementa nem edita código/testes diretamente**; integra e valida o trabalho dos subagentes.
4. **Modelos de subagente permitidos:** somente `opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high` (ambos no nível `high`). Nenhum outro modelo deve ser usado por subagentes.
5. **Integração e verificação:** após as frentes, um subagente de integração/verificação revisa o wiring, roda os gates completos, corrige falhas de integração e revisa o escopo do `git status`.
6. **Publicação:** revisar o status, commitar com mensagem descritiva e fazer `git push origin main`; informar a etapa e as URLs publicadas.

## 4. Regras de Assets e Código
* **Formato:** apenas **PNGs individuais** registrados em `asset_catalog.json` (sem Texture Atlas ou WebP enquanto o contrato vigente proibir). Arte HD 3× declara `pixelDensity: 3` e dimensões/pivot/sockets lógicos no catálogo.
* **Sem Hardcode:** nunca carregar texturas por caminho/string solta; ler chaves, dimensões, `pixelDensity`, `pivot` e `sockets` do `asset_catalog.json` via helpers de catálogo (`catalogDisplay`/`catalogPivotOrigin`). UI pode exibir ícones do catálogo usando dimensões lógicas.
* **Fallback Obrigatório:** renderizar formas geométricas/SVG proporcionais quando o PNG ainda não existir.
* **UI:** construir molduras, barras e ícones técnicos em React + Tailwind + SVG.
* **Debug:** manter a rota `/?lab=1` funcional para inspeção visual de rigs, pivots, sockets e de todos os assets do catálogo.
* **Desacoplamento:** zero acesso direto do React às cenas do Phaser; comunicar apenas via Event Bus tipado em `./src/shared/`.
* **Fronteiras e determinismo:** `src/shared/**` não importa Phaser/React/`src/game/**`; `src/ui/**` não importa Phaser/`src/game/**` (exceto `src/game/main.ts`). Geração procedural/derivações puras são determinísticas por seed — sem `Math.random`, `Date.now`, `performance.now`, `crypto` ou `localeCompare` em lógica de geração.
* **Feature flags e migrações:** anomalias ficam desligadas por padrão (`ENABLE_ANOMALIES = false`, override `?anomalies=1`); mudanças de save/eventos são aditivas e tolerantes a versões antigas; testes não usam `skip` nem enfraquecem contratos existentes.

## 5. Repositório, Commits e GitHub Pages
* **Repositório oficial:** `https://github.com/Rigato/side-extraction` — remote `origin`, branch principal `main`.
* **Ambiente de teste publicado:** `https://rigato.github.io/side-extraction/` (boot padrão abre o Menu Principal) e `https://rigato.github.io/side-extraction/?lab=1` (Asset Lab). Rotas de QA/depuração (`?raid=1`, `?test=1`, `?base=1`, `?arena=1`, `?seed=`, `?biome=`) continuam funcionando.
* **Ao concluir cada etapa:** rodar `npm run typecheck`, `npm run test:run` e `npm run build`; rodar também `npm run smoke:run` quando aplicável; revisar `git status`; commitar com mensagem descritiva; fazer `git push origin main`.
* **Deploy:** `.github/workflows/deploy-pages.yml` publica `dist/` no GitHub Pages a cada push em `main`. Nunca commitar `dist/`, `node_modules/`, `.env`, chaves, tokens ou artefatos de smoke.
* **Antes do push:** confirmar que `public/assets/` contém apenas o catálogo e os PNGs aprovados, e que `art-raw/`/`scripts/assets/` não receberam mudanças não intencionais. Se a etapa consome um lote de arte novo publicado pelo Antigravity, os PNGs e o `asset_catalog.json` aprovados devem entrar no mesmo push do código que os utiliza.
* **Após o push:** informar a etapa publicada e as URLs; o usuário usa essas URLs como ambiente oficial de teste.
* **Segredos:** nunca commitar chaves, tokens, `.env` ou credenciais.
