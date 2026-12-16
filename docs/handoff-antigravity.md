# Handoff Antigravity — Side Extraction (Pós-P5.3 / Base `ff470b0`)

**Data:** 2026-12-16  
**HEAD em `origin/main`:** `ff470b0` (`feat(p5.3): economia dura, durabilidade agressiva, pet craftavel, mochilas e peso Tarkov`)  
**URLs publicadas (GitHub Pages):**  
* Jogo: `https://rigato.github.io/side-extraction/` (boot padrão abre o Menu Principal com 3 slots de save)  
* Asset Lab: `https://rigato.github.io/side-extraction/?lab=1`

---

## 1. Seu Papel e Documentos Canônicos

Leia primeiro as regras já atualizadas em `./AGENTS.md` e `./GEMINI.md`:
* **Você (Antigravity):** **Planejador Master + Diretor de Arte / Technical Artist**.
  * **Planejamento:** conduz escopo, roadmap, planos de onda/WPs, critérios de aceite, contratos de assets e prompts de disparo para o OpenCode, mantendo documentos ativos em `./docs/`. Planos já consumidos vão para `./docs/old/` (nunca apagar).
  * **Arte / Tech Art:** território exclusivo em `./art-raw/**`, `./scripts/assets/**`, `./public/assets/**` e `./public/assets/asset_catalog.json`.
  * **Proibido alterar:** `./src/**`, `./tests/**`, `./scripts/smoke/**`, arquivos de build/config na raiz, e **nunca editar** `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md` ou `./AGENTS.md` sem autorização explícita do usuário.
* **OpenCode:** **Engenharia de Código e Orquestração** (`./src/**`, `./tests/**`, `./scripts/smoke/**` e configs raiz). Atua estritamente como orquestrador, delegando leitura/implementação/testes a subagentes **somente** nos modelos `opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high` (`high`).
* **Estado atual de `./docs/`:** apenas 4 arquivos ativos na raiz (`gdd-preliminar.md`, `especificacao-tecnica.md`, `pendencias-arte-ia.md` e este `handoff-antigravity.md`); todo o histórico (`P0`–`P4`, `handoff v0.1`–`v0.8`, planos antigos e `brainstorm_finalizado_side_extraction.md`) está arquivado em `./docs/old/`.

---

## 2. Estado Consolidado do Jogo (P0 → P4 Concluídos)

Todos os ciclos planejados a partir do brainstorm original foram implementados, testados (**157 arquivos Vitest**) e publicados em `main`:
* **P0 (Vertical Slice v0.1 & Game Feel):** rebalanceamento do grappling hook (`maxRange 504`, `reelSpeed 580`, `releaseJumpMultiplier 0.72`), ledge climb, fix de drag do 1º item em containers, stacking de munição, botão `ORDENAR` (auto-sort), munição no cinto contando para recarga, ambiente inflamável (*Noita*-like: barris explosivos, poças de óleo, fogo com DoT e luz âmbar), economia (`CR`) + Comerciante, sistema de áudio Web Audio procedural, Lote Chibi 3 (100% sprites HD 3×) e parallax industrial.
* **P1 (Tensão & Identidade Extraction):** extração sob pressão (*Helldivers 2*), escalada de perigo em 3 fases pelo relógio da raid, crafting na Bancada + desmontagem em campo, Pet Mini-Drone ("Mula-01") como *Safe Container* protegido na morte.
* **P2 (Arsenal, Ecossistema & Biomas):**
  * **P2-A:** 4 novas armas (`weapon_carbine`, `weapon_rifle`, `weapon_sniper`, `weapon_grenade_launcher`), carga de demolição (`item_breach_charge`), 5º slot de mod (`stock`: `mod_stock_light`, `mod_stock_heavy`), tiers de Armadura/Cinto/Mochila, slot Capacete/Máscara de Gás, durabilidade/reparo no Abrigo, `safeGrid 2×2`, fix de reel-in do grappling hook e remoção de colisão de tiros em caixas de loot.
  * **P2-B:** IA com looting autônomo, Corporativo Pesado, Pesquisador, Mutantes (`Stalker` e `Brute`), Anomalias (Elétrica e Térmica), Chefe de Setor ("Vigia de Caldeira" / `boss_warden`) + fixes de slot de arma ao entrar em raid, 2ª desmontagem e Hard Reset.
  * **P2-C:** 3 novos biomas jogáveis (`mall` Shopping Soterrado, `metro` Metrô Alagado com água eletrificada e `labs` Laboratórios de Contenção com gás tóxico mitigado por Máscara de Gás) + seletor/desbloqueio de setor no Abrigo (`?biome=` suportado).
