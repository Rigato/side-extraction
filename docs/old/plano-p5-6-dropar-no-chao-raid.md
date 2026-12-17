# Plano Conjunto — P5.6: Dropar Itens, Armas e Mochilas no Chão na Raid

**Data:** 2026-12-16  
**Base de código:** `770bd23` (`origin/main`)  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** especificação de produto/UX e contratos de eventos. **Sem novos assets necessários** (todos os sprites/fallbacks de pickup no chão já existem no catálogo de 200 entradas).
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes (**DeepSeek V4.1 Flash Fast no nível `high`**, conforme instrução explícita do usuário para esta sessão), validação dos gates (`typecheck`, `test:run`, `build`) e `git push origin main`.

---

## 1. Objetivo e Regras de Produto

Resolver as 3 fricções de gerenciamento de equipamento durante a incursão com uma mecânica unificada estilo *Escape from Tarkov*: **dropar itens, armas equipadas e equipamentos vestidos diretamente no chão durante a raid**, podendo recolhê-los depois com `E` sem perder mods nem durabilidade.

### 1.1 Itens "Descartados" do Inventário na Raid Caem no Chão (#3)
* **Na Base (`stashAvailable === true`):** `discardItem` mantém o comportamento atual de **descarte permanente** (destrói o item da Mochila, Cinto ou Stash após confirmação de 2 cliques).
* **Na Raid (`stashAvailable === false`):**
  * Chamar `discardItem` (de `backpack` ou `belt`) **não destrói o item**: remove a instância da grade, atualiza peso/estado e emite o novo evento `inventory:itemDropped` com a instância completa (`defId`, `quantity`, `durability`, `mods`).
  * A `RaidScene` / `LootSystem` escuta `inventory:itemDropped` e spawna o `LootPickup` no chão aos pés do jogador usando `resolveDropPosition(player.x, player.y, solids)` (com pequeno spread horizontal se vários itens forem largados juntos).
  * Toast na raid: `"Largado no chão: ${name} ×${quantity}."` (em vez de `"Descartado"`).
  * Na UI (`ItemDetails.tsx`): durante a raid (`!stashAvailable`), o rótulo do botão muda de `DESCARTAR` para **`LARGAR NO CHÃO`** (sem aviso assustador de "descarte permanente" na raid, já que o item cai no chão e pode ser recolhido!).

### 1.2 Descartar / Largar Arma Equipada no Chão (#1)
* **Problema atual:** `unequipWeapon` só move a arma equipada para a mochila; se a arma for grande (ex.: Shotgun `4×2`, Rifle `4×2`, Sniper `5×2`) e a mochila for pequena (ex.: Pochete `3×3`), o jogador fica sem nenhuma forma de soltar a arma na raid.
* **Solução:**
  * Novo comando aditivo no Event Bus (`src/shared/events.ts`): `'cmd:dropEquippedWeapon': { slot: WeaponSlotIndex }`.
  * Em `InventorySystem.dropEquippedWeapon(slot)`:
    * Remove a arma do slot `weapons[slot]`, atualiza `activeIndex` via `resolveActiveIndex`, recalcula peso carregado e commita.
    * **Na Raid (`!stashAvailable`):** emite `inventory:itemDropped` com a **instância completa da arma (preservando `durability` e todos os `mods` acoplados!)** e exibe toast `"Arma largada no chão: ${name}."`.
    * **Na Base (`stashAvailable`):** se acionado na Base (confirmação de 2 cliques), descarta permanentemente com toast `"Descartado: ${name}."`.
  * Na UI (`ItemDetails.tsx` / `InventoryWorkspace.tsx`): ao selecionar uma arma equipada durante a raid, exibir botão **`LARGAR NO CHÃO`** ao lado de `DESEQUIPAR` (funciona mesmo quando a arma não cabe na mochila!).
  * Se o jogador clicar em `DESEQUIPAR` na raid sem espaço na mochila, atualizar o toast para orientar: `"Sem espaço na mochila — use LARGAR NO CHÃO para soltar a arma."`.

### 1.3 Desequipar / Largar Mochila (e Demais Equipamentos Vestidos) na Raid (#2)
* **Problema atual:** `unequipEquipment('backpack')` (`InventorySystem.ts:1555–1625`) nunca grava a mochila na própria grade e exige `stashAvailable === true`, tornando impossível desequipar a mochila durante uma raid.
* **Solução:**
  * Novo comando aditivo no Event Bus: `'cmd:dropEquippedEquipment': { slot: EquipmentSlotId }`.
  * **`unequipEquipment('backpack')` na Raid (`!stashAvailable`):**
    * Se a mochila estiver **vazia**: em vez de recusar por stash travada, **larga a mochila no chão** (`inventory:itemDropped`), seta `equipment.backpack = null` (operador continua com `14 kg` de capacidade base) e exibe toast `"Mochila largada no chão: ${name}."`.
    * Se a mochila tiver itens dentro: mantém o aviso `"Esvazie a mochila antes de desequipar ou use LARGAR NO CHÃO."`.
  * **`dropEquippedEquipment(slot)` na Raid (`!stashAvailable`):**
    * Disponível para **qualquer** slot vestível (`armor`, `helmet`, `belt`, `backpack`) via botão **`LARGAR NO CHÃO`** no `ItemDetails.tsx`.
    * **Regra especial para `backpack` com conteúdo (Tarkov backpack drop):** se o jogador confirmar `LARGAR NO CHÃO` numa mochila que contém itens, o sistema esvazia e emite `inventory:itemDropped` para **a mochila E cada item que estava dentro dela** (espalhados horizontalmente aos pés do jogador via `resolveDropPosition`), deixando `equipment.backpack = null` e `backpack.items = []`. Assim o jogador pode largar uma mochila pesada no chão antes de um combate e voltar depois para recolher tudo!
    * **Mesma regra para `belt` com conteúdo:** larga o cinto e seus itens `1×1` no chão, esvaziando `beltGrid` e `equipment.belt = null`.
    * Para `armor` e `helmet`: larga a peça no chão preservando `durability` exata.

