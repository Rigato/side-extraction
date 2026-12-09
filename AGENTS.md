# AGENTS.md — Side Extraction

## 1. Projeto e Documentação
* **Stack:** TypeScript (strict) + Phaser 3 + React/Tailwind + Vite (2D lateral *extraction shooter*, tema industrial subterrâneo sombrio).
* **Caminhos canônicos deste checkout:** `./agents.md`, `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md`, `./docs/old/brainstorm_finalizado_side_extraction.md` e `./art-raw/`. **Não renomear** esses arquivos; prompts, plano e subagentes devem usar exatamente estes caminhos.
* **Docs:** Todos os documentos ficam em `./docs/` (usar sempre caminho relativo). Mover arquivos obsoletos para `./docs/old/` sem apagar.
* **Fontes da Verdade:** `./docs/gdd-preliminar.md` e `./docs/especificacao-tecnica.md`. **Nunca altere** esses arquivos sem aprovação explícita do usuário.

## 2. Divisão de Fluxos
* **OpenCode (Código):** Atua em `./src/**` e nos arquivos de build/configuração na raiz (`package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `tailwind.config.*`, `postcss.config.*`, `.gitignore`, `vitest.config.*`). Não altera arte.
* **Antigravity (Arte):** Atua em `./art-raw/**`, `./scripts/assets/**` e `./public/assets/**`.
* **Exceção de bootstrap:** o OpenCode pode criar `./public/assets/asset_catalog.json` uma única vez, apenas com o schema e as chaves placeholder aprovadas em `./docs/plano_implementacao_etapa_1.md`. Depois do bootstrap, o catálogo é território do Antigravity.
* **Integração:** Exclusivamente via `./public/assets/asset_catalog.json`.
* **Fronteira de arte:** Não criar scripts de processamento de imagem nem estrutura em `./art-raw/` ou `./scripts/assets/`; esse fluxo é do Antigravity.

## 3. Regras de Assets e Código (v0.1)
* **Formato:** Apenas **PNGs individuais** registrados em `asset_catalog.json` (sem Texture Atlas ou WebP no v0.1).
* **Sem Hardcode:** Nunca carregar texturas por string solta; ler chaves, dimensões, `pivot` e `sockets` do `asset_catalog.json`.
* **Fallback Obrigatório:** Renderizar formas geométricas proporcionais quando o PNG ainda não existir.
* **UI:** Construir molduras, barras e ícones técnicos em React + Tailwind + SVG.
* **Debug:** Manter a rota `/?lab=1` funcional para inspeção visual de rigs e sockets.
* **Desacoplamento:** Zero acesso direto do React às cenas do Phaser; comunicar apenas via Event Bus tipado em `./src/shared/`.

## 4. Repositório, Commits e GitHub Pages
* **Repositório oficial:** `https://github.com/Rigato/side-extraction` — remote `origin`, branch principal `main`.
* **Ambiente de teste publicado:** `https://rigato.github.io/side-extraction/` e `https://rigato.github.io/side-extraction/?lab=1`.
* **Ao concluir cada etapa:** rodar `npm run typecheck`, `npm run test:run` e `npm run build`; revisar `git status`; commitar com mensagem descritiva; fazer `git push origin main`.
* **Deploy:** `.github/workflows/deploy-pages.yml` publica `dist/` no GitHub Pages a cada push em `main`. Nunca commitar `dist/` nem `node_modules/`.
* **Antes do push:** confirmar que `public/assets/` contém apenas o catálogo e os PNGs aprovados, e que `art-raw/`/`scripts/assets/` não receberam mudanças não intencionais.
* **Após o push:** informar a etapa publicada e a URL; o usuário usa a URL como ambiente oficial de teste.
* **Segredos:** nunca commitar chaves, tokens, `.env` ou credenciais.