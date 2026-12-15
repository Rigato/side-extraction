# Especificação Técnica — Side Extraction (v0.5)

> **Status:** Fonte da Verdade Técnica (v0.5 — pós-Ondas P0–P4)
> **Regra de Governança:** Alterações neste documento devem ser solicitadas ou autorizadas explicitamente pelo usuário.

---

## 1. Stack e Alvo

* **Linguagem:** TypeScript em modo `strict` (5.9).
* **Gameplay:** Phaser 3.90 (WebGL/Canvas, 60 FPS).
* **UI Overlay:** React 19 + Tailwind CSS 4 + SVG (molduras, barras, ícones técnicos e layout Noir Industrial).
* **Build / Alvo:** Vite 7 → Web Desktop (GitHub Pages como ambiente oficial de teste); arquitetura desacoplada para empacotamento futuro via Tauri/Electron (Steam / Steam Deck / ROG Ally).
* **Testes:** Vitest 3 (projetos `node` e `ui`/jsdom + Testing Library) e smoke Playwright contra o build de produção.
* **Runtime:** Node `>= 22.0.0`.

---

## 2. Arquitetura e Estrutura de Pastas

| Caminho | Papel |
| :--- | :--- |
| `AGENTS.md` | Governança, papéis, fronteiras e regras de repositório/deploy. |
| `GEMINI.md` | Regras específicas do Antigravity (Planejador Master + Direção de Arte/Technical Artist). |
| `docs/gdd-preliminar.md` | Fonte da Verdade de design. |
| `docs/especificacao-tecnica.md` | Fonte da Verdade técnica (este arquivo). |
| `docs/pendencias-arte-ia.md` | Backlog ativo de upgrades de arte vetorial → IA (`ai-upgrade-pending`). |
| `docs/old/**` | Histórico completo: handoffs antigos, planos P0–P4 consumidos, relatórios e lotes de arte; **nada ali é regra vigente**. |
| `art-raw/**` | Referências e lotes staged brutos do Antigravity (fora do build). |
| `scripts/assets/**` | Scripts de geração/corte/catalogação de arte (território Antigravity). |
| `public/assets/**` | PNGs finais + `asset_catalog.json` (contrato único de integração). |
| `src/game/**` | Simulação Phaser: `assets/`, `audio/`, `entities/`, `systems/`, `scenes/`. |
| `src/ui/**` | Componentes React + Tailwind + hooks; consome apenas estado do Event Bus. |
| `src/shared/**` | Contratos puros: Event Bus tipado, estado, matemática, persistência, procgen, assets, settings. |
| `tests/**` | Vitest (`tests/**/*.test.ts` no projeto node; `tests/ui/**/*.test.tsx` no jsdom) e helpers/fixtures/contratos de assets. |
| `scripts/smoke/**` | Smoke Playwright do build de produção. |

**Regras de arquitetura verificadas por teste (`tests/architectureBoundary.test.ts`):**
* `src/shared/**` é puro: não importa `phaser`, `react`, `react-dom` nem `src/game/**`.
* `src/ui/**` não importa `phaser` nem `src/game/**` (exceto a ponte de bootstrap `src/game/main.ts`).
* Geração procedural (`src/shared/procgen/**` e módulos de derivação) não usa `Math.random`, `Date.now`, `performance.now`, `crypto` nem `localeCompare` — determinismo obrigatório por seed.
* Regras/matemática de gameplay ficam em módulos puros exportados para testes Node e reaproveitados por Phaser/React/backend.

---

## 3. Comunicação Phaser ↔ React

* A simulação roda isolada no Phaser; o React lê estado e publica comandos **exclusivamente** pelo Event Bus tipado (`src/shared/events.ts`, `src/shared/gameBus.ts`, `src/shared/state.ts`).
* **Padrões:** `gameBus.emit/on`, eventos retidos (`publish*`/`get*`) para HUD/overlays não perderem estado no mount (ex.: `inventory:state`, `extraction:state`, `silentExtraction:state`, `catalog:status`, `catalog:loaded`, `hud:tactical`), comandos `cmd:*` (ex.: `cmd:startRun`, `cmd:goToBase`, `cmd:goToMenu`, `cmd:selectSlot`, `cmd:moveContainerItem`, `cmd:disassembleItem`).
* `StatePublisher` publica snapshots agregados (~10 Hz) para HUD/debug; `InventorySystem` publica inventário/peso/CR; `ExtractionSystem` publica estado da extração e `silentExtraction:state`.
* O `GameBus` é injetável em testes; não há singleton de acesso direto às cenas Phaser a partir do React.

