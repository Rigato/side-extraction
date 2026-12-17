# Plano Conjunto — P5.5: Rebalanceamento de Peso/Cintos/Loot, Fix de Ondas de Extração, Layout Simétrico da Base, Clique no Vazio e VFX de Dano

**Data:** 2026-12-16  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** diagnóstico cirúrgico, especificação de UX/balanceamento e contratos. **Sem novos assets necessários** (catálogo de 200 entradas mantido intacto; `prop_base_ammo_crate` permanece no catálogo para futuros baús especializados).
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`), validação dos gates (`typecheck`, `test:run`, `build`) e `git push origin main`.

---

## 1. Clique em Célula Vazia Deseleciona Item (#1)

**Arquivos:** `src/ui/inventory/InventoryWorkspace.tsx`, `src/ui/container/ContainerOverlay.tsx`.

* **Comportamento atual:** `InventoryWorkspace.tsx:997–1072` (`handleCellClick`) chama `inventoryCommands.moveItem(...)` ao clicar em célula vazia quando há um item selecionado. Além disso, o `useEffect` em `L274–279` re-seleciona automaticamente a arma ativa sempre que `selection === null`.
* **Alteração:**
  1. Em `InventoryWorkspace.tsx`: alterar `handleCellClick` para **nunca mover itens** ao clicar em célula vazia — apenas chamar `if (pointerDrag.consumeClickSuppression() || consumeFastMoveClick()) return; setSelection(null);`.
  2. Ajustar o `useEffect` de seleção inicial (`L274–279`) usando uma ref (`didInitSelectionRef`) para que rode **apenas na montagem inicial**, permitindo que clicar no vazio realmente limpe a seleção.
  3. **Preservar intactos** o **drag-and-drop** (`usePointerDrag` / `handleItemPointerDown`) e o **`Ctrl + Clique` fast-move** (`handleFastMove`).
  4. Em `ContainerOverlay.tsx`: garantir que clicar em espaço vazio também limpe `selectedId` (`setSelectedId(null)`), sem mover itens.

---

## 2. Sistema de Peso Aditivo (Base + Cinto + Mochila), Pesos de Loot e UI de Inspeção (#2, #3, #4)

**Arquivos:** `src/shared/items.ts`, `src/game/systems/WeightSystem.ts`, `src/game/systems/InventorySystem.ts`, `src/ui/inventory/ItemDetails.tsx`, `src/ui/base/CraftingPanel.tsx`, `src/ui/container/containerViewMath.ts`, `src/game/systems/StatePublisher.ts`, `src/game/entities/Container.ts`, `src/ui/hud/DebugHud.tsx`.

### 2.1 Modelo Aditivo de Capacidade de Carga (#2 e #4)
Criar uma função pura única `computeCarryCapacityKg(equipment, skillBonusKg)` em `src/shared/items.ts` (usada por todos os consumidores para zero dessincronização):
```
capacidadeNominalKg = BASE_OPERATOR_CARRY_CAPACITY_KG (14 kg)
                    + belt.carryCapacityBonusKg (0 se sem cinto)
                    + backpack.carryCapacityBonusKg (0 se sem mochila)
                    + skillBonusKg (+6 kg com logistics_capacity)
