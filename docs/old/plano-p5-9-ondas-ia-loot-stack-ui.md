# Plano Conjunto — P5.9: Fix Definitivo das Ondas de Extração, IA Agressiva + Shotgun Real, Balanceamento de Pistola/SMG/Munições, Desmontagem Coerente, Stack Maior→Menor e UI de Container

**Data:** 2026-12-17  
**Base de código:** `9513629` (`origin/main`)  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** diagnóstico cirúrgico, especificação e geração/publicação do novo ícone HD 3× `icon_medkit_large` (`public/assets/ui/icons/icon_medkit_large.png` + `public/assets/asset_catalog.json` atualizado para **201 entradas** = `192` HD 3× + `9` 1×). O OpenCode deve incluir esse lote de arte já publicado no mesmo commit/push sem modificar seu conteúdo (conforme `AGENTS.md` §2).
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes nos modelos padrão (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`, **sem modo Fast**), validação dos gates (`typecheck`, `test:run`, `build`) e `git push origin main`.

---

## 1. Cenário do Shopping (`mall`) — Remover Caixotes Falsos (#1)

**Arquivo:** `src/shared/biomes.ts` (`L149–164`).
* **Causa raiz:** `'prop_crate'` (a mesma textura 48×48 das caixas de loot!) foi incluída por engano na lista decorativa `MALL_FLOOR_PROPS` (`L152`), e `'prop_light_fixture'` (luminária de teto) apareceu em `MALL_FLOOR_PROPS` (`L154`) e `METRO_FLOOR_PROPS` (`L163`). Os cacos de vidro (`broken_glass`) são hazard intencional do bioma e continuam intactos.
* **Correção:** remover `'prop_crate'` e `'prop_light_fixture'` de `MALL_FLOOR_PROPS`, e `'prop_light_fixture'` de `METRO_FLOOR_PROPS`.

---

## 2. UI de Container — Caixa em Cima, Mochila embaixo + Separação Visual Clara (#2)

**Arquivos:** `src/ui/inventory/StoragePanel.tsx`, `src/ui/inventory/InventoryWorkspace.tsx`.
* Em `InventoryWorkspace.tsx:2134–2139`: quando `containerState` estiver aberto, renderizar **`{caixaBlock}` no TOPO** da coluna central, seguido por um divisor visual claro (`SEU EQUIPAMENTO`), e abaixo `{safeBlock}`, `{beltBlock}` e `{backpackBlock}`.
* Em `StoragePanel.tsx`: adicionar prop opcional `accent?: 'default' | 'amber' | 'cyan'` e `badge?: string`:
  * **`CAIXA` (`caixaBlock`):** `accent="amber"` (borda `border-amber/60`, fundo sutil `bg-amber/[0.04]`, cabeçalho em `text-amber` com badge `SAQUE` + título real da caixa).
  * **`MOCHILA` (`backpackBlock`):** `accent="cyan"` (borda `border-cyan/35`, cabeçalho frio/neutro em `text-cyan`/`text-ink`), deixando a separação imediata ao bater o olho.

---

## 3. Empilhamento Preferencial: Maior Stack → Menor Antes de Criar Novo (#3)

**Arquivos:** `src/shared/inventoryMath.ts`, `src/shared/quickStack.ts`.
* Ao fazer merge de itens empilháveis (`stackMax > 1`), ordenar sempre os stacks parciais elegíveis por **`quantity` decrescente** (com desempate determinístico por `y`, depois `x`) antes de alocar uma nova célula na grade:
  1. `addItem` (`src/shared/inventoryMath.ts:304–322`) — cobre pickups do chão (`tryAddLoot*`), crafting, compra, etc.
  2. `mergeInstanceIntoGrid` (`src/shared/inventoryMath.ts:481–506`) — cobre `Ctrl + Clique` Caixa ↔ Mochila (`containerMath.moveOrSwapBetweenGrids`) e Stash ↔ Mochila (`InventorySystem.moveItem`).
  3. `planQuickStack` (`src/shared/quickStack.ts:97–111`) — consistência no Quick-Stack para a Stash.

---

## 4. Desmontagem Coerente por Tier — Item Melhor Sempre Dá Mais Material (#4)

**Arquivos:** `src/shared/items.ts`, `src/shared/crafting.ts`.
* **Causa raiz:** `equip_body_armor_basic` (Colete Balístico, 25% DR, 320 CR) tinha `value: 60` legado enquanto `equip_body_armor_light` (20% DR, 180 CR) tinha `value: 90` — invertendo o rendimento de desmontagem! Inversão semelhante ocorria entre `equip_backpack_pouch` (`value: 35`) e `equip_backpack_small` (`value: 30`).
* **Correção em `src/shared/items.ts` (sem alterar preços de compra já calibrados em `economy.ts`):**
  * **Armaduras:** `equip_body_armor_light`: `value: 75` → `equip_body_armor_basic` (Colete Balístico): `value: 120` → `equip_body_armor_tactical`: `value: 220` → `equip_body_armor_heavy`: `value: 420`.
  * **Mochilas:** `equip_backpack_pouch`: `value: 25` → `equip_backpack_small`: `value: 55` → `equip_backpack_basic`: `value: 110` → `equip_backpack_large`: `value: 190` → `equip_backpack_expedition`: `value: 400`.
  * Garantir em teste unitário que, em **todas** as famílias desmontáveis (`armor`, `backpack`, `belt`, `weapon`, `helmet`, `mod`), tier superior **sempre** produz `scrap + electronics >=` tier inferior (e estritamente `>` entre tiers distintos de armadura e mochila).

---

## 5. Rebalanceamento Completo das 7 Armas, Novos Grids, 2 Medkits e Loot (#5 e #8)

**Arquivos:** `src/shared/weapons.ts`, `src/shared/items.ts`, `src/shared/loot.ts`, `src/shared/economy.ts`, `src/shared/crafting.ts`, `src/shared/persistence.ts`, `src/game/systems/InventorySystem.ts`, `src/game/scenes/RaidScene.ts`, `src/game/scenes/ArenaScene.ts`, `src/ui/inventory/itemAssetMap.ts`.

### 5.1 Tabela Final Aprovada das 7 Armas (Sem Mods)
| Arma (`defId`) | Calibre | Modo (`fireMode`) | Novo Grid | Dano | Alcance (`speed × ttlMs`) | RPM | Cap. (`magazineSize`) |
|---|---|---|---|---:|---|---:|---:|
| `weapon_pistol` | `9mm` | `semi` | `2×1` | **`12`** | **`650 px`** *(13.5t: `1150 × 565ms`)* | **`190`** | `12` |
| `weapon_smg` | `9mm` | `auto` | **`2×2`** *(era 3×2)* | **`13`** | **`860 px`** *(18t: `1200 × 717ms`)* | **`680`** | **`28`** |
| `weapon_shotgun` | `12g` | `semi` | **`4×1`** *(era 4×2)* | **`11×6 (66)`** | **`720 px`** *(15t: `1050 × 686ms`)* | **`70`** | `6` |
| `weapon_carbine` | `5.56` | **`auto`** *(era semi)* | **`3×2`** *(era 4×2)* | **`21`** | **`1450 px`** *(30t: `1650 × 879ms`)* | **`540`** | **`30`** *(era 15)* |
| `weapon_rifle` | `7.62` | **`semi`** *(era auto)* | `4×2` | **`34`** | **`1650 px`** *(34t: `1750 × 943ms`)* | **`280`** | **`20`** |
| `weapon_sniper` | `7.62` | `semi` | **`5×1`** *(era 5×2)* | **`130`** *(pen 0.8)* | **`2400 px`** *(50t: `2200 × 1091ms`)* | **`50`** | `5` |
| `weapon_grenade_launcher` | `40mm` | `semi` | **`4×2`** *(era 5×2)* | **`60 + 80 AoE`** | **`920 px`** *(19t: `850 × 1082ms`)* | **`36`** | `1` |

*(Ajustar `recoilKickDeg`/`recoilRecoveryDegPerSec` de `weapon_carbine` para auto controlável e de `weapon_rifle` para semi-auto seco/pesado; manter retrocompatibilidade de saves antigos em `parseSave` — todos os novos grids são `<=` os antigos, portanto nenhum item salvo estoura limites!)*

### 5.2 Dois Tiers de Medkit (`item_medkit` e `item_medkit_large`)
* **`item_medkit` (Medkit Leve — existente):**
  * `grid`: **`1×1`** *(era `1×2`)* — agora cabe também no **Cinto**!
  * `stackMax`: **`2`** *(era `1`)*; `weightKg`: **`0.45 kg`** *(era `0.9`)*; `healAmount`: **`35 HP`**; `value: 60` (compra `80 CR`); ícone `icon_medkit`.
  * Em `INITIAL_BACKPACK_KIT` (`persistence.ts`): como `stackMax === 2`, os `2× item_medkit` iniciais podem entrar como 1 pilha de `quantity: 2` (ocupando apenas `1×1` na Pochete `3×3`!).
* **`item_medkit_large` (Medkit Tático — NOVO):**
  * `grid`: **`2×1`**; `stackMax`: **`1`**; `weightKg`: **`1.1 kg`**; `healAmount`: **`75 HP`**; `value: 160` (compra **`240 CR`** em `TRADER_OFFERS`).
  * Receita na Bancada (`crafting.ts`): `craft_medkit_large` (`3× loot_medsupplies + 2× loot_scrap`).
  * Loot (`loot.ts`): adicionar em `medical_crate`, `rare_crate`, `vault_crate`, `heavy_loot` e `boss_warden_loot`.
  * Uso em raid/arena/base (`InventorySystem.useItem`, `RaidScene`, `ArenaScene`, `CONSUMABLE_DEFS`): aplicar `healAmount` dinâmico de `CONSUMABLE_DEFS[defId].healAmount` (multiplicado por `medkitHealMultiplier` do talento `survival_medkit`).
  * UI (`itemAssetMap.ts`): mapear `item_medkit_large` → `{ key: 'icon_medkit_large', path: 'assets/ui/icons/icon_medkit_large.png' }` (PNG HD 3× já publicado no `asset_catalog.json`!).

### 5.3 SMG no Loot + Mais Munição 5.56 e 7.62
* **SMG (`weapon_smg` em `src/shared/loot.ts` — hoje ZERO ocorrências!):**
  * Adicionar `weapon_smg` (1×) em `common_crate` (`w=2`), `rare_crate` (`w=5`), `military_crate` (`w=6`), `scavenger_loot` (`w=2`), `corporate_loot` (`w=5`) e `vault_crate` (`w=6`) — ajustando os pesos para manter o somatório limpo.
* **Munições `ammo_556` e `ammo_762` em `src/shared/loot.ts`:**
  * `ammo_556`: aumentar quantidades e pesos (`common_crate`: `10–18`, `w=10`; `rare_crate`: `12–22`, `w=10`; `military_crate`: `14–26`, `w=15`; `scavenger_loot`: `8–14`, `w=10`; `corporate_loot`: `12–22`, `w=12`; `vault_crate`: `14–26`, `w=10`; adicionar em `mutant_brute_loot` e `boss_warden_loot`).
  * `ammo_762`: leve aumento de quantidade/chance (`rare_crate`: `8–14`, `w=8`; `military_crate`: `10–18`, `w=10`; `corporate_loot`: `8–16`, `w=10`; `vault_crate`: `10–18`, `w=8`).

---

## 6. IA Mais Agressiva + Fix Definitivo do Inimigo com Shotgun (#6)

**Arquivos:** `src/shared/combat.ts`, `src/game/entities/enemies/enemyArchetypes.ts`, `src/game/systems/tacticalAiMath.ts`, `src/game/systems/EnemyAiSystem.ts`.

* **Fix do `scavenger` (Shotgun) nunca disparar (3 bugs na FSM):**
  1. **Não flanquear no 1º frame de visão:** inicializar `flankReadyAtMs` com cooldown inicial (ex.: `now + 2200 ms` ao entrar em combate) ou exigir pelo menos 1 rajada disparada antes de entrar em `reposition_flank` (vale para `scavenger` e `corporate`!).
  2. **Não ficar preso em `retreat_cover` para sempre:** adicionar `retreatCooldownMs` (ex.: `4500 ms` para `scavenger`, `3500 ms` para `corporate`) após cada recuo — assim, mesmo abaixo de `criticalHpRatio`, o inimigo volta a engajar e atirar em vez de travar eternamente em `retreat_cover`! E remover `mustRetreatForHit = true` incondicional para qualquer dano no `scavenger` (só recuar em dano pesado ou durante recarga).
  3. **Disparo real de Shotgun para o `scavenger`:** em `EnemyAiSystem.tryFire`, quando o arquétipo tiver `pellets > 1` (adicionar `pellets?: number` em `EnemyArchetype` em `combat.ts`, com `scavenger.pellets = 4`, `damage = 5` por pellet, `spreadDeg = 10`), disparar o leque real de 4 pellets e aumentar `scavenger.fireRange` para **`360 px`** (era curto demais, impedindo de atirar de média distância).
* **Aumento geral de agressividade/dificuldade:**
  * `scavenger`: `hp: 45 → 60`, `fireRange: 360`, `burstRecoveryMs: 950 → 700`.
  * `corporate`: `hp` `+15%`, `alertDurationMs` reduzido ~30% (reação mais rápida ao ver o jogador), `burstRecoveryMs` reduzido ~20%.
  * `heavy` e mutantes: reduzir `alertDurationMs` ~25% para pressionarem mais rápido.

---

## 7. Fix DEFINITIVO das Ondas de Ataque da Extração Ruidosa (#7)

**Arquivos:** `src/game/systems/EnemyAiSystem.ts`, `src/game/systems/tacticalAiMath.ts`, `src/game/systems/raidPopulation.ts`, `src/shared/extractionAlarm.ts`, `src/shared/reinforcementPlacementMath.ts`.

**Corrigir TODOS os 5 gargalos empilhados descobertos no diagnóstico:**
1. **Congelamento horizontal no ar (`EnemyAiSystem.ts:1622–1661`):** quando `!grounded` (inimigo no meio de um pulo), **NUNCA** executar `body.setVelocityX(0)` por `!probe.groundAhead`! Manter o impulso horizontal do pulo no ar (com leve controle aéreo em direção ao alvo) até aterrissar.
2. **Altura de pulo da IA vs plataformas de 3 tiles (`tacticalAiMath.ts:1435`):** subir `TACTICAL_JUMP.maxHeightPx` de `132` para **`168 px`** (superando os `144 px` de `LADDER_STEP_TILES = 3`), ajustar a velocidade Y de pulo da IA proporcionalmente (`~-860 px/s`), incluir degraus/lajes sólidas navegáveis além de plataformas `metal`, e permitir `verticalTraversal = true` durante `assaultOrder`.
3. **Navegação dentro de corredores `stitch-*` (`tacticalAiMath.ts:763–811`):** fazer `roomTransitionPoint` reconhecer quando `fromRoomId === entry.stitchRoomId` (ou `toRoomId === entry.stitchRoomId`) e calcular a saída correta na altura do piso de `toRoom`, nunca caindo no fallback `toRoom.center` no meio do ar!
4. **Spawn escolhendo o ponto MAIS DISTANTE (`raidPopulation.ts:1099–1110`):** inverter `b.distance - a.distance` para **`a.distance - b.distance`** (escolher o candidato válido **mais próximo** que ainda respeita `>= REINFORCEMENT_MIN_DISTANCE_PX` fora da câmera!).
5. **Matemática Tempo × Velocidade alcançável:**
   * Reduzir `REINFORCEMENT_MIN_DISTANCE_PX` de `650` → **`480 px`** (fora da tela imediata, mas alcançável em poucos segundos).
   * Aplicar **`assaultSpeedMultiplier = 1.65×`** na velocidade de movimento enquanto `runtime.assaultOrder === true` (inimigos **correm** para o alarme de extração!).
   * Adiantar o agendamento das ondas em `extractionAlarm.ts`: Onda 1 aos **`3.0 s`** (`2` inimigos) e Onda 2 aos **`8.5 s`** (`2` inimigos) dentro do alarme de `18 s` (sobrando `15 s` e `9.5 s` — tempo de sobra para percorrer `480–900 px` correndo e chegar no jogador!).
   * Corrigir `combatStep` (`EnemyAiSystem.ts:2284`): passar `targetYMode: 'floor'` para `objective` quando já estiver na sala da extração.
* **Teste de integração obrigatório:** adicionar teste em `tests/` simulando uma extração ruidosa em setor multi-sala com stitch vertical (`144 px`), verificando que os inimigos spawnados pelas ondas **efetivamente cruzam o stitch, sobem a plataforma de 144 px sem congelar no ar e alcançam a sala do ponto de extração dentro da janela de `18 s`**!

---

## 8. Plano de Execução por WPs (OpenCode)

| WP | Escopo / Arquivos | Responsabilidade |
|---|---|---|
| **WP1** | `src/shared/biomes.ts`, `src/shared/items.ts`, `src/shared/weapons.ts`, `src/shared/loot.ts`, `src/shared/inventoryMath.ts`, `src/shared/quickStack.ts` | Remover `prop_crate`/`prop_light_fixture` de `MALL/METRO_FLOOR_PROPS`; corrigir `value` monotônico de armaduras/mochilas; nerfar Pistola; adicionar `weapon_smg` e melhorar `ammo_556`/`ammo_762` em `LOOT_TABLES`; ordenar merge de stacks maior→menor em `addItem`, `mergeInstanceIntoGrid` e `planQuickStack`. |
| **WP2** | `src/shared/combat.ts`, `src/shared/extractionAlarm.ts`, `src/shared/reinforcementPlacementMath.ts`, `src/game/entities/enemies/enemyArchetypes.ts`, `src/game/systems/tacticalAiMath.ts`, `src/game/systems/raidPopulation.ts`, `src/game/systems/EnemyAiSystem.ts` | Fix definitivo dos 5 gargalos das ondas de extração (sem freeze no ar, pulo `168 px`, `roomTransitionPoint` em `stitch-*`, spawn mais próximo válido `>= 480 px`, `assaultSpeedMultiplier = 1.65×`, ondas em `3s`/`8.5s`); fix da FSM do `scavenger` (sem flank no 1º frame, `retreatCooldownMs`, 4 pellets reais de shotgun com `fireRange = 360`) + maior agressividade geral. |
| **WP3** | `src/ui/inventory/StoragePanel.tsx`, `src/ui/inventory/InventoryWorkspace.tsx` | Inverter ordem para `CAIXA` em cima e `MOCHILA` embaixo com separação visual nítida (`accent="amber"` + badge `SAQUE` na Caixa vs `accent="cyan"` na Mochila + divisor). |
| **WP4** | `tests/**` | Atualizar `tests/p3Contract.ts` para `201` entradas (`192` HD 3× + `9` 1×) incluindo `icon_medkit_large`, atualizar testes afetados (novos stats/grids das 7 armas, 2 medkits, desmontagem) e adicionar testes de regressão cobrindo: monotonicidade de desmontagem em todas as famílias, stack maior→menor, `weapon_smg` presente no loot, `item_medkit_large` curando `75 HP`, `scavenger` disparando pellets sem travar em `retreat_cover`/`flank`, e ondas de extração cruzando stitch + plataforma de 144 px até a extração em `< 18 s`. |

---

## 9. Critérios de Aceite

1. Shopping não gera mais caixotes de madeira falsos (`prop_crate`) nem luminárias no chão; cacos de vidro seguem ativos.
2. Ao abrir um container, a `CAIXA` (âmbar) fica em cima e a `MOCHILA` (ciano/frio) embaixo, com separação imediata.
3. Coletar ou fazer `Ctrl + Clique` em empilháveis preenche sempre do maior stack parcial para o menor antes de criar nova pilha.
4. Colete Balístico desmonta para mais material que Armadura Leve; monotonicidade garantida em todas as famílias.
5. Todas as 7 armas seguem exatamente a tabela final aprovada da Seção 5.1 (incluindo Carabina `5.56` `auto` 30 balas `3×2`, Rifle `7.62` `semi` 20 balas dano `34`, Sniper dano `130` `5×1`, Shotgun alcance `720 px` `4×1`); `item_medkit` (`1×1`, stack 2, `+35 HP`) e `item_medkit_large` (`2×1`, stack 1, `+75 HP`, ícone `icon_medkit_large`) funcionam na raid/base/craft/comerciante; `weapon_smg` dropa normalmente e `ammo_556`/`ammo_762` dropam melhor.
6. `scavenger` dispara rajada de 4 pellets de shotgun até `360 px` sem travar em `flank`/`retreat_cover`; IA reage mais rápido e pressiona mais.
7. Ondas de ataque da extração ruidosa cruzam salas/stitches/plataformas e **efetivamente chegam ao ponto de extração** durante os `18 s` do alarme.
8. `npm run typecheck`, `npm run test:run` e `npm run build` com 0 falhas e 0 `skip`; `git status` limpo; commit + `git push origin main`.
