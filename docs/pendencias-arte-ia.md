# Pendências de Arte IA (Upgrade Pós-Reset de Cota)

Este documento registra todos os assets que foram produzidos em **modo vetorial/procedural HD 3×** (para não bloquear o desenvolvimento em paralelo com o OpenCode durante o cooldown da cota do Nano Banana) e que estão marcados com a tag `"ai-upgrade-pending"` em `./public/assets/asset_catalog.json` para eventual substituição por arte gerada via IA quando a cota semanal resetar.

* **Data do bloqueio de cota:** `2026-12-14 10:59 (BRT)`
* **Erro reportado pela API:** `HTTP 429 RESOURCE_EXHAUSTED` — reset estimado em `~75h33m` (previsão: **`2026-12-17 ~14:30 BRT`**).
* **Regra de substituição:** Ao regenerar via IA, manter **exatamente as mesmas chaves, `path`, `width`, `height`, `pixelDensity: 3` e `pivot`** abaixo — assim a troca é 100% plug-and-play sem exigir nenhuma mudança no código do OpenCode!

---

## Lote P1 — 7 Assets Provisórios Vetoriais (Script `./scripts/assets/generate_p1_vector_assets.py`)

| Chave (`asset_catalog.json`) | Path (`public/...`) | Lógico → HD 3× | Pivot | Status | Prioridade de Upgrade IA |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `pet_companion_idle` | `assets/world/props/pet_companion_idle.png` | `24×24` → `72×72` | `{12, 12}` | Vetorial HD 3× ativo | **Alta** (personagem/drone sempre visível ao lado do jogador) |
| `pet_companion_move` | `assets/world/props/pet_companion_move.png` | `24×24` → `72×72` | `{12, 12}` | Vetorial HD 3× ativo | **Alta** (acompanha `pet_companion_idle`) |
| `prop_extraction_terminal_idle` | `assets/world/props/extraction_terminal_idle.png` | `36×56` → `108×168` | `{18, 56}` | Vetorial HD 3× ativo | **Média** (prop hero da extração sob pressão) |
| `prop_extraction_terminal_active` | `assets/world/props/extraction_terminal_active.png` | `36×56` → `108×168` | `{18, 56}` | Vetorial HD 3× ativo | **Média** (mesma silhueta de `_idle`, com alarme ativo) |
| `icon_pet_safe` | `assets/ui/icons/icon_pet_safe.png` | `32×32` → `96×96` | `{16, 16}` | Vetorial HD 3× ativo | **Baixa** (ícone técnico 32×32, já lê bem) |
| `icon_workbench` | `assets/ui/icons/icon_workbench.png` | `32×32` → `96×96` | `{16, 16}` | Vetorial HD 3× ativo | **Baixa** (ícone técnico 32×32, já lê bem) |
| `icon_disassemble` | `assets/ui/icons/icon_disassemble.png` | `32×32` → `96×96` | `{16, 16}` | Vetorial HD 3× ativo | **Baixa** (ícone técnico 32×32, já lê bem) |

> **Dica de economia de cota quando resetar:** gerar todos os 7 sprites acima em **1 única prancha 4×2 `#FF00FF`** (1 única chamada ao Nano Banana, sem retries/edições automáticas) e remover a tag `"ai-upgrade-pending"` do `asset_catalog.json` após publicar.

---

## Onda P2-A — 19 Assets Provisórios Vetoriais (Script `./scripts/assets/generate_p2a_vector_assets.py`)

| Grupo | Chaves (`asset_catalog.json`) | Lógico → HD 3× | Prioridade de Upgrade IA |
| :--- | :--- | :---: | :---: |
| **4 Novas Armas** | `weapon_carbine` (`44×18`), `weapon_rifle` (`48×20`), `weapon_sniper` (`56×18`), `weapon_grenade_launcher` (`44×22`) | `132×54`..`168×54` | **Alta** (armas equipadas na mão do operador; manter sockets exatos!) |
| **2 Mods Coronha + C4** | `mod_stock_light` (`14×10`), `mod_stock_heavy` (`16×12`), `fx_breach_charge` (`16×18`) | `42×30`..`48×54` | **Média** (combinar na mesma prancha das 4 armas = 7 sprites em 1 chamada) |
| **12 Ícones UI** | `icon_ammo_556`, `icon_ammo_762`, `icon_ammo_40mm`, `icon_breach_charge`, `icon_armor_light`, `icon_armor_heavy`, `icon_belt_t2`, `icon_belt_t3`, `icon_backpack_small`, `icon_backpack_large`, `icon_helmet_tactical`, `icon_gas_mask` | `32×32` → `96×96` | **Baixa** (ícones vetoriais já estão nítidos e coesos; 2 pranchas 3×2 se quiser refazer) |

---

## Onda P2-B — 20 Assets Provisórios Vetoriais (Script `./scripts/assets/generate_p2b_vector_assets.py`)

