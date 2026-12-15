# Game Design Document (GDD) — Side Extraction

> **Status:** Fonte da Verdade (v0.5 — pós-Ondas P0–P4: loop completo, Base 2D, meta-progressão, level design estilo *Dead Cells*, IA tática estilo *Zero Sievert* e extração condicional)
> **Regra de Governança:** Alterações neste documento devem ser solicitadas ou autorizadas explicitamente pelo usuário.

---

## 1. Resumo Executivo

* **Título de Trabalho:** Side Extraction
* **Gênero:** 2D Side-Scrolling Extraction Shooter (PvE), com meta-progressão de abrigo e extração condicional.
* **Plataforma Alvo:** Navegador Web / PC (GitHub Pages como ambiente oficial de teste), com arquitetura preparada para empacotamento futuro (Tauri/Electron — Steam / Steam Deck / ROG Ally).
* **Ambientação:** Megaestrutura subterrânea industrial (*low-tech* + *high-tech* degradado, estilo Zion/*Matrix* e *Barotrauma*).
* **Estado Atual:** Ondas P0 a P4 concluídas e publicadas — o jogo possui Menu Principal com 3 slots de save, Base 2D construível com NPCs, 4 biomas, progressão RPG (XP/níveis/talentos), modo Arena, geração procedural não linear com ciclos, caixas de loot temáticas, IA tática com rádio e navegação vertical, extração ruidosa com reforços fora da tela e extração silenciosa condicional com 3 gatilhos secretos.
* **Objetivo do Produto:** Validar e aprofundar o loop central (**entrar → explorar no escuro → combater com recuo → gerenciar peso → decidir como extrair**) com rejogabilidade real, risco constante e progressão persistente.

---

## 2. Pilares de Design

1. **Agilidade vs. Ganância:** Movimentação *crispy & snappy* (pulo, escalada de borda, *grappling hook*, plataformas one-way) contrabalanceada pelo peso da mochila e pelo valor do loot carregado.
2. **Tensão no Escuro:** Câmera *zoomed out* com *Fog of War* por linha de visão, cone de lanterna, percepção próxima 360° e ajuste global de penumbra ambiente para legibilidade.
3. **Combate Tático 2D:** Mira livre 360°, recuo real por arma, 5 slots de mods (boca, mira, empunhadura, carregador e coronha), munição por calibre, durabilidade e IA que flanqueia, recua, busca cobertura, usa rádio e navega plataformas.
4. **Cenário Vivo e Reativo:** Salas irregulares e verticais (*Dead Cells*), perigos por bioma (fogo/óleo, água eletrificada, gás tóxico, vidro quebrado), barricadas frágeis destrutíveis, barris explosivos e facções que reagem a ruído, luz e entre si.
5. **Extração é uma Decisão:** Extrair pelo sinalizador ruidoso (defesa de 18 s contra ondas de reforço) ou descobrir o gatilho secreto que libera a saída silenciosa (3 s de canalização sem ondas).
6. **Base como Hub Persistente:** Entre raids, o Abrigo 2D concentra estoque, comércio, crafting, medicina, drones, talentos e expansão — o progresso precisa ser protegido e reinvestido.

---

## 3. Fluxo de Produto e Core Loop

### 3.1. Menu Principal e Saves
* No boot padrão (`/`), o jogo abre no **Menu Principal** com estética Noir Industrial, título `SIDE EXTRACTION`, fundo atmosférico, **3 slots de save independentes** (`slot-1`, `slot-2`, `slot-3`) e acesso a **CONFIGURAÇÕES**.
* Cada card exibe status (`VAZIO` ou resumo: nível/XP, créditos `CR`, extrações, bioma desbloqueado, data do último save e badge `RAID ABANDONADA` quando aplicável).
* Ações por slot:
  * **JOGAR / NOVO SAVE** — carrega o slot ou cria um save novo (com confirmação armada de 2 cliques quando necessário).
  * **APAGAR** — confirmação armada de 2 cliques, removendo save principal, backup e cópia corrompida daquele slot.
* **Migração gentil:** um save legado único (chave antiga) é importado automaticamente para o `slot-1` apenas se ele estiver vazio, sem perda de progresso.
* Escolher um slot sempre leva à **Base**, nunca diretamente à raid.

### 3.2. Base (Abrigo 2D)
A Base é um bunker lateral 2D navegável por pulo e interação por proximidade (`E`). O jogador pode retornar ao **MENU PRINCIPAL** para trocar de slot.

* **Ala 1 — Abrigo Inicial (sempre liberada):** Elevador de Incursão (seletor de setor/bioma), Comerciante, Caixa de Munição e Stash principal.
* **Ala 2 — Oficina & Arsenal:** Mecânico, Bancada de Fabricação e Rack de Armas. Custo de construção: `400 CR + 4 Sucata`. Bônus persistente: `−10%` no custo de reparo e crafting.
* **Ala 3 — Ala Médica, Doca do Drone & Portão da Arena:** Médico, Armário Médico, Especialista em Drones, Doca do Drone e Portão da Arena. Custo: `900 CR + 2 Eletrônicos + 2 Suprimentos Médicos`.
  * **Médico:** vende um buff pré-raid por `120 CR` (um por raid): `+15 HP máximo` ou `+10% de resistência` (dano recebido `×0,9`), consumido ao iniciar a próxima raid.
  * **Cofre do Drone:** grade segura `2×2` na Ala 3; upgrade para `3×2` por `150 CR + 1 Eletrônico`.
  * **Portão da Arena:** libera o modo Arena de Sobrevivência mediante `item_arena_pass` na Stash ou Mochila.
* **Painéis da Base:** Stash & Loadout, Comerciante, Bancada/Crafting, Enfermaria, Expansão/Construção, Árvore de Talentos e Seleção de Bioma/Incursão.
* **Rótulos dos NPCs:** Trader (Comerciante), Mecânico (Bancada), Médico (Enfermaria), Especialista em Drones (Expansão/Cofre) e retratos de UI correspondentes.

### 3.3. Ciclo da Incursão (Raid)
1. Na Base, o jogador organiza **equipamento, mochila, cinto**, garante munição/medkits e escolhe o **bioma** no Elevador.
2. Entra em um setor procedural determinístico por `(seed, bioma)` com 12 salas principais, rotas alternativas e ciclos.
3. Explora, combate inimigos e facções, abre caixas temáticas, cofre e salas opcionais, monitora **peso**, **relógio da raid** (15 min padrão, avisos em 3:00 e 0:30), **ruído** e **visibilidade**.
4. Decide entre base **extração ruidosa** (defesa contra reforços) ou descobrir o gatilho que libera a **extração silenciosa**.
5. Extrai com sucesso, morre ou tem o tempo esgotado. O resultado concede relatório de perdas/ganhos, XP e créditos conforme a regra da run, e retorna à Base.

### 3.4. Regras de Extração, Morte, Abandono e Persistência
* **Extração bem-sucedida:** persiste todo o progresso no slot ativo, calcula XP/CR e retorna à Base. O loot permanece no personagem (nada é depositado automaticamente); na Base o jogador decide o que guardar na Stash, descartar ou levar na próxima incursão.
* **Extração Ruidosa (`alarm`):** terminal `prop_extraction_terminal_idle` → `active`, rótulo `EXTRAÇÃO RUIDOSA [ALARME · DEFESA]`. Ao ativar o sinalizador, inicia defesa de **18 s** com **2 ondas de reforços** em **5 s** e **11 s** (tamanhos `1` e `2`), sirene e ruído de 1500 px. Reforços nascem fora da câmera/visão do jogador, em salas conectadas, a ≥650 px quando possível, distribuídos entre as direções de entrada (`esquerda`/`direita`/`cima`/`baixo`) e já avançam/flanqueiam rumo à zona. Ao sobreviver, a extração fica `ready` e o embarque é concluído na zona.
* **Extração Silenciosa (`silent`):** sempre inicia **trancada** (`prop_extraction_silent_locked`, rótulo `EXTRAÇÃO SILENCIOSA [TRANCADA]`). Interagir mostra a dica da condição sorteada na raid. Um único gatilho secreto determinístico por raid (em outra sala/ala, nunca na mesma sala da extração silenciosa nem no spawn) a libera:
  1. **Alavanca / Disjuntor (`lever`):** `prop_silent_lever_off` → `_on`; interação gratuita.
  2. **Terminal do Hacker (`hacker`):** `prop_hacker_terminal_idle` → `_done`; transfere **150 CR** do saldo persistente do slot (valida saldo e dá feedback se insuficiente).
  3. **Painel de Override (`override`):** `prop_override_panel_locked` → `_open`; consome **1× `loot_electronics`** ou **1× `item_keycard`** da Mochila, Cinto ou cofre do Pet (prioridade ao eletrônico).
  * Ao ativar: troca o sprite, toca SFX de confirmação, emite toast `SAÍDA SILENCIOSA LIBERADA NO SETOR` e destrava o terminal para `prop_extraction_silent_ready` (`EXTRAÇÃO SILENCIOSA [LIBERADA]`). A extração silenciosa exige segurar `E` por **3 s** na zona, sem disparar ondas/alarme.
  * **Pistas sensoriais:** pulso luminoso discreto no gatilho e zumbido/faísca/bipe de proximidade com atenuação por distância e throttle.
* **Morte ou tempo esgotado:** perde-se o conteúdo da **Mochila** e do **Cinto** (incluindo o loot); a mochila é restaurada ao kit básico padrão da raid. Permanecem: **equipamento vestido**, **Stash**, **safeGrid do Pet**, **créditos `CR`**, **progressão (XP/talentos)**, **biomas desbloqueados**, **alas construídas** e **buff pré-raid** (se não consumido). A run concede XP parcial por abates/salas/ondas.
* **Abandono (fechar aba/janela durante a raid):** `raidWasActive` é gravado no slot ao iniciar a run. Ao reabrir aquele slot, a regra de morte/abandono é aplicada na Base (mochila/cinto padrão restaurados, equipamento e `safeGrid` preservados), com toast `INCURSÃO INTERROMPIDA — MOCHILA E CINTO PADRÃO RESTAURADOS`; abandono não concede XP nem conta como extração.

---

## 4. Sistemas de Jogo

### 4.1. Movimentação e Controles
* `A / D`: correr (velocidade escalonada pelo peso da mochila).
* `W / Espaço`: pular / escalar bordas baixas (*ledge climb*).
* `S`: agachar / descer por plataformas one-way de grade metálica (*drop-through*).
* `Mouse`: mira 360° e direção do cone da lanterna.
* `Clique Esquerdo`: atirar (recuo dinâmico + dispersão).
* `Clique Direito` ou `E` (fora de interação): alternar *Grappling Hook* em sólidos/superfícies válidas.
* `E`: interagir (estações, containers, extração, gatilhos); segurar `E` na extração silenciosa liberada.
* `R`: recarregar | `G`: lançar granada/explosivo | `Tab`: Inventário/Mochila | `F10` (ou botão): Configurações.
* **QoL:** `Ctrl + Clique` (ou `Cmd` no Mac) move rapidamente itens entre Caixa ↔ Mochila e, na Base, Stash ↔ Mochila e Cinto → Stash, consolidando pilhas, respeitando peso e sem executar no inventário isolado em raid.
* **Gamepad:** mapeamento unificado com deadzone ajustável, sensibilidade de mira configurável e prompts dinâmicos por dispositivo.

### 4.2. Peso, Inventário e Equipamento
* **Grade + Peso:** Mochila é item equipável com grade própria (`8×6` padrão; variantes `6×5` compacta e `10×7` de carga) e limite base de **40 kg** (`MAX_CARRY_WEIGHT_KG`; teto técnico de 48 kg). Stash é `12×8`; Cinto aceita apenas itens `1×1` (3, 4 ou 5 slots conforme tier).
* **Equipamento Vestível:** armadura, capacete, máscara de gás, cinto e mochila. Armaduras reduzem dano (25% básico; variantes leves/táticas/pesadas 20/35/50%); capacete reduz ~8%; máscara dá alta resistência a gás e proteção leve. Equipamentos vestidos não contam no peso; o conteúdo da mochila e do cinto conta. Na morte/abandono o equipamento permanece.
* **Faixas de Peso:**
  * `< 50%`: mobilidade total (100% velocidade e pulo).
  * `50% – 85%`: leve penalidade (85% velocidade).
  * `85% – 100%`: pesado (65% velocidade, pulo reduzido).
  * `> 100%`: sobrecarregado (não corre nem usa *grappling hook*).
* **Munição por calibre:** `9mm`, `12g`, `5.56`, `7.62`, `40mm`. Munição no Cinto conta como fonte de recarga para armas compatíveis.
* **Quick-Stack:** consolida pilhas entre Stash, Mochila e Cinto; **Auto-Sort** organiza grades; **Ctrl+Clique** agiliza transferências.
* **Mochila/Cinto em raid:** a Stash fica travada durante a raid; o loot é carregado no personagem até a extração.

### 4.3. Arsenal, Mods, Durabilidade e Desmontagem
* **Armas (7):** Pistola 9mm, SMG 9mm, Shotgun 12g, Carabina 5.56, Rifle de Assalto 7.62, Rifle Sniper 7.62 e Lança-Granadas 40mm.
* **Mods (5 slots):** Boca/Cano (`mod_suppressor`, `mod_compensator`), Mira (`mod_optic`), Empunhadura (`mod_foregrip`), Carregador (`mod_extended_mag`) e Coronha (`mod_stock_light`, `mod_stock_heavy`).
* **Atributos:** dano, cadência, recuo/dispersão, capacidade, recarga, peso, raio de ruído, munição e durabilidade (armas e equipamentos duráveis podem ser reparados/recarregados na bancada; durabilidade zerada afeta o uso).
* **Explosivos:** Granada (`item_grenade`), Carga de Demolição (`item_breach_charge`) para abrir paredes frágeis/barricadas e porta do cofre, e granadas do lança-granadas.
* **Desmontagem diferenciada:**
  * **Em campo (raid):** exige `item_multitool` (Multitool Tática, 1×1, 0,45 kg, 3 cargas) na Mochila, Cinto ou cofre do Pet; consome 1 carga por desmontagem e remove a ferramenta ao zerar as cargas. Rendimento base de campo; sem multitool o botão indica `REQUER MULTITOOL`.
  * **Na Base:** desmontagem gratuita (custo zero de multitool) para itens da Mochila **ou** da Stash, com confirmação armada de 2 cliques e rendimento **+20%** (arredondado para cima, bônus real de pelo menos `+1` sucata em itens desmontáveis); materiais vão para a mesma grade de origem.
* **Crafting e economia:** receitas na Bancada (Ala 2); Comerciante compra/vende por `CR`; talentos e Ala 2 reduzem custos; venda de loot e desmontagem alimentam a economia.

### 4.4. Geração Procedural e Biomas (*Dead Cells*)
* **4 biomas desbloqueáveis:**
  | Bioma | Tema | Perigos característicos | Desbloqueio |
  | :--- | :--- | :--- | :--- |
  | **Complexo Industrial** (`industrial`) | Caldeiras e galpões | Óleo, barril explosivo, fogo | Disponível desde o início |
  | **Shopping Soterrado** (`mall`) | Salões, mezaninos e vitrines | Vidro quebrado / cacos, escombros | 1 extração ou 500 CR |
  | **Metrô / Túneis Alagados** (`metro`) | Corredores, vagões e água | Água eletrificada | 2 extrações ou 1.200 CR |
  | **Laboratórios de Contenção** (`labs`) | Módulos técnicos e cápsulas | Gás tóxico | 3 extrações ou 2.500 CR |
* **Estrutura do setor:** grafo não linear em malha 2×5 com 12 salas principais, **pelo menos 2 ciclos reais** (2–4 loops com escotilhas verticais/rotas altas e baixas) e rotas alternativas.
* **Templates:** **24 templates irregulares** de sala — átrios de 2–3 andares com passarelas escalonadas, poços multi-nível com 3–4 entradas, corredores quebrados com pilares, emboscadas em L/U, mezaninos com alçapões/barricadas frágeis, pontes sobre bacias de perigo, nichos secretos atrás de paredes frágeis e galerias.
* **Micro-variação:** posições de pilares, passarelas auxiliares, pontes, nichos, lajes e paredes frágeis variam deterministicamente por seed/bioma/sala.
* **Salas de Extração — 3 topologias** sorteadas por `(seed, bioma)`:
  1. **Passagem Aberta:** entradas pelos dois lados.
  2. **Poço / Claraboia:** entrada lateral + acesso superior por poço/plataformas.
  3. **Subnível:** acesso lateral + acesso por baixo via plataformas/grapple.
* **Conteúdo garantido por setor:** 1 sala de spawn segura, 2 extrações em salas distintas e distantes (≥3 arestas do spawn/entre si), 1 cofre protegido com `vault_door` + porta e `keycard_crate` distante (≥3 arestas), 2–4 paredes frágeis em ramos opcionais, 5–9 containers e 8–14 inimigos.
* **Validação:** toda seed nos 4 biomas deve passar por validação pura de mundo (limites, alinhamento de tiles, portas pareadas, sobreposição, alcance/navegabilidade sem soft-lock, cofre opcional, população/keycard/frágeis, ciclos/topologias/metadados). O gerador é **100% determinístico** para o mesmo `(seed, bioma)`; a rota `?seed=42` reproduz o mesmo setor.
* **Metadados de layout:** `SectorRoom` expõe `adjacentRoomIds`, `connectionIds`, `features` (`niche`, `cover`, `bridge`, `hazard_basin`, `hatch`, `container_anchor`), portas com lado/nível/coluna; `SectorExtractionPoint` expõe `topology`, `entryDirections`, `adjacentRoomIds`, `connectionIds`; `SectorLayout` expõe `connections` e `cycles` — usados por IA, caixas e reforços.

### 4.5. Caixas de Loot Temáticas
* **4 perfis** com sprites, tabelas e títulos próprios:
  * **Caixa Militar** (`prop_crate_military` / `military_crate` / `CAIXA MILITAR`): armas, mods, munição, granadas e C4.
  * **Caixa Médica** (`prop_crate_medical` / `medical_crate` / `BAÚ MÉDICO`): medkits e suprimentos médicos.
  * **Case Técnico** (`prop_crate_tech` / `tech_crate` / `CASE TÉCNICO`): eletrônicos, `item_multitool`, `item_keycard` e chance rara de `item_arena_pass`.
  * **Caixote Comum** (`prop_crate` / `common_crate` / `CAIXOTE DE SUPRIMENTOS`): mix de sucata, munição, utilitários e chance baixa de multitool.
* **Distribuição:** sorteio determinístico por `(sala, bioma, seed)` com viés por bioma/tipo de sala (ex.: `labs` → técnico; `metro`/extração → médico; átrios/cofre → militar; corredores → comum).
* **Posicionamento variado:** containers podem ficar no piso, em plataformas/mezaninos/pontes/âncoras alcançáveis e em nichos/salas opcionais; sempre apoiados em sólido real, dentro da sala, sem sobrepor portas/outros containers/extração, sem colisão para tiros e compatíveis com Ctrl+Clique. O cofre (`vault_crate`) mantém garantido eletrônicos; `keycard_crate` (`Caixa de Acesso`) guarda o cartão-chave.

### 4.6. Inimigos, Facções e IA Tática (*Zero Sievert*)
* **7 arquétipos:** Sucateiro (`scavenger`), Soldado Corporativo (`corporate`), Juggernaut Pesado (`heavy`), Pesquisador Técnico (`researcher`), Stalker Mutante (`mutant_stalker`), Bruto Mutante (`mutant_brute`) e chefe Vigia de Caldeira (`boss_warden`).
* **Facções:** Sucateiros, Corporativos, Mutantes e Jogador; relações hostis/alianças definem alvos e dano. O ecossistema permite confrontos entre facções e reação a ruído/lanterna.
* **Máquina de estados tática:** `roam` (roaming entre salas conectadas pelo grafo), `patrol` (guarda de ponto/cofre), `investigate` (checar ruído/lanterna), `engage` (combate), `reposition_flank` (flanquear por lado/andar/plataforma), `retreat_cover` (recuar/esquivar sob dano pesado ou recarga) e `heal` (cura breve 1× em HP crítico se não pressionado).
* **Personalidades:**
  * **Scavenger:** rajadas curtas, recua/esquiva ao ser atingido, flanqueia por plataformas, foge em HP crítico.
  * **Corporate:** busca cobertura, recua ao recarregar, alterna supressão/avanço e emite **alerta de rádio** chamando aliados em salas adjacentes (com feedback visual/sonoro discreto e cooldown).
  * **Heavy:** âncora de linha, avança firme e não recua facilmente.
  * **Researcher:** foge por salas conectadas em busca de escolta corporativa e carrega itens.
  * **Mutant Stalker:** roaming furtivo e emboscada pelas costas reagindo à lanterna.
  * **Mutant Brute:** perseguição agressiva atravessando salas.
  * **Boss Warden:** morteiro 40 mm telegrafado, fúria abaixo de 50% HP e armadura alta.
* **Navegação vertical:** inimigos saltam para plataformas one-way alcançáveis e descem por elas (*drop-through*) para perseguir, flanquear e circular; não ficam presos em degraus simples.
* **Reforços:** ondas de alarme nascem em estado tático (`engage`/`reposition_flank`) com alvo na base da extração e direção de entrada distribuída.

### 4.7. Iluminação, Fog of War e Ambientação Sonora
* **Iluminação:** escuridão ambiente com luz fria/esverdeada fraca (regra 70/25/5), cone de lanterna com oclusão por raycast, feixes volumétricos, luminárias com flicker, blooms, visores por facção, beacon de extração, pulso discreto de gatilho e alarme.
* **Fog of War:** visão por cone com LOS + percepção próxima 360°; alvos fora de visão ficam ocultos ou em memória tática (containers descobertos em alpha reduzido).
* **Penumbra ajustável:** configuração global `ambientVisibility` (`0..100`, padrão `40`, independente dos saves) mapeia suavemente a escuridão máxima (`0% → 0.96`, `40% → 0.88`, `100% → 0.74`) sem destruir o contraste da lanterna, visores ou FoW.
* **Áudio procedural:** volumes separados de SFX e ambiência (persistidos, com mute), sons posicionais/espaciais para tiros, impactos, extração, alarme, rádio e pistas de proximidade dos gatilhos.
* **Anomalias:** sistema elétrico/térmico preservado no código e nos testes, porém **desligado por padrão** (`ENABLE_ANOMALIES = false`); pode ser religado em depuração com `?anomalies=1`.

### 4.8. Meta-Progressão
* **Créditos (`CR`):** moeda persistente obtida em raids/venda/recompensas; gasta em comércio, desbloqueio de biomas, alas, buffs médicos, reparos/crafting e respec.
* **XP e Níveis (1–15):** XP necessário para subir de nível `L` para `L+1` = `100 + (L−1)×50`. O nível 1 nasce com 1 ponto de talento e cada nível concede +1 ponto. XP vem de extrações (base + abates + valor do loot extraído + salas visitadas + bônus de chefe) e da Arena; morte/timeout concede XP parcial; abandono não concede XP.
* **Árvore de Talentos:** 3 ramos × 4 nós (12 nós, rank único, pré-requisito em cadeia):
  * **Combate:** recarga, recuo, dano e durabilidade.
  * **Logística:** capacidade de peso, valor de venda, bônus de sucata na desmontagem e custo de oficina.
  * **Sobrevivência & Mobilidade:** cura de medkit, grapple, furtividade (ruído de passos) e resistência a hazards.
  * **Respec:** `25 CR` por ponto alocado.
* **Biomas:** desbloqueio por número de extrações bem-sucedidas ou pagamento em `CR`.
* **Alas da Base e cofre do Pet:** progressão estrutural persistente com bônus mecânicos.
* **Modo Arena de Sobrevivência:** sala fechada de ondas; consome 1 passe por entrada (Ala 3); ondas 1–5 + loop escalado a partir da 6; escolha de 1 perk roguelike entre 3 por onda; drops instantâneos entre ondas (cura + munição); concede XP sem alterar progresso de biomas.

---

## 5. Direção de Arte e UI

* **Estilo:** "Noir Industrial Recortado" — 2D estilizado fosco e limpo, sem pixel art, tema industrial subterrâneo sombrio.
* **Câmera:** *zoomed out*, exibindo múltiplos níveis verticais.
* **Personagens:** esquema único **Chibi 1.6H / Super Deformed** para todo humanoide (jogador, inimigos, NPCs): altura de referência **52 px** (tolerância 48–56 px), proporção ~1,6 cabeças, pés em `y=0`, collider **24×50** (34 agachado). Rig minimalista de **4 peças**: `body` unificado (36×44 lógico), `backpack`, `foot` (×2 botas em órbita elíptica) e `hand` (×1/×2 luvas na arma). Sem costura de pescoço, cotovelo ou joelho; arma e luvas orbitam 360° com flip horizontal em ±90°.
* **Arte HD 3×:** sprites entregues em PNG individual com `pixelDensity: 3` e dimensões lógicas no `asset_catalog.json`; escala de exibição `1/3` calculada pelo catálogo. Catálogo atual: **198 entradas** (189 HD 3× + 9 texturas de iluminação/FX 1×), todos com fallback geométrico obrigatório.
* **Paleta 70/25/5:** 70% escuro/ferrugem/concreto | 25% luz fluorescente fria e vapor | 5% emissivos funcionais (Âmbar = fogo/explosivo/alerta de cofre; Vermelho = inimigo/alerta; Ciano = extração/high-tech).
* **UI:** Terminal industrial gasto (grafite, âmbar, verde-fosforescente, fonte monoespaçada), construída em React + Tailwind + SVG; overlays com foco/acessibilidade (`focus trap`), HUD tático com rótulos claros de extração, peso, relógio, ondas, chefe e prompts dinâmicos.
* **Debug/QA:** rota `/?lab=1` mantém Asset Lab funcional com todos os assets do catálogo, preview com pivot/escala, rig Chibi e grade de cards.

---

## 6. Roadmap e Estado de Entrega

| Onda | Conteúdo principal | Status |
| :--- | :--- | :--- |
| **P0** | Vertical slice, game feel, ambiente reativo/inflamável, economia CR, comerciante, áudio | Concluído |
| **P1** | Extração sob pressão, relógio/climas de perigo, crafting/desmontagem, Pet como cofre seguro | Concluído |
| **P2** | Arsenal, mods/tiers/durabilidade, novos arquétipos/biomas, facções vivas | Concluído |
| **P3** | Base 2D jogável/construível, XP/talentos, Arena, gamepad/configurações, 24 assets HD | Concluído |
| **P4-A** | Menu/3 saves, Configurações de penumbra, flag de anomalias, fixes de drops/plataforma, Ctrl+Clique, Multitool/desmontagem | Concluído |
| **P4-B** | Level design estilo *Dead Cells* (24 templates, loops, extrações multidirecionais) e caixas temáticas | Concluído |
| **P4-C** | IA tática, rádio, navegação vertical, extração silenciosa com 3 gatilhos e reforços fora da tela | Concluído |

**Próximos passos de produto:** substituição gradual dos assets vetoriais marcados `ai-upgrade-pending` por arte gerada via IA conforme `./docs/pendencias-arte-ia.md` (mesmas chaves/paths/pivots, plug-and-play), QA visual periódico no `/?lab=1` e polimento contínuo de legibilidade/áudio. Novos ciclos (P5+) ainda não foram definidos; qualquer escopo novo deve passar pelo Planejador Master e ser autorizado pelo usuário.