---

## 4. Boot, Rotas, Saves e Configurações

### 4.1. Rotas (`src/shared/routes.ts`)
Sem react-router; `window.location.search` resolve o modo com precedência `lab > arena > base > test > raid > menu`:
* `/` — **Menu Principal** (3 slots de save, configurações, fundo atmosférico).
* `/?lab=1` — **Asset Lab** (inspeção de rigs, pivots, sockets e catálogo).
* `/?test=1` — Sala de Teste (QA de movimento/armas/plataformas; libera cartões de bioma sem débito).
* `/?base=1` — Base direta | `/?arena=1` — Arena direta | `/?raid=1` — Raid direta.
* `?seed=N` — setor reproduzível (entra direto em raid); `?biome=industrial|mall|metro|labs` — bioma e atalho de QA.
* `?anomalies=1` — override de depuração para religar anomalias.
* `SceneKeys`: `BootScene`, `MenuScene`, `TestRoomScene`, `LabScene`, `RaidScene`, `BaseScene`, `ArenaScene`.

### 4.2. Persistência de Saves (3 slots)
* **Chaves por slot** (`slot-1`, `slot-2`, `slot-3`): `side-extraction:save:v1:<slot>` (principal), `:backup` e `:corrupt`.
* **Legado:** `side-extraction:save:v1` (+ `:backup`/`:corrupt`) permanece intacto; migração automática para `slot-1` somente se ele estiver vazio, controlada por `side-extraction:save:v1:legacy-migrated` (não ressuscita save apagado).
* **Schema:** `SaveV4` aditivo/versionado (`stash`, `backpack`, `belt`, `safeGrid`, `loadout`, `raidWasActive`, `credits`, `biomeProgress`, `progression`, `baseWings`, `preRaidBuff`); parsers tolerantes/migratórios v1→v4; backup da versão anterior antes de sobrescrever; save corrompido movido para `:corrupt` com fallback para backup.
* **Fluxo:** escolher slot → Base; iniciar raid grava `raidWasActive = true` + `saveNow()`; extração persiste progresso e volta à Base; morte zera `raidWasActive` e restaura kit básico; reload/abandono com `raidWasActive = true` aplica `applyAbandonedRun` (mochila recriada com kit inicial/grade equipada, cinto esvaziado, preservando loadout/equipamento, `stash`, `safeGrid`, `credits`, `biomeProgress`, `progression`, `baseWings`, `preRaidBuff`).
* **Hard Reset** alcança todos os slots; `APAGAR` de um slot remove seus 3 artefatos.

### 4.3. Configurações Globais (independentes dos saves)
* **Preferências — `side-extraction:settings:v1`:** `deadzone`, `aimSensitivity`, `promptMode` e `ambientVisibility` (`0..100`, padrão `40`). Store em `src/shared/settings.ts` (`SettingsStore` singleton, normalização/clamp, reset de preferências, tolerante a campos extras/versões).
* **Áudio — `side-extraction:audio:v1`:** volumes `sfx` e `ambience` (em dB/faixa) + `muted`, fonte única em `src/shared/audio.ts` + `AudioSystem`; `settingsStore` apenas espelha o áudio em memória.
* **UI:** `SettingsOverlay` global (acessível no Menu, Base e pausa; `F10`/botão), seção “Brilho / Penumbra ambiente” com `icon_brightness` via catálogo + fallback SVG, áudio, gamepad e indicador de prompts, além de Hard Reset.
* **Penumbra:** `ambientLightingMath.ts` define curva smoothstep com nós exatos `f(0)=0.96`, `f(40)=0.88`, `f(100)=0.74`; `LightingSystem` usa `effectiveDarknessAlpha` (mistura com fase de emergência) e fator de luz ambiente `0.7→1→1.3`, sem alterar alfas de cone/visores/halos. `FogOfWarSystem` ajusta apenas a percepção próxima 360° por fator `0.95→1→1.05` (cone/raycasts/oclusão inalterados).

