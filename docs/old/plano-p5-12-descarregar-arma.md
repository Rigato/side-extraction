# Plano Conjunto — P5.12: Descarregar Munição de Armas + Persistência Real do Carregador

**Data:** 2026-12-17  
**Base de código:** `3016d98` (`origin/main`)  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** diagnóstico arquitetural, especificação anti-exploit e revisão. **Sem novos assets necessários** (catálogo de 211 entradas inalterado).
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes nos modelos padrão (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`, **sem modo Fast**), validação dos gates (`typecheck`, `test:run`, `build`) e `git push origin main`.

---

## 1. Diagnóstico Atual e Requisito Anti-Exploit

* Hoje (`src/game/systems/WeaponSystem.ts:485–497`), `ammoInMagazine` existe apenas num `Map` volátil em memória durante a raid, e toda arma que entra em cena nasce com `ammoInMagazine: stats.magazineSize` (carregador cheio).
* **Sem persistir `ammoInMagazine` no `ItemInstance`**, permitir descarregar uma arma criaria um exploit de munição infinita (descarrega → guarda na Stash / inicia nova raid → arma volta cheia!).
* Além disso, em `WeaponSystem.ts:218–219`, ao desacoplar `mod_extended_mag` com mais balas que o `magazineSize` base, o excesso era simplesmente cortado/perdido.

---

## 2. Especificação da Solução

### 2.1 Campo Aditivo `ammoInMagazine?: number` em `ItemInstance`
**Arquivos:** `src/shared/items.ts`, `src/shared/persistence.ts`, `src/game/entities/LootPickup.ts`, `src/game/systems/LootSystem.ts`, `src/game/systems/WeaponSystem.ts`.

1. **`ItemInstance` (`src/shared/items.ts`):** adicionar campo opcional `ammoInMagazine?: number` (apenas para `category === 'weapon'`).
2. **Validação/migração (`src/shared/persistence.ts`):**
   * Aditivo e retrocompatível: saves antigos sem o campo continuam 100% válidos (`undefined` = carregador cheio no 1º uso).
   * Quando presente, deve ser inteiro `>= 0` (e `<=` capacidade efetiva da arma com seus mods, com tolerância defensiva no parse).
   * Preservar `ammoInMagazine` em todos os `cloneInstance`, `LootPickup` (ao dropar no chão e recolher) e transferências de `Container`.
3. **Sincronização com `WeaponSystem.ts`:**
   * Em `createRuntime`: ler `equipped.ammoInMagazine ?? stats.magazineSize` (clamped em `[0, stats.magazineSize]`).
   * A cada **tiro disparado**, **recarga concluída** ou **descarregamento**, atualizar `ammoInMagazine` na instância real da arma via `InventorySystem` (para refletir imediatamente na UI e no save!).
   * Se `ammoInMagazine` for alterado externamente (ex.: jogador clicou em `DESCARREGAR` com o inventário aberto), sincronizar o `WeaponRuntimeState` da arma (zerando/ajustando `state.ammoInMagazine` e cancelando reload pendente).

### 2.2 Comando `'cmd:unloadWeapon'` e `InventorySystem.unloadWeapon`
**Arquivos:** `src/shared/events.ts`, `src/game/systems/InventorySystem.ts`, `src/ui/hooks/useInventory.ts`.

* **Evento (`src/shared/events.ts`):**
  ```ts
  'cmd:unloadWeapon':
    | { readonly source: 'weaponSlot'; readonly slot: WeaponSlotIndex }
    | { readonly source: ContainerId; readonly instanceId: string };
  ```
* **Helper puro `ammoItemIdForType(ammoType: AmmoType): ItemId`** (`'9mm' → 'ammo_9mm'`, `'12g' → 'ammo_12g'`, `'5.56' → 'ammo_556'`, `'7.62' → 'ammo_762'`, `'40mm' → 'ammo_40mm'`).
* **Regras de `InventorySystem.unloadWeapon(target)`:**
  1. Funciona para **qualquer arma**: equipada (slot 0 ou 1, ativa ou inativa), na **Mochila**, ou na **Stash** (na Base).
  2. Determina `currentAmmo` (usando `instance.ammoInMagazine ?? effectiveStats.magazineSize`). Se `currentAmmo <= 0`, exibe toast `"Carregador já está vazio."` e retorna `false`.
  3. Transfere `currentAmmo` unidades de `ammoDefId` (usando o empilhamento maior→menor já existente!):
     * **Na Raid (`!stashAvailable`):** tenta **Mochila** (se equipada) → fallback **Cinto** (`1×1`), respeitando limite de peso.
     * **Na Base (`stashAvailable`):** se a arma estiver na Stash, tenta **Stash → Mochila**; se estiver equipada ou na Mochila, tenta **Mochila → Cinto → Stash**.
  4. **Descarga parcial segura (nunca perde bala!):**
     * Se couber apenas parte das balas (por espaço ou peso), transfere exatamente `unloaded` unidades, atualiza `instance.ammoInMagazine = currentAmmo - unloaded` e exibe toast `"Descarregado: ${unloaded}× ${ammoName} (restam ${remaining} no carregador)."`.
     * Se couber `0` unidades, recusa sem alterar o carregador e exibe toast informando falta de espaço/peso.
  5. **Ao desacoplar `mod_extended_mag` (`detachMod`):** se a arma tiver `ammoInMagazine > newMagazineSize`, devolver automaticamente o excedente (`ammoInMagazine - newMagazineSize`) para a Mochila/Cinto/Stash (ou recusar/avisar se não couber) em vez de evaporar balas!

### 2.3 UI de Inspeção da Arma (`ItemDetails.tsx` + `InventoryWorkspace.tsx`)
**Arquivos:** `src/ui/inventory/ItemDetails.tsx`, `src/ui/inventory/InventoryWorkspace.tsx`.

* Em `ItemDetails.tsx`, para qualquer arma selecionada (equipada, na mochila ou na stash):
  * Exibir claramente **`CARREGADOR`: `${currentAmmo} / ${magazineSize}`** (com o nome do calibre, ex. `9mm`).
  * Exibir botão **`DESCARREGAR (${currentAmmo}× ${calibre})`** quando `currentAmmo > 0` (em destaque ciano/âmbar discreto; oculto ou desabilitado como `CARREGADOR VAZIO` quando `0`).
  * 1 clique dispara `inventoryCommands.unloadWeapon(...)` — atualizando o contador do carregador e o stack de munição na grade em tempo real!

---

## 3. Plano de Execução por WPs (OpenCode)

| WP | Escopo / Arquivos | Responsabilidade |
|---|---|---|
| **WP1** | `src/shared/items.ts`, `src/shared/events.ts`, `src/shared/persistence.ts`, `src/shared/weapons.ts` | Campo aditivo `ammoInMagazine?: number` em `ItemInstance` + validação/round-trip retrocompatível em `parseSave`/`serializeSave`; helper `ammoItemIdForType`; comando `'cmd:unloadWeapon'` em `events.ts`. |
| **WP2** | `src/game/systems/InventorySystem.ts`, `src/game/systems/WeaponSystem.ts`, `src/game/entities/LootPickup.ts`, `src/game/systems/LootSystem.ts`, `src/game/entities/Container.ts` | Implementar `InventorySystem.unloadWeapon` (suportando arma equipada, na mochila e na stash + descarga parcial segura + devolução de excedente ao desacoplar `mod_extended_mag`); sincronizar `WeaponSystem` ↔ `ItemInstance.ammoInMagazine` em tiros/recarga/descarregamento; preservar `ammoInMagazine` em drops no chão e containers. |
| **WP3** | `src/ui/hooks/useInventory.ts`, `src/ui/inventory/ItemDetails.tsx`, `src/ui/inventory/InventoryWorkspace.tsx` | Expor `unloadWeapon` em `inventoryCommands`; exibir `CARREGADOR: X / Y` e botão `DESCARREGAR` no `ItemDetails.tsx` para qualquer arma (equipada, mochila ou stash). |
| **WP4** | `tests/**` | Adicionar testes cobrindo: descarregar arma equipada/mochila/stash, descarga parcial por espaço/peso, persistência de `ammoInMagazine = 0` no save/reload e ao dropar/recolher do chão (anti-exploit de munição infinita!), devolução de excedente ao remover `mod_extended_mag`, e interação do botão `DESCARREGAR` na UI. |

---

## 4. Critérios de Aceite

1. Na raid e na Base, é possível descarregar qualquer arma (equipada, na mochila ou na stash) com 1 clique no botão `DESCARREGAR`, movendo as balas para a mochila/cinto/stash sem perder nenhuma unidade.
2. Uma arma descarregada mantém `ammoInMagazine: 0` após salvar/recarregar, trocar de cena, largar no chão ou guardar na Stash (zero exploit de munição infinita).
3. Se a mochila/cinto só comportar parte das balas por espaço ou peso, faz descarga parcial mantendo o restante no carregador.
4. Desacoplar `mod_extended_mag` devolve as balas excedentes para o inventário em vez de destruí-las.
5. `npm run typecheck`, `npm run test:run` e `npm run build` com 0 falhas e 0 `skip`; `git status` limpo apenas em `./src/**` e `./tests/**`; commit + `git push origin main`.
