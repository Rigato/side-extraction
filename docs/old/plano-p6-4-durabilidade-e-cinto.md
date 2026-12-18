# Plano P6.4 — Ajuste de Durabilidade de Armas e Paridade Total do Cinto

> **Origem:** Playtest pós-Onda P6 (`6dac06d`)  
> **Responsável pela implementação:** OpenCode (Engenharia de Código e Orquestração — `./src/**` e `./tests/**`)  
> **Arte/Catálogo:** Nenhuma alteração necessária (`icon_belt_*` já são quadrados `1:1` e renderizam melhor em células `1×1`).

---

## Escopo e Objetivos

### 1. Reduzir suavemente o desgaste de durabilidade das armas por uso
* **Problema:** Com `WEAPON_DURABILITY_WEAR_PER_SHOT = 1` e os tetos atuais de `maxDurability` (`110..160`), armas automáticas (`weapon_carbine`, `weapon_smg`) e de alto volume desgastam rápido demais durante uma única incursão.
* **Solução (aditiva e 100% compatível com saves existentes):** Manter `WEAPON_DURABILITY_WEAR_PER_SHOT = 1` e `durability` inteira em `persistence.ts`, aumentando o `maxDurability` das 7 armas em `src/shared/items.ts` (~+40% a +60%, calibrado por cadência/calibre), reduzindo o desgaste percentual por tiro sem eliminar a necessidade de manutenção/reparo:
  | Arma (`id`) | `maxDurability` Atual | `maxDurability` Novo | Variação |
  | :--- | :---: | :---: | :---: |
  | `weapon_pistol` | `110` | **`160`** | `+45%` |
  | `weapon_smg` | `160` | **`240`** | `+50%` |
  | `weapon_shotgun` | `100` | **`140`** | `+40%` |
  | `weapon_carbine` | `130` | **`210`** | `+62%` |
  | `weapon_rifle` | `140` | **`200`** | `+43%` |
  | `weapon_sniper` | `60` | **`85`** | `+42%` |
  | `weapon_grenade_launcher` | `35` | **`50`** | `+43%` |
* **Impacto em saves antigos:** 100% seguro — `rawDurability <= maxDurability` continua válido para qualquer save existente; itens novos/sem `durability` passam a usar o novo teto. Armaduras/capacetes/multitool mantêm seus valores atuais.

### 2. Paridade total do Cinto (`belt`) com a Mochila (`backpack`) no uso e interação de itens
* **Problema raiz encontrado:**
  1. `InventorySystem.useItem(instanceId)` (`src/game/systems/InventorySystem.ts:3970`) busca apenas `this.backpack` e `this.stash`, ignorando `this.beltGrid`. Assim, clicar em **`USAR`** (medkit) ou **`PLANTAR`** (carga explosiva `item_breach_charge`) ou usar granada a partir do cinto falha com `"Item não encontrado no inventário."`.
  2. Em `RaidScene.ts` (`handleQuickUse` ~L3241 e `handleThrowGrenade` ~L3314), há um workaround antigo que tenta mover o item do `belt` para o `backpack` antes de chamar `useItem` — que falha quando a mochila está cheia.
* **Regra canônica:** **Todo item armazenado no Cinto deve ter exatamente o mesmo comportamento de uso/consumo/interação que na Mochila**, mesmo com a mochila 100% cheia (ou sem mochila equipada).
* **Ações obrigatórias:**
  1. Atualizar `InventorySystem.useItem(instanceId)` para localizar o item em `this.backpack`, **`this.beltGrid`** e `this.stash` (na ordem `backpack` → `beltGrid` → `stash`):
     * `stashAvailable` só bloqueia consumo vindo da `stash` (nunca do `beltGrid` em raid).
     * Decrementar `quantity` ou remover da grade de origem (`sourceGrid = backpackEntry ? this.backpack : beltEntry ? this.beltGrid : this.stash`).
     * Chamar `this.commit(backpackEntry !== undefined || beltEntry !== undefined, stashEntry !== undefined || beltEntry !== undefined)` (mantendo persistência/sync do cinto).
  2. Remover o workaround de `moveItem('belt', 'backpack', ...)` em `RaidScene.ts` (`handleQuickUse` e `handleThrowGrenade`) e auditar `TestRoomScene.ts` / `ArenaScene.ts` para o mesmo padrão: chamar `this.inventory.useItem(instanceId)` diretamente mesmo que o item esteja no cinto e a mochila esteja cheia.
  3. Auditar **todos** os outros fluxos de itens no `InventorySystem` e UI (`ItemDetails.tsx`, `InventoryWorkspace.tsx`, `BaseOverlay.tsx`, `ContainerOverlay.tsx`, `TraderPanel.tsx`, `CraftingPanel.tsx`) para garantir paridade completa `belt` = `backpack`:
     * Usar consumíveis e explosivos (`item_medkit`, `item_medkit_large`, `item_grenade`, `item_breach_charge`) direto do cinto (via UI e via atalhos).
     * Equipar vestíveis `1×1` (mochilas, cintos, mods) a partir do cinto (`equipEquipment`, `attachMod`).
     * Desmontar item do cinto (`disassembleItem`), inclusive em campo usando `item_multitool` guardado no cinto.
     * Vender item do cinto no Comerciante, consumir materiais do cinto em Crafting / Reparo / Expansão / Override / Keycard / Arena Pass (`countArenaPasses` e `consumeDefFromGrid` em crafting/reparo/expansão).
     * Garantir que `ItemDetails.tsx` habilita `USAR` / `PLANTAR` / `EQUIPAR` / `DESMONTAR` corretamente quando `selectedContainer === 'belt'`.

### 3. Cintos desequipados ocupam `1×1` no grid
* **Problema:** As 5 mochilas (`equip_backpack_*`) já ocupam `1×1` quando guardadas na stash/mochila/container, mas os 3 cintos (`equip_belt_basic`, `equip_belt_t2`, `equip_belt_t3`) ainda ocupam `2×1` em `src/shared/items.ts`.
* **Solução:** Alterar `grid: { w: 2, h: 1 }` → **`grid: { w: 1, h: 1 }`** para `equip_belt_basic`, `equip_belt_t2` e `equip_belt_t3` em `src/shared/items.ts`.
* **Sanidade:** Garantir que desequipar um cinto para o próprio cinto equipado continua bloqueado (`slot === 'belt' && destination === 'belt'`), mas que um cinto solto `1×1` possa ser guardado normalmente em Stash, Mochila, Container ou até como loot no Cinto equipado.

---

## Critérios de Aceite
1. As 7 armas possuem os novos `maxDurability` calibrados (`160 / 240 / 140 / 210 / 200 / 85 / 50`), mantendo `WEAPON_DURABILITY_WEAR_PER_SHOT = 1` e compatibilidade com saves antigos.
2. Usar `item_medkit`, plantar `item_breach_charge` e lançar `item_grenade` diretamente do **Cinto** funciona tanto pela UI (`USAR`/`PLANTAR`) quanto por atalhos (`G`/quick-use), **mesmo com a mochila 100% cheia ou sem mochila equipada**.
3. Todos os demais fluxos (`equipEquipment`, `attachMod`, `disassembleItem`, `sell`, `crafting`, `repair`, `expansion`, `arenaPass`, `keycard`, `override`) aceitam itens no Cinto com a mesma paridade da Mochila.
4. `equip_belt_basic`, `equip_belt_t2` e `equip_belt_t3` têm `grid: { w: 1, h: 1 }`.
5. Testes unitários/UI atualizados e novos testes cobrindo os 3 itens; `npm run typecheck`, `npm run test:run` e `npm run build` 100% verdes.
