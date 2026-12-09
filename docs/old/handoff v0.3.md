# Handoff v0.3 — Side Extraction

> **Status:** v0.3 — estado atual após a etapa "Geração procedural + extração + abrigo mínimo" (2026-12-09). O v0.2 histórico está preservado em `docs/old/handoff v0.2.md` (e o v0.1 em `docs/old/handoff v0.1.md`).
> **Data:** 2026-12-09.
> **Repositório:** https://github.com/Rigato/side-extraction — branch `main`.
> **Jogo (GitHub Pages):** https://rigato.github.io/side-extraction/
> **Rotas:** `/` = **raid procedural** · `/?test=1` = sala de teste · `/?lab=1` = Asset Lab · `/?seed=42` reproduz o setor.
> **Stack:** TypeScript strict + Phaser 3.90 + React 19 + Tailwind CSS 4 + Vite 7 + Vitest 3 (Node 22).
> **Público:** uma nova sessão de agente que vai continuar o projeto. Este documento é operacional; o GDD e a especificação técnica continuam sendo as fontes da verdade.

Este handoff descreve **o que existe**, **o que não existe** e **o que não pode ser quebrado**. Não trate propostas de próximos blocos como sistemas implementados.

---

## 1. Leia primeiro

Nesta ordem, antes de alterar qualquer arquivo:

1. `./AGENTS.md` — regras operacionais, fronteira de arte, commits e deploy. (O arquivo foi renomeado de `agents.md` pelo usuário em 2026-12-09; conteúdo idêntico.)
2. `./docs/gdd-preliminar.md` — fonte da verdade de design. **Protegido, somente leitura sem autorização.** A §3 foi editada **uma vez** na v0.3, com autorização explícita do usuário: a extração segue a regra Tarkov (loot fica no personagem; guarda/descarte manuais no abrigo).
3. `./docs/especificacao-tecnica.md` — fonte da verdade técnica. **Protegido, somente leitura.**
4. `./docs/handoff v0.3.md` — este documento (nome exato, com espaço).
5. `./docs/plano-implementação-v0.3.md` e `./docs/relatorio-v0.3.md` — plano (com as decisões D1–D18 aprovadas pelo usuário) e resultado da etapa, com desvios e limitações.
6. Histórico opcional: `./docs/old/handoff v0.1.md`, `./docs/old/handoff v0.2.md`, `./docs/old/brainstorm_finalizado_side_extraction.md`, planos/relatórios das etapas 1–2.

---

## 2. Stack, configuração e comandos

### 2.1 Stack

Node 22 LTS + npm; Vite 7, TypeScript 5.9 strict, React 19, Tailwind CSS 4, Phaser 3.90, Vitest 3. Sem router, sem biblioteca de estado, sem framework de UI além do Tailwind, sem dependência de áudio/física além do Phaser.

### 2.2 Configuração base

- `vite.config.ts`: `base: './'`, plugins React e Tailwind, `build.target: 'es2022'`.
- Phaser: 1920×1080, `Scale.FIT`, `CENTER_BOTH`, gravidade Arcade 2200, `backgroundColor '#080a09'`.
- Rotas sem router: `resolveMode(search)` em `src/shared/routes.ts` — **default `/` = `'raid'`**; `?test=1` → `'test'`; `?lab=1` → `'lab'`; `?raid=1` = alias do default. `?seed=<uint32>` é lido uma vez no `BootScene`.
- Cenas: `BootScene → {RaidScene | TestRoomScene | LabScene}` conforme o modo.

### 2.3 Comandos

```bash
npm ci
npm run dev        # http://localhost:5173/ (raid), /?test=1, /?lab=1
npm run typecheck
npm run test:run
npm run build
npm run preview
```

**Baseline atual: 839 testes / 44 arquivos** (v0.3 + correções v0.3.1); typecheck e build verdes. Bundle ~1,71 MB bruto / ~480 kB gzip, com o aviso conhecido de chunk > 500 kB.

---

