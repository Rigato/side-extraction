# Plano P4 — Fluxo de Produto, Level Design (*Dead Cells*), IA Tática (*Zero Sievert*) e Polimento de Core Loop

**Projeto:** Side Extraction  
**Prioridade:** P4 (Refinamento Profundo de Jogabilidade & Fluxo — executar logo após concluir e integrar o P3)  
**Pré-requisito:** P0, P1, P2 e P3 concluídos e publicados  
**Fontes da verdade:** `./AGENTS.md`, `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md`

---

## 1. Objetivo do P4

Elevar a qualidade de jogo real ("sensação de produto pronto e rejogável") atacando os pilares de retenção, fluidez e desafio:
1. **Fluxo Completo de Produto:** Menu Principal com **3 slots de save** independentes (com apagar save), tela de **Configurações** com **ajuste de brilho/penumbra ambiente** (para diferenças entre monitores), entrada sempre pela **Base** e regra consistente de abandono/morte na raid.
2. **Polimento & QoL de Core Loop:** Desativar anomalias via feature flag (sem apagar), corrigir drops afundando no chão, corrigir espessura de colisão das plataformas para o grappling hook (`12 px`), **`Ctrl + Clique`** para fast-move entre containers, e **Desmontagem diferenciada** (`Multitool` com cargas em campo vs. gratuita com `+20%` na Base).
3. **Level Design Reimaginado (inspirado em *Dead Cells*):** 20+ templates irregulares, grafos com ciclos/loops e rotas alternativas, micro-variação por seed, caixas de loot temáticas com posicionamento variado e salas de extração com múltiplas entradas.
4. **IA Tática (inspirada em *Zero Sievert*) + Extração Inteligente:** Roaming entre salas, personalidades táticas (ataque, cobertura, recuo, flanqueamento, rádio de alerta), reforços de extração spawnando longe/fora da visão e vindo de múltiplas direções, e **Extração Silenciosa condicional** com 3 variantes escondidas no setor (alavanca, terminal do "hacker" pago com `CR` ou painel de override).

---

## 2. Divisão Clara de Responsabilidades

> **Regra de ouro (`./AGENTS.md` §2):** Antigravity atua exclusivamente em `./art-raw/**`, `./scripts/assets/**`, `./public/assets/**` e `./public/assets/asset_catalog.json`. OpenCode atua exclusivamente em `./src/**`, `./tests/**` e `./scripts/smoke/**`.

| Frente | Responsável | Território de Arquivos |
| :--- | :--- | :--- |
| Menu Principal + 3 Saves, Slider de Penumbra, Feature Flag de Anomalias, Fixes (drops/plataformas), `Ctrl+Clique`, `Multitool` + Desmontagem diferenciada, Novo Procgen (*Dead Cells*), IA Tática (*Zero Sievert*), Extração Silenciosa Condicional e Reforços fora da tela | **OpenCode** | `./src/**`, `./tests/**`, `./scripts/smoke/**` |
| 14 novos PNGs HD 3× (`icon_multitool`, 3 caixas temáticas, 3 mecanismos secretos off/on da extração silenciosa, terminal silencioso locked/ready e 2 ícones UI) + publicação dos 24 PNGs do P3 | **Antigravity** | `./art-raw/**`, `./scripts/assets/**`, `./public/assets/**`, `./public/assets/asset_catalog.json` |

---

## 3. Contrato Congelado de Assets do P4 (14 novos PNGs HD 3× — Antigravity)

> Todos em `pixelDensity: 3` (total do catálogo após P3 + P4: `184 → 198` entradas). O OpenCode deve ler exclusivamente do `./public/assets/asset_catalog.json` + `catalogDisplay`, mantendo fallback geométrico/SVG obrigatório.

