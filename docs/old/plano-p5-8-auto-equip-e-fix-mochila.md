# Plano Conjunto — P5.8: Auto-Equip de Mochila/Equipamentos do Chão e no `Ctrl+Clique` + Fix de Mochila Desaparecendo na Grade Fantasma

**Data:** 2026-12-16  
**Base de código:** `a908cc2` (`origin/main`)  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** diagnóstico cirúrgico e especificação. **Sem novos assets necessários.**
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes nos modelos padrão (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`, **sem modo Fast**), validação dos gates (`typecheck`, `test:run`, `build`) e `git push origin main`.

---

## 1. Diagnóstico Cirúrgico dos 2 Bugs

1. **Não consegue pegar mochila do chão quando o slot de mochila está vazio:**
   * Em `InventorySystem.tryAddLoot` / `tryAddLootInstance`, o auto-equip em slot vazio só existe para `category === 'weapon'`.
   * Quando o jogador larga a mochila no chão (`equipment.backpack === null`) e tenta coletar uma mochila (ou armadura/capacete/cinto) do chão com `E`, `tryAddLoot` retorna `no_backpack` antes de verificar se o slot correspondente (`equipment[slot]`) está livre.
2. **BUG CRÍTICO — `Ctrl + Clique` na mochila dentro do Container quando `equipment.backpack === null` faz a mochila SUMIR:**
   * Quando o jogador desequipa/arrasta a mochila para o Container, `this.equipment.backpack` vira `null` e a UI esconde a grade da mochila — **porém `this.backpack` em memória ainda mantém uma grade vazia** (`width × height`).
   * Ao fazer `Ctrl + Clique` na mochila dentro do Container, `Container.moveContainerItem('toBackpack', ...)` (`src/game/entities/Container.ts:779`) lê `port.getBackpackGrid()`, encaixa a mochila dentro dessa **grade fantasma oculta** e remove a mochila do Container via `swapBackpackGrid()` (que não valida `this.equipment.backpack !== null`). Resultado: a mochila some no limbo!

---

## 2. Especificação das Correções

### 2.1 Auto-Equip de Equipamento (Mochila, Armadura, Capacete, Cinto) ao Coletar do Chão
**Arquivos:** `src/game/systems/InventorySystem.ts`, `src/game/systems/LootSystem.ts`.
* Em `tryAddLoot` / `tryAddLootInstance`:
  * **Antes** de rejeitar por `!this.equipment.backpack` ou `no_space`:
    1. Se `def.category === 'equipment'` e `this.equipment[def.equipment.slot] === null`: validar peso com o novo equipamento vestido (incluindo o bônus de capacidade de carga da própria mochila/cinto!) e **equipar automaticamente no slot vazio**, preservando `durability`.
       * Quando `slot === 'backpack'`: equipar `this.equipment.backpack = instance` e redimensionar `this.backpack` para `{ width: grid.w, height: grid.h, items: [] }`.
       * Quando `slot === 'belt'`: equipar `this.equipment.belt = instance` e criar `this.beltGrid` vazio com `beltSlots`.
       * Emitir toast claro (`"Equipado: ${name}."`) e `this.commit(true, false)`.
    2. Se `def.category === 'weapon'` e houver slot de arma livre (`weapons[0] === null` ou `weapons[1] === null`): manter o auto-equip em slot livre mesmo quando `!this.equipment.backpack`.
  * Somente se o slot correspondente já estiver ocupado (ou não for equipamento/arma) tentar colocar na mochila (se `this.equipment.backpack !== null`) ou no cinto (`1×1`).

### 2.2 Blindagem Contra Grade Fantasma (`equipment.backpack === null`)
**Arquivos:** `src/game/systems/InventorySystem.ts`, `src/game/entities/Container.ts`.
* Em `InventorySystem.swapBackpackGrid`: se `this.equipment.backpack === null` e `nextGrid.items.length > 0`, **recusar imediatamente** (`return false`) — nunca permitir itens numa grade fantasma sem mochila equipada!
* Em `Container.ts` (`BackpackGridPort` + `moveContainerItem`):
  * Expor `hasEquippedBackpack?: () => boolean` (ou `getEquipmentState`) na porta.
  * Em `moveContainerItem('toBackpack', instanceId)`:
    * Se o item for equipamento (`def.category === 'equipment'`) e o slot correspondente estiver vazio, ou se `!hasEquippedBackpack` e o item for equipamento/arma com slot vazio, delegar para `equipFromContainer`!
    * Se `!hasEquippedBackpack` e o item **não** puder ser equipado em slot livre, recusar com toast claro (`"Equipe uma mochila antes de guardar itens."`) sem remover o item do container!

### 2.3 `Ctrl + Clique` Equipa Automaticamente Quando o Slot Correspondente Está Vazio (Container e Stash)
**Arquivos:** `src/ui/inventory/InventoryWorkspace.tsx`.
* Em `handleFastMove(source, instanceId)` (`InventoryWorkspace.tsx:1602+`):
  * Quando `source === 'container'` (Caixa) ou `source === 'stash'` (Stash na Base):
    * **Se `def.category === 'equipment'` e `state.loadout.equipment[def.equipment.slot] === null`:**
      * `source === 'container'` → chama `containerCommands.equipFromContainer({ instanceId, equipmentSlot: def.equipment.slot })`!
      * `source === 'stash'` → chama `inventoryCommands.equipEquipment(instanceId)`!
    * **Se `def.category === 'weapon'` e houver slot de arma vazio (`weapons[0] === null` ou `weapons[1] === null`):**
      * `source === 'container'` → chama `containerCommands.equipFromContainer({ instanceId, weaponSlot: emptySlot })`!
      * `source === 'stash'` → chama `inventoryCommands.equipWeapon(instanceId, emptySlot)`!
    * Caso contrário (slot já ocupado ou item comum): segue o fluxo normal `Caixa ↔ Mochila` ou `Stash ↔ Mochila` — porém, se `source === 'container'` e `state.loadout.equipment.backpack === null`, exibe aviso claro (`"Equipe uma mochila antes de guardar itens."`) em vez de chamar `planFastContainerMove` contra a grade fantasma!

---

## 3. Plano de Execução por WPs (OpenCode)

| WP | Escopo / Arquivos | Responsabilidade |
|---|---|---|
| **WP1** | `src/game/systems/InventorySystem.ts`, `src/game/entities/Container.ts` | Auto-equip de `equipment` (mochila, armadura, capacete, cinto) e `weapon` no `tryAddLoot`/`tryAddLootInstance` quando o slot estiver vazio (mesmo sem mochila equipada); blindagem contra grade fantasma em `swapBackpackGrid` e `Container.moveContainerItem`. |
| **WP2** | `src/ui/inventory/InventoryWorkspace.tsx` | Atualizar `handleFastMove` (`Ctrl + Clique`) em `container` e `stash` para equipar automaticamente armas e equipamentos cujo slot correspondente esteja vazio, e bloquear fast-move de itens comuns para mochila quando `equipment.backpack === null`. |
| **WP3** | `tests/**` | Adicionar testes de regressão cobrindo: (a) dropar mochila na raid e pegar a mesma ou outra mochila do chão equipando automaticamente no slot vazio; (b) arrastar mochila para container + `Ctrl + Clique` na mochila dentro do container equipa de volta sem sumir; (c) `swapBackpackGrid` recusa itens quando `equipment.backpack === null`; (d) `Ctrl + Clique` em equipamento/arma com slot vazio na Stash e no Container equipa automaticamente. |

---

## 4. Critérios de Aceite

1. Largar a mochila no chão na raid e apertar `E` na mesma mochila ou em outra mochila no chão **equipa automaticamente** no slot de mochila (redimensionando a grade corretamente).
2. Arrastar a mochila equipada para um Container e dar `Ctrl + Clique` nela **equipa a mochila de volta** (nunca desaparece!).
3. `Ctrl + Clique` em qualquer equipamento (`armor`, `helmet`, `belt`, `backpack`) ou arma dentro de um Container ou Stash, quando o slot correspondente está vazio, **equipa automaticamente**.
4. `swapBackpackGrid` nunca aceita itens quando `equipment.backpack === null`.
5. `npm run typecheck`, `npm run test:run` e `npm run build` com 0 falhas e 0 `skip`; `git status` limpo; commit + `git push origin main`.
