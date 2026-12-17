# Plano Conjunto — P5.10: Imagens Maiores das Armas no Grid, Nova Política de Morte Punitiva e Reparos Progressivos

**Data:** 2026-12-17  
**Base de código:** `5ebd8fc` (`origin/main`)  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** diagnóstico cirúrgico e especificação. **Sem novos assets necessários** (catálogo de 201 entradas mantido).
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes nos modelos padrão (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`, **sem modo Fast**), validação dos gates (`typecheck`, `test:run`, `build`) e `git push origin main`.

---

## 1. Imagens das Armas Grandes e Nítidas Dentro do Grid (#1)

**Arquivos:** `src/ui/components/ItemIcon.tsx` (ou localização real do componente `ItemIcon`), `src/ui/inventory/ItemCard.tsx`, `src/ui/inventory/DragGhost.tsx`.

* **Causa raiz confirmada (`ItemCard.tsx:139–144, 197–231`):**
  * `iconSize` calcula um único número **quadrado** usando `Math.min(bounds.width * 0.76, (bounds.height - 18) * 0.76)`.
  * Em armas de altura `1` (`Shotgun 4×1`, `Sniper 5×1`, `Pistola 2×1`), `bounds.height` é ~`38 px`, fazendo `(38 - 18) * 0.76 = 15 px`! Somado ao rótulo `category` no rodapé de itens `w >= 3`, a Sniper de `200×38 px` era esmagada dentro de um quadrado de `15×15 px`!
* **Correção:**
  1. Estender `ItemIcon` para aceitar `width?: number` e `height?: number` (mantendo `size?: number` como atalho quadrado retrocompatível), renderizando a `<img>` com `w-full h-full object-contain` dentro do retângulo `width × height`.
  2. Em `ItemCard.tsx` (e `DragGhost.tsx`):
     * Para itens retangulares (`footprint.w !== footprint.h`, especialmente armas `2×1`, `4×1`, `5×1`, `3×2`, `4×2` e `Medkit Tático 2×1`), passar **`width = Math.round(bounds.width * 0.88)`** e **`height = Math.round(bounds.height * 0.80)`** para `ItemIcon`!
     * Em cards de altura `1` (`footprint.h === 1`), posicionar o nome curto como overlay discreto no topo-esquerdo (`absolute top-0.5 left-1 pointer-events-none`) e **ocultar** o texto redundante `category` no rodapé, liberando 100% da altura da célula para a silhueta da arma!

---

## 2. Nova Política de Morte e Abandono (Mais Tensa e Punitiva) (#2)

**Arquivos:** `src/shared/raid.ts`, `src/shared/durability.ts`, `src/game/systems/InventorySystem.ts`, `src/game/scenes/RaidScene.ts`, `src/ui/raid/ResultOverlay.tsx`, `src/ui/raid/resultViewMath.ts`, `src/ui/hud/DeathOverlay.tsx`.

Criar função pura determinística `resolveDeathPenalty(params)` em `src/shared/raid.ts` (usando PRNG determinístico derivado de `seed`, sem `Math.random`) aplicada tanto em **`InventorySystem.handleDeath(seed)`** quanto em **`applyAbandonedRun(save, now)`**:

1. **Mochila e Cinto equipados (`equipment.backpack`, `equipment.belt`):**
   * **SEMPRE PERDIDOS** na morte/abandono, junto com todo o conteúdo dentro deles (`equipment.backpack = null`, `equipment.belt = null`, `backpack.items = []`, `belt.items = []`).
   * Incluir a mochila e o cinto perdidos em `lost[]` para exibição clara no `ResultOverlay`.
2. **Armadura (`equipment.armor`) e Capacete (`equipment.helmet`):**
   * Cada peça equipada passa por rolagem determinística de **`45%` de chance de perda** (`DEATH_ARMOR_LOSS_CHANCE = 0.45`):
     * **Perdida (45%):** removida do slot (`null`) e listada em `lost[]`.
     * **Preservada (55%):** sofre **dano de durabilidade entre `20%` e `60%` da durabilidade atual** (`loss = max(1, round(current * ratio))`, com `ratio ∈ [0.20, 0.60]`, clamped em `>= 0`).
3. **Armas equipadas (`loadout.weapons[0..1]`):**
   * **NÃO são perdidas** na morte/abandono.
   * **Sofrem dano de durabilidade entre `20%` e `60%` da durabilidade atual** (`loss = max(1, round(current * ratio))`, com `ratio ∈ [0.20, 0.60]`, clamped em `>= 0`).
4. **Stash e Cofre Pet (`safeGrid`):** continuam **100% preservados**.
5. **Anti-softlock no `EQUIPAMENTO BÁSICO` (`buildBasicKitGrant` + `InventorySystem.requestBasicKit` + `baseViewMath.ts`):**
   * Como o jogador agora perde a mochila equipada na morte, adicionar campo aditivo `equipPouch?: boolean` em `BasicKitGrant`: se o jogador não tiver **nenhuma mochila** (nem equipada nem na Stash) — ou quando o kit básico for acionado sem mochila — conceder **`1× equip_backpack_pouch`** equipada no slot de mochila (redimensionando `this.backpack` para `3×3`). Isso garante que um jogador com `0 CR` após morrer nunca fique travado sem mochila!
6. **Feedback visual (`ResultOverlay` / `DeathOverlay` / `resultViewMath`):**
   * Atualizar copy de morte para informar claramente: mochila e cinto perdidos, chance de 45% em armadura/capacete, e dano de 20%–60% na durabilidade dos equipamentos preservados (exibindo no resumo o que foi perdido e o que sofreu dano).

---

## 3. Rebalanceamento Progressivo dos Custos de Reparo (#3)

**Arquivos:** `src/shared/durability.ts`, `src/game/systems/InventorySystem.ts`, `src/ui/inventory/ItemDetails.tsx`.

Fazer os custos de reparo (tanto em **Créditos** quanto em **Sucata**) escalarem de forma **convexa (não-linear)** com a fração de durabilidade perdida **E** com o tier/`value` do item:

* **Fração perdida:** `f = durabilityMissingFraction(current, max)` em `[0, 1]`.
* **Créditos (`repairCostCredits`):**
  ```ts
  // Curva convexa: arranhões leves são baratos; desgaste pesado/pós-morte dói bastante
  severity = 0.45 * f + 0.85 * Math.pow(f, 1.5);
  baseCredits = Math.max(5, Math.ceil(baseValue * severity * 1.1));
  ```
  * Exemplos (sem descontos):
    * Pistola (`value 180`): 25% → `45 CR` · 50% → `104 CR` · 100% → `258 CR`
    * SMG (`value 320`): 25% → `80 CR` · 50% → `185 CR` · 100% → `458 CR`
    * Carabina (`value 380`): 25% → `95 CR` · 50% → `220 CR` · 100% → `544 CR`
    * Rifle (`value 520`): 25% → `130 CR` · 50% → `301 CR` · 100% → `744 CR`
    * Sniper (`value 680`): 25% → `170 CR` · 50% → `393 CR` · 100% → `973 CR`
    * Colete Balístico (`value 120`): 25% → `30 CR` · 50% → `70 CR` · 100% → `172 CR`
    * Armadura Tática (`value 220`): 25% → `55 CR` · 50% → `128 CR` · 100% → `315 CR`
    * Armadura Pesada (`value 420`): 25% → `105 CR` · 50% → `243 CR` · 100% → `601 CR`
* **Sucata (`repairCostScrap` — aceitar parâmetro opcional `value?: number` para escalar por tier!):**
  ```ts
  tierFactor = 1 + Math.floor(Math.max(0, value) / 180); // 1 (básico) .. 4 (rifle/sniper/GL)
  baseScrap = Math.max(1, Math.ceil((0.6 + 4.4 * Math.pow(f, 1.35)) * (0.75 + 0.25 * tierFactor)));
  ```
  * Exemplos (sem descontos):
    * Pistola / Colete Balístico (`tier 1`): 20% → `2` · 50% → `3` · 100% → `5` sucatas
    * SMG / Armadura Tática (`tier 2`): 20% → `2` · 50% → `3` · 100% → `7` sucatas
    * Carabina / Armadura Pesada (`tier 3`): 20% → `2` · 50% → `4` · 100% → `8` sucatas
    * Rifle / Sniper (`tier 4`): 20% → `2` · 50% → `5` · 100% → `9` sucatas
* Manter os descontos da **Ala 2 (`×0.9`)** e do talento **`logistics_discount` (`×0.85`)** sobre o custo final.

---

## 4. Plano de Execução por WPs (OpenCode)

| WP | Escopo / Arquivos | Responsabilidade |
|---|---|---|
| **WP1** | `src/shared/durability.ts`, `src/shared/raid.ts` | Implementar novas fórmulas progressivas em `repairCostCredits` e `repairCostScrap` (passando `value` em `getRepairCosts`); implementar `resolveDeathPenalty` determinístico por seed (perde mochila+cinto, 45% perda em armadura/capacete, 20%–60% dano de durabilidade em armas e armadura/capacete sobreviventes), aplicar em `applyAbandonedRun` e adicionar `equipPouch` anti-softlock em `buildBasicKitGrant`. |
| **WP2** | `src/game/systems/InventorySystem.ts`, `src/game/scenes/RaidScene.ts` | Conectar `handleDeath(seed)` ao `resolveDeathPenalty` (incluindo mochila, cinto e armadura/capacete perdidos no resumo `lost[]` capturado na morte + aplicando `equipPouch` em `applyBasicKit`). |
| **WP3** | `src/ui/components/ItemIcon.tsx`, `src/ui/inventory/ItemCard.tsx`, `src/ui/inventory/DragGhost.tsx`, `src/ui/base/baseViewMath.ts`, `src/ui/base/BaseOverlay.tsx`, `src/ui/raid/ResultOverlay.tsx`, `src/ui/raid/resultViewMath.ts`, `src/ui/hud/DeathOverlay.tsx` | Suporte a `width`/`height` retangular em `ItemIcon` e layout otimizado em `ItemCard` (`4×1`, `5×1`, `3×2`, `2×1` preenchendo ~88%×80% da célula com nome em overlay discreto); atualizar copy de morte/resultado e gate de `equipPouch` no `BaseOverlay`. |
| **WP4** | `tests/**` | Atualizar testes afetados (`durability.test.ts`, `abandonedRun.test.ts`, `inventoryRaid.test.ts`, `basicKit.test.ts`, `ItemCard`/`ItemIcon`, `ResultOverlay`, `economySimulation.test.ts`) e adicionar testes cobrindo: política de morte determinística (mochila+cinto sempre perdidos, 45% armadura/capacete, 20%–60% dano durabilidade em armas/sobreviventes), anti-softlock `equipPouch`, curva convexa de reparo (CR e sucata) e `ItemIcon` retangular. |

---

## 5. Critérios de Aceite

1. Armas em grids retangulares (`2×1`, `4×1`, `5×1`, `3×2`, `4×2`) e `Medkit Tático` (`2×1`) preenchem proporcionalmente a largura e altura da célula no inventário (nunca esmagadas em quadrado `15×15`).
2. Ao morrer (ou abandonar raid): mochila e cinto equipados + seus conteúdos são **sempre perdidos**; armadura e capacete têm **45% de chance** de perda e, se sobreviverem, sofrem **20%–60%** de dano na durabilidade atual; armas equipadas **nunca** são perdidas, mas sofrem **20%–60%** de dano na durabilidade atual; Stash e Cofre Pet permanecem intactos.
3. Sem nenhuma mochila no inventário/stash, o botão `EQUIPAMENTO BÁSICO` entrega uma `equip_backpack_pouch` (anti-softlock).
4. Custos de reparo em CR e Sucata escalam convexamente com o dano perdido e com o tier/`value` do item.
5. `npm run typecheck`, `npm run test:run` e `npm run build` com 0 falhas e 0 `skip`; `git status` limpo; commit + `git push origin main`.