### 4.4. Feature Flags (`src/shared/features.ts`)
* `ENABLE_ANOMALIES = false` por padrão; `areAnomaliesEnabled(search?)` só retorna `true` com flag ligada ou `?anomalies=1`.
* Quando desligada, `RaidScene` não gera/renderiza/danifica/emite áudio/luz de anomalias; `AnomalySystem`, view, math e testes unitários permanecem no código.

---

## 5. Sistemas de Gameplay e Módulos Puros

### 5.1. Física, Plataformas, Drops e Interação
* `platformMath.ts`: `PLATFORM_THICKNESS_PX = 12`; `metal` é plataforma one-way (topo sólido, passagem por baixo, `drop-through` com `S`/cooldown).
* `raidLevelAssembly.ts`: `solids` mantém AABB cheia (locomoção/IA), `raycastSolids` deriva AABB fina de 12 px no topo para `GrappleSystem`/`ProjectileSystem`; `oneWayPlatforms` registradas por cena (`playerPhysics.ts`).
* `lootDropMath.ts`: `resolveDropPosition` puro faz snap vertical ao `floorTopY`, `offsetY = 0`, clamp horizontal ao segmento livre; `LootSystem` usa `getSolids` e `LootPickup` apoia o pivot na base.
* `InteractionSystem`/`interactionMath.ts`: alvo mais próximo em `INTERACTION_RANGE_PX = 72`; `Interactable` cobre containers, extrações, gatilhos e portas.

### 5.2. Geração Procedural (`src/shared/procgen/`)
* **Seed determinística:** FNV-1a + `mulberry32`; streams isolados por bioma/attempt/sala/população/props/hazards/tiles (`seedForBiome(seed, bioma)`, `seedForAttempt`, `seedForRoom`). Industrial preserva seed direta; demais biomas derivam `fnv1a(seed, 'biome:'+bioma)`.
* **Templates (`roomTemplates.ts`):** 24 templates irregulares; portas laterais e top/bottom (`Side`/`RoomDoorSpec`/`SectorDoorway` com `side`, `levelTiles`, `columnTiles`), escadas/plataformas, mezaninos, features e micro-variação determinística por sala (`seedForRoom`).
* **Grafo (`graphBuilder.ts`):** malha 2×5 → 12 salas principais (10 módulos + cofre folha + módulo opcional), 2–4 ciclos reais via escotilhas verticais; extrações com 3 topologias (`open_passage`, `well`, `sublevel`).
* **Montagem (`sectorBuilder.ts`):** empacotamento espacial com backtracking, costuras, portas pareadas, população (8–14 inimigos, 5–9 containers temáticos, keycard distante, cofre com `vault_crate` garantido), `addFragileWalls` (2–4 barricadas em ramos opcionais), `placement` de containers por superfícies alcançáveis (`analyzeRoomSurfaces`/`ContainerSpot`) e metadados `connections`/`cycles`/`adjacentRoomIds`/`entryDirections`.
* **Validação (`validation.ts`):** checagens puras agregadas em `validateLayout` — mundo/tamanho/alinhamento, sobreposição, portas, alcance/reachability, navegabilidade (BFS de superfícies/patamares, `SAFE_GAP 96`, `SAFE_STEP 144`, sem exigir grapple), cofre opcional, população/container content, v04 guarantees, conexões/ciclos/topologias/direções, suporte/alcançabilidade de containers e coerência temática.
* **Biomas (`biomes.ts`):** 4 biomas com tiles/parallax/props/hazards, perfis de loot/população, requisitos de desbloqueio e hazards (`fire`, `oil`, `explosive_barrel`, `broken_glass`, `electrified_water`, `toxic_gas`, `electric_anomaly`).
* **Hazards/props (`roomProps.ts`, `biomeHazardMath.ts`):** props estáticos de piso/teto/parede, barris/poças de óleo (industrial), zonas de perigo por bioma com stream próprio e clearance de containers inalterado.