## 3. O que existe (além de tudo do v0.2)

O v0.2 entregou fundação desacoplada, rig 80 px com IK, locomoção, mira 360°, grapple com pêndulo (768 px), 3 armas com recuo estilo Soldat + mods, 2 slots de loadout, inventário com peso, IA de 2 facções, loot/containers, HUD React e 474 testes. A v0.3 acrescenta:

### 3.1 Rotas e modos

- `/` é a **raid**; primeira abertura entra direto na run com o loadout salvo. `/?test=1` mantém a sala de teste com respawn/DeathOverlay. `/?lab=1` intacto.
- `UiMode`: `'game' | 'inventory' | 'container' | 'dead' | 'result' | 'base'` — `result` e `base` pausam física/relógio no padrão do `dead`.

### 3.2 Setor procedural (`src/shared/procgen/**`)

- `buildSector(seed): SectorLayout` — total, determinístico (mesma seed ⇒ deep-equal), retentativa determinística (FNV-1a) se a validação falhar; `layout.seed` pode diferir da seed de entrada após retry — **exiba sempre a seed da run**.
- 8 templates de sala em tiles de 48; 8–12 salas **principais** + costuras `stitch-*` (renderizadas como corredores); 2 extrações em ramos distantes (distância de grafo ≥ 3); cofre em ramo opcional; mundo ≤ 5760×2880; ordem binária de strings (sem `localeCompare`).
- Âncoras do layout: `spawn` = pés; `enemySpawns[].y` = pés; `containers[].y` = canto superior esquerdo do corpo 48×48; `extractionPoints[].y` = base do beacon no piso.
- `raidPopulation.ts` traduz o layout para `EnemySpawnConfig[]`/`ContainerDefinition[]` (formatos existentes), **sem rederivar seeds**; densidades 8–14 inimigos / 5–9 containers (cofre: 2 corporativos + 1 sucateiro, `vault_crate` com 3 eletrônicos garantidos).

### 3.3 Extração, relógio e ciclo de run

- `ExtractionPoint` (beacon ciano procedural, `interactionKind 'pickup'`) + `ExtractionSystem`: canal de **3 s** segurando `E` dentro de **64 px do centro**, cancelável ao sair/levar dano; `extraction:state` publicado; conclusão com latch.
- `RaidClockSystem`: countdown **15:00** por acumulação de `delta` (clamp 250 ms/tick), avisos 3:00/0:30, **expiração = morte**.
- Ciclo: `active → extracted|dead` com causa `killed|timeout|extraction`; `run:ended` **retido** no `GameBus` (`getRunEnded()`); tela de resultado → **abrigo**; `cmd:startRun {seed?}` regenera sem reload; `debug:resetRoom` regenera a **mesma seed**; `Backspace` inerte em raid; `RESET GERAL` = save default + raid reiniciada juntos.
- Morte/timeout: `computeLost` **antes** de restaurar o kit; extração: `computeCarried`, mochila intacta.

### 3.4 Extração estilo Tarkov + abrigo

- Nada é depositado automaticamente. `BaseOverlay` (abrigo) reusa os componentes de grade: mover mochila↔stash, **descartar** (`cmd:discardItem`, pilha inteira, 2 cliques), equipar/acoplar, **EQUIPAMENTO BÁSICO** (`cmd:requestBasicKit`, habilitado pelo grant real: desarmado ⇒ pistola + 45× 9mm + 1 medkit; armado sem munição do tipo ⇒ 45× 9mm / 16× 12g; senão desabilitado), **ENTRAR NA INCURSÃO** (`cmd:startRun`). Itens podem ser levados na próxima raid. Medkit não é usável no abrigo (a run recria o player).
- `ResultOverlay`: EXTRAÍDO/MORTO, causa, BAIXAS NO SETOR, tempo, seed, carga carregada/perdida, "KIT PADRÃO RESTAURADO NO ABRIGO" em morte/timeout, botão IR PARA A BASE.

