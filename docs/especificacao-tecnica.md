# Especificação Técnica — Side Extraction (v0.6)

> **Status:** Fonte da Verdade Técnica (v0.6 — pós-Ondas P0–P6)
> **Regra de Governança:** Alterações neste documento devem ser solicitadas ou autorizadas explicitamente pelo usuário.

---

## 1. Stack e Alvo

* **Linguagem:** TypeScript em modo `strict` (5.9).
* **Gameplay:** Phaser 3.90 (WebGL/Canvas, 60 FPS).
* **UI Overlay:** React 19 + Tailwind CSS 4 + SVG (molduras, barras, ícones técnicos e layout *Tarkov × Zero Sievert* Noir Industrial).
* **Build / Alvo:** Vite 7 → Web Desktop (GitHub Pages como ambiente oficial de teste); arquitetura desacoplada para empacotamento futuro via Tauri/Electron (Steam / Steam Deck / ROG Ally).
* **Testes:** Vitest 3 (projetos `node` e `ui`/jsdom + Testing Library) e smoke Playwright contra o build de produção.
* **Runtime:** Node `>= 22.0.0`.

---

## 2. Arquitetura e Estrutura de Pastas

| Caminho | Papel |
| :--- | :--- |
| `AGENTS.md` | Governança, papéis, fronteiras e regras de repositório/deploy. |
| `GEMINI.md` | Regras específicas do Antigravity (Planejador Master + Direção de Arte/Technical Artist). |
| `docs/gdd-preliminar.md` | Fonte da Verdade de design (v0.6). |
| `docs/especificacao-tecnica.md` | Fonte da Verdade técnica (este arquivo, v0.6). |
| `docs/pendencias-arte-ia.md` | Backlog ativo de upgrades de arte vetorial → IA (`ai-upgrade-pending`). |
| `docs/handoff-antigravity.md` | Resumo operacional atualizado para retomada rápida de contexto. |
| `docs/old/**` | Histórico completo: handoffs antigos, planos P0–P6 consumidos, relatórios e lotes de arte; **nada ali é regra vigente**. |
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
* Regras/matemática de gameplay ficam em módulos puros exportados para testes Node e reaproveitados por Phaser/React.

---

## 3. Comunicação Phaser ↔ React

* A simulação roda isolada no Phaser; o React lê estado e publica comandos **exclusivamente** pelo Event Bus tipado (`src/shared/events.ts`, `src/shared/gameBus.ts`, `src/shared/state.ts`).
* **Padrões:** `gameBus.emit/on`, eventos retidos (`publish*`/`get*`) para HUD/overlays não perderem estado no mount (ex.: `inventory:state`, `extraction:state`, `silentExtraction:state`, `catalog:status`, `catalog:loaded`, `hud:tactical`), comandos `cmd:*` (ex.: `cmd:startRun`, `cmd:goToBase`, `cmd:goToMenu`, `cmd:selectSlot`, `cmd:moveContainerItem`, `cmd:equipFromContainer`, `cmd:unequipToContainer`, `cmd:dropEquippedWeapon`, `cmd:dropEquippedEquipment`, `cmd:dropMod`, `cmd:unloadWeapon`, `cmd:disassembleItem`).
* `StatePublisher` publica snapshots agregados (~10 Hz) para HUD/vitais; `InventorySystem` publica inventário/peso/CR e `inventory:itemDropped`; `ExtractionSystem` publica estado da extração e `silentExtraction:state`.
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
* **Legado:** `side-extraction:save:v1` (+ `:backup`/`:corrupt`) permanece intacto; migração automática para `slot-1` somente se ele estiver vazio, controlada por `side-extraction:save:v1:legacy-migrated`.
* **Schema:** aditivo/versionado (`stash`, `backpack`, `belt`, `safeGrid`, `petUnlocked`, `loadout`, `raidWasActive`, `credits`, `biomeProgress`, `progression`, `baseWings`, `preRaidBuff`, além de `ammoInMagazine` e `durability` por `ItemInstance`); parsers tolerantes/migratórios; backup da versão anterior antes de sobrescrever; save corrompido movido para `:corrupt` com fallback para backup.
* **Fluxo e Política de Morte (`raid.ts` / `resolveDeathPenalty`):**
  * Novo save nasce com `STARTING_CREDITS = 100`, Stash vazia, `weapon_pistol` + `120× ammo_9mm` + `2× item_medkit` + `equip_backpack_pouch` (`3×3`) e `petUnlocked = false`.
  * Iniciar raid grava `raidWasActive = true` + `saveNow()`; extração persiste progresso e mantém loot no personagem ao voltar à Base.
  * Morte, timeout ou abandono (`raidWasActive = true`) aplicam `resolveDeathPenalty`: perde mochila e cinto equipados + conteúdo; armadura/capacete têm `45%` de chance determinística de perda (ou `20%–60%` de dano na durabilidade); armas equipadas sofrem `20%–60%` de dano na durabilidade; `stash`, `safeGrid`, `credits`, `biomeProgress`, `progression`, `baseWings` e `preRaidBuff` são preservados. Abandono não concede XP.
