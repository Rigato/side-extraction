# Plano de Implementação — v0.3

> **Projeto:** Side Extraction
> **Etapa:** v0.3 — Setor procedural + extração + abrigo mínimo (Bloco 6 do handoff + hub de base)
> **Versão do plano:** 1.0 (rev. A pós-decisões do usuário)
> **Data:** 2026-12-09
> **Status:** aprovado pelo usuário em 2026-12-09 (seção 16) — execução autorizada sem nova rodada de aprovação
> **Fontes:** `./agents.md`, `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md`, `./docs/handoff v0.2.md`, `./docs/plano_implementacao_etapa_2.md`, `./docs/relatorio_etapa_2.md`.
> **Documentos protegidos:** `./docs/gdd-preliminar.md` e `./docs/especificacao-tecnica.md`. **Não editar** sem autorização explícita.

Este plano cobre o **Bloco 6** do handoff (geração procedural de 1 setor subterrâneo + extração + relógio de raid + condições de fim de run) **mais um abrigo mínimo** trazido da visão do Bloco 7 a pedido do usuário (hub de base com stash/mochila/loadout, kit básico e entrada na próxima raid). É o fechamento do core loop do GDD §3.

---

## 0. Decisões executivas

| ID | Decisão | Resolução (pós-aprovação do usuário em 2026-12-09) |
|---|---|---|
| D1 | Escopo | Bloco 6 completo (setor procedural por seed, extração, relógio, fim de run, resultado) + abrigo mínimo (modo `base` com stash/mochila/loadout, kit básico e `cmd:startRun`). Fora: FoW/luz, base construível, granada, áudio, arte PNG, code splitting. |
| D2 | Organização | Ondas por camada (contratos → núcleos puros → sistemas/Phaser → integração → QA) com gate obrigatório entre ondas, como na Etapa 2. |
| D3 | Arte | Nenhum PNG, nenhum script de imagem, nada em `art-raw/`/`scripts/assets/`. Beacon de extração e indicadores são placeholders procedurais (`Graphics`/SVG) na paleta do GDD §5 (ciano = extração). |
| D4 | Catálogo | `public/assets/asset_catalog.json` intocado. Nenhuma chave nova. |
| D5 | Subagentes | Modelo `opencode-go/deepseek-v4.1-flash#max` (reasoning `max`); fallback `#high`; se não existir, parar e reportar. Nunca trocar silenciosamente. |
| D6 | Paralelismo | Máx. 3 subagentes concorrentes por onda. Integração e validação oficial sempre seriais. |
| D7 | Contratos | `src/shared/**` congelado no WP0. Mudança posterior só pelo orquestrador, fora de onda paralela. |
| D8 | Rota | **`/` vira a raid** (decisão do usuário). Sala de teste → `/?test=1`; Asset Lab continua `/?lab=1`; `?raid=1` é aceito como alias do default. Sem router: só estender `resolveMode`. |
| D9 | Morte em raid | **Fim de run, sem respawn** (decisão do usuário): tela de resultado (causa `killed`, baixas, tempo, seed) → **abrigo** para rearmar. Respawn na mesma sala permanece só na sala de teste. |
| D10 | Relógio | **15:00** para começar (decisão do usuário; ajustar em playtest), contado por acumulação de `delta` no `update` (imune ao bug do Clock do Phaser 3.90). Avisos em 3:00 e 0:30. **Expiração = run encerrada como morte** (perde a mochila). |
| D11 | Sala trancada | **Protegida por elite** (decisão do usuário): cofre guardado por 2 corporativos + 1 sucateiro, acesso vertical difícil (grapple), 1 container `vault_crate` com loot superior. Zero mecânica nova. Keycard/parede frágil ficam para versões futuras. |
| D12 | Extração e depósito | **Estilo Tarkov** (decisão do usuário): nada vai automático para o stash. A extração encerra a run e o jogador **mantém a mochila no personagem**; no abrigo ele decide, item a item, o que guarda no stash, o que descarta e o que leva na próxima raid. Requer: mochila persistente, comando de descarte. **Divergência do GDD §3 ("Extração: todo o loot da mochila vai para o Stash") registrada; o GDD será atualizado no fechamento da v0.3 com esta autorização explícita.** |
| D13 | Seed | `/?seed=42` reproduz o setor; sem seed, aleatória por run. Seed exibida no HUD e no resultado. Seeds derivadas (containers, `deathSeed`) saem da seed da run via FNV-1a + `mulberry32` (padrão `seedFromId`). |
| D14 | Persistência | **Save v3** (nova): stash + loadout + **backpack** + flag `raidWasActive`. Migração automática v1→v2→v3 (backpack = kit inicial). Boot com `raidWasActive=true` = run abandonada (reload no meio da raid): mochila reseta para o kit inicial + toast — coerente com a regra de morte, sem estado de run persistido. Test room mantém o comportamento atual de morte/respawn. |
| D15 | Documentos | Este plano (`./docs/plano-implementação-v0.3.md`, nome dado pelo usuário); ao concluir: `./docs/relatorio-v0.3.md`, handoff versionado para `./docs/handoff v0.3.md` (v0.2 → `docs/old/`), e edição pontual do GDD §3 (D12, autorizada). |
| D16 | Abrigo mínimo | Hub em React (modo `base`): grades stash/mochila (componentes existentes), loadout, barra de peso, **ENTRAR NA INCURSÃO** (`cmd:startRun`, seed nova), **EQUIPAMENTO BÁSICO** (`cmd:requestBasicKit`) e descarte de itens. Primeira abertura do jogo entra **direto numa raid** com o loadout salvo (decisão do usuário). Base construível/NPCs continuam fora (Bloco 7). |
| D17 | Kit básico | `buildBasicKitGrant(loadout, ammo)` puro: sem arma nos 2 slots ⇒ pistola equipada no primeiro slot vazio + 45× `ammo_9mm` + 1 medkit; com arma mas sem munição do tipo ⇒ 45× 9mm ou 16× 12g. Botão habilitado só quando o grant é não-vazio. Constantes em `BASIC_KIT` (`src/shared/raid.ts`). |
| D18 | Descarte | `cmd:discardItem {from, instanceId}` remove a instância inteira (pilha completa) da mochila ou stash, com confirmação armada de 2 cliques na UI. Disponível no abrigo e no overlay de inventário (TAB) — descartar peso no meio da raid é permitido. |

### 0.1 Caminhos canônicos (não renomear)

| Uso | Caminho real |
|---|---|
| Regras dos agentes | `./AGENTS.md` (renomeado de `agents.md` pelo usuário em 2026-12-09; conteúdo idêntico) |
| GDD protegido | `./docs/gdd-preliminar.md` |
| Especificação protegida | `./docs/especificacao-tecnica.md` |
| Handoff atual | `./docs/handoff v0.2.md` (vira `docs/old/` no fechamento) |
| Planos/relatórios anteriores | `./docs/plano_implementacao_etapa_{1,2}.md`, `./docs/relatorio_etapa_{1,2}.md` |
| **Este plano** | `./docs/plano-implementação-v0.3.md` |
| Catálogo | `./public/assets/asset_catalog.json` |

---

## 1. Objetivo da v0.3

Fechar o core loop com o fluxo Tarkov-like definido pelo usuário:

1. Abrir o jogo (`/`) cai **direto numa raid** com o loadout salvo (primeira vez: kit default já existente).
2. A raid é um **setor procedural por seed**: salas irregulares, corredores, poços, passarelas, cofre protegido, 2 extrações em ramos distantes.
3. Explorar, combater as 2 facções, saquear — tudo já existente, agora distribuído proceduralmente. **Relógio de raid de 15:00** contando.
4. **Extrair** (beacon ciano, segurar `E` por 3 s): run encerrada, mochila **fica no personagem** → tela de resultado → **abrigo**.
5. **Morrer** (ou expirar o relógio): mochila perdida → resultado → **abrigo**.
6. No **abrigo**: mover itens mochila↔stash (UI existente), descartar, equipar 2 armas + mods, **EQUIPAMENTO BÁSICO** se estiver desarmado, **ENTRAR NA INCURSÃO** (novo setor, nova seed) — podendo levar a mochila cheia para a próxima raid se o jogador quiser.
7. Sala de teste em `/?test=1` e `/?lab=1` continuam funcionando como hoje (com respawn/respawn-in-place e DeathOverlay próprios).