| Grupo | Chaves (`asset_catalog.json`) | Lógico → HD 3× | Prioridade de Upgrade IA |
| :--- | :--- | :---: | :---: |
| **Heavy Juggernaut (4)** | `char_heavy_body`, `char_heavy_backpack`, `char_heavy_foot`, `char_heavy_hand` | `36×44`, `20×24`, `14×10`, `10×10` (×3) | **Alta** (rig modular 4 peças; 1 prancha 2×2) |
| **Researcher Hazmat (4)** | `char_researcher_body`, `char_researcher_backpack`, `char_researcher_foot`, `char_researcher_hand` | `36×44`, `20×24`, `14×10`, `10×10` (×3) | **Alta** (rig modular 4 peças; 1 prancha 2×2) |
| **Mutantes (4)** | `enemy_mutant_stalker_idle/move` (`36×28`), `enemy_mutant_brute_idle/move` (`44×48`) | `108×84`, `132×144` | **Alta** (criaturas orgânicas se beneficiam muito de pintura IA; 1 prancha 2×2) |
| **Anomalias (4)** | `fx_anomaly_electric_1/2`, `fx_anomaly_thermal_1/2` | `48×48` → `144×144` | **Média** (FX gráficos já leem muito bem; 1 prancha 2×2 se quiser) |
| **Boss Warden (4)** | `boss_warden_body` (`52×64`), `boss_warden_backpack` (`28×34`), `boss_warden_foot` (`20×14`), `boss_warden_hand` (`14×14`) | `156×192`..`42×42` | **Alta** (chefe de setor; 1 prancha 2×2 mantendo sockets proporcionais) |

---

## Onda P2-C — 24 Assets Provisórios Vetoriais (Script `./scripts/assets/generate_p2c_vector_assets.py`)

| Bioma | Chaves (`asset_catalog.json`) | Lógico → HD 3× | Prioridade de Upgrade IA |
| :--- | :--- | :---: | :---: |
| **Shopping Soterrado (`mall`, 8)** | `tile_mall_floor/wall/platform`, `bg_mall_storefront`, `prop_mall_kiosk`, `prop_mall_neon_sign`, `prop_mall_mannequin`, `fx_mall_glass_shatter` | `48×48`..`216×96` (×3) | **Média** (1 prancha tiles/props + 1 painel bg quando resetar) |
| **Metrô Alagado (`metro`, 8)** | `tile_metro_floor/wall/platform`, `bg_metro_tunnel`, `prop_metro_turnstile`, `prop_metro_car_wreck`, `prop_water_electrified_1/2` | `48×48`..`216×96` (×3) | **Média** (vagão e azulejos ganham muito detalhe pintado via IA) |
| **Laboratórios (`labs`, 8)** | `tile_labs_floor/wall/platform`, `bg_labs_containment`, `prop_labs_cryo_pod`, `prop_labs_console`, `fx_gas_cloud_1/2` | `48×48`..`216×96` (×3) | **Média** (cápsula cryo e painéis estéreis) |

---

## Lote P3 — 24 Assets Provisórios Vetoriais (Script `./scripts/assets/generate_p3_vector_assets.py`)

| Grupo | Chaves (`asset_catalog.json`) | Lógico → HD 3× | Prioridade de Upgrade IA |
| :--- | :--- | :---: | :---: |
| **Base 2D Arquitetura (4)** | `tile_base_floor/wall/platform`, `bg_base_bunker` | `48×48`..`216×96` (×3) | **Média** (painel bunker aconchegante) |
| **6 Estações da Base (6)** | `prop_base_elevator`, `prop_base_weapon_rack`, `prop_base_med_cabinet`, `prop_base_ammo_crate`, `prop_base_workbench`, `prop_base_pet_station` | `36×48`..`56×68` (×3) | **Média** (1 prancha 3×2 quando resetar) |
| **4 NPCs + 3 Retratos UI (7)** | `npc_trader_idle`, `npc_mechanic_idle`, `npc_medic_idle`, `npc_pet_handler_idle`, `ui_portrait_mechanic`, `ui_portrait_medic`, `ui_portrait_pet_handler` | `36×44` e `96×112` (×3) | **Alta** (retratos combinando com `ui_portrait_trader` e `ui_portrait_operator`!) |
| **Talentos, Quick-Stack & Arena (7)** | `icon_skill_combat/logistics/survival`, `icon_quick_stack`, `icon_arena_pass`, `prop_arena_gate`, `bg_arena_pit` | `32×32`..`216×96` (×3) | **Baixa** (ícones vetoriais já estão nítidos) |

---

## Lote P4 — 14 Assets Provisórios Vetoriais (Script `./scripts/assets/generate_p4_vector_assets.py`)

| Grupo | Chaves (`asset_catalog.json`) | Lógico → HD 3× | Prioridade de Upgrade IA |
| :--- | :--- | :---: | :---: |
| **UI & Multitool (3)** | `icon_multitool`, `icon_save_slot`, `icon_brightness` | `32×32` → `96×96` | **Baixa** |
| **3 Caixas Temáticas (3)** | `prop_crate_military`, `prop_crate_medical`, `prop_crate_tech` | `36×28` → `108×84` | **Média** (combinar com gatilhos em 1 prancha) |
| **Gatilhos & Terminal Silencioso (8)** | `prop_silent_lever_off/on`, `prop_hacker_terminal_idle/done`, `prop_override_panel_locked/open`, `prop_extraction_silent_locked/ready` | `28×36`..`36×56` (×3) | **Média** (manter silhuetas idênticas off↔on) |

---

## Lote P5.3 — 2 Assets Provisórios Vetoriais (Script `./scripts/assets/generate_p5_vector_assets.py`)

| Grupo | Chaves (`asset_catalog.json`) | Lógico → HD 3× | Prioridade de Upgrade IA |
| :--- | :--- | :---: | :---: |
| **Novas Mochilas (2)** | `icon_backpack_pouch` (Tier 1, `3×3`), `icon_backpack_expedition` (Tier 5, `10×7`) | `32×32` → `96×96` | **Baixa** (ícones vetoriais já estão nítidos e coesos com os demais) |