### 3.5 Save v3 (`src/shared/persistence.ts`)

- `SaveV3 = { version:3, savedAt, stash, **backpack**, loadout(2 slots), **raidWasActive** }`. Migrações v1→v2→v3 automáticas; **chave física `side-extraction:save:v1` e backup/corrupt inalteradas**; `SAVE_VERSION = 3`.
- A mochila **persiste** (divergência deliberada do v0.2, que a tinha como "de sessão"). Run start ⇒ `raidWasActive=true` + save; fim de run ⇒ `false` + save.
- **Reload no meio da raid = run abandonada:** boot com `raidWasActive=true` ⇒ `applyAbandonedRun` ⇒ mochila = kit padrão + toast "INCURSÃO INTERROMPIDA".
- Morte/timeout: mochila = kit inicial; stash/loadout/mods preservados. `SaveData` é visão de escrita compatível (campos novos opcionais no writer legado); `parseSave` devolve `SaveV3` estrito.

### 3.6 HUD

- `RaidStatus` no `DebugHud`: relógio (normal/warn/critical), proximidade de extração (48 px = 1 m), canal em s, seed hex; auto-oculto na sala de teste (`raidSeed null`).
- `StatePublisher` publica `raidSeed`/`raidClockMs`/`extractionProximity`/`extractionChannelMs` (providers, default null fora da raid); publica também em `base` (o abrigo depende de `inventory:state`).
- Rótulos por modo (`resolveMode`): `RAID SECTOR`/`OPERADOR`/sem hint de Backspace em raid; `TEST ROOM` na sala de teste; badge `RAID` no loading.

### 3.7 Correções v0.3.1 (pós-playtest)

- **Stash travada na raid:** `InventoryUiState.stashAvailable` (default true); `InventorySystem.setStashAvailable(bool)` + enforcement no backend (recusa com toast TODO comando que envolve a stash: move/equip/attachMod/useItem/discard e excedente do grant). RaidScene: travada no início da run, liberada ao entrar no abrigo (antes de publicar o modo). TAB na raid mostra "MOCHILA // INCURSÃO" com placeholder de stash bloqueada; `/?test=1` continua sandbox com stash livre.
- **Caixas atravessáveis:** `Container` com `passable: true` (default, sem corpo Arcade); caixas fora dos colliders de movimento e da sonda da IA — as cenas entregam `aiSolids` (terreno sem caixas) ao `EnemyAiSystem`, mantendo caixas em `solids` para projéteis pararem e grapple ancorar.
- **Pulo agachado:** liberado (mantém agachamento no ar/aterrissagem); `PLAYER_PHYSICS.crouchHeight = 44` (faixa de travessia = vão − 44 ≥ 4 px sobre degraus de 48 px sob teto de 96 px); multiplicador de agachamento (0,5×) só no chão — no ar, velocidade plena. Ancorado + agachado segue proibido. Pose visual 0,7 (~56 px) excede o collider — pendência cosmética conhecida.

---

## 4. Contratos e invariantes

### 4.1 Herdados (inalterados)

- Humanoides **80 px / 3,08 cabeças**, collider 20×78 (**44 agachado** — 1 bloco com 4 px de folga); pés em `y=0`; variação só de paleta/acessórios (GDD §5).
- Catálogo é a fonte de dimensões/pivots/sockets; `available:false` não faz requisição; sem hardcode.
- `src/ui/**` não importa `src/game/**` (exceto `main.ts`); Phaser não importa React; `src/shared/**` não importa Phaser/React; sem `any` na API pública.
- Grapple: RMB/E ancora (nunca desancora), Espaço desancora, 768 px, bloqueio acima de ratio 1,0; agachar bloqueado ancorado.
- Mods só encaixam no slot declarado; morte nunca apaga stash/armas/mods.
- `/?lab=1` funcional; `public/assets/` só com catálogo e PNGs aprovados.

### 4.2 Novos da v0.3