**Definição de sucesso:** `npm run typecheck`, `npm run test:run` e `npm run build` verdes; `/?seed=42` ×2 produz o **mesmo setor**; extração preserva a mochila (reload confirma stash/backpack via save v3); morte/expiração/abandono resetam a mochila para o kit inicial; abrigo move/descarta/equipa/entra na raid; `/` e `/?lab=1` (agora `/?test=1`) sem regressão.

---

## 2. Escopo

### 2.1 Dentro da v0.3

#### Geração procedural (GDD §4.4, especificação §5)

- Grafo de salas com templates: spawn segura, corredores, salões multi-nível, poços verticais, passarelas, câmara de extração (folha distante), cofre protegido.
- Setor por seed: 8–12 salas, múltiplos do tile 48, calibrado para grapple (poços ≥ 288 px).
- Restrições: 1 spawn segura, ≥ 2 extrações em ramos distintos, ≥ 1 cofre protegido com loot superior (`vault_crate`), caminho sempre navegável sem grapple obrigatório.
- Validação determinística (alcançabilidade, sobreposição, patrulhas contidas no sólido, spawn seguro).
- População procedural: inimigos/containers derivados do layout com seeds derivadas.

#### Extração, relógio e ciclo de run

- `ExtractionPoint` (Interactable) com beacon ciano; canal de 3 s segurando `E`, cancelável ao sair do raio (64 px) ou levar dano.
- Relógio de raid 15:00 (avisos 3:00/0:30; expiração = morte).
- FSM de run: `active → extracted | dead`, causa `killed | timeout | extraction`; stats (baixas, tempo, seed, itens carregados/perdidos).
- Tela de resultado (`UiMode 'result'`) → **abrigo** (`UiMode 'base'`).
- `cmd:startRun {seed?}` regenera o setor sem reload (nova seed ou a mesma).

#### Abrigo mínimo (D16, subset do Bloco 7)

- `BaseOverlay` React reutilizando `InventoryGrid`/`ItemCard`/`ItemDetails`/`LoadoutPanel`/`WeightBar` e os comandos existentes de inventário.
- `cmd:discardItem` (D18) e `cmd:requestBasicKit` (D17).
- Primeira abertura → raid direto (sem base); base alcançada por resultado de run.

#### Rotas e HUD

- `/` = raid; `/?test=1` = sala de teste; `/?lab=1` = Asset Lab; `?seed=N` opcional.
- HUD: relógio, proximidade de extração (`extractionProximity` deixa de ser `null`), canal de extração, seed.

### 2.2 Fora da v0.3

- Iluminação, FoW, lanterna, emissivos reais, fogo/óleo/fumaça (Bloco 2).
- Base construível 2D, NPCs, containers específicos de base, economia, pet, talentos (resto do Bloco 7).
- Granada (lançamento/explosão), paredes frágeis, keycard/porta trancada.
- Áudio, mobile/gamepad, PNGs/atlas/WebP, mudanças no catálogo, code splitting.
- Refatoração da `TestRoomScene` ou extração de base comum de cena (dívida registrada).
- Multi-setor/biomas; persistência de run (run não sobrevive a reload).

### 2.3 Regra de arte e catálogo

- Idêntica à Etapa 2: catálogo intocado; visuais novos (beacon, barra de canal, header do abrigo, chips de resultado) são placeholders procedurais com dimensões em TypeScript de gameplay; ciano para extração (GDD §5).

---

## 3. Linha de base (estado de partida)

| Item | Estado |
|---|---|
| Testes | 474 testes / 24 arquivos passando |
| Typecheck/build | Verdes; bundle ~1,62 MB bruto / ~456 kB gzip (aviso conhecido) |
| Rotas | `/` (TestRoomScene), `/?lab=1` (LabScene) |
| Hooks reservados | `RunStatus 'extracted'` nunca emitido; `extractionProximity: null` hardcoded; `'cmd:startRun': undefined` reservado |
| RNG/loot/save | `mulberry32` + `seedFromId` + `rollLootTable` puros; save v2 (stash + loadout); mochila de sessão, morte limpa mochila |
| `TestRoomScene` | 828 linhas, layout hardcoded, composição/pausa/morte/reset centralizados |

Invariantes herdados que a v0.3 **não** pode quebrar:

- Humanoides 80 px / collider 20×78; tile 48; sem hardcode de pivot/sockets do rig.
- `src/shared/**` sem Phaser/React; `src/ui/**` sem `src/game/**` (exceto `main.ts`); sem `any` público.
- Grapple: RMB/E ancora (nunca desancora), Espaço desancora, 768 px, bloqueio > ratio 1,0.
- Morte nunca apaga stash/armas/mods; mods só encaixam no slot declarado.
- `/?lab=1` funcional; `public/assets/` só com catálogo e PNGs aprovados.

**Divergências deliberadas sobre o handoff v0.2** (a registrar no handoff v0.3): mochila passa a persistir no save v3 (§4.5 do handoff dizia "mochila de sessão"); `/` muda de sala de teste para raid.

---

## 4. Arquitetura alvo

### 4.1 Princípios (e a decisão sobre a TestRoomScene)

1. **A `TestRoomScene` não é refatorada.** É o god-object validado e a fixture visual dos testes manuais; a `RaidScene` nova segue o **padrão** dela (mesma ordem de sistemas), mas orientada a dados (`SectorLayout`). Duplicação controlada assumida e documentada; extração de base comum é refatoração futura.
2. **Gerador 100% puro em `src/shared/procgen/**`** (Vitest roda em node, sem Phaser). A cena só **monta** o layout com TileSprites + colliders.
3. **Regras de run puras em `src/shared/raid.ts`**: clock, canal, stats, kit básico, política de abandono. Sistemas Phaser integram input e publicam estado.
4. **Reuso máximo:** `EnemyAiSystem` já aceita `options.spawns`; `Container` já é definido por `ContainerDefinition`; o abrigo reusa os componentes/gradas e comandos de inventário existentes. O gerador e a base são **produtores de dados** para esses formatos.
5. **Relógio por acumulação de `delta`**, não `scene.time` (bug do Clock 3.90); modos ≠ `game` não acumulam.
6. **Um dono por arquivo**; integração serial no WP7.

### 4.2 Camadas

```text
src/shared/                       contratos e matemática pura (sem Phaser/React)
  sector.ts                       contrato do layout (novo)
  raid.ts                         clock, canal, stats, kit básico, política de abandono (novo)
  persistence.ts                  SaveV3 + migrações (editado WP0)
  procgen/
    roomTemplates.ts              stamps de sala em tiles
    graphBuilder.ts               grafo de salas a partir da seed
    sectorBuilder.ts              posição/empacotamento/sólidos
    validation.ts                 validações e invariantes
    seedMath.ts                   derivação de seeds
  state.ts                        (editado WP0) UiMode 'result'|'base', RunState raid fields
  events.ts                       (editado WP0) startRun/discardItem/requestBasicKit/run:*
  routes.ts                       (editado WP0) GameMode 'raid' default, '?test=1'
  loot.ts                         (editado WP0) tabela vault_crate

src/game/
  scenes/
    RaidScene.ts                  (novo, WP4) composição orientada a dados
    raidLevelAssembly.ts          (novo, WP4) SectorLayout → TileSprites/sólidos/câmera
  systems/
    ExtractionSystem.ts           (novo, WP5)
    RaidClockSystem.ts            (novo, WP5)
    raidPopulation.ts             (novo, WP6) layout → spawns/containers
  entities/
    ExtractionPoint.ts            (novo, WP5) Interactable + beacon ciano

src/ui/
  base/BaseOverlay.tsx            (novo, WP3) abrigo
  base/baseViewMath.ts            (novo, WP3)
  raid/ResultOverlay.tsx          (novo, WP3)
  raid/resultViewMath.ts          (novo, WP3)
  hud/RaidStatus.tsx              (novo, WP3) clock + proximidade + seed
  components/DiscardAction.tsx    (novo, WP3) confirm armado de 2 cliques
  inventory/ItemDetails.tsx       (editado WP3) inclui o DiscardAction
```