| Grupo | Chaves (`asset_catalog.json`) | Categoria | Lógico → HD 3× | Pivot |
| :--- | :--- | :--- | :---: | :---: |
| **Multitool & UI Menu/Config (3)** | `icon_multitool`, `icon_save_slot`, `icon_brightness` | `ui/icons` | `32×32` → `96×96` | `{16, 16}` |
| **Caixas Temáticas de Loot (3)** | `prop_crate_military`, `prop_crate_medical`, `prop_crate_tech` | `world/props` | `36×28` → `108×84` | `{18, 28}` |
| **Gatilhos da Extração Silenciosa (6)** | `prop_silent_lever_off`, `prop_silent_lever_on` | `world/props` | `28×36` → `84×108` | `{14, 36}` |
| | `prop_hacker_terminal_idle`, `prop_hacker_terminal_done` | `world/props` | `36×42` → `108×126` | `{18, 42}` |
| | `prop_override_panel_locked`, `prop_override_panel_open` | `world/props` | `28×38` → `84×114` | `{14, 38}` |
| **Terminal de Extração Silenciosa (2)** | `prop_extraction_silent_locked`, `prop_extraction_silent_ready` | `world/props` | `36×56` → `108×168` | `{18, 56}` |

---

## 4. Responsabilidades do OpenCode — Divisão em 3 Ondas Limpas

### Onda P4-A — Fluxo de Menu/3 Saves, Configurações de Penumbra, Correções Cirúrgicas e QoL

#### 1. Menu Principal + 3 Slots de Save + Ciclo Base → Raid (`WP4.1`)
* **Tela Inicial (`MainMenuOverlay.tsx` + modo `'menu'`):**
  * No boot padrão (sem `?test=1` e sem `?lab=1`), o jogo inicia no **Menu Principal** com estética Noir Industrial (título `SIDE EXTRACTION`, fundo atmosférico sutil, **3 slots de save** e botão **CONFIGURAÇÕES**).
  * **3 Slots independentes (`slot-1`, `slot-2`, `slot-3`)** no `localStorage`:
    * Cada card exibe: `SLOT N`, status (`VAZIO` ou resumo: Nível/XP, Créditos `CR`, Extrações, Bioma desbloqueado, data do último save e badge se houve abandono na última raid).
    * Migração gentil: se existir um save legado único (chave antiga) e o `slot-1` estiver vazio, importá-lo automaticamente para o `slot-1` sem perder progresso!
    * Botões por slot: **`JOGAR` / `NOVO SAVE`** e **`APAGAR`** (confirmação armada de 2 cliques, limpando principal + backup + corrompido daquele slot).
  * **Fluxo obrigatório:**
    * Escolher um slot → entra sempre na **Base** (`BaseScene` / `BaseOverlay`), nunca direto na raid.
    * Na Base: botão discreto **`MENU PRINCIPAL`** para trocar de slot.
    * Ao iniciar a raid: marca `raidWasActive = true` no slot ativo. Se o jogador fechar a aba/janela durante a raid, ao reabrir aquele slot ele volta para a Base com a **regra de morte/abandono aplicada** (perde mochila/cinto, preserva equipamento vestido, `safeGrid` do Pet e Stash + toast explicativo).
    * Ao extrair com sucesso: persiste todo o progresso no slot ativo e retorna à Base.

#### 2. Ajuste de Brilho / Penumbra Ambiente nas Configurações (`WP4.2`)
* Adicionar configuração global persistida (`ambientVisibility`: `0..100`, padrão `40`, independente dos 3 saves) na tela de **Configurações** (acessível no Menu Principal, na Base e na pausa), usando `icon_brightness`.
* No `LightingSystem.ts` / `FogOfWarSystem.ts`: mapear `ambientVisibility` suavemente para a **escuridão máxima / luz ambiente mínima** (ex.: `0%` = escuridão profunda `~0.96` de opacidade de sombra; `40%` = penumbra equilibrada `~0.88`; `100%` = penumbra bem legível `~0.74` para monitores escuros), **sem destruir o contraste da lanterna, visores ou FoW**.

#### 3. Feature Flag de Anomalias (`WP4.3`)
* Criar flag centralizada `ENABLE_ANOMALIES = false` (ex.: em `./src/shared/features.ts`, com override `?anomalies=1` na URL para debug futuro).
* Em `RaidScene.ts` (e população do setor): quando desativada, **não gerar, não renderizar nem aplicar dano de anomalias** nas raids normais — **sem apagar** `AnomalySystem.ts`, sprites nem seus testes unitários (os testes continuam verdes passando a flag ligada ou testando o sistema diretamente).

