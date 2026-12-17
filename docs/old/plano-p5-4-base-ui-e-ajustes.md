# Plano Conjunto — P5.4: Refatoração Diegética e Enxuta da Base, Pet Oculto, Pulo Hookado +70% e Fix Definitivo de Coleta 12g

**Data:** 2026-12-16  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** diagnóstico cirúrgico, especificação de UX/produto e contratos. **Sem novos assets necessários** (todos os props e ícones da Base já estão publicados em HD 3× no `asset_catalog.json`).
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`), validação dos gates (`typecheck`, `test:run`, `build`) e `git push origin main`.

---

## 1. BUG #1 — Fix Definitivo de Coleta de `1× ammo_12g`, Drops no Chão e Auto-Equip de Arma em Slot Livre

**Arquivos:** `src/shared/lootDropMath.ts`, `src/game/systems/InventorySystem.ts`, `src/game/systems/LootSystem.ts`, `src/game/entities/LootPickup.ts`, `src/game/entities/Container.ts`.

**Causas identificadas e correções obrigatórias:**
1. **`resolveDropPosition` (`src/shared/lootDropMath.ts:114-141`):**
   * Hoje filtra `solids` apenas por `Y` (no setor inteiro) antes de calcular `floorTopY`, podendo assentar um drop em outra plataforma/sala fora do alcance de 72 px.
   * **Correção:** filtrar `surfaces` primeiro por sobreposição/proximidade horizontal em `X` em torno da posição do inimigo antes de calcular `floorTopY`.
2. **`InventorySystem.tryAddLoot` (`src/game/systems/InventorySystem.ts:773-808`) e `LootSystem.collect` (`src/game/systems/LootSystem.ts:138-178`):**
   * **Auto-equip de arma em slot livre (CRÍTICO para Pochete `3×3`):** quando o item coletado for uma arma (`def.category === 'weapon'`) e não couber na mochila (ou não houver mochila equipada), verificar se há um **slot de arma livre** (`weapons[0] === null` ou `weapons[1] === null`). Se houver slot livre e o peso total com a nova arma não exceder `getMaxCarryLimitKg()`, **equipar a arma automaticamente no primeiro slot livre** (preservando `activeIndex` se já houver arma na mão, ou ativando o slot se estava desarmado), em vez de falhar com `"Sem espaço na mochila"`.
   * **Mesmo fallback em Containers (`Container.ts` / transferência para mochila):** ao tentar pegar uma arma grande de uma caixa (ex.: Shotgun `4×2`, Rifle `4×2`, Sniper `5×2` com Pochete `3×3`) sem espaço na mochila, mas com slot de arma livre e dentro do limite de peso, equipar automaticamente no slot livre!
   * **Fallback no cinto mesmo sem mochila:** não abortar na linha 783 (`!this.equipment.backpack`) antes de testar `beltGrid` para itens `1×1` elegíveis (como `ammo_12g`).
   * **Coleta parcial de pilhas:** quando o jogador tem uma pilha parcial na mochila/cinto (ex.: `38/40`) ou cabe apenas parte do pickup por espaço/peso, absorver o que couber e atualizar a quantidade restante no `LootPickup` no chão (em vez de falhar tudo-ou-nada como `"Sem espaço na mochila"`).
   * **Sem vazamento de `usedIds`:** só registrar novos `instanceId`s em `this.usedIds` quando a operação for efetivamente commitada (ou gerá-los sem poluir `usedIds` em simulações rejeitadas).
   * **Auditoria completa do cenário `1× ammo_12g`:** verificar `addQuantityToGrid`, `addItem`, `autoPlace`, `canPlace` e `Container.moveContainerItem` para garantir que `1× ammo_12g` (`1×1`, `0.06 kg`, `stackMax: 40`) sempre seja coletável quando houver qualquer célula livre ou pilha parcial compatível dentro do limite de peso (inclusive na Pochete `3×3`).

---

## 2. Pulo Quando Hookado `+70%` (#2)

**Arquivos:** `src/game/systems/grappleMath.ts` (linha 50), `src/game/systems/locomotionMath.ts` (linhas 75–82), testes de grapple/locomoção.

* Com a redução do pulo normal na P5.2 (`LOCOMOTION.jumpVelocity = -770 px/s`), o multiplicador atual `GRAPPLE.releaseJumpMultiplier = 0.72` resulta em apenas `-554.4 px/s` (~`1.45 tiles`), deixando o salto a partir do hook muito fraco.
* **Alteração:** aumentar `GRAPPLE.releaseJumpMultiplier` em **+70%** (`0.72 × 1.70 = 1.224` → **`1.22`**), elevando `vy` ao pular hookado para **`-939.4 px/s`** (~`4.18 tiles` em peso leve) — recompensando o uso do Grappling Hook como principal ferramenta de mobilidade vertical.

---

## 3. Ocultar Completamente o Cofre Pet Enquanto `!petUnlocked` (#4)

**Arquivos:** `src/ui/inventory/InventoryWorkspace.tsx`, `src/ui/inventory/ItemDetails.tsx`, `src/ui/inventory/InventoryOverlay.tsx`, `src/ui/base/BaseOverlay.tsx`, `src/ui/base/ExpansionPanel.tsx`.

Enquanto `petUnlocked === false`, **não mostrar absolutamente nada do Cofre Pet nos menus de inventário, stash e expansão**:
1. **`InventoryWorkspace.tsx:1196-1208, 1236`:** não renderizar `<PetSafePanel />` (`safeBlock = null` quando `!petUnlocked`).
2. **`InventoryWorkspace.tsx:615-622` + `ItemDetails.tsx:858-887`:** retornar `safeStore = null` quando `!petUnlocked`, ocultando toda a seção `COFRE PET // SEGURO` e o botão `GUARDAR NO PET`.
3. **`InventoryOverlay.tsx:154-173`:** remover o badge `COFRE PET BLOQUEADO` quando `!petUnlocked`.
4. **`BaseOverlay.tsx:237-256`:** remover o badge `COFRE PET BLOQUEADO` quando `!petUnlocked`.
5. **`ExpansionPanel.tsx:220-285`:** ocultar o card de upgrade `COFRE 2×2 → 3×2` enquanto `!petUnlocked` (ele só passa a aparecer depois que o jogador fabricar o Mini-Drone).
* **Exceção intencional:** a receita `craft_pet_drone` em `CraftingPanel.tsx` permanece visível na Bancada para que o jogador possa descobrir e fabricar o Mini-Drone.