### 5.3. Loot, Containers e Economia
* `loot.ts`: `LootTableId` inclui `common_crate`, `rare_crate` (legado/definições), `military_crate`, `medical_crate`, `tech_crate`, `vault_crate`, `keycard_crate` e tabelas de inimigos; `validateLootTable` exige pesos > 0 somando 100 e `rollLootTable` determinístico por RNG.
* `lootCrateProfile.ts`: 4 perfis (`common`, `military`, `medical`, `tech`) com `tableId`, `title`, `textureKey`; `pickLootCrateProfile({roomKind, biomeId, seed})` ponderado por sala/bioma.
* `Container.ts`: grade 8×4, conteúdo por seed determinística; render catalog-driven (`catalogPivotOrigin` + `getCatalogDisplayScale`, pivot base, fallback geométrico via `crateViewMath`/`fallbackFactory`), `passable: true` sem corpo/colisão para tiros, `ContainerDefinition.textureKey?` sobrepõe fallback legado; comandos bidirecionais `cmd:moveContainerItem` e Ctrl+Clique.
* Inventário (`items.ts`, `inventoryMath.ts`, `WeightSystem.ts`, `InventorySystem.ts`): grades Stash `12×8`, Mochila dinâmica `6×5`/`8×6`/`10×7`, Cinto `1×1`; limites de peso `40 kg` (`48` técnico); `Ctrl+Clique` (`allowFastMove` só Base/Container, no-op no inventário isolado em raid); quick-stack/auto-sort; métodos atômicos de crédito/consumo (ex.: `canAfford`, `spendCredits`, `consumeItemFromAnyGrid`).
* Crafting/desmontagem (`crafting.ts`, `disassemblyMath.ts`, `durability.ts`): desmontagem em campo via `item_multitool` (3 cargas, mochila/cinto/safeGrid) e na Base gratuita com `+20%` (ceil, piso `+1` sucata) em Mochila ou Stash devolvendo à grade de origem; durabilidade/reparo.
* Economia (`economy.ts`): `STARTING_CREDITS = 500`, ofertas do comerciante (inclui multitool), compra/venda, desbloqueio de biomas/alas/buff médico, XP por extração.
* Progressão (`skills.ts`, `baseExpansion.ts`, `arenaMath.ts`): níveis 1–15 (XP `100 + (L−1)×50`), 12 nós em 3 ramos, respec 25 CR/ponto; alas 1–3, cofre do Drone 2×2→3×2, buffs pré-raid; Arena 5 ondas + loop, perks roguelike e XP.

### 5.4. Iluminação, Fog of War e Áudio
* `LightingSystem.ts` + `lightingTuning.ts`: render targets em meia resolução (`rtScale = 0.5`), cone com `light_mask_cone` + shadow quads + penetração 6 px, feixe volumétrico, poças, luminárias com flicker, bloom, visores por facção, vinheta/névoa/poeira em pools; providers incluem beacons, alarme, leitores, anomalias (gated), penumbra global e pontos de gatilho silencioso.
* `FogOfWarSystem.ts` + `visibilityMath.ts`: cone LOS + percepção próxima 360°, blockers derivados de sólidos da raid, fade-in/out e memória tática de containers; `visionBlockers` compartilhados por Light/FoW/IA.
* `AudioSystem.ts` + `shared/audio.ts` + `proceduralSfx.ts`: SFX procedurais, volumes persistidos, atenuação/pan por posição, sirene, pulsos de extração, rádio e pistas de proximidade dos gatilhos com throttle/bucket.
* Câmera (`cameraTuning.ts`): zoom de gameplay 1, follow suave com bounds do mundo.

### 5.5. IA Tática (WP4.10)
* **Matemática pura:** `src/game/systems/tacticalAiMath.ts` (sem Phaser/efeitos colaterais) — FSM `roam|patrol|investigate|engage|reposition_flank|retreat_cover|heal|dead`, perfis `TACTICAL_PROFILES` por arquétipo, roteamento por grafo de salas, cobertura, cura (humanos, 1×), recarga/dano, rádio, emboscada do stalker, seleção de plataforma/pulo/drop-through e plano de reforço.
* **Integração:** `EnemyAiSystem.ts` + `enemyAiMath.ts` (estados legados preservados/mapeados) + `Enemy.ts` (`heal`) + `enemyVisual.ts` (marcadores discretos). Opções novas: `getLayout?: () => SectorLayout | null`, `onRadioAlert?: (event: RadioAlertEvent) => void`.
* **Rádio corporativo:** cooldown de 5 s; aliados da mesma facção em salas adjacentes passam a `investigate` no ponto do alerta; `onRadioAlert` fornece `{enemyId, roomId, targetRoomIds, x, y, sourceX, sourceY}` para SFX espacial/marcador visual; sem cascata infinita.
* **Reforços:** `spawnReinforcements(spawns, options?)` com `{initialMode?: 'engage'|'reposition_flank', targetPoint?: Vec2|null, entryDirections?: readonly DoorSide[]}`; sem options mantém `patrol` legado. `RaidScene` usa ordens alternadas por onda (ímpar `engage`, par `reposition_flank`), alvo na base da extração e distribuição de direções por índice.
* **Navegação vertical:** decisão pura de salto para one-way (impulso/gravidade/altura máxima/cooldown) e `drop-through` com `setTopCollision` + `DROP_THROUGH_MS = 260` e restauração; não se aplica a chefes/âncoras sem perfil vertical.

