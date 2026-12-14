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