### 4.3 Fluxo de jogo (modos e ciclo)

```text
boot (/  [?seed=N]) ── resolveMode='raid' → BootScene → RaidScene
RaidScene.create():  SectorLayout=buildSector(seed); assembleLevel; population;
                     sistemas atuais + ExtractionSystem + RaidClockSystem;
                     run inicia ativa (save.raidWasActive=true), UiMode 'game'.

run:ended(outcome, cause)
  ├─ extracted: mochila intacta; UiMode 'result'
  └─ dead (killed|timeout): mochila → kit inicial (handleDeath); UiMode 'result'
ResultOverlay → [IR PARA A BASE] → UiMode 'base' (física/relógio pausados)
BaseOverlay → [ENTRAR NA INCURSÃO] cmd:startRun → novo setor/seed, UiMode 'game'
             → [EQUIPAMENTO BÁSICO] cmd:requestBasicKit (se aplicável)
             → grades stash/mochila + descarte (cmd:moveItem/cmd:discardItem existentes+novos)

boot com save.raidWasActive=true (run abandonada por reload):
  mochila → kit inicial + toast "INCURSÃO INTERROMPIDA"; nova raid.
```

### 4.4 Ordem de update da RaidScene (baseada na TestRoomScene)

- `handleUiInput()` sempre; `uiMode 'game'`: locomoção → rig pos → aim → weapon → interaction → grapple → enemyAi → projectiles → interação (E) → **extraction.update()** → **clock.update(delta)**; `uiMode 'base'|'result'|'container'|'inventory'`: ramos de fechamento/entrada análogos ao modo `dead` atual (nada de gameplay acumula).
- Sempre: retícula, loot, `player.syncRig`, `grapple.render`, `handleRunEnd()` (once), `statePublisher.update(delta)`.
- `Backspace` desabilitado em raid; `debug:resetRoom` em raid regenera a **mesma seed** (debug); `RESET GERAL` reseta save + nova raid; `SIMULAR MORTE` em raid encerra a run como `killed` (ferramenta de teste do ciclo).

---

## 5. Modelo de domínio

### 5.1 Setor (`src/shared/sector.ts` — contrato, WP0 cria)

```ts
export type SectorTile = 'floor' | 'wall' | 'metal';
export interface SectorSolid { x: number; y: number; width: number; height: number; tile: SectorTile; }
export type RoomKind = 'spawn' | 'corridor' | 'hall' | 'shaft' | 'walkway' | 'extraction' | 'vault';

export interface SectorRoom {
  id: string; kind: RoomKind;
  bounds: { x: number; y: number; width: number; height: number };   // px, tile-alinhado
  solids: SectorSolid[];
  doorways: { x: number; y: number; width: number; height: number }[];
}
export interface SectorExtractionPoint { id: string; roomId: string; x: number; y: number; }
export interface SectorEnemySpawn { roomId: string; archetypeId: 'scavenger' | 'corporate'; x: number; y: number; facing: 1 | -1; patrolMinX: number; patrolMaxX: number; deathSeed: number; }
export interface SectorContainer { id: string; roomId: string; title: string; x: number; y: number; seed: number; tableId: LootTableId | 'vault_crate'; guaranteed?: ItemId; }

export interface SectorLayout {
  seed: number;
  world: { width: number; height: number };
  spawn: { x: number; y: number };
  rooms: SectorRoom[];
  solids: SectorSolid[];
  extractionPoints: SectorExtractionPoint[];   // ≥ 2, ramos distintos
  vaultRoomId: string;
  enemySpawns: SectorEnemySpawn[];
  containers: SectorContainer[];
}
```

Regras:

- `buildSector(seed): SectorLayout` total e determinístico (mesma seed ⇒ deep-equal, ordem estável de arrays).
- Posções em px, múltiplos de 48; sem Phaser em nenhum ponto.
- `enemySpawns` com `patrolMinX/MaxX` contidos no mesmo sólido (a sonda de borda da IA nunca derruba).
- `vault_crate` é nova `LootTable` superior adicionada a `LOOT_TABLES` no WP0.

### 5.2 Templates de sala (`procgen/roomTemplates.ts`, WP1)

| Template | Tamanho (tiles) | Conteúdo | Portas |
|---|---|---|---|
| `spawn_room` | 12×8 | piso fechado, sem inimigos/containers | 1–2 laterais |
| `corridor_h` | 10–16 × 4 | piso + teto | 2 laterais alinhadas |
| `corridor_v` | 4 × 8–12 | poço com plataformas `metal` | topo + base |
| `hall_tall` | 16–26 × 12–16 | 2–3 níveis com plataformas/passarelas | laterais em 2 alturas |
| `shaft_deep` | 6 × 14–18 | poço p/ grapple (≥ 288 px) | topo + base |
| `walkway_split` | 14–20 × 10 | passarelas irregulares sobre vão | 2 laterais |
| `extraction_chamber` | 10×6 | fechada + ponto de extração | 1 lateral |
| `vault_room` | 12×10 | cofre `vault_crate` + guardas | 1 lateral, acesso vertical |

Nenhuma abertura < 96 px; plataformas `metal` com vão ≤ pulo; poços ≥ 6 tiles. Templates são dados; `graphBuilder` escolhe e `sectorBuilder` empacota sem sobreposição (grade coarse + jitter determinístico + corredores de costura curtos).

### 5.3 Grafo e validação (WP1)

- Raiz = spawn; caminhada com ramificação controlada; **8–12 salas**; 2 folhas **distantes** (distância de grafo ≥ 3 do spawn e entre si) viram extrações; 1 sala de **ramo opcional** vira o cofre (nunca no caminho obrigatório).
- Validação (erro claro em dev, nunca gera setor inválido): alcançabilidade (BFS + geometria de portas), sem sobreposição (folga 1 tile), spawn segura (sem inimigo a < 480 px), patrulhas válidas, navegabilidade sem grapple obrigatório, ≥ 2 extrações distintas, 1 cofre.
- Retentativa determinística: setor rejeitado ⇒ nova seed derivada (`seed' = fnv(seed, attempt)`), sem `Math.random`.

### 5.4 Regras de run (`src/shared/raid.ts`, WP0 stubs → WP2 implementa)

```ts
export type RunOutcome = 'extracted' | 'dead';
export type RunEndCause = 'killed' | 'timeout' | 'extraction';

export interface RaidConfig {
  clockDefaultMs: number;         // 900_000 (15:00)
  clockWarnMs: [number, number];  // [180_000, 30_000] (3:00 e 0:30)
  extractionRadiusPx: number;     // 64
  extractionChannelMs: number;    // 3_000
  minRooms: number; maxRooms: number; // 8, 12
}

export interface BasicKitConfig { pistolDefId: 'weapon_pistol'; ammo9mm: 45; ammo12g: 16; medkits: 1; }

export interface RunStats {
  outcome: RunOutcome; cause: RunEndCause; seed: number;
  elapsedMs: number; kills: number;
  /** Extração: o que está indo no personagem. */
  carried: { itemCount: number; weightKg: number; value: number } | null;
  /** Morte: o que foi perdido (capturado antes de limpar a mochila). */
  lost: { defId: string; name: string; quantity: number }[] | null;
}

// Puras (WP2):
tickClock(state, deltaMs): RaidClockState
shouldWarn(remaining, warned): number | null
tickChannel(state, deltaMs, inRange, damaged): ExtractionChannelState
buildBasicKitGrant(loadout, ammoByType): BasicKitGrant   // D17
applyAbandonedRun(backpack): SerializedGrid              // política D14 (boot)
computeCarried(grid): { itemCount; weightKg; value }
computeLost(grid): { defId; name; quantity }[]
```

- `tickChannel` zera ao sair do raio/levar dano/soltar `E`; completa em 3 s.
- `buildBasicKitGrant` retorna grant vazio quando o jogador está armado e com munição.

### 5.5 Mochila persistente, descarte e kit básico

