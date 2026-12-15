# Plano P3 — Meta-Progressão, Base 2D Jogável e Visão Completa do Produto

**Projeto:** Side Extraction  
**Prioridade:** P3 (Visão Completa — executar após concluir Onda P2-C)  
**Pré-requisito:** P0, P1 e P2 (Ondas A, B e C) concluídos e publicados  
**Fontes da verdade:** `./docs/old/brainstorm_finalizado_side_extraction.md` (§5), `./docs/especificacao-tecnica.md` (§1)

---

## 1. Objetivo do P3

Entregar os **4 pilares finais da visão completa do produto** de forma integrada e retrocompatível com o save existente:
1. **WP3.1 — Base 2D Jogável e Construível (estilo *Terraria*):** cena explorável com expansão de alas, estações temáticas, botão **Quick-Stack** e 4 NPCs físicos interativos (mantendo atalhos rápidos de menu para zero fricção).
2. **WP3.2 — Progressão RPG (XP, Níveis e Árvore de Talentos):** 3 ramos enxutos e impactantes (Combate, Logística, Sobrevivência/Mobilidade) + Respec.
3. **WP3.3 — Modo Secundário: Sobrevivência / Ondas (*Brotato* / *Vampire Survivors*):** arena fechada acessada via ticket consumível (`item_arena_pass`), ondas crescentes, perks roguelike entre ondas e opção de extrair recompensas.
4. **WP3.4 — Gamepad / Portáteis (Steam Deck / ROG Ally) e Configurações:** camada unificada de controle em gameplay e overlays + painel de configurações + prontidão para distribuição Web/Itch.io e desktop (preservando build 100% compatível com GitHub Pages).

> *(Nota de governança: O "Mini Idle Game de Expedições" foi descartado deste jogo no brainstorm §5 para virar um projeto mobile separado e não faz parte do P3.)*

---

## 2. Divisão Clara de Responsabilidades

| Frente | Responsável | Território de Arquivos |
| :--- | :--- | :--- |
| `BaseScene.ts`, expansão de salas, Quick-Stack, NPCs interativos, `skills.ts` + `SkillTreeOverlay.tsx`, `ArenaScene.ts` (ondas/perks), `Gamepad` + `SettingsModal`, persistência retrocompatível e testes Vitest | **OpenCode** | `./src/**`, `./tests/**`, `./scripts/smoke/**` |
| 24 novos PNGs HD 3× (tiles/bg da Base 2D, 6 estações temáticas, 4 NPCs Chibi + 3 retratos novos, 3 ícones de ramos de talentos, ícones `arena_pass` e `quick_stack`, portão e fundo da Arena) + catálogo | **Antigravity** | `./art-raw/**`, `./scripts/assets/**`, `./public/assets/**`, `./public/assets/asset_catalog.json` |

---

## 3. Contrato Congelado de Assets do P3 (24 novos PNGs HD 3× — Antigravity)

> Todos em `pixelDensity: 3`, inicialmente gerados em modo vetorial HD 3× (marcados com `"ai-upgrade-pending"` em `./docs/pendencias-arte-ia.md` para eventual troca plug-and-play pós-reset do Nano Banana). O OpenCode deve lê-los **exclusivamente via `./public/assets/asset_catalog.json` + `catalogDisplay`**, mantendo fallback geométrico/SVG quando indisponíveis.

