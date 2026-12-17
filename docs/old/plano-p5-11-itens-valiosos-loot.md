# Plano Conjunto — P5.11: 10 Novos Itens Valiosos de Loot (Venda 100% CR) + Pacote A de Arte IA

**Data:** 2026-12-17  
**Base de código:** `61f0f8c` (`origin/main`)  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** já gerou, validou e publicou localmente via Nano Banana (`scripts/assets/process_p5_ai_pack_a.py --publish`):
  * Upgrade IA HD 3× dos **3 retratos de NPC da Base** (`ui_portrait_mechanic`, `ui_portrait_medic`, `ui_portrait_pet_handler`, removendo tag `"ai-upgrade-pending"`).
  * **10 novos ícones IA HD 3×** (`icon_loot_copper_coil`, `icon_loot_ration_tin`, `icon_loot_dosimeter`, `icon_loot_pressure_valve`, `icon_loot_data_tape`, `icon_loot_silver_watch`, `icon_loot_gold_relay`, `icon_loot_turbine_core`, `icon_loot_cryo_vial`, `icon_loot_blackbox`), elevando `public/assets/asset_catalog.json` para **211 entradas (`202` HD 3× + `9` 1×)**.
  * O OpenCode deve incluir esse lote de arte já aprovado no commit/push final **sem modificar seu conteúdo** (conforme `AGENTS.md` §2).