- **Sem `moveAllItems`/auto-depósito** (decisão D12). O abrigo usa os comandos de inventário existentes (`cmd:moveItem` mochila↔stash) + novo `cmd:discardItem {from, instanceId}` (remove a pilha inteira; `removeItem` de `inventoryMath` já suporta; UI com confirmação armada).
- **Kit básico (D17):** `InventorySystem.applyBasicKit(grant)` (WP7) — equipa pistola no primeiro slot vazio, `autoPlace` de munição/medkit na mochila (fallback: stash), publica `inventory:state` + save + toast.
- **Save v3 (D14):**

```ts
export interface SaveV3 {
  version: 3;
  savedAt: string;
  stash: SerializedGrid;
  backpack: SerializedGrid;                 // novo: mochila persistente
  loadout: { weapons: [ItemInstance | null, ItemInstance | null]; activeIndex: 0 | 1 };
  raidWasActive: boolean;                  // novo: true durante a run
}
```

  - Migração v2→v3: `backpack = createInitialBackpack()`, `raidWasActive = false`; cadeia v1→v2→v3 preservada; chave física e backup/corrupt inalterados; `SAVE_VERSION = 3`.
  - Run start ⇒ `raidWasActive = true` + save imediato; fim de run (extração/morte) ⇒ `false` + save; boot com `true` ⇒ mochila reseta para kit inicial + toast.
  - Morte na raid limpa mochila (regra atual do `handleDeath`) e o `lost[]` do resultado captura o conteúdo **antes** da limpeza.

### 5.6 População (`src/game/systems/raidPopulation.ts`, WP6)

- `derivePopulation(layout): { enemySpawns: EnemySpawnConfig[]; containers: ContainerDefinition[] }` — traduz o setor para os formatos **existentes** (seeds derivadas por sala).
- Densidade por tipo (dados nomeados): spawn 0; corredor 0–1 sucateiro (50%); salão 2–3 mistos; poço 0–1; passarela 1–2; câmara de extração 1 guarda; cofre 2 corporativos + 1 sucateiro. Total 8–14 inimigos.
- Containers 5–9: comuns em corredor/salão; 1 raro fora do cofre; 1 `vault_crate` no cofre com `guaranteed`.

---

## 6. Contratos compartilhados (WP0 congela)

### 6.1 `state.ts`

```ts
export type UiMode = 'game' | 'inventory' | 'container' | 'dead' | 'result' | 'base';
// RunState ganha (defaults p/ compatibilidade):
//   raidSeed: number | null; raidClockMs: number | null;
//   extractionChannelMs: number | null;
// extractionProximity: number | null  // passa a ser populado por provider
```

### 6.2 `events.ts`

| Evento | Direção | Payload |
|---|---|---|
| `cmd:startRun` | React → Phaser | `{ seed?: number }` (antes `undefined` reservado) |
| `cmd:discardItem` | React → Phaser | `{ from: ContainerId; instanceId: string }` |
| `cmd:requestBasicKit` | React → Phaser | `undefined` |
| `run:started` | Phaser → React | `{ seed: number }` |
| `run:ended` | Phaser → React | `{ outcome: RunOutcome; cause: RunEndCause; stats: RunStats }` |
| `extraction:state` | Phaser interno | `{ extractionId: string; heldMs: number; totalMs: number } \| null` |

`run:started`/`run:ended` não são retidos no `GameBus` (consumo no momento + snapshot); `UiMode 'result'|'base'` usa a retenção existente.

### 6.3 `routes.ts`

```ts
export type GameMode = 'test' | 'lab' | 'raid';
// resolveMode: ?lab=1 → 'lab'; ?test=1 → 'test'; default (e ?raid=1) → 'raid'.
// seed não entra no GameMode: boot lê window.location.search uma vez (WP7).
```

### 6.4 Cenas/UI (WP7 integra)

`SceneKeys.Raid`; `createGameConfig.scene` += `RaidScene`; `BootScene` ramifica por modo; `App.tsx`: mode `test` como hoje; `raid` → DebugHud (com RaidStatus) + `{uiMode === 'base' && <BaseOverlay/>}` + `{uiMode === 'result' && <ResultOverlay/>}` (+ TAB/containers como hoje); `lab` como hoje.

### 6.5 Invariantes de contrato

- Sem `any`; `unknown` + guards em payloads novos; sem Phaser/React em `src/shared/**` (inclui `procgen/`).
- Testes existentes atualizados **somente no WP0** (fixtures de `RunState`, `resolveMode`, save v3); listagem explícita no relatório do WP0.

---

## 7. Conteúdo (data-driven)

- **`vault_crate`** (nova `LootTable`, WP0): `loot_electronics` 35%, `weapon_shotgun` 15%, `mod_optic` 15%, `ammo_12g` 15%, `item_medkit` 10%, `mod_extended_mag` 10% + garantido `loot_electronics` ×2.
- **`RAID_CONFIG`** (§5.4): clock 15:00, avisos 3:00/0:30, canal 3 s, raio 64 px, 8–12 salas.
- **`BASIC_KIT`** (§5.4): pistola, 45× 9mm, 16× 12g, 1 medkit.
- Densidades de população e templates como §5.2/§5.6; tudo em constantes nomeadas citáveis em playtest.

---

## 8. Estrutura de pastas alvo (novos arquivos)

```text
src/shared/sector.ts, raid.ts                        (WP0 cria; WP2 implementa raid.ts)
src/shared/persistence.ts                            (WP0 edita: SaveV3)
src/shared/{state,events,routes,loot}.ts             (WP0 edita)
src/shared/procgen/{roomTemplates,graphBuilder,sectorBuilder,validation,seedMath}.ts  (WP1)
src/ui/base/{BaseOverlay.tsx,baseViewMath.ts}        (WP3)
src/ui/raid/{ResultOverlay.tsx,resultViewMath.ts}    (WP3)
src/ui/hud/RaidStatus.tsx                            (WP3)
src/ui/components/DiscardAction.tsx                  (WP3; edita ItemDetails.tsx p/ incluir)
src/game/scenes/{RaidScene.ts,raidLevelAssembly.ts}  (WP4)
src/game/systems/{ExtractionSystem.ts,RaidClockSystem.ts}  (WP5)
src/game/entities/ExtractionPoint.ts                 (WP5)
src/game/systems/raidPopulation.ts                   (WP6)

tests/fixtures/etapa3.ts                             (WP0)
tests/{sector,persistenceV3}.test.ts                 (WP0)
tests/{procgenGraph,procgenSector,procgenValidation,procgenDeterminism}.test.ts  (WP1)
tests/{raidClock,raidChannel,raidStats,basicKit,abandonedRun}.test.ts            (WP2)
tests/{resultViewMath,baseViewMath}.test.ts          (WP3)
tests/raidPopulation.test.ts                         (WP6)
```

Nenhum arquivo novo em `public/assets/`, `art-raw/` ou `scripts/assets/`.

---

## 9. Testes e validação

### 9.1 Unitários (Vitest, node)

- **WP0:** contrato do setor via fixture; save v3 (round-trip, migração v1→v2→v3, defaults, backup/corrupt preservados); fixtures de `RunState`/`resolveMode` atualizadas.
- **WP1:** determinismo (deep-equal, ≥ 20 seeds); grafo (8–12 salas, 2 extrações distintas, cofre opcional); validação (rejeita inalcançável/sobreposto/patrulha inválida); seeds derivadas estáveis.
- **WP2:** clock (tick/clamp/avisos/pausa); canal (progride/cancela/completa); stats (`carried`/`lost`); kit básico (desarmado ⇒ grant; armado ⇒ vazio; munição por tipo); política de abandono (reset + preservação de stash/loadout).
- **WP3:** view math do resultado e do abrigo; render com fixtures; discard armado.
- **WP6:** derivação de população com seeds determinísticas; densidades dentro dos limites; patrulhas contidas.

### 9.2 QA de navegador (WP8)

`npm run preview` + roteiro §15 em `/`, `/?seed=42` ×2, `/?test=1`, `/?lab=1`; console 0 erros; 0 requisições PNG; `public/assets/` só catálogo.