| Grupo | Chaves (`asset_catalog.json`) | Categoria | Lógico → HD 3× | Pivot |
| :--- | :--- | :--- | :---: | :---: |
| **Base 2D — Tiles & Fundo (4)** | `tile_base_floor`, `tile_base_wall`, `tile_base_platform` | `world/tiles` | `48×48` → `144×144` | `{0, 0}` |
| | `bg_base_bunker` | `world/props` | `216×96` → `648×288` | `{108, 96}` |
| **Estações da Base 2D (6)** | `prop_base_elevator` (elevador de raid) | `world/props` | `56×68` → `168×204` | `{28, 68}` |
| | `prop_base_weapon_rack` (rack de armas) | `world/props` | `44×48` → `132×144` | `{22, 48}` |
| | `prop_base_med_cabinet` (armário médico) | `world/props` | `36×48` → `108×144` | `{18, 48}` |
| | `prop_base_ammo_crate` (caixa de munição) | `world/props` | `40×32` → `120×96` | `{20, 32}` |
| | `prop_base_workbench` (bancada de crafting/reparo) | `world/props` | `52×40` → `156×120` | `{26, 40}` |
| | `prop_base_pet_station` (doca do drone Mula-01) | `world/props` | `40×42` → `120×126` | `{20, 42}` |
| **NPCs Físicos da Base (4)** | `npc_trader_idle`, `npc_mechanic_idle`, `npc_medic_idle`, `npc_pet_handler_idle` | `characters` | `36×44` → `108×132` | `{18, 44}` |
| **Retratos UI dos Novos NPCs (3)** | `ui_portrait_mechanic`, `ui_portrait_medic`, `ui_portrait_pet_handler` *(Comerciante já usa `ui_portrait_trader`)* | `ui/icons` | `96×112` → `288×336` | `{48, 112}` |
| **Talentos & Quick-Stack (4)** | `icon_skill_combat`, `icon_skill_logistics`, `icon_skill_survival`, `icon_quick_stack` | `ui/icons` | `32×32` → `96×96` | `{16, 16}` |
| **Modo Arena / Ondas (3)** | `icon_arena_pass` | `ui/icons` | `32×32` → `96×96` | `{16, 16}` |
| | `prop_arena_gate` | `world/props` | `56×64` → `168×192` | `{28, 64}` |
| | `bg_arena_pit` | `world/props` | `216×96` → `648×288` | `{108, 96}` |

---

## 4. Responsabilidades do OpenCode (WP3.1 → WP3.4)

### WP3.1 — Base 2D Jogável e Construível (`BaseScene.ts` + Quick-Stack + NPCs)
* **Cena `BaseScene.ts`:** abrigo subterrâneo 2D explorável com o operador caminhando/pulando entre plataformas (com iluminação quente/âmbar acolhedora contrastando com as raids), **mantendo atalhos rápidos no HUD/topo** (`[I]` Inventário/Stash, `[T]` Talentos, `[B]` Comerciante/Bancada, `[R]` Iniciar Raid) para quem preferir acesso imediato sem andar.
* **Construção / Expansão de 3 Alas da Base (persistido no save):**
  1. **Ala 1 — Abrigo Inicial (desbloqueada):** Elevador de Incursão (`prop_base_elevator`), Comerciante (`npc_trader_idle`), Caixa de Munição (`prop_base_ammo_crate`) e Stash principal.
  2. **Ala 2 — Oficina & Arsenal** (desbloqueável com `CR` + `Sucata`): libera Mecânico (`npc_mechanic_idle`), Bancada (`prop_base_workbench`), Rack de Armas (`prop_base_weapon_rack`) e +2 linhas de Stash (ou desconto em reparo/crafting).
  3. **Ala 3 — Ala Médica, Doca do Drone & Portão da Arena** (desbloqueável com `CR` + `Eletrônicos` + `Suprimentos médicos`): libera Médico (`npc_medic_idle` — cura total + buff temporário pré-raid de +15 HP ou +10% resistência), Armário Médico (`prop_base_med_cabinet`), Especialista em Drones (`npc_pet_handler_idle` + `prop_base_pet_station` — upgrade do `safeGrid` `2×2 → 3×2`) e acesso ao Portão da Arena (`prop_arena_gate`).
* **Quick-Stack (`cmd:quickStack`):** botão com `icon_quick_stack` no Inventário/Base que transfere em 1 clique itens da mochila para a Stash sempre que já existir item do mesmo `defId` na Stash (consolidando pilhas empilháveis e preservando itens que não têm par na Stash).

### WP3.2 — Progressão RPG (XP, Níveis e Árvore de Talentos)
* **Sistema puro `./src/shared/skills.ts`:**
  * XP ganho por extração (abates, valor de loot extraído, salas visitadas, chefe abatido, ondas na Arena); curva de nível limpa (ex.: níveis 1–15), 1 ponto de talento por nível.
  * **3 Ramos (3–4 nós cada, efeitos reais e testáveis):**
    * **Combate (`icon_skill_combat`):** `-12%` tempo de recarga, `-12%` recuo vertical/lateral, `+10%` dano crítico/precisão, `+15%` durabilidade efetiva de armas.
    * **Logística (`icon_skill_logistics`):** `+6 kg` capacidade de peso, `+15%` valor de venda no comerciante, `+1` sucata extra em desmontagens, `-15%` custo de reparo/crafting.
    * **Sobrevivência & Mobilidade (`icon_skill_survival`):** `+15%` cura de medkits, `+12%` alcance/velocidade do grapple, `-20%` raio de ruído de passos, `-25%` dano de hazards (fogo/gás/eletricidade).
  * Ação **RESPEC** (reembolsa todos os pontos por taxa em `CR`).