### 1.4 Preservação de `durability` e `mods` ao Dropar e Recolher do Chão (Anti-Exploit & Qualidade)
* **Crítico:** hoje `LootPickup` (`src/game/entities/LootPickup.ts`) e `InventorySystem.tryAddLoot` (`src/game/systems/InventorySystem.ts`) só carregam `{ defId, quantity }`.
* Se um jogador largar no chão uma arma com mods (ex.: supressor + optic) ou um colete com durabilidade `42/135` e recolher com `E`, ele **NÃO pode** perder os mods nem receber durabilidade restaurada para `100%`!
* **Correção:**
  * Estender `LootPickup` / `LootSystem` com suporte opcional a `droppedInstance?: ItemInstance` (ou `durability` + `mods` preservados no pickup).
  * Adicionar em `InventorySystem` suporte em `tryAddLoot` (ou `tryAddLootInstance(instance: ItemInstance)`) para preservar `durability` e `mods` ao recolher um pickup dropado (inclusive no auto-equip de arma em slot livre da P5.4!).

---

## 2. Plano de Execução por WPs (OpenCode)

| WP | Escopo / Arquivos | Responsabilidade |
|---|---|---|
| **WP1** | `src/shared/events.ts`, `src/game/systems/InventorySystem.ts` | Adicionar eventos `'cmd:dropEquippedWeapon'`, `'cmd:dropEquippedEquipment'` e `'inventory:itemDropped'`; atualizar `discardItem` para emitir `inventory:itemDropped` quando `!stashAvailable`; implementar `dropEquippedWeapon` e `dropEquippedEquipment` (incluindo drop de mochila/cinto com conteúdo); atualizar `unequipEquipment('backpack')` vazia na raid para largar no chão; preservar `durability` e `mods` ao coletar instância dropada (`tryAddLootInstance`). |
| **WP2** | `src/game/entities/LootPickup.ts`, `src/game/systems/LootSystem.ts`, `src/game/scenes/RaidScene.ts` | Estender `LootPickup` e `LootSystem` para aceitar e spawnar instâncias dropadas preservando `durability` e `mods` (usando `resolveDropPosition` com spread horizontal quando vários itens caem juntos) e conectar `inventory:itemDropped` em `RaidScene.ts` (e `TestRoomScene.ts` se aplicável). |
| **WP3** | `src/ui/inventory/inventoryCommands.ts` (ou equivalente), `src/ui/inventory/InventoryWorkspace.tsx`, `src/ui/inventory/ItemDetails.tsx` | Expor `LARGAR NO CHÃO` no `ItemDetails.tsx` durante a raid para itens de grade (`discardItem`), armas equipadas (`cmd:dropEquippedWeapon`) e equipamentos vestidos (`cmd:dropEquippedEquipment`, com confirmação de 2 cliques quando mochila/cinto tiverem itens dentro). |
| **WP4** | `tests/**` | Atualizar testes afetados e adicionar suíte dedicada cobrindo: descarte na raid gera `inventory:itemDropped` (enquanto na Base destrói); largar arma grande equipada sem espaço na mochila; desequipar/largar mochila vazia e mochila cheia na raid; preservar `durability` e `mods` no ciclo dropar → recolher (inclusive via auto-equip em slot livre). |

---

## 3. Critérios de Aceite

1. Na raid, descartar um item da mochila/cinto faz ele aparecer no chão aos pés do jogador e pode ser recolhido com `E`. Na Base, descartar continua sendo destruição permanente.
2. Na raid, é possível largar no chão uma arma equipada (mesmo uma Sniper `5×2` ou Rifle `4×2` usando Pochete `3×3`) via botão `LARGAR NO CHÃO`; ao recolher do chão, ela mantém exatamente seus `mods` e `durability`.
3. Na raid, é possível desequipar/largar a mochila (vazia vai direto ao chão; cheia larga mochila + itens espalhados no chão após confirmação), mantendo a capacidade base de `14 kg`.
4. `npm run typecheck`, `npm run test:run` e `npm run build` com 0 falhas e 0 `skip`; `git status` limpo; commit descritivo + `git push origin main`.