### 9.3 Metas

| Métrica | Meta |
|---|---|
| Testes | mínimo +100 (≥574 total); alvo 620+ |
| Typecheck/build | 0 erros / passa (aviso de chunk conhecido) |
| Rotas | `/` (raid) jogável; `/?test=1` e `/?lab=1` sem regressão |
| Determinismo | mesma seed ⇒ mesmo setor, em QA |

### 9.4 Comandos

Oficiais (só o orquestrador, entre ondas): `npm run typecheck`, `npm run test:run`, `npm run build`, `npm run preview`.
Em subagente (read-only): `npx tsc -p tsconfig.app.json --noEmit --pretty false`, `npx vitest run tests/<testes-do-WP>.test.ts`, `git status --short`, `git diff --stat`. Proibido em subagente: `npm install/ci`, `npm run build`, `test:run` completo, `git add/commit/push`, escrita em `dist/`/lockfile/`node_modules/`.

---

## 10. Fatiamento para subagentes

### 10.1 Ondas

```text
Onda 0 (serial)   WP0  Contratos: routes/state/events/persistence v3/sector/raid(stubs)/loot
Onda 1 (3 paralelos, puros)
  WP1 Procgen (templates, grafo, layout, validação)   ─┐
  WP2 Regras de raid (clock/canal/stats/kit/abandono)   ├─ arquivos disjuntos
  WP3 UI React (Result/Base/RaidStatus/discard)        ─┘
Onda 2 (3 paralelos, Phaser)
  WP4 RaidScene + level assembly                       ─┐
  WP5 ExtractionSystem + RaidClockSystem + ExtractionPoint ├─ disjuntos, contratos WP0
  WP6 raidPopulation (layout → spawns/containers)     ─┘
Onda 3 (serial)   WP7 Integração: BootScene/config/App/DebugHud/StatePublisher/
                    InventorySystem(discard/kit/save v3)/SaveSystem/gameBus/RaidScene wiring
Onda 4 (2 paralelos, read-only)   WP8 QA navegador   WP9 Revisão adversarial
Onda 5 (contingência)            WP10a..n correções por dono de arquivo
Onda 6 (serial)                  Orquestrador: validação final, relatório-v0.3, handoff v0.3,
                                  GDD §3 (D12 autorizado), commit, push
```

**Caminho crítico:** WP0 → Onda 1 → Onda 2 → WP7 → QA.

### 10.2 Modelo e configuração dos subagentes

- `opencode-go/deepseek-v4.1-flash#max` (reasoning `max`); fallback `#high`; modelo inexistente = parar e reportar (D5).
- Agente `general` para implementação/QA; `explore` para revisão adversarial (read-only).
- Prompt autocontido por WP (§10.7).

### 10.3 Regras de paralelismo seguro

1. Contratos congelados após o WP0; mudança = pare e reporte ao orquestrador.
2. Propriedade exclusiva por WP (matriz §10.4); arquivo fora da lista = pare e reporte.
3. Sem comandos mutantes em paralelo (§9.4).
4. Cada WP cria testes novos; só o WP0 (serial) pode atualizar testes existentes afetados pelos contratos, listando cada edição no relatório.
5. Sem arte/catálogo (D3/D4).
6. WP4/WP5/WP6 não importam uns aos outros; plugs documentados; WP7 conecta.
7. Só o WP7 toca `BootScene`, `config.ts`, `App.tsx`, `DebugHud.tsx`, `StatePublisher.ts`, `InventorySystem.ts`, `SaveSystem.ts`, `gameBus.ts` e `RaidScene.ts` (wiring). `TestRoomScene.ts`: idealmente zero mudanças; qualquer ajuste só com autorização explícita do orquestrador.
8. Gate entre ondas: orquestrador roda `typecheck`/`test:run`/`build` + revisão de `git status`/diff.
9. Checkpoint local por onda aprovada; push só no final.
10. Conflito: orquestrador interrompe, identifica, reatribui ao dono.
11. Falha repetida (2 gates): reduzir escopo/dividir o WP.
12. Worktree por subagente só se uma onda exigir comandos pesados (não é o default).

### 10.4 Matriz de propriedade de arquivos

| Arquivo/área | WP0 | WP1 | WP2 | WP3 | WP4 | WP5 | WP6 | WP7 |
|---|---|---|---|---|---|---|---|---|
| Docs protegidos, `agents.md`, este plano | lê | lê | lê | lê | lê | lê | lê | lê |
| `src/shared/{state,events,routes,loot}.ts` | **edita** | lê | lê | lê | lê | lê | lê | lê |
| `src/shared/persistence.ts` | **edita** | lê | lê | lê | — | — | — | lê |
| `src/shared/sector.ts` | **cria** | implementa | lê | lê | lê | lê | lê | lê |
| `src/shared/raid.ts` | **tipos/stubs** | — | **implementa** | lê | lê | lê | lê | usa |
| `src/shared/procgen/**` | — | **cria** | — | — | lê | — | lê | lê |
| `src/ui/base/**`, `src/ui/raid/**`, `src/ui/hud/RaidStatus.tsx`, `src/ui/components/DiscardAction.tsx` | — | — | — | **cria** | — | — | — | integra |
| `src/ui/inventory/ItemDetails.tsx` | — | — | — | **edita** | — | — | — | lê |
| `src/game/scenes/RaidScene.ts`, `raidLevelAssembly.ts` | — | — | — | — | **cria** | lê | lê | **edita** |
| `src/game/systems/{Extraction,RaidClock}System.ts` | — | — | — | — | — | **cria** | — | usa |
| `src/game/entities/ExtractionPoint.ts` | — | — | — | — | — | **cria** | — | usa |
| `src/game/systems/raidPopulation.ts` | — | — | — | — | — | — | **cria** | usa |
| `BootScene.ts`, `config.ts`, `App.tsx`, `DebugHud.tsx`, `StatePublisher.ts`, `InventorySystem.ts`, `SaveSystem.ts`, `gameBus.ts` | — | — | — | — | — | — | — | **edita** |
| `TestRoomScene.ts` | — | — | — | — | — | — | — | só c/ autorização |
| `tests/fixtures/etapa3.ts`, `tests/{sector,persistenceV3}.test.ts` | **cria** | — | — | — | — | — | — | — |
| `tests/procgen*.test.ts` | — | **cria** | — | — | — | — | — | — |
| `tests/{raidClock,raidChannel,raidStats,basicKit,abandonedRun}.test.ts` | — | — | **cria** | — | — | — | — | — |
| `tests/{resultViewMath,baseViewMath}.test.ts` | — | — | — | **cria** | — | — | — | — |
| `tests/raidPopulation.test.ts` | — | — | — | — | — | — | **cria** | — |
| Testes existentes afetados pelos contratos (`routes`, `eventBus`, `gameBusRetention`, `saveSystem`, `inventorySystem`…) | **atualiza (serial)** | — | — | — | — | — | — | — |

### 10.5 WP0 — Contratos (serial)

**Entregas:** §6 completa + `persistence.ts` v3 + stubs de `raid.ts` + `sector.ts` + fixtures `etapa3.ts` (com um `SectorLayout` mínimo válido) + `tests/sector.test.ts` + `tests/persistenceV3.test.ts` + atualização das fixtures/testes existentes afetados (listar cada edição).

**Aceite:**
- [ ] `npx tsc -p tsconfig.app.json --noEmit` verde; todos os testes existentes passam (fixtures atualizadas).
- [ ] Nenhum arquivo de `src/game/**`/`src/ui/**` alterado.
- [ ] Migração v1→v2→v3 testada; `raidWasActive` e `backpack` presentes; chave física/backup/corrupt inalterados.
- [ ] Contratos revisados pelo orquestrador e declarados congelados.

### 10.6 Onda 1 — WPs puros

**WP1 — Procgen:** §5.1–5.3; `buildSector` total, determinístico, validado; 4 arquivos de teste.
- [ ] Mesma seed ⇒ deep-equal (≥ 20 seeds); ordem estável de arrays.
- [ ] 8–12 salas; 2 extrações a distância de grafo ≥ 3; cofre em ramo opcional; spawn segura.
- [ ] Sem sobreposição; portas alinhadas; patrulhas contidas; setor inválido lança erro claro; retentativa por seed derivada.

