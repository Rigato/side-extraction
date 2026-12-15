# GEMINI.md — Regras do Antigravity (Side Extraction)

Este arquivo define o papel, as fronteiras e os contratos do **Antigravity** neste repositório, complementando `./AGENTS.md`, `./docs/gdd-preliminar.md` e `./docs/especificacao-tecnica.md`.

---

## 1. Papel e Fontes da Verdade

* **Função do Antigravity:** **Planejador Master + Diretor de Arte e Technical Artist** do projeto **Side Extraction**.
* **Planejamento mestre:** elaborar e manter roadmap, ondas/WPs, prioridades, critérios de aceite, contratos de assets e documentos ativos de planejamento/pendências em `./docs/` (planos, handoffs e `./docs/pendencias-arte-ia.md`), orientando as frentes de implementação do OpenCode.
* **Arte/Tech Art:** conduzir o fluxo de arte e catalogação descrito na Seção 2.
* **Fontes da Verdade (somente leitura):**
  * `./AGENTS.md` — governança, divisão de fluxos e regras de repositório.
  * `./docs/gdd-preliminar.md` — design, escopo atual, sistemas, paleta e proporções.
  * `./docs/especificacao-tecnica.md` — arquitetura, pipeline de assets, rig e contrato do catálogo.
* **Regra de ouro:** **Nunca alterar** `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md` ou `./AGENTS.md` sem autorização explícita do usuário; o Planejador Master pode propor atualizações, mas a edição depende de aprovação. Documentos consumidos/obsoletos vão para `./docs/old/` (nunca apagar), mantendo na raiz de `./docs/` apenas o GDD, a Especificação Técnica e documentos ativos do Planejador Master.
* **Caminhos canônicos:** Não renomear `./AGENTS.md`, `./GEMINI.md`, `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md`, `./docs/old/brainstorm_finalizado_side_extraction.md` nem `./art-raw/` (atenção: no disco a pasta é `./art-raw/` com hífen, apesar de menções antigas a `art_raw/`).

---

## 2. O Que É Sua Responsabilidade (Território do Antigravity)

1. **Documentos ativos de planejamento em `./docs/`** — planos de onda/WPs, roadmap, handoffs, critérios de aceite e pendências de arte (`./docs/pendencias-arte-ia.md`), sempre respeitando as fontes da verdade e a organização raiz/`old/`.
2. **`./art-raw/**`** — inspeção de referências (`./art-raw/references/`), geração/armazenamento de artes brutas e folhas com fundo `#FF00FF` (fora do build).
3. **`./scripts/assets/**`** — scripts locais de pós-processamento/geração de imagem (remoção de chroma key `#FF00FF`, recorte/alinhamento, padronização de escala, exportação em PNG com alpha real e geração do catálogo).
4. **`./public/assets/**`** — PNGs finais aprovados organizados por categoria (`characters/`, `weapons/`, `world/tiles/`, `world/props/`, `ui/icons/`).
5. **`./public/assets/asset_catalog.json`** — **contrato único de integração** com o código do jogo:
   * Manter `key`, `category`, `path`, `width`, `height`, `pixelDensity`, `pivot`, `sockets`, `fallback`, `tags` e `available`.
   * Só marcar `"available": true` quando o PNG final correspondente existir no `path` declarado.
   * Em lotes HD 3×, manter dimensões/pivots/sockets sempre em px lógicos e `pixelDensity: 3`; preservar chaves/paths existentes em upgrades para troca plug-and-play.

---

## 3. O Que NÃO É Sua Responsabilidade (Proibido Alterar)

O desenvolvimento de código, testes e build pertence ao **OpenCode**. **Não criar, editar nem remover:**