---

## 4. Refatoração da Dinâmica e UI da Base — 1 Totem = 1 UI Focada + Enxugamento Geral (#3 e #5)

### 4.1 Acesso Diegético por Totem/NPC na `BaseScene.ts` e `baseSceneMath.ts`
* O jogador caminha até o totem/NPC desejado na Base 2D e aperta `E` → abre **exclusivamente a interface daquela estação** (sem barra global de abas trocando para outras estações dentro do mesmo modal!).
* **Garantia de acesso sem softlock na Ala 1 (início do jogo):**
  * Adicionar na **Ala 1** (`src/shared/baseSceneMath.ts`):
    * **`TERMINAL DA BASE`** (`panel: 'expansion'`) — próximo à divisória da Ala 1 → Ala 2, para o jogador caminhar até lá e construir a Ala 2 e a Ala 3.
    * **`BANCADA IMPROVISADA`** (`panel: 'craft'`) — acessível já na Ala 1 para fabricar munição/medkits/Mini-Drone; a `BANCADA` / `MECÂNICO` da Ala 2 continua concedendo o bônus `-10%` ao construir a Ala 2.
  * **Mapa final de Totens → UI Focada (`BasePanelId`):**
    * `ELEVADOR DE INCURSÃO` → **`raid`**: **somente** Seletor de Destino (Biomas) + botão `ENTRAR NA INCURSÃO`.
    * `STASH PRINCIPAL` / `RACK DE ARMAS` → **`stash`**: **somente** Loadout & Stash (`InventoryWorkspace`) + botão `EQUIPAMENTO BÁSICO` (apenas quando elegível).
    * `COMERCIANTE` / `CAIXA DE MUNIÇÃO` → **`trader`**: **somente** `TraderPanel`.
    * `BANCADA` / `MECÂNICO` → **`craft`**: **somente** `CraftingPanel`.
    * `TERMINAL DA BASE` / `DOCA DO DRONE` / `ESPECIALISTA EM DRONES` → **`expansion`**: **somente** `ExpansionPanel`.
    * `MÉDICO` / `ARMÁRIO MÉDICO` → **`infirmary`**: **somente** `InfirmaryPanel`.
    * `PORTÃO DA ARENA` → entrada direta na `ArenaScene` (`cmd:enterArena`).