**WP2 — Regras de raid:** §5.4–5.5 (parte pura); `raid.ts` completo.
- [ ] Clock/canal/stats/kit/abandono puros e testados (§9.1).
- [ ] `buildBasicKitGrant`: desarmado ⇒ grant completo; armado com munição ⇒ vazio; armado sem munição ⇒ só munição do tipo certo.
- [ ] `applyAbandonedRun` preserva stash/loadout e reseta a mochila para o kit inicial.

**WP3 — UI React:** `ResultOverlay`, `BaseOverlay`, `RaidStatus`, `DiscardAction` (+ `ItemDetails`).
- [ ] `ResultOverlay`: extracted/dead com `RunStats` de fixture (carregado/lost, baixas, tempo, seed) + [IR PARA A BASE] (`cmd:closeUi`-like via novo fluxo: publica `ui:mode 'base'`? — não: **emite `cmd:startRun` NÃO; emite apenas navegação interna** — o WP7 define o evento de navegação resultado→base; por enquanto o botão emite `cmd:goToBase` (a definir pelo WP0 se necessário) — **decisão de contrato**: usar `cmd:closeUi` semanticamente errado; o WP0 deve adicionar `cmd:goToBase` ao `GameEventMap`*).
- [ ] `BaseOverlay`: grades stash/mochila reusadas, loadout, peso, [ENTRAR NA INCURSÃO] (`cmd:startRun` sem seed), [EQUIPAMENTO BÁSICO] (`cmd:requestBasicKit`, habilitado por grant de fixture), descarte via `DiscardAction` (`cmd:discardItem`).
- [ ] `RaidStatus`: clock formatado, proximidade, canal, seed de fixture.
- [ ] Nenhum import de Phaser; `useSyncExternalStore`; view math testada.

> *Nota de contrato (integrar no WP0): `cmd:goToBase` `{}` (React → Phaser) para o botão do resultado; o WP7 o trata publicando `ui:mode 'base'`.

### 10.7 Prompt padrão dos subagentes

```text
Você é o Subagente {WP} da Onda {N} do projeto Side Extraction (v0.3).

Modelo configurado pelo orquestrador: opencode-go/deepseek-v4.1-flash#max
(não escolha modelo; se algo faltar, reporte).

Leia integralmente, nesta ordem:
1. ./AGENTS.md
2. ./docs/especificacao-tecnica.md
3. ./docs/plano-implementação-v0.3.md (seu WP e as seções 5, 6 e 10.3)
4. ./docs/handoff v0.2.md (estado atual do código)
Contexto permitido: ./docs/gdd-preliminar.md (protegido, somente leitura).

Regras invioláveis:
- Não renomeie arquivos. Use os caminhos reais do checkout.
- Não edite ./docs/gdd-preliminar.md nem ./docs/especificacao-tecnica.md.
- Não toque em ./art-raw/, ./scripts/assets/ ou ./public/assets/; não crie PNGs.
- Não edite src/game/scenes/TestRoomScene.ts nem os contratos de src/shared/
  além da sua lista (contratos congelados no WP0; mudança = pare e reporte).
- Atue somente nos arquivos do seu pacote (lista abaixo). Se precisar de outro,
  pare e reporte ao orquestrador.
- TypeScript strict, sem `any` na API pública.
- React não acessa cenas do Phaser; use o Event Bus tipado (gameBus).
- Não rode npm install, npm run build, npm run test:run completo,
  git add/commit/push, nem escreva em dist/, lockfile ou node_modules/.
- Verifique com:
  npx tsc -p tsconfig.app.json --noEmit --pretty false
  npx vitest run tests/<seus-testes>.test.ts
- Leia o estado inicial com git status --short antes de editar.

Arquivos do seu pacote:
{lista}

Critérios de aceite:
{checklist do WP}

Ao final, reporte:
- arquivos criados/alterados (com git diff --stat);
- comandos executados e resultados;
- pendências, riscos e qualquer conflito com outro WP;
- o que precisa de integração.
```

### 10.8 Onda 2 — WPs Phaser/game

**WP4 — RaidScene + assembly:** `RaidScene.ts` (padrão da TestRoomScene, orientada a `SectorLayout`) + `raidLevelAssembly.ts`; sistemas atuais com dados do setor (plugs vazios documentados para WP5/WP6/WP7: `extraction`, `population`, `runLifecycle`); câmera com bounds do layout; `Backspace` desabilitado; rota ainda não ligada (WP7) — montagem verificável via chamada direta documentada.
- [ ] `assembleLevel`: tiles, array `solids` compartilhado (mesma ordem/mutabilidade das Etapas 1–2), spawn, bounds; parte pura extraída e testada onde possível.
- [ ] Player/grapple/locomotion/tiro funcionam num setor de fixture.

**WP5 — Extração + relógio:** `ExtractionPoint` (Interactable, beacon ciano `Graphics`, raio 64), `ExtractionSystem` (registro, canal `tickChannel`, `extraction:state`, conclusão via callback-porta), `RaidClockSystem` (countdown por `delta`, avisos, porta de expiração). Sem tocar na RaidScene.
- [ ] Canal progride/cancela/completa conforme `raid.ts`; expiração dispara porta; modos ≠ `game` não acumulam.

**WP6 — População:** `raidPopulation.ts` traduz layout → `EnemySpawnConfig[]` + `ContainerDefinition[]` (formatos existentes), seeds derivadas, densidades §5.6; testes puros.
- [ ] Patrulhas contidas no sólido; seeds determinísticas por sala; `vault_crate` com `guaranteed` no cofre.

### 10.9 WP7 — Integração (serial)

**Arquivos:** `BootScene.ts`, `config.ts`, `App.tsx`, `DebugHud.tsx`, `StatePublisher.ts`, `InventorySystem.ts`, `SaveSystem.ts`, `RaidScene.ts` (wiring), `gameBus.ts` (se preciso), seed no boot.

**Sub-gates:**
- **7A — Rotas/boot:** `/` → RaidScene (seed da URL ou aleatória); `/?test=1` → TestRoomScene; `/?lab=1` intacto; primeira entrada direto na raid.
- **7B — Ciclo de run + save v3:** run start (`raidWasActive=true` + save); extração → resultado (mochila intacta); morte/expiração → `lost[]` capturado → `handleDeath` → resultado; resultado → base; base → `cmd:startRun` (novo setor/seed) / `cmd:requestBasicKit` / `cmd:discardItem`; boot com `raidWasActive` → mochila reset + toast; `debug:resetRoom` regenera a mesma seed; `SIMULAR MORTE` em raid encerra como `killed`.
- **7C — Estado/HUD:** providers de `raidSeed`/`raidClockMs`/`extractionProximity`/`extractionChannelMs`; `RaidStatus` no DebugHud; `ResultOverlay`/`BaseOverlay` por `uiMode`; retenção/snapshot verdes; `RESET GERAL` em raid = save reset + nova raid.

**Aceite:**
- [ ] §4.3/§4.4 completos; pausa de UI congela o clock.
- [ ] `/?test=1` e `/?lab=1` sem regressão (checklist do handoff v0.2 §5.3).
- [ ] `npm run typecheck`, `npm run test:run`, `npm run build` verdes.

### 10.10 WP8/WP9 — QA e revisão (paralelos, read-only)

- **WP8 (QA):** comandos oficiais + roteiro §15; determinismo de seed; evidências em `/tmp/opencode/`.
- **WP9 (adversarial):** diff completo; invariantes (sem `any`, fronteiras, arte/catálogo intactos, determinismo, `TestRoomScene` intocada ou justificada, contratos respeitados, migração v3 segura, cobertura dos módulos puros); achados `blocker/major/minor/nit`. Zero blockers para prosseguir.

### 10.11 WP10 — Correções (contingência)

Por dono de arquivo; paralelo máx. 2 disjuntos; contrato quebrado = orquestrador corrige sozinho; repetir gate + QA afetada.

### 10.12 Gate de conclusão de um WP