* **UI:** `SkillTreeOverlay.tsx` acessível no Abrigo/Base + resumo de XP ganho e level-up no `ResultOverlay`.

### WP3.3 — Modo Secundário: Sobrevivência / Ondas (`ArenaScene.ts`)
* **Entrada via Ticket (`item_arena_pass`):** item `1×1` empilhável (`stackMax: 5`), comprável no Comerciante (alto valor) e drop raro em cofres/chefes. Consumido ao entrar pelo Portão da Arena (`prop_arena_gate`) ou botão na Base.
* **Loop de Arena (`ArenaScene.ts`):**
  * Arena fechada de 1 sala multi-plataforma com fundo `bg_arena_pit`, iluminação de holofotes industriais e spawns laterais telegrafados.
  * Ondas crescentes (ex.: 1 a 5+ ondas misturando Scavengers, Corporativos, Mutantes Stalkers/Brutes e Pesado na onda 5) com drops instantâneos de munição/cura entre ondas.
  * Ao vencer cada onda: modal de **Escolha de Perk Roguelike (1 entre 3)** (ex.: `+20% cadência`, `+25 HP máx`, `munição incendiária`, `recarga rápida`, `velocidade +15%`, válidos durante a sessão da Arena) + opção **EXTRAIR AGORA COM RECOMPENSAS** (garante créditos + materiais/itens raros acumulados direto no Stash) vs. **PRÓXIMA ONDA (risco maior, prêmio maior)**. Morrer na Arena **não perde** equipamento vestido (mantém a regra do jogo; só perde o ticket e as recompensas não extraídas da Arena).

### WP3.4 — Gamepad / Portáteis e Configurações
* **Camada de Input Unificada (`./src/game/systems/GamepadSystem.ts` + hook UI):**
  * Suporte completo à Web Gamepad API (Xbox / PlayStation / Steam Deck / ROG Ally):
    * Stick esquerdo: movimento + agachar/descer plataforma (`S` / baixo).
    * Stick direito: mira 360° com cursor reticular assistido (deadzone configurável ~0.18).
    * `RT`/`R2`: atirar · `LT`/`L2` ou `RB`/`R1`: grappling hook (disparo + reel-in) · `A`/`Cross`: pular / soltar hook · `X`/`Square`: recarregar · `Y`/`Triangle`: trocar arma · `B`/`Circle`: interagir (`E`) / fechar overlay · `LB`/`L1`: usar granada/medkit rápido · `Start`/`Select`: inventário/configurações.
    * Navegação por D-pad/LB-RB nos overlays principais e **prompts dinâmicos** (exibindo glyphs de controle quando o último input foi gamepad, ou teclas quando teclado/mouse).
* **Painel de Configurações (`SettingsOverlay.tsx`):** volume SFX, volume Ambiência, Mute, deadzone/sensibilidade de mira do Gamepad, modo de prompts e atalho para o Hard Reset do save.
* **Build & Portabilidade:** garantir que `npm run build` continua 100% compatível com GitHub Pages e estrutura limpa pronta para empacotamento desktop (Tauri/Electron) sem quebrar testes/CI.

---

## 5. Critérios de Aceite do P3

* [ ] Base 2D (`BaseScene`) navegável com expansão das 3 alas persistida no save, 4 NPCs físicos interativos, estações temáticas e **Quick-Stack** funcional (com atalhos rápidos preservados).
* [ ] Sistema de XP, níveis e Árvore de Talentos (3 ramos + Respec) com impacto real nos cálculos de combate, peso, economia e sobrevivência.
* [ ] Modo Sobrevivência/Ondas (`ArenaScene`) jogável de ponta a ponta com `item_arena_pass`, escolha 1-de-3 perks entre ondas e extração segura de recompensas.
* [ ] Gamepad funcionando em gameplay e menus principais + tela de Configurações persistida.
* [ ] Todos os 24 novos assets HD 3× do P3 integrados exclusivamente via `asset_catalog.json` (total `184` entradas), `/?lab=1` atualizado, `npm run typecheck`, `npm run test:run` e `npm run build` 100% verdes.