#### 4. Correção de Drops de Inimigos Caindo "Dentro" do Chão (`WP4.4`)
* **Causa raiz (`./src/game/systems/LootSystem.ts` L213–220):** `offsetY` positivo somado a `payload.y` (que já é o piso sob os pés do inimigo) afunda os pickups para dentro do tile de chão; `offsetX` pode empurrar itens para dentro de paredes laterais.
* **Correção:**
  * Função pura de posicionamento seguro (`resolveDropPosition`): dado `(x, y)` e os sólidos/plataformas do terreno, faz snap vertical exato para a face superior do piso/plataforma imediatamente abaixo (`floorTopY`), `offsetY = 0`, e clampa `x + offsetX` dentro do segmento livre de chão (sem invadir parede lateral nem cair no vazio).
  * Garantir que `LootPickup` com `pivot` na base (`y = height`) pouse **exatamente apoiado sobre a superfície do piso**.

#### 5. Correção do Grappling Hook nas Plataformas — Espessura Real `12 px` (`WP4.5`)
* **Causa raiz (`./src/game/scenes/raidLevelAssembly.ts` L15–20):** tiles de plataforma (`metal`) entram em `solids` como AABB cheio de `48×48`, enquanto a laje visual ocupa apenas os `~12 px` superiores — ao atirar de baixo, o gancho ancora no ar `36 px` abaixo da plataforma.
* **Correção (sem rework no grid 48×48):**
  * Definir constante canônica `PLATFORM_THICKNESS_PX = 12` em `./src/shared/platformMath.ts`.
  * Emitir o AABB das plataformas (`isPlatformTile`) em `solids` / raycast do `GrappleSystem` e `ProjectileSystem` como `{ x, y, width: TILE_SIZE, height: PLATFORM_THICKNESS_PX }` alinhado ao topo do tile.
  * Resultado: o grappling hook prende exatamente na face inferior visual da passarela quando disparado de baixo, o andar por cima (`y`) permanece idêntico e tiros passam livres por baixo da plataforma.

#### 6. QoL `Ctrl + Clique` (Fast Move) (`WP4.6`)
* Segurar `Ctrl` (ou `Meta`/Cmd no Mac) + clique esquerdo em qualquer item de grade:
  * **No `ContainerOverlay` (Caixa de Loot):** move imediatamente `Caixa → Mochila` ou `Mochila → Caixa` (consolidando pilhas empilháveis primeiro, depois 1º espaço livre, respeitando limite de peso).
  * **No `BaseOverlay` (Abrigo):** move imediatamente `Stash → Mochila` ou `Mochila → Stash` (e `Cinto → Stash`), consolidando pilhas primeiro.
  * **No `InventoryOverlay` sozinho em raid:** `Ctrl + Clique` **não executa nada** (evita movimentos acidentais em combate).
  * Ignora o início de drag quando `Ctrl`/`Meta` estiver pressionado e exibe feedback/toast claro se o destino estiver cheio ou exceder peso.

#### 7. Desmontagem Diferenciada: `Multitool` em Campo vs. Gratuita `+20%` na Base (`WP4.7`)
* **Novo item `item_multitool`** (*Multitool Tática*): `1×1`, `weightKg: 0.45`, `stackMax: 1`, `durability: 3 / maxDurability: 3` (3 usos/cargas), ícone `icon_multitool`, disponível no Comerciante e em caixas técnicas/sucata.
* **Em Campo (Mochila durante a Raid):**
  * Exige possuir uma `item_multitool` com `durability >= 1` na Mochila, Cinto ou `safeGrid` do Pet.
  * Ao desmontar: consome `1` carga da multitool (quando chega a `0`, a ferramenta quebra/é removida com toast) e entrega o rendimento base de campo. Se o jogador não tiver multitool, o botão exibe claramente `REQUER MULTITOOL` (desabilitado/aviso).
* **Na Base (`BaseOverlay` — Mochila OU Stash):**
  * Reabilitar `allowDisassemble={true}` no `BaseOverlay` para itens tanto da **Mochila** quanto da **Stash** (mantendo confirmação armada de 2 cliques!).
  * **Custo zero de multitool** e rendimento **`+20%`** (arredondado para cima, garantindo bônus real de pelo menos `+1` sucata em itens desmontáveis), entregando os materiais na mesma grade de origem!

---

### Onda P4-B — Novo Level Design (*Dead Cells*) + Variação de Caixas de Loot