- [ ] Arquivos dentro da propriedade; `tsc --noEmit` verde; testes do WP verdes.
- [ ] Relatório com comandos/resultados; nenhum arquivo proibido em `git status`.

---

## 11. Ordem de execução

1. **Baseline:** confirmada (474/474, typecheck/build verdes, tree limpa).
2. **Aprovação:** concedida em 2026-12-09 (seção 16); execução autorizada sem nova rodada.
3. **WP0** sozinho; gate; congela contratos.
4. **Onda 1** (WP1–WP3) em 3 subagentes; gate.
5. **Onda 2** (WP4–WP6) em 3 subagentes; gate; plugs compatíveis.
6. **WP7** com sub-gates 7A → 7B → 7C.
7. **Onda 4** (WP8 + WP9); consolidar.
8. **WP10** para blockers/majors; repetir gate.
9. **Finalização:** notas de execução neste plano; `docs/relatorio-v0.3.md`; handoff `docs/handoff v0.3.md` (v0.2 → `docs/old/`); edição pontual do GDD §3 (D12, autorizada); validação final; `git status`; commit descritivo; `git push origin main`; informar URL.

---

## 12. Critérios de aceite globais

### 12.1 Build e testes
- [ ] `npm run typecheck` sem erros; `npm run test:run` sem falhas (≥574, alvo 620+); `npm run build` passa; `npm run preview` serve as rotas.

### 12.2 Rota `/` (raid)
- [ ] Setor procedural montado com o loadout salvo; movimento/grapple/combate/inventário/loot funcionam nele.
- [ ] Mesma seed ⇒ mesmo setor (`/?seed=42` ×2).
- [ ] Relógio 15:00 no HUD; avisos 3:00/0:30; expiração encerra como morte.
- [ ] Extração: beacon ciano, canal 3 s com barra, cancela ao sair/levar dano; mochila **preservada**; resultado mostra o que foi carregado; reload confirma via save v3.
- [ ] Morte: resultado com causa/baixas/tempo/seed/lost; mochila perdida; stash/loadout preservados.
- [ ] Resultado → abrigo → mover/descartar/equipar/kit básico → ENTRAR NA INCURSÃO regenera sem reload; mochila levada permanece.
- [ ] Reload no meio da raid: mochila reseta para o kit + toast; stash/loadout intactos.
- [ ] `Backspace` não faz nada em raid; TAB/containers/1/2/R funcionam; descarte disponível.

### 12.3 Rotas `/?test=1` e `/?lab=1`
- [ ] Sala de teste com respawn/DeathOverlay como hoje; `/?lab=1` sem regressão (checklist do handoff v0.2 §5.3); nenhuma linha da `TestRoomScene` alterada sem autorização registrada.

### 12.4 Arquitetura
- [ ] `src/ui/**` sem `src/game/**` (exceto `main.ts`); `src/shared/**` (inclui `procgen/`) sem Phaser/React; sem `any` público.
- [ ] `public/assets/` só catálogo; `art-raw/`/`scripts/assets/` intactos; sem PNGs novos.
- [ ] Determinismo: toda aleatoriedade do setor deriva da seed da run.

---

## 13. Riscos e mitigação

| Risco | Prob. | Mitigação |
|---|---|---|
| Procgen gerar setor injogável | Alta | Validação exaustiva + retentativa determinística; testes 20+ seeds |
| Escopo (Bloco 6 + abrigo) maior que a Etapa 2 | Alta | Ondas com gates; 7A/7B/7C; abrigo reusa componentes existentes; granada/FoW fora |
| Migração save v3 perder stash de usuários reais | Média | Round-trip v1/v2→v3 testado; backup/corrupt preservados; validação idêntica à v2 |
| Duplicação RaidScene ↔ TestRoomScene gerar drift | Média | Padrão documentado + revisão adversarial; base comum = dívida registrada |
| `solids` compartilhado mutável (ordem sensível) | Média | `assembleLevel` constrói antes de qualquer sistema (ordem das Etapas 1–2) |
| Relógio brigar com pausa de UI | Média | Acumulação de `delta`; modos ≠ `game` não acumulam; teste do tick |
| Cambio de comportamento de `/` confundir o usuário | Média | Toast/telemetria; handoff v0.3 documenta; sala de teste a um `/?test=1` de distância |
| Kit básico ser explorável (farm) | Baixa | Grant só quando desarmado/sem munição; revisão adversarial; playtest |
| `UiMode 'result'/'base'` tocar retícula/prompt/cena | Média | WP7 segue o padrão validado do modo `'dead'` |
| Modelo `#max` indisponível | Baixa | Fallback `#high`; reportar |
| Performance (setor até ~5760×2880, 8–14 inimigos) | Baixa | Mesma conta da sala atual; snapshot 10 Hz; sem FoW |
| Chunk > 500 kB | Baixa (conhecido) | Fora do escopo; registrar |

---

## 14. Não objetivos

- Não implementar FoW/lanterna/emissivos reais; não implementar granada/parede frágil/keycard.
- Não implementar base construível/NPCs/economia/pet/talentos (só o hub de abrigo acima).
- Não refatorar a `TestRoomScene` nem extrair base comum de cena.
- Não adicionar dependências, router, áudio, mobile/gamepad.
- Não criar PNGs/atlas/WebP; não editar o catálogo.
- Não persistir run em andamento (reload = run abandonada, política D14).
- Não otimizar bundle/code splitting.

---

## 15. Checklist de validação manual

1. `npm run dev`; abrir `/`: raid montada, spawn segura, HUD com seed/relógio 15:00.
2. Correr/pular/agachar/grapple; subir poço; nenhum ponto prende o player.
3. Combater facções; abrir containers procedurais; coletar drop; peso reage; TAB com descarte.
4. Achar o cofre (elite); matar guardas; loot `vault_crate` superior.
5. Extração: segurar `E`, barra progride; sair do raio/levar dano cancela; concluir → resultado → mochila preservada.
6. Abrigo: mover itens mochila↔stash; descartar; equipar; peso; ENTRAR NA INCURSÃO → novo setor; itens guardados persistem (reload confirma).
7. Descarregar tudo, deixar mochila cheia e entrar numa nova raid: itens continuam no personagem.
8. Morrer: resultado com lost/baixas/tempo/seed → abrigo; mochila perdida; stash/loadout intactos (reload confirma).
9. Esperar expirar (ou debug): resultado com causa `timeout`.
10. Reload no meio da raid: toast de incursão interrompida + mochila padrão; stash intacto.
11. `/?seed=42` em duas abas: setor idêntico. Mesma seed via resultado/abrido não aplicável (botão usa seed nova).
12. EQUIPAMENTO BÁSICO: resetar o save, gastar/descartar tudo, ficar sem arma → botão no abrigo restaura pistola + munição.
13. `/?test=1`: sala de teste com respawn como hoje; `/?lab=1` sem regressão.
14. Console: 0 erros; 0 requisições PNG; `public/assets/` só catálogo; `art-raw/` intacto.
15. `npm run build` + `npm run preview`; repetir 1–14.

---

## 16. Aprovação

**Status:** APROVADO em 2026-12-09, com resposta direta do usuário:

- **D8 —** `/` vira a raid; sala de teste muda para `/?test=1`.
- **D9 —** morte em raid = fim de run com stats, sem respawn; seguir para a base para rearmar.
- **D10 —** relógio começa em **15:00** para teste (não 8:00); expiração = morte.
- **D11 —** sala protegida por elite.
- **D12 —** extração estilo Tarkov: nada automático para o stash; mochila fica no personagem; guarda/descarte manuais no abrigo; overflow é decisão do jogador (pode levar itens para a próxima raid).
- **Fluxo de abrigo (D16):** primeira abertura do jogo entra direto numa raid com equipamento básico; extrair ou morrer leva à base; base tem botão de equipamento básico para jogador desarmado (D17).
- **Execução:** autorizada pelo usuário sem nova rodada de aprovação; plano com nome `plano-implementação-v0.3.md`; paralelização máxima sem risco ao projeto.