* **Engenharia e Orquestração (OpenCode):** implementação em `./src/**` e `./tests/**` exclusivamente via subagentes nos modelos padrão (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`, **sem modo Fast**), validação dos gates (`typecheck`, `test:run`, `build`) e `git push origin main`.

---

## 1. Definição dos 10 Novos Itens Valiosos (`src/shared/items.ts`)

Todos entram com `category: 'loot'` (vendem a **100% de `value`** no Comerciante, entram no `VENDER TODO LOOT`, **não** são desmontáveis e **não** entram em receitas de crafting; cabem no Cofre Pet quando o footprint couber na grade do Pet):

| `defId` | `name` | `grid` | `weightKg` | `stackMax` | `value` (CR) | Chave de Ícone (`itemAssetMap.ts`) |
|---|---|---:|---:|---:|---:|---|
| `loot_copper_coil` | Bobina de Cobre Selada | `1×1` | `0.35` | `3` | `150` | `icon_loot_copper_coil` |
| `loot_ration_tin` | Ração Corporativa Lacrada | `1×1` | `0.30` | `4` | `190` | `icon_loot_ration_tin` |
| `loot_dosimeter` | Dosímetro de Bolso | `1×1` | `0.25` | `2` | `280` | `icon_loot_dosimeter` |
| `loot_pressure_valve` | Válvula de Titânio | `2×2` | `2.40` | `1` | `340` | `icon_loot_pressure_valve` |
| `loot_data_tape` | Fita Magnética Criptografada | `1×2` | `0.40` | `3` | `420` | `icon_loot_data_tape` |
| `loot_silver_watch` | Relógio Mecânico de Diretor | `1×1` | `0.15` | `2` | `460` | `icon_loot_silver_watch` |
| `loot_gold_relay` | Relé de Contatos de Ouro | `1×1` | `0.20` | `5` | `520` | `icon_loot_gold_relay` |
| `loot_turbine_core` | Rotor de Turbina Auxiliar | `3×3` | `5.80` | `1` | `950` | `icon_loot_turbine_core` |
| `loot_cryo_vial` | Ampola Criogênica Selada | `1×2` | `0.50` | `1` | `1450` | `icon_loot_cryo_vial` |
| `loot_blackbox` | Caixa-Preta da Diretoria | `3×2` | `3.20` | `1` | `2400` | `icon_loot_blackbox` |

---

## 2. Distribuição na Loot Pool (`src/shared/loot.ts`)

Integrar os 10 itens de forma balanceada e temática em `LOOT_TABLES` (pesos calibrados para que os itens mais caros sejam genuinamente raros e emocionantes de achar, sem afogar os materiais de crafting `loot_scrap` / `loot_electronics` / `loot_medsupplies`):
* **Comuns (`150–190 CR`):** `loot_copper_coil` (`1–2` un.) e `loot_ration_tin` (`1–2` un.) em `common_crate`, `scavenger_loot` (peso baixo/moderado).
* **Incomuns (`280–340 CR`):** `loot_dosimeter` (`1` un.) em `tech_crate`, `researcher_loot`, `common_crate` (raro); `loot_pressure_valve` (`1` un.) em `common_crate`, `military_crate`, `heavy_loot`.
* **Raros (`420–520 CR`):** `loot_data_tape` (`1–2` un.) em `tech_crate`, `corporate_loot`, `researcher_loot`; `loot_silver_watch` (`1` un.) em `rare_crate`, `corporate_loot`; `loot_gold_relay` (`1–2` un.) em `tech_crate`, `rare_crate`, `vault_crate`.
* **Muito Raros / Ultra Raros / Míticos (`950–2400 CR`):**
  * `loot_turbine_core` (`1` un.): `vault_crate`, `heavy_loot`, `boss_warden_loot` (peso baixo).
  * `loot_cryo_vial` (`1` un.): `medical_crate` (muito raro), `vault_crate`, `researcher_loot` (muito raro), `boss_warden_loot`.
  * `loot_blackbox` (`1` un.): apenas `vault_crate` (raro) e `boss_warden_loot` (troféu mítico!).

---

## 3. UI & Contrato de Catálogo

1. **`src/ui/inventory/itemAssetMap.ts`:** mapear todos os 10 `defId`s acima para suas chaves `icon_loot_*` e paths `assets/ui/icons/icon_loot_*.png` já publicados no `asset_catalog.json`.
2. **`tests/p3Contract.ts` (e `tests/p3Assets.test.ts` / `tests/p4Assets.test.ts`):** atualizar `EXPECTED_CATALOG_TOTAL = 211` e `EXPECTED_CATALOG_HD3 = 202` (validando os 10 novos ícones `icon_loot_*` e que os 3 retratos NPC não possuem mais `"ai-upgrade-pending"`).
3. **Testes:** adicionar testes em `tests/` cobrindo:
   * Todos os 10 itens registrados em `ITEM_DEFS` com `category: 'loot'`, tamanhos/pesos/stacks/valores exatos e `sellValue` = `100%` de `value`;
   * Todos os 10 alcançáveis via `LOOT_TABLES` (respeitando raridade: `loot_blackbox` só em `vault_crate`/`boss_warden_loot`);
   * `itemAssetMap` mapeando os 10 ícones e compatibilidade de `VENDER TODO LOOT` + Cofre Pet (ex.: `loot_cryo_vial` `1×2` cabe no Pet `2×2`, `loot_blackbox` `3×2` não cabe no Pet `2×2` mas cabe no upgrade `3×2`!).

---

## 4. Critérios de Aceite

1. Todos os 10 novos itens valiosos existem em `ITEM_DEFS`, aparecem nas tabelas de loot temáticas, vendem a 100% no Comerciante (`VENDER TODO LOOT` incluído) e exibem seus ícones IA HD 3× no inventário/containers/Base.
2. Os 3 retratos IA HD 3× dos NPCs da Base (`portrait_mechanic.png`, `portrait_medic.png`, `portrait_pet_handler.png`) estão incluídos no push sem alterações.
3. `npm run typecheck`, `npm run test:run` e `npm run build` com 0 falhas e 0 `skip`.
4. `git status` revisado (incluir `./src/**`, `./tests/**`, `./public/assets/**`, `./scripts/assets/process_p5_ai_pack_a.py` e `./art-raw/p5/**`; não incluir `docs/`), commit descritivo e `git push origin main`.