* **Hard Reset** alcança todos os slots; `APAGAR` de um slot remove seus 3 artefatos.

### 4.3. Configurações Globais (independentes dos saves)
* **Preferências — `side-extraction:settings:v1`:** `deadzone`, `aimSensitivity`, `promptMode` e `ambientVisibility` (`0..100`, padrão `40`). Store em `src/shared/settings.ts`.
* **Áudio — `side-extraction:audio:v1`:** volumes `sfx` e `ambience` + `muted`, fonte única em `src/shared/audio.ts` + `AudioSystem`.
* **UI:** `SettingsOverlay` global (`F10`/botão), seção “Brilho / Penumbra ambiente” (`ambientLightingMath.ts`: smoothstep `f(0)=0.96`, `f(40)=0.88`, `f(100)=0.74`), áudio, gamepad e Hard Reset.

### 4.4. Feature Flags (`src/shared/features.ts`)
* `ENABLE_ANOMALIES = false` por padrão; `areAnomaliesEnabled(search?)` só retorna `true` com flag ligada ou `?anomalies=1`.
* Quando desligada, `RaidScene` não gera/renderiza/danifica/emite áudio/luz de anomalias; `AnomalySystem`, view, math e testes unitários permanecem no código.

---

## 5. Sistemas de Gameplay e Módulos Puros

### 5.1. Física, Locomoção, Estamina, Plataformas e Drops
* `LocomotionSystem` + `locomotionMath.ts`: caminhada `270 px/s`, sprint `414 px/s` (`Shift`/`L3`) com estamina real (`STAMINA.max = 100`, penalidade de recuperação por peso em `50%/75%/90%` e bloqueio de sprint `≥ 95%`), pulo `-770 px/s` (`fallGravity 1,25×`, custo `12` estamina), agachamento com checagem de teto e *ledge climb* até `52 px`. Na `BaseScene`, peso/estamina não restringem mobilidade.
* `GrappleSystem` + `grappleMath.ts`: ancora em sólidos e plataformas `metal` vindo por baixo; boost de saída ajustado (`releaseJumpMultiplier`).
* `platformMath.ts`: `PLATFORM_THICKNESS_PX = 12`; `metal` é plataforma one-way (`drop-through` com `S`). `raidLevelAssembly.ts` gera `raycastSolids` de 12 px para grapple/projéteis.
* `lootDropMath.ts`: `resolveDropPosition` puro faz snap vertical ao `floorTopY`, filtro X por segmento válido e `offsetY = 0`; drops de itens descartados/arrastados fora da UI na raid preservam `durability`, `mods` e `ammoInMagazine`.
* `InteractionSystem`/`interactionMath.ts`: alvo mais próximo em `INTERACTION_RANGE_PX = 72`; `Interactable` cobre estações, containers, pickups, extrações, gatilhos e portas.