- **Determinismo:** toda aleatoriedade do setor deriva da seed da run (FNV-1a + `mulberry32`). `Math.random` só na escolha de seed (boot sem `?seed` / `cmd:startRun` sem seed). Nunca introduza fonte estocástica no procgen; ordens de array são estáveis (comparação binária de strings, não `localeCompare`).
- **`SectorLayout` é contrato congelado** (`src/shared/sector.ts`); âncoras da §3.2; costuras contam como corredores.
- **Ciclo de run:** `raidWasActive=true` gravado no início; `lost` capturado **antes** de restaurar o kit; extração nunca chama `handleDeath`; `run:ended` publicado **antes** de `ui:mode 'result'`; `cmd:startRun` fecha a run ativa antes do restart (sem falsa "abandonada").
- **Save:** nunca mude a chave física; migrações em cadeia; `handleDeath` restaura o **kit inicial** (medkit 1, 9mm 60, sucata 1 — constante única `INITIAL_BACKPACK_KIT` em `persistence.ts`, importada pelo InventorySystem).
- **Kit básico:** gate pelo grant (`buildBasicKitGrant`); munição considerada = reserva da **mochila** (`countAmmo`); convenção "primeira arma válida na ordem dos slots" é acoplada UI↔backend (teste documenta).
- **Clock/canal:** countdown por acumulação de `delta` com clamp 250 ms (não `scene.time` — bug do Clock 3.90); canal acumula a partir do segundo tick; conclusão é do chamador (`heldMs ≥ 3_000`).
- **Cleanup de cena:** guard null-safe em plugins no `SHUTDOWN` (`this.physics?.world`, `this.time`) — o restart da cena destrói o plugin antes do listener (blocker corrigido na v0.3; guard latente equivalente segue na `TestRoomScene`, caminho nunca exercido).
- **`TestRoomScene` intocada na v0.3** (diff zero); qualquer mudança nela exige justificativa forte.

---

## 5. Como rodar e validar

### 5.1 Instalação e desenvolvimento

`npm ci && npm run dev` — `http://localhost:5173/` (raid), `/?test=1`, `/?lab=1`.

### 5.2 Validação obrigatória

```bash
npm run typecheck   # 0 erros
npm run test:run    # 808 testes / 41 arquivos
npm run build       # passa; aviso de chunk > 500 kB é conhecido
npm run preview     # serve as 3 rotas
```

### 5.3 Checklist manual rápido (raid)

1. Abrir `/`: setor montado, spawn segura, HUD com seed + relógio 15:00, `RaidStatus` visível, 0 erros de console, 0 requisições PNG.
2. Correr/pular/agachar/grapple/tiro; subir poço com grapple; nenhum ponto prende.
3. `/?seed=42` em duas abas: setor idêntico; sem seed: setor novo por boot.
4. Cofre: elite (2 corporativos + 1 sucateiro), `vault_crate` com loot superior.
5. Extração: prompt dentro do raio; segurar `E` 3 s com barra; sair do raio/levar dano cancela; resultado EXTRAÍDO com carga; **mochila preservada**.
6. IR PARA A BASE: mover mochila↔stash, descartar (2 cliques), EQUIPAMENTO BÁSICO (desarmado ⇒ pistola+9mm+medkit; armado sem munição ⇒ só munição), ENTRAR NA INCURSÃO (setor novo, relógio cheio, sem reload; reinícios repetidos estáveis).
7. Morte: resultado com lost/baixas/tempo/seed; mochila vira kit; reload confirma stash/loadout.
8. Timeout (ou `RaidClockSystem.reset(ms)` via console de debug): resultado TEMPO ESGOTADO.
9. Reload no meio da raid: toast INCURSÃO INTERROMPIDA + mochila padrão; stash intacto.
10. RESET GERAL (2 cliques): save default + raid reiniciada juntos; debug:resetRoom regenera a mesma seed.
11. `/?test=1`: sala antiga com respawn/DeathOverlay/Backspace. `/?lab=1`: 12 cards sem regressão.