**Divergência registrada:** GDD §3 “Extração: todo o loot da mochila vai para o Stash” é substituído pela regra Tarkov (D12) por instrução explícita do usuário em 2026-12-09; o GDD será editado no fechamento com essa autorização.

---

## 17. Notas de implementação (v0.3) — apêndice de execução

> Registra divergências entre o plano aprovado e o código entregue. Não altera escopo, contratos nem decisões executivas. Data: 2026-12-09.

- **Execução:** 6 ondas, 11 subagentes (`opencode-go/deepseek-v4.1-flash#max`), gates oficiais entre ondas (typecheck + suíte + build), checkpoints locais por onda, push único no final. Baseline 474/24 → **808/41** (+334 testes). QA de navegador (22 checks) + revisão adversarial (veredito INAPTO→APTO COM RESSALVAS após correções) + re-QA focado (13 checks PASS).
- **Morte = kit restaurado:** o plano §5.5 dizia "limpa a mochila"; `handleDeath()` restaura o kit inicial (medkit/60×9mm/sucata), coerente com `applyAbandonedRun` e com a definição de sucesso §1. `lost[]` é capturado antes.
- **`run:ended` retido:** o plano §6.2 dizia "não retido"; o WP0b (orquestrador) adicionou `publishRunEnded`/`getRunEnded` porque o `ResultOverlay` monta após o evento.
- **`SaveData` visão compatível:** backpack/raidWasActive opcionais no writer legado para o WP0 compilar sem tocar `src/game`; `parseSave` devolve `SaveV3` estrito; leniência de parse v3-sem-campos é transitória (removível pós-integração).
- **`RunState` campos opcionais:** `raidSeed`/`raidClockMs`/`extractionChannelMs` ficaram `?` (não obrigatórios) pela mesma razão de compilação do WP0; consumidores usam `?? null`.
- **Costuras `stitch-*`:** o array `rooms` tem 15–23 entradas (8–12 principais + costuras que exprimem portas); a regra 8–12 vale para salas principais; `validateLayout` usa o mesmo critério.
- **Cofre com 3 eletrônicos garantidos** (2 da tabela `vault_crate` + 1 do layout); ajuste a 1 linha (`LAYOUT_GUARANTEED_QUANTITY`) se o playtest quiser ×2.
- **Beacon `interactionKind 'pickup'`** (interface congelada só admite `container|pickup`); prompt a 72 px dos pés, canal a 64 px do centro (prompt aparece antes, como feedback).
- **`localeCompare` → binário** nos `stitches` (WP10c): verificado em 40 seeds que a ordem não muda em en-US; a garantia agora é independente de ICU.
- **`kills` = baixas de inimigos no setor** (inclui facções se matando entre si); label "BAIXAS NO SETOR" no resultado.
- **Blocker corrigido (WP10a):** `RaidScene.cleanup` guard null-safe (`this.physics?.world`, `this.time`) — o `scene.restart` destrói o plugin Arcade antes do listener de SHUTDOWN; sem o guard, ENTRAR NA INCURSÃO/RESET GERAL congelavam o jogo. Guard latente equivalente permanece em `TestRoomScene.cleanup` (caminho nunca exercido; arquivo intocado por decisão de escopo).
- **Kit básico (WP10b):** gate pelo grant real (`buildBasicKitGrant` importado na UI); convenção "primeira arma válida na ordem dos slots" acoplada UI↔backend, documentada em teste; munição considerada = reserva da mochila (`countAmmo`).
- **Sala de teste herda a mochila persistente** do personagem (efeito colateral aceito da regra Tarkov; `/?test=1` é sandbox).
- **`Math.random`** apenas na escolha de seed de run (boot sem `?seed`, `cmd:startRun` sem seed); procgen 100% determinístico.
- **Fixture `BASIC_KIT_GRANT_FULL`** corrigida pela própria sessão do WP0 (dono), dentro da onda 1, antes do checkpoint (o commit da onda agrupou a edição; não houve violação de posse).
- **Renome `agents.md` → `AGENTS.md`:** feito pelo usuário durante a etapa; verificado diff idêntico contra o HEAD; preservado e commitado com mensagem própria.
- **GDD §3 editado** (Extração → regra Tarkov) com a autorização explícita dada na aprovação; única edição em documento protegido da etapa. Especificação intocada.
- **QA com atalhos de debug:** extração/elite/timeout validados com teleporte ao beacon, remoção de guardas e `RaidClockSystem.reset(6000)`; o canal, o resultado e o save foram reais. A validação completa "a pé" fica para o playtest.
- **Validação final:** 808 testes / 41 arquivos; typecheck/build verdes; bundle ~1,71 MB bruto / ~480 kB gzip (aviso conhecido de chunk persistente).

### 17.1 Rodada v0.3.1 — correções de playtest (2026-12-09)

Três pedidos do usuário para viabilizar o teste das fases procedurais; WP-A/WP-B em paralelo + WP-C serial + WP-D/WP-E de correção, mesmos gates.

- **Stash travada na raid (D12 refinado):** `InventoryUiState.stashAvailable` (contrato novo, autorizado pelo orquestrador) + enforcement total no `InventorySystem` (todo comando que envolve a stash é recusado com toast quando travado: move bidirecional, equipar/attach/use lendo a stash, descarte da stash, excedente do grant; `takeLoot` já ia só para a mochila). `RaidScene` trava no início da run e libera ao entrar no abrigo (antes de publicar o modo, para o `BaseOverlay` já montar liberado); sala de teste continua sandbox com stash livre. TAB na raid: "MOCHILA // INCURSÃO" com placeholder de stash bloqueada.
- **Direção futura registrada (pedido do usuário):** a base evolui para um espaço jogável estilo Terraria — stashes fabricados pelo jogador, colocados no mundo, acessíveis caminhando até eles. Sem implementação nesta rodada; o contrato `stashAvailable` já suporta "acessível só quando alcançável".
- **Caixas atravessáveis:** `Container` ganha `passable: true` (default; sem corpo Arcade — não só sem collider). Correção de premissa descoberta no caminho: a sonda de borda da IA lê `solids`, não `platforms`; as cenas agora entregam `aiSolids` (terreno sem caixas) ao `EnemyAiSystem`, mantendo caixas em `solids` (projéteis param nelas; grapple ancora). `/?test=1`: caixote solto também passável.
- **Pulo agachado:** liberado, com agachamento mantido no ar/aterrissagem e velocidade de pulo igual à de pé; `PLAYER_PHYSICS.crouchHeight` **52 → 44** (o handoff dizia 52; extraído para `playerPhysics.ts` puro). Faixa de travessia sobre degrau de 48 px sob teto de 96 px = vão − 44 = 4 px; multiplicador de agachamento (0,5×) vale só no chão (no ar, velocidade plena). Ancorado + agachado segue proibido.
- **Episódio da "quina" da seed 42 (registrado para não repetir):** o QA leu visualmente uma parede selada da câmara de extração (`main-5`, tile `#22` com 48 px de parede acima da parede direita) como "degrau de 48 px sob vão de 48 px" — o FAIL era um obstáculo que não existe; o acesso à sala é pelo doorway de 96 px. Duas rodadas de ajuste por matemática (47 → 44) foram feitas antes de um diagnóstico in-situ (dump de AABBs via CDP) revelar a geometria real. O mecanismo de pulo agachado está validado em navegador (degrau sintético atravessa e pousa; experimento controlado com o tile desligado reproduz o trajeto completo). Lição: em colisão suspeita, dumpar os corpos reais antes de calibrar constantes.
- **Nuances conhecidas:** `canStand` usa `solids` (agachar dentro do AABB de uma caixa adia o levantar até sair da sobreposição); pose visual 0,7 (~56 px) excede o collider 44 (pendência cosmética); RESET SAVE oculto na raid (exceção de debug deliberada).
- **Validação:** 839 testes / 44 arquivos; typecheck/build verdes; QA de navegador da v0.3.1: stash (1a–1e PASS), caixas (2a–2d PASS, inclusive inimigos cruzando sem inverter), pulo agachado básico/túnel/grapple (PASS), ciclo/save/lab (PASS); caso 3b reclassificado como falso-positivo de geometria com evidência de AABBs.