### 5.2. Geração Procedural (`src/shared/procgen/`)
* **Seed determinística:** FNV-1a + `mulberry32`; streams isolados por bioma/attempt/sala/população/props/hazards/tiles.
* **Templates (`roomTemplates.ts`):** 24 templates irregulares; portas laterais e top/bottom (`Side`/`RoomDoorSpec`/`SectorDoorway`), mezaninos, meia-cobertura (`halfCover`, 34 px), features e micro-variação por `seedForRoom`.
* **Temas de sala (`roomTheme.ts`):** 5 temas (`control`, `storage`, `utility`, `medical`, `security`) + 3 perfis de corredores de costura (`bulkhead`, `tactical`, `technical`), modulando props, iluminação e distribuição de caixas temáticas.
* **Grafo e Montagem (`graphBuilder.ts`, `sectorBuilder.ts`):** malha 2×5 → 12 salas principais, 2–4 ciclos reais, extrações com 3 topologias (`open_passage`, `well`, `sublevel`), cofre com `vault_door` + piso mínimo garantido de loot nas caixas internas, `keycard_crate` distante, 2–4 paredes `fragile` em atalhos opcionais, 5–9 containers e 8–14 inimigos.
* **Validação (`validation.ts`):** checagens puras em `validateLayout` (limites, alinhamento, sobreposição, portas pareadas, reachability, navegabilidade BFS `SAFE_GAP 96`/`SAFE_STEP 144` sem exigir grapple, cofre opcional, população/keycard/frágeis, ciclos/topologias, suporte/alcançabilidade de containers e coerência temática).
* **Biomas (`biomes.ts`) e Hazards (`biomeHazardMath.ts`):** 4 biomas (`industrial`, `mall`, `metro`, `labs`) com desbloqueio em `0 / 3 / 7 / 12` extrações ou `0 / 1.800 / 4.200 / 8.500 CR`, e hazards próprios (`fire`/`oil`/`explosive_barrel`, `broken_glass`, `electrified_water`, `toxic_gas`).

### 5.3. Inventário, Peso Aditivo, Loot, Arsenal e Economia
* **Inventário (`items.ts`, `inventoryMath.ts`, `WeightSystem.ts`, `InventorySystem.ts`):**
  * Stash `12×8`; 5 mochilas (`3×3` a `10×7`, ocupando `1×1` quando guardadas); Cinto (`3×1`..`5×1`, itens `1×1`); Cofre do Pet (`2×2` → `3×2`, oculto enquanto `!petUnlocked`, sem armas e sem peso).
  * **Peso aditivo:** `14 kg` base + cinto (`+2/+4/+6 kg`) + mochila (`+4..+28 kg`) + talento; equipamento vestido e munição contam no peso.
  * **Stacking e Auto-Equip:** `Ctrl+Clique` e coleta empilham do maior para o menor stack antes de criar novo; auto-equip no chão (`E`) e `Ctrl+Clique` (Container/Stash) equipam em slots vazios; `swapBackpackGrid` e `moveContainerItem` blindados contra grade fantasma.
  * **Drag-and-drop (`usePointerDrag`, `InventoryWorkspace`, `ContainerOverlay`):** drag para slots de equipamento, mods para sockets preservando arma selecionada, drop fora da moldura na raid (`LARGAR NO CHÃO`), `CAIXA` (âmbar) acima de `MOCHILA` (ciano) no container, `ItemIcon` proporcional ao grid da arma/medkit.
