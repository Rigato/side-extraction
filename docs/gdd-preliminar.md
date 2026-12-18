# Game Design Document (GDD) — Side Extraction

> **Status:** Fonte da Verdade (v0.6 — pós-Ondas P0–P6: loop completo, economia hardcore, estamina/peso aditivo, UX *Tarkov × Zero Sievert*, procgen tático, Base 2D revitalizada e 148 sprites IA HD 3×)
> **Regra de Governança:** Alterações neste documento devem ser solicitadas ou autorizadas explicitamente pelo usuário.

---

## 1. Resumo Executivo

* **Título de Trabalho:** Side Extraction
* **Gênero:** 2D Side-Scrolling Extraction Shooter (PvE), com meta-progressão de abrigo e extração condicional.
* **Plataforma Alvo:** Navegador Web / PC (GitHub Pages como ambiente oficial de teste), com arquitetura preparada para empacotamento futuro (Tauri/Electron — Steam / Steam Deck / ROG Ally).
* **Ambientação:** Megaestrutura subterrânea industrial (*low-tech* + *high-tech* degradado, estilo Zion/*Matrix* e *Barotrauma*).
* **Estado Atual:** Ondas **P0 a P6** concluídas e publicadas — o jogo possui Menu Principal com 3 slots de save, Base 2D diegética e visualmente revitalizada com 3 alas e 4 NPCs, 4 biomas, economia hardcore com desgaste acelerado e morte punitiva, estamina + peso aditivo, inventário *Tarkov × Zero Sievert* (drag-and-drop, mods realistas por arma, descarregar carregador, 10 itens valiosos), progressão RPG (XP/níveis/talentos), modo Arena, geração procedural tática com temas de sala/meia-cobertura/ciclos, IA tática com rádio/looting autônomo/navegação vertical, extração ruidosa com reforços e extração silenciosa condicional com 3 gatilhos secretos.
* **Objetivo do Produto:** Validar e aprofundar o loop central (**entrar enxuto → explorar no escuro → combater com recuo e cobertura → gerenciar peso/estamina/durabilidade → decidir como extrair**) com tensão constante, escassez real e progressão persistente.

---

## 2. Pilares de Design

1. **Agilidade vs. Ganância:** Movimentação *crispy & snappy* (caminhada, sprint com estamina, pulo, escalada de borda, *grappling hook*, plataformas one-way) contrabalanceada pelo **peso total carregado** (inclusive equipamento vestido) e pelo valor do loot.
2. **Tensão no Escuro:** Câmera *zoomed out* com *Fog of War* por linha de visão, cone de lanterna, percepção próxima 360° e ajuste global de penumbra ambiente para legibilidade.
3. **Combate Tático 2D:** Mira livre 360°, recuo real por arma, 5 slots de mods filtrados por arma (`allowedModSlots`), munição por calibre com persistência de carregador, meia-cobertura tática, durabilidade agressiva e IA que flanqueia, recua, busca cobertura, usa rádio, se cura, looteia e navega plataformas.
4. **Cenário Vivo e Reativo:** Salas irregulares e verticais (*Dead Cells*) com temas de sala (`roomTheme`), perigos por bioma (fogo/óleo, água eletrificada, gás tóxico, vidro quebrado), barricadas frágeis destrutíveis, barris explosivos e facções que reagem a ruído, luz e entre si.
5. **Extração é uma Decisão:** Extrair pelo sinalizador ruidoso (defesa de 18 s contra ondas de reforço que invadem a sala) ou descobrir o gatilho secreto que libera a saída silenciosa (3 s de canalização sem ondas).
6. **Base como Hub Diegético Persistente:** Entre raids, o Abrigo 2D concentra estações dedicadas (1 totem = 1 interface focada) para estoque, comércio, crafting, medicina, drones, talentos e expansão — com mobilidade livre na Base independente do peso.

---

## 3. Fluxo de Produto e Core Loop

### 3.1. Menu Principal e Saves
* No boot padrão (`/`), o jogo abre no **Menu Principal** com estética Noir Industrial, título `SIDE EXTRACTION`, fundo atmosférico, **3 slots de save independentes** (`slot-1`, `slot-2`, `slot-3`) e acesso a **CONFIGURAÇÕES**.
* Cada card exibe status (`VAZIO` ou resumo: nível/XP, créditos `CR`, extrações, bioma desbloqueado, data do último save e badge `RAID ABANDONADA` quando aplicável).
* Ações por slot:
  * **JOGAR / NOVO SAVE** — carrega o slot ou cria um save novo (início hardcore: `100 CR`, Stash vazia, `weapon_pistol`, `120× ammo_9mm`, `2× item_medkit` e `equip_backpack_pouch` `3×3`; Cofre Pet bloqueado).
  * **APAGAR** — confirmação armada de 2 cliques, removendo save principal, backup e cópia corrompida daquele slot.
* **Migração gentil:** um save legado único (chave antiga) é importado automaticamente para o `slot-1` apenas se ele estiver vazio, sem perda de progresso.
* Escolher um slot sempre leva à **Base**, nunca diretamente à raid.

### 3.2. Base (Abrigo 2D)
A Base é um bunker lateral 2D navegável com **mobilidade total (sem penalidade de peso/estamina)**, spawn central (`x = 620`) e interação diegética por proximidade (`E`), onde **cada estação abre apenas sua interface focada** (sem tablist global poluído). O jogador pode retornar ao **MENU PRINCIPAL** para trocar de slot.

* **Ala 1 — Abrigo Inicial (sempre liberada):** layout simétrico com **Stash Principal** à direita e **Comerciante** à esquerda do spawn, seguidos pelo **Terminal da Base** (Expansão/Talentos) e **Bancada Improvisada** (crafting básico, incluindo `craft_pet_drone`), além de **2 Elevadores de Incursão** nas extremidades (seletor de bioma).
* **Ala 2 — Oficina & Arsenal:** Mecânico, Bancada Completa e Rack de Armas. Custo de construção: **`1.200 CR + 10 Sucata + 3 Eletrônicos`**. Bônus persistente: `−10%` no custo de reparo e crafting.
* **Ala 3 — Ala Médica, Doca do Drone & Portão da Arena:** Médico, Armário Médico, Especialista em Drones, Doca do Drone e Portão da Arena. Custo: **`3.200 CR + 12 Sucata + 8 Eletrônicos + 6 Suprimentos Médicos`**.
  * **Médico:** vende um buff pré-raid por **`250 CR`** (um por raid): `+15 HP máximo` ou `+10% de resistência` (dano recebido `×0,9`), consumido ao iniciar a próxima raid.
  * **Cofre do Drone (Pet "Mula-01"):** desbloqueado via crafting (`craft_pet_drone`: `12 Sucata + 8 Eletrônicos + 4 Supr. Médicos`), começando oculto nos menus enquanto bloqueado; oferece grade segura `2×2` (sem armas, sem peso) e upgrade para `3×2` na Ala 3 por **`900 CR + 4 Eletrônicos`**.
  * **Portão da Arena:** libera o modo Arena de Sobrevivência mediante `item_arena_pass` na Stash ou Mochila.
* **Estações e NPCs:** Comerciante (`trader`), Mecânico (`npc_mechanic`), Médico (`npc_medic`), Especialista em Drones (`npc_pet_handler`), com retratos IA HD 3× e painéis enxutos estilo *Tarkov × Zero Sievert*.

### 3.3. Ciclo da Incursão (Raid)
1. Na Base, o jogador organiza **equipamento, mochila, cinto**, gerencia reparos/munição e escolhe o **bioma** em um dos Elevadores.
2. Entra em um setor procedural determinístico por `(seed, bioma)` com 12 salas principais, temas de sala, rotas alternativas e ciclos.
3. Explora, combate inimigos e facções usando meia-cobertura e hazards, abre caixas temáticas, cofre e salas opcionais, monitora **HP/estamina**, **peso**, **durabilidade**, **relógio da raid** (15 min padrão com 3 Fases de Perigo), **ruído** e **visibilidade**.
4. Decide entre **extração ruidosa** (defesa contra ondas de reforço) ou descobrir o gatilho que libera a **extração silenciosa**.
5. Extrai com sucesso, morre ou tem o tempo esgotado. O resultado exibe relatório de perdas/ganhos, XP e créditos, e retorna à Base.

### 3.4. Regras de Extração, Morte, Abandono e Persistência
* **Extração bem-sucedida:** persiste todo o progresso no slot ativo, calcula XP/CR e retorna à Base. O loot permanece no personagem (nada é depositado automaticamente); na Base o jogador decide o que guardar na Stash, vender, desmontar ou levar na próxima incursão.
* **Extração Ruidosa (`alarm`):** terminal `prop_extraction_terminal_idle` → `active`, rótulo `EXTRAÇÃO RUIDOSA [ALARME · DEFESA]`. Ao ativar o sinalizador, inicia defesa de **18 s** com **2 ondas de reforços** em **3 s** e **8,5 s** (2 inimigos por onda), sirene e ruído de 1500 px. Reforços nascem fora da câmera/visão do jogador, em salas conectadas válidas (`≥ 480 px`), distribuídos entre as direções de entrada e avançando com ordem de assalto (`1,65×` velocidade, sem travar em degraus/plataformas) até a zona de extração. Ao sobreviver, o embarque é concluído em 1,2 s.
* **Extração Silenciosa (`silent`):** sempre inicia **trancada** (`prop_extraction_silent_locked`, rótulo `EXTRAÇÃO SILENCIOSA [TRANCADA]`). Interagir mostra a dica da condição sorteada na raid. Um único gatilho secreto determinístico por raid (em outra sala/ala, nunca na mesma sala da extração silenciosa nem no spawn) a libera:
  1. **Alavanca / Disjuntor (`lever`):** `prop_silent_lever_off` → `_on`; interação gratuita.
  2. **Terminal do Hacker (`hacker`):** `prop_hacker_terminal_idle` → `_done`; transfere **150 CR** do saldo persistente do slot.
  3. **Painel de Override (`override`):** `prop_override_panel_locked` → `_open`; consome **1× `loot_electronics`** ou **1× `item_keycard`** da Mochila, Cinto ou cofre do Pet (prioridade ao eletrônico).
  * Ao ativar: troca o sprite, toca SFX de confirmação, emite toast `SAÍDA SILENCIOSA LIBERADA NO SETOR` e destrava o terminal para `prop_extraction_silent_ready` (`EXTRAÇÃO SILENCIOSA [LIBERADA]`). Exige segurar `E` por **3 s** na zona, sem disparar ondas/alarme.
  * **Pistas sensoriais:** pulso luminoso discreto no gatilho e zumbido/faísca/bipe de proximidade com atenuação por distância e throttle.
* **Morte ou tempo esgotado (Política Punitiva Determinística):**
  * **Sempre perdidos:** mochila e cinto equipados **e** todo o conteúdo de ambos.
  * **Armadura e capacete/máscara equipados:** **45%** de chance determinística de perda; se sobreviverem, sofrem **20%–60%** de dano na durabilidade atual.
  * **Armas equipadas:** nunca são perdidas, mas sofrem **20%–60%** de dano na durabilidade atual.
  * **Permanecem intactos:** **Stash**, **cofre do Pet** (se desbloqueado), **créditos `CR`**, **progressão (XP/talentos)**, **biomas desbloqueados**, **alas construídas** e **buff pré-raid** (se não consumido).
  * **Anti-softlock (`EQUIPAMENTO BÁSICO`):** disponível na Base estritamente quando o jogador não possui nenhuma arma e está com munição total zerada (concede pistola + 9mm, `1× medkit` apenas se tiver `0` medkits e `equip_backpack_pouch` se não possuir nenhuma mochila).
* **Abandono (fechar aba/janela durante a raid):** `raidWasActive` é gravado no slot ao iniciar a run. Ao reabrir aquele slot, aplica-se a mesma regra de perda na Base sem conceder XP nem contar como extração.

---

## 4. Sistemas de Jogo

### 4.1. Movimentação, Estamina e Controles
* `A / D`: caminhar (`270 px/s`, escalonado pelo peso).
* `Shift Esquerdo` (ou `L3` no Gamepad): **Sprint** (`414 px/s`), drenando a barra de estamina (`STAMINA.max = 100`). A recuperação de estamina sofre penalidades progressivas por faixa de peso (`50%`, `75%`, `90%`) e é **bloqueada em `≥ 95%`** do peso máximo (sem sprint).
* `W / Espaço`: pular (velocidade `-770 px/s`, gravidade de queda `1,25×`, custo `12` de estamina) / escalar bordas baixas (*ledge climb*).
* `S`: agachar (collider `34 px`, `0,5×` no chão, velocidade plena em *crouch-jump* aéreo) / descer por plataformas one-way (`drop-through`).
* `Mouse`: mira 360° e direção do cone da lanterna.
* `Clique Esquerdo`: atirar (recuo dinâmico + dispersão).
* `Clique Direito` ou `E` (fora de interação): *Grappling Hook* em sólidos e plataformas `metal` vindo por baixo, com boost de saída (`releaseJumpMultiplier = 1,05`, ou superior conforme ajuste fino).
* `E`: interagir (estações, containers, pickups, extração, gatilhos); segurar `E` na extração silenciosa liberada.
* `R`: recarregar | `G`: lançar granada/explosivo | `Tab`: Inventário/Mochila (com bloco de Vitais HP + Estamina visível durante raid) | `F10`: Configurações.
* **UX de Inventário (*Tarkov × Zero Sievert*):**
  * **Drag-and-drop completo:** arrastar itens entre grades, para slots de equipamento (`EquipmentStrip`) e mods direto para os sockets da arma (arrastar um mod mantém a arma selecionada; clique seco `< 4 px` seleciona o mod). Arrastar qualquer item/arma/equipamento/mod para fora da moldura em raid **larga no chão** (preservando durabilidade, mods e munição no carregador; largar mochila/cinto com conteúdo espalha tudo no chão).
  * **Clique em célula vazia:** deseleciona o item atual (nunca move acidentalmente).
  * **`Ctrl + Clique`:** move rapidamente entre Caixa ↔ Mochila e Stash ↔ Mochila, **empilhando primeiro nos stacks existentes (do maior para o menor)** e **equipando automaticamente** quando o slot correspondente no operador estiver vazio.
  * **Auto-equip do chão (`E`):** armas grandes, mochilas, cintos, armaduras e capacetes coletados do chão vão direto para o slot livre do operador caso a mochila não tenha espaço.
  * **Container unificado:** abrir uma caixa em raid exibe o `InventoryWorkspace` completo com `CAIXA` (âmbar) acima de `MOCHILA` (ciano).
* **Gamepad:** mapeamento unificado com deadzone ajustável, sensibilidade de mira configurável e prompts dinâmicos por dispositivo.

### 4.2. Peso Aditivo, Inventário e Equipamento
* **Modelo de Peso Aditivo:** o operador possui **14 kg de carga base** + bônus do cinto (`+2 / +4 / +6 kg`) + bônus da mochila (`+4 kg` até `+28 kg`) + talentos de Logística. **Todo equipamento vestido e munição carregada contam no peso** (apenas o Cofre do Pet não conta peso). Na Base a mobilidade é 100% livre.
* **5 Tiers de Mochilas (`1×1` quando guardadas como loot/stash):**
  1. Pochete Improvisada (`equip_backpack_pouch`): grade `3×3`, `+4 kg` (inicial).
  2. Mochila Compacta (`equip_backpack_small`): grade `5×4`, `+8 kg`.
  3. Mochila Tática (`equip_backpack_standard`): grade `6×5`, `+14 kg`.
  4. Mochila de Carga (`equip_backpack_large`): grade `8×6`, `+20 kg`.
  5. Mochila de Expedição (`equip_backpack_expedition`): grade `10×7`, `+28 kg` (rara / apenas crafting).
* **Demais Grades e Vestíveis:** Stash `12×8`; Cinto (`3×1`, `4×1` ou `5×1`, apenas itens `1×1`); 4 armaduras (`light` 20%, `basic` 25%, `tactical` 35%, `heavy` 50% DR); 2 capacetes (`helmet_tactical` 8% DR e `gas_mask` 5% DR + 85% res. gás).
* **Suprimentos e Empilhamento:**
  * **2 Medkits:** `item_medkit` (`1×1`, stack 2, `+35 HP`) e `item_medkit_large` (`2×1`, stack 1, `+75 HP`).
  * **Materiais leves e empilháveis:** `loot_electronics` (`1×1`, `0,20 kg`, stack 5), `loot_scrap` (`1×1`, `0,45 kg`, stack 3), `loot_medsupplies` (`1×1`, `0,25 kg`, stack 4).
  * **10 Itens Valiosos de venda (100% CR):** `loot_copper_coil` (`150 CR`) até `loot_blackbox` (`2.400 CR`), com tamanhos variados (`1×1` até `3×2`) e empilhamento coerente.
* **Munição por calibre:** `9mm`, `12g`, `5.56`, `7.62`, `40mm`. Munição no Cinto conta como fonte de recarga. **Quick-Stack** e **Auto-Sort** disponíveis na Base.

### 4.3. Arsenal, Mods, Durabilidade, Carregador e Desmontagem
* **Armas (7) com grids proporcionais e `allowedModSlots` realista:**
  * Pistola 9mm (`2×1`), SMG 9mm (`2×2`), Shotgun 12g (`4×1`), Carabina 5.56 auto 30 balas (`3×2`), Rifle 7.62 semi 20 balas (`3×2`), Sniper 7.62 dano 130 (`5×1`) e Lança-Granadas 40mm (`4×2`).
  * Apenas os sockets compatíveis de cada arma aparecem na UI (slots inexistentes são omitidos).
* **Mods (5 slots):** Boca/Cano (`mod_suppressor`, `mod_compensator`), Mira (`mod_optic`), Empunhadura (`mod_foregrip`), Carregador (`mod_extended_mag`) e Coronha (`mod_stock_light`, `mod_stock_heavy`).
* **Persistência do Carregador e Descarregar:** `ammoInMagazine` é salvo na instância da arma (inclusive `0`, eliminando exploit de reload). Qualquer arma (equipada, mochila ou stash) pode ser descarregada via botão **`DESCARREGAR`** (`cmd:unloadWeapon`), devolvendo as balas ao inventário (com descarga parcial segura se faltar espaço/peso).
* **Durabilidade agressiva e Reparo convexo:** desgaste acelerado por disparo e por dano absorvido (`1,6`/dano; arma trava em `0` e sofre `1,5×` dispersão abaixo de `25%`). O custo de reparo (CR ou Sucata) escala de forma convexa conforme o dano perdido e o tier do item, com descontos da Ala 2 (`−10%`) e talento (`−15%`).
* **Explosivos:** Granada (`item_grenade`), Carga de Demolição (`item_breach_charge`) para abrir paredes frágeis e porta do cofre, e granadas 40mm.
* **Desmontagem diferenciada e monotônica por tier:**
  * **Em campo (raid):** exige `item_multitool` (3 cargas) na Mochila, Cinto ou cofre do Pet.
  * **Na Base:** gratuita em Mochila ou Stash, rendimento **+20%** (piso `+1` sucata), sempre rendendo mais materiais em equipamentos de tier superior.
* **Crafting e economia:** **17 receitas** na Bancada (munições, granada, 2 medkits, 7 mods, `craft_pet_drone`, `craft_backpack_expedition`); `STARTING_CREDITS = 100`; Comerciante compra `loot` a 100% e demais itens a 60%.

### 4.4. Geração Procedural e Biomas (*Dead Cells* + P6.2)
* **4 biomas desbloqueáveis:**
  | Bioma | Tema | Perigos característicos | Desbloqueio |
  | :--- | :--- | :--- | :--- |
  | **Complexo Industrial** (`industrial`) | Caldeiras e galpões | Óleo, barril explosivo, fogo | Disponível desde o início |
  | **Shopping Soterrado** (`mall`) | Salões, mezaninos e vitrines | Vidro quebrado / cacos, escombros | 3 extrações ou 1.800 CR |
  | **Metrô / Túneis Alagados** (`metro`) | Corredores, vagões e água | Água eletrificada | 7 extrações ou 4.200 CR |
  | **Laboratórios de Contenção** (`labs`) | Módulos técnicos e cápsulas | Gás tóxico | 12 extrações ou 8.500 CR |
* **Estrutura do setor:** grafo não linear em malha 2×5 com 12 salas principais, **2–4 ciclos reais** (loops com escotilhas verticais e rotas alternativas) e **24 templates irregulares** com micro-variação determinística por `(seed, bioma, sala)`.
* **Refinamento Tático (P6.2):**
  * **5 temas de sala (`roomTheme`):** `control`, `storage`, `utility`, `medical`, `security` + 3 perfis de corredores de costura (`bulkhead`, `tactical`, `technical`), guiando props, iluminação e caixas.
  * **Meia-cobertura tática (`halfCover`, 34 px)** além de pilares sólidos, criando trocas de tiro reais com agachamento.
  * **Salas de Extração (3 topologias):** Passagem Aberta, Poço/Claraboia e Subnível.
  * **Garantias:** sala de spawn segura, 2 extrações distantes, 1 cofre trancado (`vault_door`) protegido contra looting autônomo de inimigos e com piso mínimo garantido de loot em todas as caixas internas, `keycard_crate` distante, 2–4 paredes frágeis em atalhos opcionais, 5–9 containers e 8–14 inimigos.
* **Determinismo:** 100% reproduzível para o mesmo `(seed, bioma)` (`?seed=42`).

### 4.5. Caixas de Loot Temáticas
* **4 perfis** com sprites IA HD 3×, tabelas e títulos próprios: **Caixa Militar** (`CAIXA MILITAR`), **Baú Médico** (`BAÚ MÉDICO`), **Case Técnico** (`CASE TÉCNICO`) e **Caixote de Suprimentos** (`CAIXOTE DE SUPRIMENTOS`).
* Sorteio determinístico ponderado por `(roomTheme, bioma, seed)`, apoiadas em pisos/mezaninos/nichos alcançáveis, sem colisão para tiros e com piso mínimo garantido dentro de salas trancadas por keycard.

### 4.6. Inimigos, Facções e IA Tática (*Zero Sievert*)
* **7 arquétipos em 3 facções hostis entre si e ao jogador:** Sucateiro (`scavenger`, 60 HP, escopeta com 4 pellets, alcance 360), Soldado Corporativo (`corporate`, 98 HP, rajada + rádio), Juggernaut Pesado (`heavy`, 190 HP, 35% DR), Pesquisador Técnico (`researcher`, 50 HP, evasivo), Stalker Mutante (`mutant_stalker`, 65 HP), Bruto Mutante (`mutant_brute`, 180 HP) e chefe **Vigia de Caldeira** (`boss_warden`, 520 HP, 45% DR, morteiro 40 mm com fase de fúria ≤ 50% HP, 50% de chance no cofre).
* **Máquina de estados tática:** `roam`, `patrol`, `investigate`, `engage`, `reposition_flank`, `retreat_cover`, `heal` (1× para humanos) e `dead`.
* **Looting autônomo:** inimigos coletam itens do cenário (respeitando bloqueio de salas trancadas).
* **Navegação vertical e reforços:** saltam (`168 px`) e descem plataformas one-way (`drop-through`) para perseguir e flanquear; ondas da extração ruidosa usam ordem de assalto contínua até alcançar a zona de extração.
* **Feedback de dano (VFX):** vinheta vermelha + tint + shake no jogador; hit-flash branco + números flutuantes + faíscas no inimigo.

### 4.7. Iluminação, Fog of War e Ambientação Sonora
* **Iluminação:** escuridão ambiente com paleta 70/25/5, cone de lanterna com oclusão por raycast, feixes volumétricos, luminárias com flicker, blooms, visores por facção, beacon de extração, pulso discreto de gatilho e iluminação quente/camadas de profundidade na Base 2D.
* **Fog of War:** visão por cone com LOS + percepção próxima 360° + memória tática de containers.
* **Penumbra ajustável:** configuração global `ambientVisibility` (`0..100`, padrão `40`) mapeando escuridão máxima (`0% → 0,96`, `40% → 0,88`, `100% → 0,74`).
* **Áudio procedural:** 43 SFX Web Audio + ambiência com ducking (−10 dB em overlays), atenuação/pan espacial, volumes separados persistidos (sem trilha musical ainda).
* **Anomalias:** sistema elétrico/térmico preservado no código e testes, porém **desligado por padrão** (`ENABLE_ANOMALIES = false`; override `?anomalies=1`).

### 4.8. Meta-Progressão
* **Créditos (`CR`):** moeda persistente (`STARTING_CREDITS = 100`) obtida em raids/venda de itens valiosos/Arena.
* **XP e Níveis (1–15):** XP para nível `L → L+1` = `100 + (L−1)×50`; nível 1 nasce com 1 ponto de talento e cada nível concede +1 ponto.
* **Árvore de Talentos:** 3 ramos × 4 nós (12 nós, rank único) em **Combate**, **Logística** e **Sobrevivência & Mobilidade**; Respec `25 CR/ponto`.
* **Biomas, Alas da Base e Cofre do Pet:** progressão estrutural persistente com custos calibrados para curva lenta e recompensadora.
* **Modo Arena de Sobrevivência:** sala fechada `1920×1080` (Ala 3 + `item_arena_pass`), 5 ondas base + loop infinito escalado, 1 perk roguelike entre 3 por onda, drops instantâneos entre ondas; concede XP/CR sem alterar `biomeProgress`.

---

## 5. Direção de Arte e UI

* **Estilo:** "Noir Industrial Recortado" — 2D estilizado fosco e limpo, contornos escuros definidos, sem pixel art.
* **Personagens:** esquema único **Chibi 1.6H** (altura lógica **52 px**, pés em `y = 0`, collider `24×50` / `34` agachado, rig minimalista de **4 peças**: `body` `36×44`, `backpack`, `foot` ×2, `hand` ×1/×2; arma/luvas orbitam 360° com flip em ±90°).
* **Arte HD 3×:** PNGs individuais com `pixelDensity: 3` e dimensões lógicas em `./public/assets/asset_catalog.json` (sem Texture Atlas/WebP). Catálogo atual: **211 entradas** (`202` HD 3× + `9` texturas de iluminação/FX 1×, `0` faltantes), sendo **148 sprites finais em IA HD 3×** (personagens, chefes, mutantes, armas, mods, retratos, 10 itens valiosos, NPCs/estações/arquitetura da Base, caixas, extrações e props hero dos biomas) e **54 vetoriais provisórios HD 3×** restantes (catalogados em `./docs/pendencias-arte-ia.md`).
* **Paleta 70/25/5:** 70% escuro/chumbo/ferrugem/concreto | 25% luz fluorescente fria/vapor (e âmbar quente no bunker da Base) | 5% emissivos funcionais (Âmbar = fogo/explosivo/cofre; Vermelho = inimigo/alerta; Ciano = extração/high-tech).
* **UI:** estética tática limpa inspirada em *Escape from Tarkov* e *Zero Sievert* (React + Tailwind + SVG), sem redundâncias ou vazamento de debug, ícones proporcionais ao tamanho de grid das armas/medkits, overlays com foco/acessibilidade e HUD enxuto.
* **Debug/QA:** rota `/?lab=1` mantém Asset Lab funcional com todos os 211 assets, preview com pivot/escala, rig Chibi e grade de cards.

---

## 6. Roadmap e Estado de Entrega

| Onda | Conteúdo principal | Status |
| :--- | :--- | :--- |
| **P0** | Vertical slice, game feel, ambiente inflamável, economia CR, comerciante, áudio | Concluído |
| **P1** | Extração sob pressão, relógio/fases de perigo, crafting/desmontagem, Pet cofre seguro | Concluído |
| **P2** | Arsenal (7 armas), 5 slots de mods, durabilidade, 7 arquétipos, 4 biomas, facções vivas | Concluído |
| **P3** | Base 2D jogável/construível, XP/talentos, Arena, gamepad/configurações, catálogo HD | Concluído |
| **P4** | Menu 3 saves, penumbra, flag anomalias, procgen *Dead Cells*, caixas temáticas, IA tática e extração silenciosa | Concluído |
| **P5** | Economia hardcore, estamina/sprint, peso aditivo, 5 mochilas 1×1, drag-and-drop *Tarkov*, morte punitiva, 10 itens valiosos, descarregar arma e Pacotes IA A–D | Concluído |
| **P6** | Rework completo da UI (*Tarkov × Zero Sievert*), procgen tático (`roomTheme`, meia-cobertura, hazards) e revitalização visual + IA HD 3× da Base 2D | Concluído |

**Backlog futuro (candidatos para P7+, sujeitos à priorização do usuário):** baús temáticos construíveis na Base (munição, médico, recursos, explosivos), missões/contratos de NPCs, chefes dedicados para `mall`/`metro`/`labs`, utilidades passivas do Mini-Drone, trilha sonora adaptativa, tutorial/onboarding diegético, i18n/remapeamento de teclas e empacotamento Tauri/Electron.