### 5.6. Extração Condicional e Reforços (WP4.11)
* **Matemática pura:** `src/shared/silentExtractionMath.ts` — rótulos explícitos (`EXTRAÇÃO RUIDOSA [ALARME · DEFESA]`, `EXTRAÇÃO SILENCIOSA [TRANCADA]`/`[LIBERADA]`), dicas exatas por gatilho, custo `150 CR`, itens aceitos (`loot_electronics` → `item_keycard`), placement determinístico do gatilho único em sala alcançável diferente da extração silenciosa/spawn/cofre/outras extrações, preferindo nichos/features/mezaninos; pistas de pulso/áudio.
* `ExtractionAlarm.ts`/`extractionAlarm.ts`: `alarmDurationMs 18_000`, ondas em `5_000`/`11_000 ms` com tamanhos `[1,2]`, `boardingChannelMs 1_200`, raio de ativação 120, ruído 1500 px; `ExtractionPoint`/`ExtractionSystem` implementam `alarm` e `silent`, com `silent` iniciando `locked` e `unlockSilent(kind?)` liberando o canal de 3 s sem ondas; payloads `lockState`/`hint`/`triggerKind` opcionais.
* `SilentTrigger.ts`: entidade `Interactable` para `lever`/`hacker`/`override`, sprites P4 via catálogo/pivot/escala/fallback, troca de sprite somente após sucesso do callback.
* **Reforços fora da tela:** `reinforcementPlacementMath.ts` + `deriveExtractionReinforcements(layout, id, wave, config?, context?)` — contexto opcional `{player?, viewport?, visionBlockers?, minDistancePx?}`; prioriza `adjacentRoomIds`/`connections`, exige fora do viewport + oclusão de LOS + distância `≥650 px` no modo estrito, distribui por `entryDirections` (esquerda/direita/cima/baixo) e aplica fallback seguro (distância → viewport/LoS) mantendo ids/deathSeeds determinísticos e `waveSizes`.
* **HUD (`RaidStatus.tsx`):** exibe rótulos claros de variante/estado, dica da extração silenciosa e ondas/aviso hostil; evento retido `silentExtraction:state` sincroniza com React.

---

## 6. Arte, Rig e Pipeline de Assets

* **Rig Chibi 1.6H:** humanoides com 52 px visuais (48–56), pés em `y=0`, collider 24×50 (34 agachado), olho 34/24; rig de 4 peças sem IK (`body` 36×44, `backpack`, `foot` 14×10 ×2, `hand` 10×10 ×1/×2). Arma/luvas orbitam `body.sockets.weapon_anchor` 360°, flip horizontal em ±90°, recuo visual, muzzle flash e mods ancorados nos sockets (`muzzle`, `optic`, `underbarrel`, `magazine`, `stock`).
* **Catálogo (`public/assets/asset_catalog.json`, versão `0.2.0`):** `grid.tileSize = 48`, `characterHeight = 52`; **198 entradas** (189 com `pixelDensity: 3` + 9 texturas de iluminação/FX 1×), todas `available: true`; largura/altura/`pivot`/`sockets` sempre em px lógicos, `fallback` obrigatório (`rect`/`capsule`/`circle`/`weapon`/cor/label).
* **Pipeline HD:** PNGs individuais com alpha real em `public/assets/`; sem Texture Atlas nem WebP enquanto contrato v0.1/v0.2 vigente; `getCatalogDisplayScale(scene, entry)` deriva escala lógica do frame físico (`1/pixelDensity`) e `catalogPivotOrigin(entry)` converte pivot em origem; `TileSprite` usa `setTileScale`; `Container`/props/extrações/gatilhos usam os helpers; fallback geométrico em `fallbackFactory.ts` (e SVG na UI).
* **Asset Lab (`/?lab=1`):** lista dinamicamente todas as entradas do catálogo, preview com escala/pivot corretos, marcadores de pivot/sockets, rig Chibi interativo e seletores de facção/mods; usado como QA visual oficial.
* **Pendências de arte:** assets vetoriais provisórios marcados `ai-upgrade-pending` em `public/assets/asset_catalog.json` estão catalogados em `docs/pendencias-arte-ia.md` para substituição futura por IA mantendo chaves/paths/dimensões/pivots (plug-and-play).
* **Testes de contrato:** `tests/p1Assets`…`p4Assets` + `p3Contract.ts`/`p4Contract.ts` auditam catálogo real, contagem 198/189/9, disponibilidade, IHDR 3×, pivots/escala 1/3 e fallbacks.