#### 1. Procgen & Arquitetura de Salas Estilo *Dead Cells* (`WP4.8`)
* **Expandir `roomTemplates.ts` (~9 → 20+ templates irregulares):**
  * Introduzir formatos com alta verticalidade e assimetria real: átrios de 2–3 andares com passarelas escalonadas, poços verticais com entradas em múltiplos níveis, corredores quebrados com desnível e cobertura, salas com mezanino + alçapão/barricada frágil destrutível, salas de emboscada em "L" ou "U", pontes sobre zonas de risco (óleo/água eletrificada/gás).
  * **Micro-variação interna determinística por seed:** dentro de cada sala, variar posições de pilares de cobertura, passarelas auxiliares, paredes frágeis, barris explosivos e portas de conexão para que nenhuma run pareça "a mesma sala".
* **Grafo Não-Linear com Loops e Rotas Múltiplas (`graphBuilder.ts` / `sectorBuilder.ts`):**
  * Garantir **pelo menos 2 ciclos (loops)** reais no grafo do setor (ex.: rota alta via plataformas/grapple + rota baixa de combate direto + atalho trancado por parede frágil explodível), eliminando o layout linear previsível.
  * **Salas de Extração com Topologias Variadas:** pelo menos 3 variantes arquitetônicas de sala de extração sorteadas por seed/bioma:
    1. *Passagem Aberta:* entradas pelos **2 lados** (esquerda e direita).
    2. *Poço / Claraboia:* entrada lateral + **acesso superior** por plataformas/poço.
    3. *Subnível:* acesso **por baixo** (grapple/plataformas) + corredor lateral.
  * Preservar 100% da validação de navegabilidade (`validation.ts` — todo nó alcançável sem soft-lock!).

#### 2. Caixas de Loot Temáticas + Variação de Posicionamento e Sortimento (`WP4.9`)
* Substituir a caixa única monótona por **4 perfis temáticos** com sorteio balanceado por tipo de sala e bioma:
  * **Caixa Militar (`prop_crate_military`):** armas, mods, munição e granadas/C4.
  * **Caixa Médica (`prop_crate_medical`):** medkits e suprimentos médicos.
  * **Case Técnico (`prop_crate_tech`):** eletrônicos, `item_multitool`, `item_keycard` e chance rara de `item_arena_pass`.
  * **Caixote Comum (`prop_crate` existente):** mix variado de sucata, munição e itens utilitários.
* Distribuir containers em pontos variados e recompensadores (em cima de plataformas/mezaninos, em nichos atrás de paredes frágeis, em salas laterais opcionais), evitando o mesmo padrão fixo no centro do chão.

---

### Onda P4-C — IA Tática (*Zero Sievert*) + Extração Silenciosa Condicional & Defesa Multidirecional

#### 1. IA Tática Elaborada & Roaming pelo Setor (`WP4.10`)
* **Máquina de Estados Tática (`EnemyAiSystem.ts` + módulo puro `tacticalAiMath.ts`):**
  * Estados: `roam` (percurso entre salas conectadas via grafo de portas/plataformas), `patrol` (guarda de ponto/cofre), `investigate` (vai checar ruído/lanterna com cautela), `engage` (combate ativo), `reposition_flank` (muda de nível/lado usando plataformas one-way para surpreender), `retreat_cover` (recua ao tomar dano pesado ou durante recarga), `heal` (Scavenger/Corporativo com HP crítico busca cobertura e se cura 1× se não pressionado).
  * **Personalidades distintas por arquétipo:**
    * **Scavenger (Guerrilha):** atira em rajadas, recua/esquiva quando atingido, tenta flanquear por plataformas, foge em HP crítico.
    * **Corporativo (Tático/Esquadrão):** usa cobertura, recua para recarregar, **emite alerta de rádio** chamando aliados em salas vizinhas (com feedback visual/sonoro discreto de rádio!), alterna supressão e avanço.
    * **Pesado (Âncora):** avança firme pressionando a linha de tiro enquanto aliados flanqueiam.
    * **Pesquisador:** foge por salas conectadas buscando ajuda corporativa.
    * **Mutantes:** Stalkers fazem roaming furtivo/emboscada pelas costas; Brutes perseguem agressivamente atravessando salas.
  * **Navegação Vertical:** inimigos capazes de saltar até plataformas one-way adjacentes e descer por baixo delas para perseguir ou flanquear o jogador sem ficar presos em um único andar.