```
* **Base sem mochila/cinto (`NO_BACKPACK_CARRY_CAPACITY_KG` / `BASE_OPERATOR_CARRY_CAPACITY_KG`):** **`14 kg`** (suporta um loadout de qualidade média sem mochila; equipamentos pesados "comem" parte da capacidade da mochila/cinto).
* **Cintos (peso próprio reduzido + bônus de carga):**
  | `defId` | Peso Próprio | Slots | Bônus de Carga (`carryCapacityKg`) |
  |---|---:|---:|---:|
  | `equip_belt_basic` | **`0.35 kg`** *(era 0.8)* | `3` | **`+2 kg`** |
  | `equip_belt_t2` | **`0.45 kg`** *(era 0.9)* | `4` | **`+4 kg`** |
  | `equip_belt_t3` | **`0.55 kg`** *(era 1.0)* | `5` | **`+6 kg`** |
* **Mochilas (peso próprio reduzido + bônus aditivo sobre os `14 kg` base):**
  | `defId` | Grid | Peso Próprio | Bônus de Carga (`carryCapacityKg`) | Total (Base 14 + Mochila) |
  |---|---|---:|---:|---:|
  | `equip_backpack_pouch` | `3×3` | **`0.25 kg`** *(era 0.4)* | **`+4 kg`** | **`18 kg`** (`21.6 kg` teto 1.2×) |
  | `equip_backpack_small` | `5×4` | **`0.45 kg`** *(era 0.7)* | **`+8 kg`** | **`22 kg`** (`26 kg` c/ Cinto T2) |
  | `equip_backpack_basic` | `6×5` | **`0.65 kg`** *(era 1.1)* | **`+13 kg`** | **`27 kg`** (`31 kg` c/ Cinto T2) |
  | `equip_backpack_large` | `8×6` | **`0.90 kg`** *(era 1.6)* | **`+20 kg`** | **`34 kg`** (`40 kg` c/ Cinto T3) |
  | `equip_backpack_expedition` | `10×7` | **`1.20 kg`** *(era 2.2)* | **`+28 kg`** | **`42 kg`** (`48 kg` c/ Cinto T3) |
* **`InventorySystem.exceedsWeightLimit` (`L5261–5275`) e `weightLimitMessage`:** aceitar também `candidateBelt` (ou objeto `{ backpack?, belt? }`) para simular corretamente equipar/desequipar cintos e mochilas.

### 2.2 Inspeção de Carga no `ItemDetails.tsx` (#2)
* Em `src/ui/inventory/ItemDetails.tsx:664–691`, adicionar uma linha clara e fácil de comparar para **mochilas e cintos**:
  * **`CARGA`: `+X kg`** (ex.: `+4 kg`, `+8 kg`, `+28 kg`) logo abaixo da linha de slots/grade, facilitando comparar itens no Comerciante, Stash e Mochila.

### 2.3 Rebalanceamento de Loot (`loot_electronics`, `loot_scrap`, `loot_medsupplies`) (#3)
Em `src/shared/items.ts:709–735`:
| `defId` | Grid | Peso Unitário | `stackMax` | Peso Pilha Cheia |
|---|---|---:|---:|---:|
| `loot_electronics` | **`1×1`** *(era `1×2`)* | **`0.20 kg`** *(era `1.4`)* | **`5`** *(era `1`)* | `1.00 kg` |
| `loot_scrap` | `1×1` | **`0.45 kg`** *(era `1.2`)* | **`3`** *(era `1`)* | `1.35 kg` *(mais pesado que eletrônicos)* |
| `loot_medsupplies` | `1×1` | **`0.25 kg`** *(era `0.8`)* | **`4`** *(era `1`)* | `1.00 kg` |

* **Atenção:** verificar `parseSave` (saves antigos com `quantity: 1` continuam 100% válidos pois `1 <= stackMax` e `1×1` cabe em `1×2`!) e receitas de crafting/desmontagem que consomem pilhas (`consumeByDefId` já consome por quantidade acumulada em pilhas).

---

## 3. Mobilidade Total na Base Independente do Peso (#5)

**Arquivo:** `src/game/scenes/BaseScene.ts` (`L197–200`, `L209`).

* Manter `InventorySystem` calculando e publicando o peso real para a UI (assim o jogador vê na Stash/Mochila o peso real que levará para a raid).
* Na `BaseScene.ts`, **fixar `weightRatio = 0`** na física do jogador (`this.player.setWeightRatio(0)` e `this.locomotion.setWeightRatio(0)` no boot e em `onWeightRatioChanged`), garantindo velocidade máxima, pulo e estamina 100% leves enquanto o operador circula pela Base.

---

## 4. Fix das Ondas de Ataque da Extração Ruidosa (#6)

**Arquivos:** `src/game/systems/EnemyAiSystem.ts`, `src/shared/tacticalAiMath.ts`, `src/game/scenes/RaidScene.ts`.

**3 bugs encadeados identificados e corrigidos:**
1. **`EnemyAiSystem.ts:2162–2186` (`combatStep`):** não cancelar `runtime.assaultOrder = false` ao chegar perto de `destination` (que é a porta intermediária `transition`!). Só considerar o assalto concluído/chegado quando o inimigo estiver **na mesma sala do objetivo (`objRoom === runtime.roomId`)** e próximo de `objective` (ou em linha de visão com o jogador).
2. **`tacticalAiMath.ts:736–787` (`roomTransitionPoint`) e `EnemyAiSystem.ts:2097–2123` (`investigate`):** projetar o ponto de transição **`~48 px` para dentro de `toRoom`** (em vez de parar exatamente na fronteira de `fromRoom`), garantindo que o inimigo cruze efetivamente a porta e atualize `runtime.roomId = nextRoom` sem ficar travado na soleira; corrigir também o offset `+halfHeight` em `moveToward` (`L1558`) quando o alvo já está no nível do piso.
3. **`EnemyAiSystem.ts:1796–1831` (`flankStep`):** respeitar navegação entre salas (`nextRoomToward` / `roomTransitionPoint`) quando o alvo de flanco ou assalto estiver em outra sala, em vez de ignorar `_nav` e travar na parede da sala de spawn.
4. **Duração do assalto (`ASSAULT_ORDER_DURATION_MS`):** aumentar de `15_000 ms` para **`45_000 ms`** (ou manter ativo enquanto a extração ruidosa estiver em andamento), garantindo que todas as ondas atravessem múltiplas salas e efetivamente alcancem e pressionem o jogador no ponto de extração!

---

## 5. Reorganização Simétrica da Base 2D e Remoção de `ammo_crate` (#7 e #8)

**Arquivos:** `src/shared/baseSceneMath.ts`, `src/game/scenes/BaseScene.ts`.

1. **Remover `ammo_crate`** de `BASE_STATIONS` (mantendo `prop_base_ammo_crate` em `BASE_SCENE_ASSET_SPECS` e no catálogo para futura mecânica de baús especializados estilo Terraria/Tarkov).
2. **Spawn centralizado na Ala 1:** alterar `BASE_SPAWN` de `{ x: 260, y: 936 }` para **`{ x: 620, y: 936 }`** (centro da Ala 1 `48..1190`, câmera abre centralizada no jogador!).
3. **Layout simétrico da Ala 1 (`x = 48..1190`, espaçamento uniforme de `170 px` — sem sobreposição de prompt `118 px`):**
   * **Esquerda do spawn (`x = 620`):**
     1. `trader` (`COMERCIANTE`, `panel: 'trader'`) → **`x = 460`**
     2. `improvised_workbench` (`BANCADA IMPROVISADA`, `panel: 'craft'`) → **`x = 290`**
     3. `elevator_left` (`ELEVADOR DE INCURSÃO`, `panel: 'raid'`) → **`x = 120`**
   * **Direita do spawn (`x = 620`):**
     4. `stash` (`STASH PRINCIPAL`, `panel: 'stash'`) → **`x = 780`**
     5. `base_terminal` (`TERMINAL DA BASE`, `panel: 'expansion'`) → **`x = 950`**
     6. `elevator_right` (`ELEVADOR DE INCURSÃO`, `panel: 'raid'`) → **`x = 1120`**
   * **Ala 2 (`1200..2160`) e Ala 3 (`2160..3400`):** mantidas intactas sem colisão.

---

## 6. VFX Visual Simples e Impactante de Dano no Jogador e no Inimigo (#9 e #10)

**Arquivos:** `src/game/entities/Player.ts`, `src/game/entities/PlayerRig.ts`, `src/game/entities/enemies/enemyVisual.ts`, `src/game/scenes/RaidScene.ts`, `src/ui/hud/DamageVignette.tsx` (novo), `src/ui/App.tsx`.

* **Jogador tomando dano (#9):**
  1. **Vinheta vermelha de dano na tela (`DamageVignette.tsx`):** overlay `pointer-events-none` com `radial-gradient` vermelho nas bordas, disparado via `gameBus.on('combat:hit')` quando `targetId === 'player'`, com intensidade proporcional ao dano e fade suave de `~320 ms`.
  2. **Flash vermelho no `PlayerRig`:** aplicar `setTint(0xff5555)` nas partes do rig por `~120 ms` (restaurando o tint normal depois), em vez de apenas `alpha 0.35`.
  3. **Micro camera shake** em `RaidScene` quando `targetId === 'player'` (`cameras.main.shake(110, 0.0045)` escalado pelo dano).
* **Inimigo tomando dano (#10):**
  1. **Hit-flash branco brilhante no `EnemyVisual`:** aplicar `setTintFill(0xffffff)` nas sprites do inimigo por `~75 ms` (e flash claro no fallback geométrico) restaurando o visual original logo em seguida.
  2. **Números de dano flutuantes** em `RaidScene` ao receber `combat:hit` para inimigos (`-${Math.round(damage)}`, texto monospace nítido âmbar/branco subindo `~26 px` com fade em `550 ms` no ponto `(x, y)` do impacto).
  3. **Faíscas/partículas de impacto:** 4–6 micro-partículas procedurais (quadrados `3×3` âmbar/vermelho/fumaça) espirrando de `(x, y)` por `~220 ms` no ponto do hit.

---

## 7. Plano de Execução por WPs (OpenCode)

| WP | Escopo / Arquivos | Responsabilidade |
|---|---|---|
| **WP1** | `src/shared/items.ts`, `src/game/systems/WeightSystem.ts`, `src/game/systems/InventorySystem.ts`, `src/ui/inventory/ItemDetails.tsx`, `src/ui/base/CraftingPanel.tsx`, `src/ui/container/containerViewMath.ts`, `src/game/systems/StatePublisher.ts`, `src/game/entities/Container.ts`, `src/ui/hud/DebugHud.tsx` | Modelo aditivo de peso (`14 kg` base + cintos `+2/+4/+6 kg` + mochilas `+4/+8/+13/+20/+28 kg`), redução de pesos próprios de cintos/mochilas, loot empilhável/leve (`loot_electronics` `1×1 / 0.20 kg / stack 5`, `loot_scrap` `1×1 / 0.45 kg / stack 3`, `loot_medsupplies` `1×1 / 0.25 kg / stack 4`), linha `CARGA: +X kg` em `ItemDetails.tsx`. |
| **WP2** | `src/shared/baseSceneMath.ts`, `src/game/scenes/BaseScene.ts`, `src/ui/inventory/InventoryWorkspace.tsx`, `src/ui/container/ContainerOverlay.tsx` | Clique em célula vazia deseleciona (sem mover item e sem auto-reselecionar arma após montagem), mobilidade total na Base (`weightRatio = 0` na física), remoção de `ammo_crate` da Ala 1 e layout simétrico com spawn central `x = 620` + 2 elevadores (`x = 120` e `x = 1120`). |
| **WP3** | `src/shared/tacticalAiMath.ts`, `src/game/systems/EnemyAiSystem.ts`, `src/game/scenes/RaidScene.ts`, `src/game/entities/Player.ts`, `src/game/entities/PlayerRig.ts`, `src/game/entities/enemies/enemyVisual.ts`, `src/ui/hud/DamageVignette.tsx`, `src/ui/App.tsx` | Fix completo da navegação das ondas de extração (`assaultOrder` não cancela na 1ª porta, `roomTransitionPoint` projeta dentro de `toRoom`, `flankStep` usa grafo de salas, `ASSAULT_ORDER_DURATION_MS = 45_000`) + VFX de dano no jogador (vinheta vermelha + tint + camera shake) e no inimigo (hit-flash branco + números flutuantes + partículas). |
| **WP4** | `tests/**` | Atualizar testes afetados (`baseSceneMath.test.ts`, `inventoryEquipment.test.ts`, `InventoryWorkspace.test.tsx`, `economySimulation.test.ts`, `weightSystem.test.ts`, etc.) e adicionar testes novos cobrindo: clique no vazio deseleciona, peso aditivo base+cinto+mochila, stacks de loot, mobilidade `0` na Base, inimigos de onda cruzando múltiplas salas até a extração e `DamageVignette`. |

---

## 8. Critérios de Aceite

1. Clicar em célula vazia na Stash/Mochila/Cinto apenas deseleciona o item (drag-and-drop e `Ctrl+Clique` continuam 100%).
2. Operador sem mochila tem `14 kg` base; cintos somam `+2/+4/+6 kg` e mochilas `+4/+8/+13/+20/+28 kg`; `ItemDetails` exibe `CARGA: +X kg`; `loot_electronics` é `1×1 / 0.20 kg / stack 5`, `loot_scrap` `1×1 / 0.45 kg / stack 3`, `loot_medsupplies` `1×1 / 0.25 kg / stack 4`.
3. Na Base 2D, o jogador se move com mobilidade 100% leve mesmo sobrecarregado na mochila.
4. Durante a Extração Ruidosa, inimigos de onda atravessam múltiplas salas (tanto `engage` quanto `reposition_flank`) e efetivamente chegam ao ponto de extração para atacar o jogador.
5. Ala 1 da Base abre com o jogador no centro (`x = 620`), Comerciante (`460`) → Bancada (`290`) → Elevador Esq (`120`) à esquerda, e Stash (`780`) → Terminal (`950`) → Elevador Dir (`1120`) à direita, sem `ammo_crate`.
6. Jogador exibe vinheta vermelha + flash no rig + micro shake ao sofrer dano; inimigo exibe hit-flash branco + número de dano flutuante + faíscas de impacto.
7. `npm run typecheck`, `npm run test:run` e `npm run build` com 0 falhas e 0 `skip`; `git status` limpo; commit + `git push origin main`.