### 4.2 Enxugamento Pesado do `BaseOverlay.tsx` e `BaseHud.tsx` (#5)
1. **`BaseOverlay.tsx` (modal focado e limpo):**
   * **Remover** a barra global de 5 abas (`role="tablist"`). O modal exibe apenas o painel correspondente ao `panel` recebido de `ui:basePanel`.
   * **Remover** a seção `<section aria-label="Seletor de destino">` do topo global — ela agora existe **exclusivamente** quando `panel === 'raid'`.
   * **Cabeçalho minimalista:**
     * Título específico e curto do totem aberto (ex.: `STASH & EQUIPAMENTO`, `COMERCIANTE`, `BANCADA`, `ELEVADOR // INCURSÃO`, `EXPANSÃO DA BASE`, `ALA MÉDICA`), sem `subtitle` prolixo.
     * Cortar de **8 badges** para no máximo **2–3 badges contextuais**: `SALDO CR` (sempre), `SETORES/EXTRAÇÕES` (apenas em `raid`), `COFRE PET X/Y` (apenas em `stash` e **somente se `petUnlocked`**).
     * **Remover permanentemente** do cabeçalho: `REV 00X`, `SEED`, `loadoutLabel` redundante, contagem `STASH N · MOCHILA M` redundante e o botão duplicado `MENU PRINCIPAL` (já está no `BaseHud`).
   * **Rodapé minimalista:**
     * **Remover** os 2 parágrafos longos de instruções fixas.
     * **Remover** `AudioControls` (já existe em `CONFIG` / `F10`).
     * **Remover** `HardResetAction` (resetar save já existe no Menu Principal por slot).
     * **Remover** `ThinWeightBar` duplicado (já aparece dentro do `InventoryWorkspace` em `stash`).
     * **Remover** o botão `TALENTOS` duplicado (acessível no `BaseHud` e tecla `T`).
     * Exibir `EQUIPAMENTO BÁSICO` **apenas** em `panel === 'stash'`, `ENTRAR NA INCURSÃO` **apenas** em `panel === 'raid'`, e um botão discreto `FECHAR [ESC]` nos painéis.
2. **`BaseHud.tsx` (barra superior enxuta na Base 2D):**
   * **Remover** os botões de atalho que pulam a caminhada até os totens (`STASH & LOADOUT`, `COMERCIANTE / BANCADA`, `INICIAR RAID`, `ARENA`) e a linha longa de tutorial fixo.
   * Manter uma barra superior super limpa com apenas: **Nome da Ala / Base**, **Saldo CR**, **Alas X/3**, **Buff ativo** (se houver), **`TALENTOS [T]`**, **`CONFIG`** e **`MENU PRINCIPAL`**.
   * Evitar duplicação visual do prompt `[E]` (manter apenas 1 indicador limpo quando próximo de um totem).
3. **Subpainéis mais limpos (`StoragePanel`, `TraderPanel`, `CraftingPanel`, `ExpansionPanel`, `InfirmaryPanel`):**
   * Remover títulos/subtítulos duplicados que repetem o cabeçalho do `BaseOverlay` e remover `SALDO` duplicado dentro de `ExpansionPanel`.
   * Encurtar cabeçalhos de `StoragePanel` (`MOCHILA`, `CINTO`, `STASH` em vez de `... // ARMAZENAMENTO`).