---

## 7. Testes, Build e Deploy

* **Comandos canônicos:**
  ```bash
  npm ci
  npm run dev        # rotas: /, ?lab=1, ?test=1, ?base=1, ?arena=1, ?raid=1, ?seed=42, ?biome=
  npm run typecheck  # tsc -b --pretty false
  npm run test:run   # Vitest (node + ui/jsdom)
  npm run build      # tsc -b && vite build
  npm run smoke:run  # Playwright contra vite preview (porta 4179)
  ```
* **Cobertura de testes:** matemática pura (procgen, validação, IA tática, extração, inventário, economia, iluminação/visibilidade), integração headless de sistemas/saves, contratos de assets, UI Testing Library (overlays, HUD, foco/acessibilidade) e smoke do ciclo completo.
* **Smoke Playwright (`scripts/smoke/run-smoke.mjs`):** 11 etapas — menu/3 slots, boot de raid, screenshots de QA, morte→resultado→Base→nova raid sem reload, reload em raid com toast de abandono, determinismo de seed 42 e zero erros de console; telemetria confirma catálogo `198 LOADED · 0 FALLBACK`.
* **Gate de conclusão de etapa:** `npm run typecheck`, `npm run test:run`, `npm run build` e `npm run smoke:run` (quando aplicável) verdes; revisar `git status`; commit descritivo e `git push origin main`.
* **Deploy:** `.github/workflows/deploy-pages.yml` publica `dist/` no GitHub Pages a cada push em `main`. `dist/`, `node_modules/`, `scripts/smoke/artifacts/` e `*.tsbuildinfo` são ignorados pelo git.
* **Publicação:** o lote de arte aprovado necessário à etapa (`public/assets/**` + catálogo) deve estar presente no mesmo push do código que o consome; nunca commitar segredos, `.env`, chaves ou tokens.
* **Último baseline verificado (pós-P4-C):** `typecheck` OK, **157 arquivos / 2712 testes** passando, `build` OK, `smoke:run` PASS (11/11 etapas, 0 erros/avisos de console), catálogo `198 LOADED · 0 FALLBACK`.

---

## 8. Guardrails de Engenharia

* **Determinismo:** toda geração de setor/população/props/hazards/gatilhos/reforços deve ser reproduzível por `(seed, bioma)` com streams derivados; nunca usar relógio/RNG de plataforma em `src/shared/**` ou módulos puros de geração.
* **Sem hardcode de texturas:** carregar sprites por chave do catálogo + helpers de escala/pivot; fallback obrigatório quando ausente; UI técnica em SVG/React.
* **Fronteira de arte:** OpenCode não cria/edita `art-raw/**`, `scripts/assets/**` nem `public/assets/**` (inclusive catálogo); Antigravity não edita `src/**`, `tests/**`, `scripts/smoke/**` nem configs de build.
* **Compatibilidade:** mudanças de schema/eventos/saves são aditivas e tolerantes (saves antigos migram; payloads/estados ganham campos opcionais); testes legados não são enfraquecidos nem usam `skip`.
* **Performance:** render targets de luz em meia resolução, pools limitados de stamps/glows, recomputes de cone/FoW por orçamento de tempo/distância/ângulo, IA com reuso de objetos no caminho quente e atualização de HUD em ~10 Hz.
* **Sem cenas no React:** qualquer novo estado de HUD/overlay passa por evento retido e comando tipado no `src/shared/`.