### 5.4 Roteiro completo

Ver `./docs/plano-implementação-v0.3.md` §15 e `./docs/relatorio-v0.3.md` §5 (limitações — alguns fluxos foram validados com atalhos de debug: teleporte ao beacon, remoção de guardas, timeout encurtado).

---

## 6. Limitações conhecidas

Seja honesto; não apresente como prontas:

- **Iluminação, FoW e lanterna não existem** (Bloco 2) — maior lacuna contra os pilares do GDD.
- **Sem áudio; arte 100% fallback**; caminho `available:true` com PNG real nunca testado (fluxo do Antigravity).
- **Granada sem lançamento/explosão**; parede frágil e keycard não implementados (cofre é "protegido", não "trancado").
- **Chunk único ~1,71 MB / ~480 kB gzip**; code splitting pendente.
- **Sistemas de cena sem testes Vitest dedicados** (ExtractionSystem, RaidClockSystem, StatePublisher providers, ciclo de run); o smoke do reinício de cena é manual/CDP; `parseBootSeed` e a retentativa do procgen sem teste unitário; overlays React sem testes de componente.
- **FPS headless 26–31 sob carga** (SwiftShader); 60 FPS em desktop não validado.
- **Balanceamento é hipótese:** 15:00 de relógio, densidades, elite do cofre e guarda da extração precisam de playtest.
- **Nits conhecidos:** guard latente em `TestRoomScene.cleanup`; `PIXELS_PER_METER` duplicado (extractionMath × resultViewMath); `lastRunEnded` não limpo em `run:started`; `sector.ts` com `LootTableId | 'vault_crate'` redundante; `getGameBootContext().mode` mapeando `raid→test`; comentário `GridItem` não usado em `persistence.ts`; cofre com 3 eletrônicos garantidos (2 tabela + 1 layout; ajuste a 1 linha).
- **Acessibilidade:** segue sem focus trap (pendência da v0.2); overlays têm roles/labels e navegação por teclado.

---

## 7. Próximos passos

1. **Playtest de balanceamento da raid** (relógio 15:00, densidades, elite, canal de 3 s, fluxo Tarkov de stash/descarte) — usar a URL publicada.
2. **Iluminação, FoW e lanterna (Bloco 2):** pilar 2 do GDD; agora integra com a raid em vez da sala de teste.
3. Granada + parede frágil (acesso alternativo ao cofre); keycard como variação.
4. Cobertura de testes: smoke automatizado do ciclo de run, providers do StatePublisher, seed de boot pura.
5. Code splitting; focus trap/a11y.
6. **Base como espaço jogável estilo Terraria (direção do usuário, 2026-12-09):** o abrigo deixa de ser overlay e vira um lugar no mundo — o jogador **fabrica os stashes**, os coloca na base e **caminha até eles para abrir a UI e depositar**. O contrato `stashAvailable` já comporta "stash acessível só quando alcançável". Substitui o hub atual quando o design amadurecer.

---

## 8. Como iniciar a próxima sessão

1. Ler os documentos da seção 1, nesta ordem.
2. `git status` e `git log --oneline -5`; não sobrescrever trabalho não commitado.
3. `npm ci` se necessário; confirmar a baseline (**808 testes / 41 arquivos**, typecheck/build verdes).
4. Não renomear documentos nem caminhos canônicos. Handoff atual: `docs/handoff v0.3.md`.
5. Não tocar em `art-raw/`, `scripts/assets/` ou PNGs; fluxo do Antigravity.
6. Usar subagentes com o modelo `opencode-go/deepseek-v4.1-flash#max` (reasoning `max`); fallback `#high` se a variante não existir; nunca trocar silenciosamente.
7. Criar um plano curto antes de implementar, com arquivos, dependências e critérios de aceite; dividir em pacotes com posse de arquivos; contratos congelados primeiro; gates entre ondas (typecheck + suíte + build).
8. TypeScript strict, sem `any` público; React/Phaser desacoplados; determinismo do procgen preservado.
9. Atualizar este handoff e o relatório ao concluir; registrar desvios no plano.
10. Validação final; `git status`; commit descritivo; `git push origin main`; informar etapa e URL.