* **Arsenal (`weapons.ts`, `WeaponSystem.ts`, `durability.ts`):** 7 armas com `allowedModSlots` explícito (slots `N/A` omitidos da UI), `ammoInMagazine` persistido na instância + `cmd:unloadWeapon`, durabilidade acelerada e reparo convexo por dano/tier.
* **Loot e Economia (`loot.ts`, `lootCrateProfile.ts`, `economy.ts`, `crafting.ts`, `disassemblyMath.ts`):**
  * 4 perfis de caixas (`common`, `military`, `medical`, `tech`), 2 medkits (`item_medkit`, `item_medkit_large`), 3 materiais leves empilháveis e **10 itens valiosos** (`150 CR` a `2.400 CR`).
  * `STARTING_CREDITS = 100`, 17 receitas de crafting (incluindo `craft_pet_drone` e `craft_backpack_expedition`), desmontagem monotônica por tier (`item_multitool` em campo vs gratuita `+20%` na Base), `EQUIPAMENTO BÁSICO` estrito anti-softlock.
* **Base 2D e Progressão (`BaseScene.ts`, `baseSceneMath.ts`, `baseExpansion.ts`, `skills.ts`, `arenaMath.ts`):**
  * Base 2D revitalizada (camadas de profundidade, iluminação âmbar quente, 1 totem = 1 UI focada, 14 estações interativas, 4 NPCs, 3 Alas: `1.200 CR+10S+3E` e `3.200 CR+12S+8E+6M`, buff médico `250 CR`, upgrade Drone `900 CR+4E`).
  * XP níveis 1–15, 12 talentos em 3 ramos, Respec `25 CR/ponto`; `ArenaScene` `1920×1080` com 5 ondas + loop infinito e perks roguelike.

### 5.4. Iluminação, Fog of War, VFX e Áudio
* `LightingSystem.ts` + `lightingTuning.ts`: render targets `0.5×`, cone com `light_mask_cone` + shadow quads, feixe volumétrico, flicker, blooms, visores por facção, beacons, pulso de gatilho e penumbra global.
* `FogOfWarSystem.ts` + `visibilityMath.ts`: cone LOS + percepção próxima 360° + memória tática de containers.
* **VFX de Dano:** vinheta vermelha + tint + shake no jogador; hit-flash branco + números flutuantes + faíscas no inimigo.
* `AudioSystem.ts` + `proceduralSfx.ts`: **43 `SfxKey`s** Web Audio + ambiência procedural com ducking (`-10 dB` em overlays), pan/atenuação espacial.

### 5.5. IA Tática e Looting Autônomo
* `tacticalAiMath.ts` + `EnemyAiSystem.ts` + `Enemy.ts`: FSM de 8 estados (`roam|patrol|investigate|engage|reposition_flank|retreat_cover|heal|dead`), perfis `TACTICAL_PROFILES` para 7 arquétipos em 3 facções (`scavenger` com 4 pellets de shotgun, `corporate` com rádio cooldown 5 s, `heavy`, `researcher`, `mutant_stalker`, `mutant_brute`, `boss_warden`), looting autônomo respeitando cofres trancados, navegação vertical (`168 px` salto / `drop-through` `260 ms`) e `assaultOrder` contínuo (`1,65×` velocidade) para reforços de extração.

### 5.6. Extração Condicional e Reforços
* `silentExtractionMath.ts` + `SilentTrigger.ts`: extração silenciosa inicia trancada; 1 de 3 gatilhos determinísticos (`lever`, `hacker` `150 CR`, `override` `loot_electronics`/`item_keycard`) em outra sala com pistas visuais/sonoras; canalização de 3 s sem ondas.
* `ExtractionAlarm.ts` + `reinforcementPlacementMath.ts`: `alarmDurationMs = 18_000`, **2 ondas em `3_000` e `8_500 ms`** (`[2, 2]`), `boardingChannelMs = 1_200`, ruído `1500 px`; reforços nascem fora da câmera/LoS em salas adjacentes válidas (`≥ 480 px`) com ordem de assalto rumo à extração e transição limpa em corredores `stitch-*`.

---

## 6. Arte, Rig e Pipeline de Assets