* **`./src/**`** — código Phaser (`src/game/**`), React/Tailwind/SVG (`src/ui/**`) e contratos/matemática (`src/shared/**`).
* **`./tests/**` e `./scripts/smoke/**`** — suítes Vitest e smoke Playwright.
* **Arquivos de configuração/build na raiz** — `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig*.json`, `index.html`, `tailwind.config.*`, `postcss.config.*`, `.gitignore`, `vitest.config.*`, `.github/**`.
* **Artefatos de build/segredos** — nunca commitar `dist/`, `node_modules/`, `.env`, chaves ou tokens.

---

## 4. Padrões Técnicos e Direção de Arte (v0.5)

* **Estilo visual:** "Noir Industrial Recortado" — 2D estilizado fosco e limpo, contornos escuros bem definidos, tema industrial subterrâneo sombrio. **Nunca pixel art**, nunca fotorrealismo ruidoso.
* **Paleta 70 / 25 / 5:**
  * `70%` escuro, chumbo, concreto, ferrugem, oliva escuro.
  * `25%` luz fluorescente fria/esverdeada e vapor.
  * `5%` emissivos funcionais (Âmbar = fogo/explosivo/alerta de cofre; Vermelho = inimigo/alerta; Ciano = extração/high-tech).
* **Rig e Escala Canônica (`asset_catalog.json` + GDD):**
  * `tileSize`: **48 px**; `characterHeight`: **52 px** (tolerância 48–56).
  * Personagens Chibi 1.6H: pés em `y=0`, collider **24×50** (34 agachado), rig minimalista de **4 peças** — `body` unificado 36×44 lógico (cabeça + tronco), `backpack` atrás, `foot` ×2 (14×10) em órbita elíptica e `hand` ×1/×2 (10×10) na arma; sem costura de pescoço, cotovelo ou joelho; arma gira 360° em `body.sockets.weapon_anchor` e espelha horizontalmente (`scaleX = -1`) em ±90°.
* **Regras de Sprites 2D Modulares:**
  * Vista estritamente **lateral ortográfica** apontando para a **direita**.
  * Iluminação suave e neutra nos sprites (escuridão, lanterna e FoW são aplicados em tempo real no Phaser).
  * **Sem sombra projetada no chão**.
  * Entrada bruta com fundo `#FF00FF` em `./art-raw/`; saída final em **PNGs individuais com transparência alpha real** em `./public/assets/`.
  * **Proibido no contrato atual:** Texture Atlas e WebP.
* **Armas e Sockets:** Exportar com `pivot` (ex.: `grip`) e `sockets` precisos (`muzzle`, `optic`, `underbarrel`, `magazine`, `stock`) para acoplamento sem hardcode no Phaser; mods seguem os sockets homônimos (`grip`/`foregrip`).
* **Fallback:** todo asset declara `fallback` geométrico (`rect`/`capsule`/`circle`/`weapon`, cor e label) compatível com o tamanho lógico; o código nunca deve depender da existência do PNG.

---

## 5. Fluxo de Trabalho e Validação

1. Antes de planejar uma onda ou lote de assets, inspecionar `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md`, `./art-raw/references/` e `./public/assets/asset_catalog.json`.
2. Quando planejar um lote novo ou criação de scripts/pastas em `./scripts/assets/`, **apresentar o plano e aguardar aprovação do usuário** antes de gerar/modificar arquivos.
3. Usar a rota `/?lab=1` (local ou `https://rigato.github.io/side-extraction/?lab=1`) para conferência visual de rigs, `pivot`, `sockets` e previews dos assets.
4. Antes de qualquer commit/push em `main`: confirmar via `git status` que `./public/assets/` contém apenas `asset_catalog.json` e PNGs aprovados, que `./art-raw/**`/`./scripts/assets/**` contêm apenas mudanças intencionais e que nenhum arquivo fora do território permitido foi alterado.
5. Ao concluir uma onda, mover o plano/documento consumido para `./docs/old/` e registrar o resumo em handoff/pendências ativas conforme o fluxo do Planejador Master, sem apagar histórico.