#### 2. Extração Silenciosa Condicional (3 Variantes Secretas) + Reforços Fora da Tela (`WP4.11`)
* **Extração Ruidosa (`alarm`) vs. Extração Silenciosa (`silent`):**
  * Ambas com identificação visual/HUD cristalina (`EXTRAÇÃO RUIDOSA [ALARME · DEFESA]` usando `prop_extraction_terminal_*` vs. `EXTRAÇÃO SILENCIOSA [TRANCADA / LIBERADA]` usando `prop_extraction_silent_locked` / `prop_extraction_silent_ready`).
  * **Extração Silenciosa começa TRANCADA (`silent_locked`):** o terminal dá uma dica sutil da condição daquela raid (ex.: *"CIRCUITO SEM ENERGIA — BUSQUE O DISJUNTOR"*, *"ACESSO CRIPTOGRAFADO — PROCURE TERMINAL CLANDESTINO"*, *"TRAVA DE SEGURANÇA — REQUER OVERRIDE"*).
  * Cada raid sorteia deterministicamente **1 de 3 gatilhos escondidos** em outra sala do mapa, sempre acompanhado de **sinais sutis mas perceptíveis** (pulso luminoso discreto no escuro, faísca/zumbido baixo no `AudioSystem` ao se aproximar):
    1. **Alavanca / Disjuntor Escondido (`prop_silent_lever_off` → `_on`):** interação gratuita (`E`) em posição exploratória (mezanino/sala secundária); ativa a energia da saída silenciosa.
    2. **Terminal do "Hacker" Misterioso (`prop_hacker_terminal_idle` → `_done`):** envia taxa em **`CR`** (ex.: `150 CR`, debitada do saldo do jogador) para um contato anônimo destravar a saída silenciosa!
    3. **Painel de Override (`prop_override_panel_locked` → `_open`):** consome `1× loot_electronics` ou `1× item_keycard` para fazer bypass silencioso.
* **Reforços de Extração Ruidosa (`alarm`) — Fim do Spawn na Cara do Jogador:**
  * `deriveExtractionReinforcements` deve selecionar pontos de spawn **em salas conectadas / fora da câmera e fora da linha de visão** do jogador (mínimo `~650 px` de distância ou sala adjacente fora do viewport).
  * Os inimigos entram atacando por **múltiplas direções possíveis** daquela sala de extração (esquerda, direita, cima ou baixo conforme o template sorteado no WP4.8), usando a nova IA tática (flanqueando, recuando, pressionando juntos) durante a contagem regressiva!

---

## 5. Critérios de Aceite do P4

* [ ] Jogo abre no Menu Principal com 3 slots de save independentes (criar/carregar/apagar) + Configurações com slider funcional de brilho/penumbra ambiente.
* [ ] Entrar em um slot vai para a Base; fechar o jogo durante uma raid aplica morte/abandono ao reabrir; extrair salva progresso e retorna à Base.
* [ ] Anomalias desativadas por padrão (`ENABLE_ANOMALIES = false`) sem apagar código/testes.
* [ ] Drops de inimigos pousam exatamente sobre o piso (zero afundamento); grappling hook ancora na face inferior visual (`12 px`) das plataformas; `Ctrl + Clique` funciona entre Container↔Mochila e Stash↔Mochila.
* [ ] Desmontagem exige `item_multitool` (3 cargas) na raid e é gratuita com `+20%` na Base (Mochila e Stash).
* [ ] Mapas gerados apresentam loops/ciclos, 20+ formatos irregulares, caixas de loot temáticas variadas e salas de extração multidirecionais.
* [ ] Inimigos fazem roaming entre salas, usam plataformas, recuam/flanqueiam/chamam rádio; extração silenciosa exige 1 dos 3 gatilhos secretos e ondas da extração ruidosa spawnam fora da câmera/visão.
* [ ] Todos os 14 novos PNGs HD 3× do P4 + 24 PNGs do P3 integrados via `asset_catalog.json` (`198` entradas), `npm run typecheck`, `npm run test:run` e `npm run build` 100% verdes.