* **P3 (Meta-Progressão & Visão Completa):** Base 2D jogável (`BaseScene.ts`) com 3 alas construíveis, 4 NPCs físicos com retratos/serviços (Comerciante, Mecânico, Médico com cura/buff, Especialista em Drones com upgrade `safeGrid 2×2 → 3×2`), botão **Quick-Stack**, sistema de XP/Níveis e Árvore de Talentos em 3 ramos + Respec, Modo Sobrevivência/Ondas (`ArenaScene.ts` via `item_arena_pass` + perks roguelike 1-de-3), suporte unificado a Gamepad (Web Gamepad API + prompts dinâmicos) e painel de Configurações.
* **P4 (Fluxo de Produto, Level Design & IA Tática):**
  * **P4-A:** Menu Principal com **3 slots de save independentes** (criar/jogar/apagar + migração de save legado para Slot 1), entrada sempre pela Base e abandono em raid aplicando regra de morte; slider global de **Brilho / Penumbra Ambiente** (`ambientVisibility`) para calibração entre monitores; `ENABLE_ANOMALIES = false` (override `?anomalies=1`, sem apagar código/testes); fix de drops afundando no chão (`resolveDropPosition`); espessura real `PLATFORM_THICKNESS_PX = 12` nas plataformas para o grappling hook ancorar na face visual; `Ctrl + Clique` fast-move em `ContainerOverlay` e `BaseOverlay` (inativo no inventário solo); desmontagem diferenciada exigindo `item_multitool` (3 cargas) na raid vs. gratuita `+20%` na Base (Mochila e Stash).
  * **P4-B:** Novo Level Design estilo *Dead Cells* (20+ templates irregulares, micro-variação por seed, grafo com ≥ 2 ciclos/loops e rotas alternativas, salas de extração com 3 topologias — 2 lados, cima, baixo — expondo `adjacentRoomIds`/`entryDirections`, e 4 perfis de caixas temáticas com posicionamento variado).
  * **P4-C:** IA Tática estilo *Zero Sievert* (roaming real entre salas via grafo, navegação vertical em plataformas, personalidades por arquétipo com cobertura/recuo/flanco/cura/alerta de rádio), **Extração Silenciosa Condicional** (começa trancada; destravada por 1 de 3 gatilhos secretos com pistas sutis de som/luz: *Alavanca/Disjuntor*, *Terminal do "Hacker"* pago com `CR` ou *Painel de Override* consumindo Eletrônicos/Cartão) e reforços da Extração Ruidosa spawnando longe/fora da câmera por múltiplas direções.
