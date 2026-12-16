# Plano Conjunto — P5.1: Rebalanceamento do Início de Jogo e Regra Estrita do Equipamento Básico

**Data:** 2026-12-16  
**Base de código:** `dc05a73` (`origin/main`)  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** definição de escopo, contratos, critérios de aceite e validação visual/produto. **Sem novos assets necessários** (`weapon_pistol`, `ammo_9mm`, `item_medkit` e `equip_backpack_small` já estão publicados em HD 3× no `asset_catalog.json`).
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`), validação dos gates e `git push origin main`.

---

## 1. Motivação e Diagnóstico Atual

No estado atual (`dc05a73`), o início de um novo save facilita demais a progressão inicial:
1. **`createDefaultSave()` (`src/shared/persistence.ts:1756–1847`)** já entrega `weapon_smg` equipada e uma **Stash cheia** (pistola extra, shotgun, 5 mods, 2 medkits, granada, 120× 9mm, 24× 12g, 4 sucatas, 2 eletrônicos, armadura básica e cinto básico), além de `INITIAL_BACKPACK_KIT` com `1× medkit`, `60× 9mm` e `1× sucata`.
2. **Morte / Abandono (`InventorySystem.handleDeath()` em `src/game/systems/InventorySystem.ts:3715` e `applyAbandonedRun()` em `src/shared/raid.ts:413`)** recriam `INITIAL_BACKPACK_KIT` na mochila após a morte — devolvendo consumíveis e munição de graça a cada morte.
3. **Botão `EQUIPAMENTO BÁSICO` (`buildBasicKitGrant` em `src/shared/raid.ts:228`, `InventorySystem.requestBasicKit()` em `src/game/systems/InventorySystem.ts:3572` e `src/ui/base/baseViewMath.ts`)**:
   * Olha apenas `loadout.weapons` e munição de `backpack + belt` (ignorando `stash` e `safeGrid`), permitindo esconder itens na stash para farmar kits grátis;
   * Entrega munição `9mm` ou `12g` mesmo com o jogador armado;
   * Entrega `1× medkit` sempre que o jogador fica desarmado, mesmo que ele já possua medkits.

---

## 2. Regras de Produto Alvo (Especificação Congelada)

### 2.1 Equipamento Inicial de Novo Save (`createDefaultSave` + `INITIAL_BACKPACK_KIT`)
O jogador começa com **exatamente**:
* **Arma equipada (`loadout.weapons`):** `[weapon_pistol, null]`, `activeIndex: 0`.
* **Equipamento vestível (`loadout.equipment`):** `armor: null`, `helmet: null`, `belt: null`, `backpack: equip_backpack_small` (**Mochila Compacta — Tier 1, grade `6×5` / `BACKPACK_GRID_SMALL`**, a mochila mais simples do jogo).
  * **Atenção à migração legada (`parseSave` v1/v2/v3→v4):** saves legados v1..v3 possuem grade `8×6` (`BACKPACK_GRID`), portanto `buildMigratedSave` deve continuar associando `equip_backpack_basic` (`8×6`) na migração (ex.: parâmetro opcional `backpackDefId` em `createDefaultEquipment`, com default `'equip_backpack_basic'` para migração e `'equip_backpack_small'` em `createDefaultSave`), garantindo que `createDefaultSave` gere `save.backpack` em `BACKPACK_GRID_SMALL` (`6×5`) compatível com `equip_backpack_small`.
* **Mochila (`INITIAL_BACKPACK_KIT` / `createDefaultBackpack` com `grid: BACKPACK_GRID_SMALL` em `createDefaultSave`):**
  * **2× `item_medkit`** — **ATENÇÃO TÉCNICA:** `item_medkit.stackMax === 1`, portanto devem ser **duas entradas/instâncias distintas de `quantity: 1`** em `INITIAL_BACKPACK_KIT` (uma única entrada com `quantity: 2` viola `stackMax` em `addItem` e quebra `parseSave`).
  * **120× `ammo_9mm`** (1 pilha cheia, `stackMax === 120`).
  * **Nada mais** (remover `loot_scrap` da mochila inicial).
* **Stash:** **100% vazia** (`items: []`). Remover todas as armas, mods, consumíveis, granada, munições, loot, armadura e cinto da stash inicial.
* **Cinto (`belt`) e Cofre do Pet (`safeGrid`):** vazios (`createEmptyBelt()`, `createEmptySafeGrid()`).
* **Créditos (`credits`):** manter `STARTING_CREDITS` (500 CR) para preservar compatibilidade de migração e contratos de economia (sem alterar `src/shared/economy.ts`).
* **Migração de saves legados (`parseSave` v1/v2/v3→v4):** preservar compatibilidade aditiva para saves antigos sem corromper nem descartar progresso existente.

### 2.2 Política de Morte e Abandono (`handleDeath` + `applyAbandonedRun`)
* Ao morrer em raid (`InventorySystem.handleDeath()`) ou abandonar raid ativa (`applyAbandonedRun()`):
  * A **mochila é esvaziada** (`items: []`, preservando as dimensões `width × height` da mochila equipada) em vez de ser repovoada com `INITIAL_BACKPACK_KIT`.
  * O **cinto continua sendo esvaziado** (`belt.items = []`).
  * **Preservados:** `stash`, `safeGrid` (cofre do Pet), `loadout` (armas e equipamento vestível), `credits`, `biomeProgress`, `progression`, `baseWings` e `preRaidBuff`.
* Atualizar `resultKitNotice()` em `src/ui/raid/resultViewMath.ts` para refletir que a mochila e o cinto foram perdidos (sem anunciar "kit padrão restaurado"), mantendo `null` em `'extraction'`.

### 2.3 Regra Estrita do Botão "Equipamento Básico" (`EQUIPAMENTO BÁSICO`)
* **Escopo de verificação global (anti-exploit):** o backend (`InventorySystem.requestBasicKit`) e a UI (`baseViewMath.computeBasicKitGrant`) devem contabilizar **todas as posses do jogador**:
  * **Armas (`hasAnyWeapon`):** qualquer instância cuja `defId` resolva em `getWeaponDef(defId)` presente em `loadout.weapons[0..1]`, `backpack.items` ou `stash.items` (e defensivamente `belt`/`safeGrid` se aplicável).
  * **Munição (`totalAmmo`):** soma total de munição (`def.ammoType !== undefined`) em `backpack`, `belt`, `stash` e `safeGrid`.
  * **Medkits (`totalMedkits`):** quantidade total de `item_medkit` em `backpack`, `belt`, `stash` e `safeGrid`.
* **Condição de ativação (Gate):**
  * O botão **só fica habilitado e só entrega itens** quando **`!hasAnyWeapon && totalAmmo <= 0`** (o jogador perdeu a pistola/qualquer arma **E** está sem munição em todas as suas grades).
  * Se o jogador ainda tiver qualquer arma **OU** qualquer munição em qualquer grade (`loadout`, `backpack`, `belt`, `stash` ou `safeGrid`) → **grant vazio** e botão **desabilitado** (no backend, `requestBasicKit()` retorna `false` e exibe toast informativo).
* **Grant entregue quando elegível (`!hasAnyWeapon && totalAmmo <= 0`):**
  * `equipPistol: true` → equipa `1× weapon_pistol` no primeiro slot vazio (`BASIC_KIT.pistolDefId`).
  * `ammo9mm: BASIC_KIT.ammo9mm` → entrega `45× ammo_9mm` (kit de emergência enxuto, menor que os 120× do início).
  * `ammo12g: 0` → nunca entrega `12g` (campo mantido em `BasicKitGrant` por compatibilidade de tipo).
  * `medkits: totalMedkits === 0 ? 1 : 0` → entrega **`1× item_medkit` SOMENTE se `totalMedkits === 0`**; se o jogador já possuir `≥ 1` medkit em qualquer grade (`backpack`, `belt`, `stash` ou `safeGrid`), entrega **`0` medkits**.

> [!NOTE]
> **Nota de Design (Morte com Pistola Preservada):** como a regra de morte preserva armas equipadas (`loadout.weapons`), se o jogador morrer com a stash vazia ele volta ao Abrigo com a pistola equipada e `0` munição/medkits — nesse caso o botão `EQUIPAMENTO BÁSICO` permanece desabilitado pela regra estrita (`sem arma E sem munição`), incentivando o jogador a gerenciar recursos/CR no Comerciante ou manter reservas na Stash/Cofre Pet.

---

## 3. Plano de Execução por Work Packages (OpenCode)

| WP | Escopo / Posse de Arquivos | Responsabilidade |
| :--- | :--- | :--- |
| **WP1** | `src/shared/persistence.ts`, `src/shared/raid.ts` | Atualizar `INITIAL_BACKPACK_KIT` (2× `item_medkit` em 2 entradas de `qty: 1` + 120× `ammo_9mm`), esvaziar stash, equipar `weapon_pistol` e `equip_backpack_small` (`BACKPACK_GRID_SMALL` `6×5`) em `createDefaultSave` (mantendo `equip_backpack_basic` `8×6` na migração legada v1..v3→v4); esvaziar mochila em `applyAbandonedRun`; atualizar `buildBasicKitGrant` (com opções/assinatura retrocompatível ou contexto puro) para exigir `!hasAnyWeapon && totalAmmo <= 0` e conceder `medkits: totalMedkits === 0 ? 1 : 0`, sempre `ammo12g: 0`. |
| **WP2** | `src/game/systems/InventorySystem.ts` | Atualizar `handleDeath()` para esvaziar a mochila (`items: []`, preservando `width × height` da mochila equipada) em vez de chamar `createInitialBackpack()`; atualizar `requestBasicKit()` para contabilizar armas, munição e medkits em **todas** as grades (`weapons`, `backpack`, `belt`, `stash`, `safeGrid`) antes de chamar `buildBasicKitGrant`. |
| **WP3** | `src/ui/base/baseViewMath.ts`, `src/ui/base/BaseOverlay.tsx`, `src/ui/raid/resultViewMath.ts` | Espelhar a contagem global (`loadout`, `backpack`, `belt`, `stash`, `safeGrid`) em `computeBasicKitGrant` / `isBasicKitNeeded`; atualizar `title`/tooltips do botão `EQUIPAMENTO BÁSICO` em `BaseOverlay.tsx` para refletir o novo gate e o medkit condicional (`0` medkits); atualizar `resultKitNotice()` em `resultViewMath.ts`. |
| **WP4** | `tests/**` | Atualizar testes existentes afetados pelo novo save inicial, morte sem refill e nova regra de kit básico (`tests/basicKit.test.ts`, `tests/persistenceV3.test.ts`, `tests/abandonedRun.test.ts`, `tests/inventoryRaid.test.ts`, `tests/inventorySystem.test.ts`, `tests/inventoryEquipment.test.ts`, `tests/saveSystem.test.ts`, `tests/baseViewMath.test.ts`, `tests/resultViewMath.test.ts`, `tests/ui/BaseOverlay.test.tsx`, `tests/ui/ResultOverlay.test.tsx`, etc.) e adicionar testes novos cobrindo todos os cenários de borda. |

---

## 4. Critérios de Aceite

1. **Novo save (ou Hard Reset / novo slot):**
   * Stash começa vazia (`0` itens).
   * Loadout começa com `[weapon_pistol, null]`, `activeIndex: 0`, `armor: null`, `helmet: null`, `belt: null`, `backpack: equip_backpack_small` (`6×5`).
   * Mochila começa com grade `6×5` (`BACKPACK_GRID_SMALL`) e exatamente 3 entradas: `2× item_medkit` (duas instâncias `quantity: 1`) e `1× ammo_9mm` (`quantity: 120`).
   * `serializeSave` → `parseSave` round-trip passa 100% válido sem erro de `stackMax`.
2. **Morte e Abandono:**
   * `handleDeath()` e `applyAbandonedRun()` retornam mochila vazia (`items: []`) com as dimensões da mochila equipada, e cinto vazio; stash, safeGrid e equipamento/armas equipados permanecem intactos.
3. **Botão `EQUIPAMENTO BÁSICO` (Backend + UI sincronizados):**
   * Habilitado **somente** quando não há nenhuma arma (`loadout` + `backpack` + `stash`) **E** munição total é `0` (`backpack` + `belt` + `stash` + `safeGrid`).
   * Desabilitado se houver qualquer arma na stash/mochila/loadout, ou qualquer munição em mochila/cinto/stash/cofre pet.
   * Quando acionado com `0` medkits no total → entrega `weapon_pistol` + `45× ammo_9mm` + `1× item_medkit`.
   * Quando acionado com `≥ 1` medkit em qualquer grade (`backpack`, `belt`, `stash` ou `safeGrid`) → entrega `weapon_pistol` + `45× ammo_9mm` e **`0` medkits**.
4. **Fronteiras e Gates:**
   * `src/shared/**` sem imports de Phaser/React/`src/game/**`; `src/ui/**` sem imports de Phaser/`src/game/**`.
   * Zero alterações em `./public/assets/**`, `./art-raw/**`, `./scripts/assets/**`, `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md` ou `./AGENTS.md`.
   * `npm run typecheck`, `npm run test:run` e `npm run build` passando com 0 falhas e 0 testes `skip`.
   * `git status` limpo de artefatos temporários, commit descritivo e `git push origin main`.