* **Rig Chibi 1.6H:** humanoides com 52 px visuais (48–56), pés em `y = 0`, collider `24×50` (`34` agachado); rig de 4 peças sem IK (`body` `36×44`, `backpack`, `foot` `14×10` ×2, `hand` `10×10` ×1/×2). Arma/luvas orbitam `body.sockets.weapon_anchor` 360°, flip em ±90°, mods nos sockets (`muzzle`, `optic`, `underbarrel`, `magazine`, `stock`).
* **Catálogo (`public/assets/asset_catalog.json`, versão `0.2.0`):** `grid.tileSize = 48`, `characterHeight = 52`; **211 entradas** (`202` com `pixelDensity: 3` + `9` texturas de iluminação/FX 1×), todas `available: true` (`0` faltantes):
  * **148 PNGs HD 3× de produção IA (Nano Banana):** Chibi 1.6H, Lote P0, Pacotes IA A–D e Arquitetura da Base 2D (P6.3: `bg_base_bunker`, `tile_base_floor/wall/platform`).
  * **54 PNGs HD 3× vetoriais provisórios** restantes (catalogados em `docs/pendencias-arte-ia.md`, troca plug-and-play preservando chaves/paths/pivots).
* **Pipeline HD:** PNGs individuais com alpha real em `public/assets/` (sem Texture Atlas nem WebP); `getCatalogDisplayScale` (`1/pixelDensity`), `catalogPivotOrigin`, `setTileScale` e `fallbackFactory.ts` (SVG na UI).
* **Asset Lab (`/?lab=1`):** lista dinamicamente todos os 211 assets com escala/pivot/sockets e rig Chibi interativo.
* **Testes de contrato:** `tests/catalogValidator.test.ts` + `tests/p1Assets`…`p4Assets` + `p3Contract.ts`/`p4Contract.ts` auditam as 211 entradas, IHDR 3×, pivots/escala e fallbacks.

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
* **Cobertura:** matemática pura (procgen, validação, IA tática, extração, inventário, peso/estamina, morte/reparo, economia, iluminação/visibilidade), integração headless de sistemas/saves, contratos dos 211 assets, UI Testing Library (overlays, drag-and-drop, foco/acessibilidade) e smoke Playwright.
* **Gate de conclusão de etapa:** `npm run typecheck`, `npm run test:run`, `npm run build` e `npm run smoke:run` (quando aplicável) verdes; revisar `git status`; commit descritivo e `git push origin main`.
* **Deploy:** `.github/workflows/deploy-pages.yml` publica `dist/` no GitHub Pages a cada push em `main`. `dist/`, `node_modules/`, `scripts/smoke/artifacts/` e `*.tsbuildinfo` são ignorados pelo git.
* **Publicação:** o lote de arte aprovado necessário à etapa (`public/assets/**` + catálogo) entra no mesmo push do código que o consome; nunca commitar segredos, `.env`, chaves ou tokens.

---

## 8. Guardrails de Engenharia

* **Determinismo:** toda geração de setor/população/props/hazards/gatilhos/reforços e resolução de morte é reproduzível por seed; nunca usar `Math.random`/`Date.now`/`performance.now`/`crypto`/`localeCompare` em `src/shared/**` ou módulos puros de geração.
* **Sem hardcode de texturas:** carregar sprites por chave do catálogo + helpers de escala/pivot; fallback obrigatório quando ausente; UI técnica em SVG/React.
* **Fronteira de arte:** OpenCode não cria/edita `art-raw/**`, `scripts/assets/**` nem `public/assets/**` (inclusive catálogo); Antigravity não edita `src/**`, `tests/**`, `scripts/smoke/**` nem configs de build.
* **Compatibilidade:** mudanças de schema/eventos/saves são aditivas e tolerantes; testes legados não são enfraquecidos nem usam `skip`.
* **Performance:** render targets de luz em meia resolução, pools limitados de stamps/glows, recomputes de cone/FoW por orçamento, IA com reuso de objetos no caminho quente e atualização de HUD em ~10 Hz.
* **Sem cenas no React:** todo estado de HUD/overlay passa por evento retido e comando tipado em `src/shared/`.
