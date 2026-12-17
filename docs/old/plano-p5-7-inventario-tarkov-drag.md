# Plano Conjunto — P5.7: Inventário Drag-and-Drop (Tarkov / Zero Sievert), Loot Integrado, Slots Limpos e Pulo Hookado 1.05

**Data:** 2026-12-16  
**Base de código:** `0fba5ef` (`origin/main`)  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** especificação de UX, contratos de eventos e revisão. **Sem novos assets necessários** (catálogo de 200 entradas inalterado).
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes nos modelos padrão (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`, **sem modo Fast** para economizar cota), validação dos gates (`typecheck`, `test:run`, `build`) e `git push origin main`.

---

## 1. Ajuste Suave do Pulo Quando Hookado

**Arquivo:** `src/game/systems/grappleMath.ts:52`
* Reduzir suavemente `GRAPPLE.releaseJumpMultiplier` de **`1.22`** para **`1.05`** (`vy = -808.5 px/s` ≈ `3.09 tiles` em peso leve, vs `2.81 tiles` do pulo normal — ágil e útil sem ficar apelão).

---

## 2. Ocultar Completamente Slots de Mod Incompatíveis na UI

**Arquivos:** `src/ui/inventory/inventoryViewMath.ts`, `src/ui/inventory/ItemDetails.tsx`.

* **`modSocketViews` (`inventoryViewMath.ts:1409–1511`):** omitir da lista retornada qualquer slot onde `!supported && !mod` (não gerar cards/badges `'N/A'` desabilitados; manter apenas quando `!supported && mod` para permitir desacoplar mod legado).
* **`ItemDetails.tsx`:**
  * Cabeçalho `WeaponBench` (`L277–279`): usar `/${bench?.supportedSlotCount ?? socketViews.length} MODS` em vez de `/5 MODS`.
  * Mini-badges e cards de socket (`L321–439`): renderizar apenas os slots suportados retornados em `socketViews`.
  * `modHint` (`L580–586`): comparar contra `supportedSlotCount`.
  * Bloco `ACOPLAR NA ARMA ATIVA` (`L784–839`): filtrar `EQUIP_SLOT_ORDER` por `weaponAllowsSlot(equippedWeapon, slot)` — zero botões `'N/A'` desabilitados.

---

## 3. Extensões Aditivas de Backend para Drag-and-Drop Total

**Arquivos:** `src/shared/events.ts`, `src/game/systems/InventorySystem.ts`, `src/game/entities/Container.ts`, `src/ui/hooks/useInventory.ts`, `src/ui/hooks/useContainer.ts`.

Todas as extensões abaixo são **100% aditivas** (preservam retrocompatibilidade com chamadas atuais):
1. **`cmd:unequipWeapon`:** `{ slot?: WeaponSlotIndex; to?: ContainerId; x?: number; y?: number }` — quando `to`/`x`/`y` forem informados, tenta posicionar na célula destino exata (com fallback `autoPlace` se omitidos), validando espaço e peso.
2. **`cmd:unequipEquipment`:** `{ slot: EquipmentSlotId; to?: ContainerId; x?: number; y?: number }` — idem para armadura, capacete, cinto e mochila.
3. **`cmd:attachMod`:** `{ instanceId: string; slot: EquipSlot; weaponSlot?: WeaponSlotIndex }` — permite acoplar diretamente na arma selecionada (`weaponSlot`) sem precisar trocar a arma ativa antes.
4. **`cmd:detachMod`:** `{ slot: EquipSlot; weaponSlot?: WeaponSlotIndex; to?: ContainerId; x?: number; y?: number }` — desacopla o mod da arma selecionada diretamente para `backpack` ou `stash` na célula `(x, y)` onde o jogador soltou.
5. **`cmd:dropMod` (novo):** `{ slot: EquipSlot; weaponSlot?: WeaponSlotIndex }` — na raid (`!stashAvailable`), desacopla o mod e emite `inventory:itemDropped` (cai no chão aos pés do jogador); na Base, descarta permanentemente.
6. **Equipar / Desequipar direto entre Caixa (Container) e `EquipmentStrip`:**
   * **`cmd:equipFromContainer`:** `{ instanceId: string; weaponSlot?: WeaponSlotIndex; equipmentSlot?: EquipmentSlotId }` — retira a arma ou vestível da caixa e equipa diretamente no slot do `EquipmentStrip` (se o slot já estiver ocupado, devolve o item anterior para a caixa ou mochila de forma atômica, respeitando limite de peso).
   * **`cmd:unequipToContainer`:** `{ kind: 'weapon'; slot: WeaponSlotIndex; x?: number; y?: number } | { kind: 'equipment'; slot: EquipmentSlotId; x?: number; y?: number }` — permite arrastar arma/equipamento vestido diretamente para dentro da caixa aberta.

---

## 4. Drag-and-Drop Completo Estilo Tarkov / Zero Sievert

**Arquivos:** `src/ui/equipment/EquipmentSlotCard.tsx`, `src/ui/equipment/EquipmentStrip.tsx`, `src/ui/inventory/InventoryWorkspace.tsx`, `src/ui/inventory/ItemDetails.tsx`, `src/ui/inventory/usePointerDrag.ts`.

### 4.1 Arrastar para Equipar e Desequipar (`EquipmentStrip` ↔ Grades)
* Adicionar `data-drop-weapon-slot={0|1}` e `data-drop-equipment-slot={'armor'|'helmet'|'belt'|'backpack'}` em `EquipmentSlotCard.tsx`.
* Permitir iniciar drag (`onPointerDown` → `pointerDrag.beginDrag`) a partir de qualquer slot preenchido do `EquipmentStrip`.
* **Soltar no `EquipmentStrip`:**
  * Item vindo de `backpack`/`stash`: dispara `cmd:equipWeapon({ instanceId, slot })` ou `cmd:equipEquipment({ instanceId })`.
  * Item vindo de `container` (Caixa): dispara `cmd:equipFromContainer(...)`.
  * Destaque visual (borda ciano/âmbar) no slot compatível durante o hover do drag.
* **Soltar item vindo do `EquipmentStrip` em `backpack` / `stash` / `container`:**
  * Dispara `cmd:unequipWeapon({ slot, to, x, y })`, `cmd:unequipEquipment({ slot, to, x, y })` ou `cmd:unequipToContainer(...)`.
* Manter os botões `EQUIPAR`/`DESEQUIPAR` no `ItemDetails` como fallback acessível/gamepad.

### 4.2 Drag de Mods na Arma SEM Deselecionar a Arma (Clique Seco vs Arrastar)
* **Clique seco (`< 4 px`) em um mod:** `onClick` dispara normalmente e seleciona o mod para inspecionar suas estatísticas no `ItemDetails`.
* **Clicar e arrastar (`>= 4 px`) em um mod enquanto uma arma está selecionada:**
  * **NÃO altera `selection`** — a arma continua selecionada no painel direito com seus sockets de mod visíveis!
  * Os sockets compatíveis no `WeaponBench` expõem `data-drop-mod-slot={slot}` e acendem em destaque durante o hover do drag.
  * Soltar o mod sobre o socket compatível dispara `cmd:attachMod({ instanceId, slot, weaponSlot })` **mantendo a arma selecionada**.
  * Ao soltar um item em grade durante `handleDrop`, se a seleção atual era uma arma e o item arrastado era um mod, também preservar a seleção da arma quando apropriado.
* **Desacoplar mod por drag:** cada socket ocupado no `WeaponBench` também inicia drag (`onPointerDown`); soltar em `backpack`/`stash` dispara `cmd:detachMod({ slot, weaponSlot, to, x, y })` mantendo a arma selecionada; soltar fora da UI na raid dispara `cmd:dropMod`.

### 4.3 Arrastar para FORA da UI do Inventário = Dropar no Chão (na Raid)
* Durante a raid (`!stashAvailable`), passar `frameRef` do `TerminalFrame` (de `InventoryOverlay` e `ContainerOverlay`) para `InventoryWorkspace`.
* Ao soltar (`pointerup`) fora do retângulo/DOM de `frameRef.current`:
  * Origem `backpack` ou `belt` → `cmd:discardItem({ from, instanceId })` (cai no chão na raid!).
  * Origem `weaponSlot` → `cmd:dropEquippedWeapon({ slot })`.
  * Origem `equipmentSlot` → `cmd:dropEquippedEquipment({ slot })` (se mochila/cinto tiverem itens, larga tudo aos pés do jogador com toast claro, recolhível com `E`).
  * Origem `modSocket` → `cmd:dropMod({ slot, weaponSlot })`.
* **Feedback visual no ghost do drag:** quando o cursor estiver fora da moldura do inventário durante uma raid, exibir no ghost uma tag visível **`LARGAR NO CHÃO`** em âmbar/vermelho.

---

## 5. Container na Raid Abre Toda a UI de Inventário do Jogador (Tarkov / Zero Sievert)

**Arquivos:** `src/ui/container/ContainerOverlay.tsx`, `src/ui/inventory/InventoryWorkspace.tsx`.

* Refatorar `ContainerOverlay.tsx` para atuar como casca (`TerminalFrame`) que renderiza o **`InventoryWorkspace` completo** (com `vitals` HP/Estamina via `useGameState()`, `OperatorPreview`, `EquipmentStrip`, `PetSafePanel` se `petUnlocked`, `Cinto`, `Mochila`, `ItemDetails`/`WeaponBench` e `allowUse={true}` para usar Medkit sem fechar a caixa!) + o painel da **`CAIXA` (Container)** integrado no slot onde ficaria a Stash (indisponível na raid).
* Estender o drag-and-drop e o `Ctrl + Clique` fast-move do `InventoryWorkspace` para incluir a origem/destino `'container'` (`[data-drop-grid="container"]`), permitindo:
  * Arrastar Caixa ↔ Mochila ↔ `EquipmentStrip` (equipando armas/coletes/mochilas direto da caixa!).
  * Arrastar qualquer item do operador para fora da moldura para largar no chão.
  * Inspecionar itens da caixa no `ItemDetails` unificado.

---

## 6. Plano de Execução por WPs (OpenCode)

| WP | Escopo / Arquivos | Responsabilidade |
|---|---|---|
| **WP1** | `src/game/systems/grappleMath.ts`, `src/shared/events.ts`, `src/game/systems/InventorySystem.ts`, `src/game/entities/Container.ts` | `releaseJumpMultiplier = 1.05`; extensões aditivas de `unequipWeapon`, `unequipEquipment`, `attachMod`, `detachMod`, novo `cmd:dropMod` e comandos `cmd:equipFromContainer` / `cmd:unequipToContainer`. |
| **WP2** | `src/ui/inventory/inventoryViewMath.ts`, `src/ui/inventory/ItemDetails.tsx`, `src/ui/equipment/EquipmentSlotCard.tsx`, `src/ui/equipment/EquipmentStrip.tsx` | Omitir 100% dos slots de mod incompatíveis (`N/A`); adicionar drag source e drop targets (`data-drop-weapon-slot`, `data-drop-equipment-slot`, `data-drop-mod-slot`) no `EquipmentStrip` e `WeaponBench`. |
| **WP3** | `src/ui/inventory/InventoryWorkspace.tsx`, `src/ui/inventory/InventoryOverlay.tsx`, `src/ui/container/ContainerOverlay.tsx`, `src/ui/hooks/useInventory.ts`, `src/ui/hooks/useContainer.ts` | Integrar `containerState` dentro do `InventoryWorkspace` completo em `ContainerOverlay`; implementar drag-to-equip/unequip, drag de mod preservando seleção da arma (clique seco seleciona mod vs arrastar mantém arma), e drag-outside-frame = largar no chão na raid com selo visual no ghost. |
| **WP4** | `tests/**` | Atualizar testes afetados (`grappleMath.test.ts`, `ContainerOverlay.test.tsx`, `ItemDetails.test.tsx`, `InventoryWorkspace.test.tsx`) e adicionar testes cobrindo: slots `N/A` omitidos, drag equip/unequip, drag mod sem perder seleção da arma, drag-to-ground fora do modal e loot com UI completa no `ContainerOverlay`. |

---

## 7. Critérios de Aceite

1. `GRAPPLE.releaseJumpMultiplier === 1.05`.
2. Pistola exibe apenas 3 slots de mod (`muzzle`, `optic`, `magazine`), Shotgun 4, Sniper 4, Lança-Granadas 2 — zero slots `'N/A'` desabilitados na UI.
3. Arrastar arma/armadura/capacete/cinto/mochila para o `EquipmentStrip` equipa; arrastar do `EquipmentStrip` para mochila/stash/caixa desequipa na célula solta.
4. Com uma arma selecionada, clicar e arrastar um mod acopla no socket da arma **sem** deselecionar a arma; um clique seco (`< 4px`) no mod o seleciona normalmente para ver stats. Arrastar mod do socket para a grade desacopla.
5. Na raid, arrastar qualquer item/arma/equipamento/mod para fora da moldura do inventário larga no chão aos pés do jogador (com selo `LARGAR NO CHÃO` no ghost).
6. Abrir um container na raid exibe toda a UI do operador (`EquipmentStrip`, Vitais, Mochila, Cinto, `ItemDetails`) lado a lado com a Caixa, permitindo equipar direto da caixa e arrastar livremente.
7. `npm run typecheck`, `npm run test:run` e `npm run build` com 0 falhas e 0 `skip`; `git status` limpo; commit + `git push origin main`.