* **P5 (Rebalanceamento Hardcore, Hotfixes & Mecânicas Tarkov):**
  * **P5.1 (`dbc4a02`):** início enxuto (`weapon_pistol`, `2× item_medkit`, `120× ammo_9mm`, stash vazia), morte/abandono esvaziando a mochila sem refill grátis e botão `EQUIPAMENTO BÁSICO` estrito (`!hasAnyWeapon && totalAmmo <= 0` global, medkit condicional apenas com `0` medkits).
  * **P5.2 (`a88ef73`):** fix de colisão de `instanceId` em containers que corrompia o save na extração (BUG #8), bloqueio de looting autônomo de inimigos em sala de cofre trancada + piso mínimo de loot (#7), distinção de toast espaço vs peso + fallback no cinto em `addLoot` (#6), bloco de Vitais (HP + Estamina) no inventário durante raid (#2), `allowedModSlots` por arma (#4), walk `270 px/s`, sprint `414 px/s` (`SHIFT` / `L3`), estamina real com penalidades por peso (`50%/75%/90%/≥95%` sem sprint) e pulo Opção B (`-770 px/s`, `fallGravity 1.25×`, custo `12` de estamina) (#5/#9).
  * **P5.3 (`ff470b0`):** `STARTING_CREDITS = 100`, simulação econômica determinística, Comerciante/Base/Biomas mais caros (reparos mantidos), desgaste de durabilidade acelerado (#1), Cofre Pet bloqueado no início e craftável na Bancada desde a Ala 1 (#3), 5 tiers de mochilas `1×1` quando guardadas (`equip_backpack_pouch` 3×3/12 kg inicial até `equip_backpack_expedition` 10×7/42 kg rara/só craft) e equipamento vestido contando no peso carregado (#10/#11).

---

## 3. Estado da Arte, Catálogo e Cota do Nano Banana

* **Catálogo (`./public/assets/asset_catalog.json`):** **200 entradas validadas** (`0` faltantes):
  * **81 PNGs HD 3× de produção IA (Nano Banana):** Chibi 1.6H base (Operator, Scavenger, Corporate, 3 armas base, 5 mods, 8 tiles + 14 props industriais, 11 ícones UI, 2 retratos Operator + 1 retrato Trader, Lote P0 com 16 loot/FX + 5 fogo/óleo/barril + 3 parallax industriais).
  * **110 PNGs HD 3× vetoriais provisórios** (supersampling Pillow, paleta 70/25/5, marcados com tag `"ai-upgrade-pending"` e listados em `./docs/pendencias-arte-ia.md`), gerados pelos scripts reproduzíveis `./scripts/assets/generate_p1_vector_assets.py`, `generate_p2a_vector_assets.py`, `generate_p2b_vector_assets.py`, `generate_p2c_vector_assets.py`, `generate_p3_vector_assets.py`, `generate_p4_vector_assets.py` e `generate_p5_vector_assets.py`.
  * **9 texturas procedurais 1×** de iluminação/atmosfera (`./scripts/assets/generate_lighting_assets.py`).
* **Cota de Geração de Imagem (Nano Banana / Google AI Pro):**
  * Atingiu o **teto semanal** em `2026-12-14 10:59 BRT` (`HTTP 429 RESOURCE_EXHAUSTED`, reset reportado `75h33m` → **previsão de renovação: `2026-12-17 ~14:30 BRT`**).
  * **Disciplina obrigatória quando voltar a usar `image-generator`:** agrupar **6–9 sprites por prancha `#FF00FF`** (1 chamada por folha) e **proibir explicitamente retries/edições automáticas** no prompt do subagente (evita multiplicar o consumo semanal em 2×–4×).
  * Todas as chaves em `./docs/pendencias-arte-ia.md` são **100% plug-and-play**: ao substituir por arte IA mantendo exatamente `key`, `path`, `width`, `height`, `pixelDensity: 3`, `pivot` e `sockets`, o código do jogo consome automaticamente sem precisar alterar `./src/**`.

---

## 4. Decisões de Produto Consolidadas (Não Reabrir Sem Pedido do Usuário)

* **Direção de arte:** *Noir Industrial Recortado* com proporção **Chibi 1.6H** (rig 4 peças em humanoides: `body`, `backpack`, `foot` ×2, `hand` ×1/×2; vista estritamente lateral ortográfica apontando para a direita; sem sombra no chão; **nunca pixel art**).
* **Pet do *Safe Container*:** **Mini-Drone Carga flutuante ("Mula-01")**, grade `2×2` (expansível para `3×2` na Base Ala 3).
* **Anomalias:** desativadas por padrão (`ENABLE_ANOMALIES = false`) até futuro redesenho — **não apagar**.
* **Extração:** 2 variantes claras — *Ruidosa* (alarme + ondas vindo de fora da câmera) e *Silenciosa* (trancada, destravável por 1 de 3 gatilhos secretos no setor).
* **Desmontagem:** em campo exige `item_multitool` (3 cargas); na Base é gratuita com `+20%` de rendimento (Mochila e Stash).
* **Fast Move (`Ctrl + Clique`):** ativo apenas com dois containers abertos (`ContainerOverlay` e `BaseOverlay`); inativo no inventário solo.
* **Fora de escopo:** Mini Idle Game de Expedições (movido para projeto mobile separado).

---

## 5. Boas Práticas Aprendidas na Coordenação Antigravity ↔ OpenCode

1. **Trabalho paralelo sem conflito no git:** enquanto o OpenCode estiver executando uma onda em `./src/**`, **nunca altere `./public/assets/**` nem `asset_catalog.json`**. Gere e valide tudo em **staging** (`./art-raw/.../staged/` + folha QA) e rode `--publish` somente depois do push do OpenCode.
2. **Diagnóstico cirúrgico antes de planejar bugs:** ao receber feedback de playtest do usuário, faça uma inspeção rápida somente-leitura em `./src/` para localizar arquivos/linhas exatas da causa raiz e incluir no plano/prompt do OpenCode.
3. **Prompts para o OpenCode:** sempre (a) indicar leitura mínima (`./AGENTS.md` + plano ativo), (b) reforçar modo estritamente orquestrador com subagentes apenas em `hy4 flash` / `ds v4.1 flash` (`high`), (c) congelar contratos de catálogo + fallbacks obrigatórios e (d) incluir os gates (`npm run typecheck`, `npm run test:run`, `npm run build`, `git status`, commit + `git push origin main`).
4. **Governança visual:** antes de criar lotes novos de arte ou scripts em `./scripts/assets/`, apresentar o plano curto e aguardar aprovação do usuário (`./GEMINI.md` §5.2).

---

## 6. Próximos Passos Esperados na Nova Sessão

1. **Playtest Pós-P4 e Calibração (eventual P5):** aguardar o feedback do usuário após testar o build publicado em `dc05a73` (balanceamento de combate/economia/ondas, sensação dos novos mapas *Dead Cells* e IA *Zero Sievert*, UX da Base 2D/Arena/Gamepad/Menu 3 Saves, QA auditivo do áudio procedural e eventuais ajustes de parallax).
2. **Upgrade Plug-and-Play de Arte IA (`./docs/pendencias-arte-ia.md`):** a partir de **`2026-12-17 ~14:30 BRT`** (após reset semanal do Nano Banana), priorizar em pranchas compactas os itens de **Prioridade Alta**:
   * Retratos UI dos 3 novos NPCs da Base (`ui_portrait_mechanic`, `ui_portrait_medic`, `ui_portrait_pet_handler` — 1 prancha 3×1 combinando com `ui_portrait_trader` e `ui_portrait_operator`);
   * 4 novas armas + 2 coronhas + C4 (`weapon_carbine/rifle/sniper/grenade_launcher`, `mod_stock_light/heavy`, `fx_breach_charge` — 1 prancha preservando sockets exatos);
   * Mini-Drone "Mula-01" (`pet_companion_idle/move`) + Mutantes (`Stalker`/`Brute`) + Boss Warden (`boss_warden_*`) + Heavy/Researcher.
3. **Empacotamento / Distribuição (quando o usuário decidir):** preparar build final Itch.io / desktop (Tauri/Electron) e key art/cápsulas de loja.