---

## 5. Plano de Execução por WPs (OpenCode)

| WP | Escopo / Arquivos | Responsabilidade |
|---|---|---|
| **WP1** | `src/shared/lootDropMath.ts`, `src/game/systems/InventorySystem.ts`, `src/game/systems/LootSystem.ts`, `src/game/entities/LootPickup.ts`, `src/game/entities/Container.ts`, `src/game/systems/grappleMath.ts` | Fix definitivo de coleta `1× ammo_12g` (filtro X em `resolveDropPosition`, fallback no cinto sem mochila, coleta parcial de pilhas, sem vazamento de `usedIds`), **auto-equip de arma em slot livre** (pickup no chão e container quando não cabe na mochila e há slot livre + peso OK) + `GRAPPLE.releaseJumpMultiplier = 1.22` (`+70%`). |
| **WP2** | `src/shared/baseSceneMath.ts`, `src/game/scenes/BaseScene.ts` | Adicionar `TERMINAL DA BASE` (`expansion`) e `BANCADA IMPROVISADA` (`craft`) acessíveis na Ala 1; manter atalho `[T]` (Talentos) e `[Esc]` (fechar), e garantir que caminhar até cada totem + `E` abra seu `BasePanelId` dedicado. |
| **WP3** | `src/ui/base/BaseOverlay.tsx`, `src/ui/base/BaseHud.tsx`, `src/ui/base/TraderPanel.tsx`, `src/ui/base/CraftingPanel.tsx`, `src/ui/base/ExpansionPanel.tsx`, `src/ui/base/InfirmaryPanel.tsx`, `src/ui/inventory/InventoryWorkspace.tsx`, `src/ui/inventory/InventoryOverlay.tsx`, `src/ui/inventory/ItemDetails.tsx`, `src/ui/inventory/StoragePanel.tsx` | Refatorar `BaseOverlay` para 1 painel focado por totem (sem tablist global e sem seletor de destino fora de `raid`), enxugar cabeçalho/rodapé/HUD/subpainéis e ocultar 100% do Cofre Pet quando `!petUnlocked`. |
| **WP4** | `tests/**` | Atualizar testes de `BaseOverlay`, `BaseHud`, `InventoryOverlay`, `InventoryWorkspace`, `ExpansionPanel`, `grappleMath`/`LocomotionSystem` e adicionar testes de regressão para coleta `1× ammo_12g` (incluindo Pochete `3×3`, fallback cinto, coleta parcial e `resolveDropPosition`). |

---

## 6. Critérios de Aceite

1. Coletar `1× ammo_12g` (e pilhas parciais) funciona 100% quando há célula livre na mochila/Pochete ou no cinto, e drops nunca assentam em plataformas de outra sala/altura.
2. Coletar uma arma grande (no chão ou em container) sem espaço na mochila (ex.: Pochete `3×3`) equipa automaticamente no slot de arma livre (`weapons[0]`/`weapons[1]`) respeitando o limite de peso.
3. Pular enquanto hookado aplica `releaseJumpMultiplier = 1.22` (`+70%` sobre `0.72`).
4. Com `petUnlocked === false`, **zero** elementos de Cofre Pet aparecem no inventário, stash, detalhes de item, badges ou painel de expansão (apenas a receita de fabricação na Bancada).
5. Na Base 2D, caminhar até cada totem/NPC e apertar `E` abre **exclusivamente** a UI daquela estação, sem barra global de abas, sem seletor de biomas fora do Elevador, sem `REV 00X`/`SEED`/`AudioControls`/`HardResetAction` no modal e com `BaseHud` limpo.
6. `npm run typecheck`, `npm run test:run` e `npm run build` com 0 falhas e 0 `skip`; `git status` limpo; commit + `git push origin main`.