**Antes do push:** confirmar `public/assets/` só com catálogo e PNGs aprovados, `art-raw/`/`scripts/assets/` intactos, documentos protegidos intatos exceto edições autorizadas (verificar `git diff`).

---

## 9. Pendências imediatas

- **Playtest de balanceamento** da raid completa com mouse real (o QA usou atalhos de debug para extração/timeout/elite).
- **Primeiro PNG real** (fluxo Antigravity) e validação do caminho `available:true`.
- **Granada:** implementar lançamento/explosão ou manter fora do loot.
- **Smoke automatizado do ciclo de run** (o re-QA manual pega; um harness o transformaria em regressão).
- **Focus trap/a11y**; **code splitting**; testes dos providers/sistemas de cena.
- **FPS em desktop real** para validar o alvo de 60.

---

## 10. Arquivos-chave

| Área | Arquivos |
|---|---|
| Regras | `AGENTS.md` |
| Fontes da verdade | `docs/gdd-preliminar.md`, `docs/especificacao-tecnica.md` |
| Handoff atual | `docs/handoff v0.3.md` |
| Plano/relatório v0.3 | `docs/plano-implementação-v0.3.md`, `docs/relatorio-v0.3.md` |
| Contratos | `src/shared/{state,events,gameBus,ports,items,persistence,routes,loot}.ts` |
| Setor/raid (contratos) | `src/shared/{sector,raid}.ts` |
| Procgen | `src/shared/procgen/{roomTemplates,graphBuilder,sectorBuilder,validation,seedMath}.ts` |
| Raid (núcleos puros) | `src/shared/raid.ts` (clock/canal/stats/kit/abandono), `inventoryMath.ts` |
| Cena de raid | `src/game/scenes/{RaidScene,raidLevelAssembly}.ts` |
| Extração/relógio | `src/game/{systems/ExtractionSystem,systems/RaidClockSystem,systems/extractionMath,entities/ExtractionPoint}.ts` |
| População | `src/game/systems/raidPopulation.ts` |
| Inventário/save | `src/game/systems/{InventorySystem,SaveSystem}.ts` (save v3, descarte, kit, raidWasActive, stashAvailable) |
| Física do player | `src/game/entities/playerPhysics.ts`, `src/game/systems/{LocomotionSystem,locomotionMath}.ts` (crouch 44, pulo agachado) |
| Containers | `src/game/entities/Container.ts` (opção `passable`, default true) |
| Boot/rotas | `src/game/{scenes/BootScene,config,main}.ts`, `src/shared/routes.ts` |
| UI raid/base | `src/ui/raid/ResultOverlay.tsx`, `src/ui/base/BaseOverlay.tsx`, `src/ui/hud/RaidStatus.tsx`, `src/ui/components/DiscardAction.tsx` |
| HUD | `src/ui/hud/DebugHud.tsx` (labels por modo, RaidStatus integrado) |
| Sala/lab (intocados) | `src/game/scenes/{TestRoomScene,LabScene}.ts` |
| Testes | `tests/*.test.ts` (41 arquivos, 808 testes; fixtures `tests/fixtures/etapa{2,3}.ts`) |

---

## 11. Resumo em uma frase

A v0.3 fecha o core loop: `/` abre um setor procedural determinístico por seed com cofre protegido, 2 extrações e relógio de 15:00; extrair preserva a mochila (Tarkov-style), morrer/expirar/abandonar restaura o kit; o abrigo rearma (stash/descarte/kit básico) e relança raids sem reload; save v3 persiste mochila + flag de run com migrações; as correções v0.3.1 travam a stash durante a raid, tornam caixas atravessáveis e liberam o pulo agachado com collider de 1 bloco; 839 testes verdes — as próximas frentes são playtest de balanceamento e iluminação/FoW.
