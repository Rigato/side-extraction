# Game Design Document (GDD) Preliminar — Side Extraction

> **Status:** Fonte da Verdade (v0.2 — Foco em Protótipo / Vertical Slice; personagens Chibi 1.6H + sprites HD 3×)
> **Regra de Governança:** Alterações neste documento devem ser solicitadas ou autorizadas explicitamente pelo usuário.

---

## 1. Resumo Executivo
* **Título de Trabalho:** Side Extraction
* **Gênero:** 2D Side-Scrolling Extraction Shooter (PvE)
* **Plataforma Alvo (Fase 1):** Navegador Web / PC (Itch.io) — Teclado + Mouse
* **Ambientação:** Megaestrutura Subterrânea Industrial (*low-tech* + *high-tech* degradado, estilo Zion/*Matrix* e *Barotrauma*).
* **Objetivo da Fase 1 (Vertical Slice):** Validar se o loop central (**entrar → explorar no escuro → combater com recuo → gerenciar peso → extrair**) é divertido e viciante antes de expandir conteúdo.

---

## 2. Pilares de Design
1. **Agilidade vs. Ganância:** Movimentação *crispy & snappy* (pulo, escalada, *grappling hook*) contrabalanceada pelo sistema de peso da mochila.
2. **Tensão no Escuro:** Câmera *zoomed out* combinada com *Fog of War* por linha de visão e cone de lanterna.
3. **Combate Tático 2D:** Mira livre 360°, recuo real por arma e customização simples com impacto perceptível.
4. **Cenário Vivo e Reativo:** Salas irregulares e verticais (*Dead Cells*), facções que interagem entre si e elementos destrutíveis/inflamáveis (*Noita*).

---

## 3. Core Loop (Vertical Slice v0.1)
1. **Abrigo (Tela de Preparação / Stash):** Jogador escolhe arma, acessórios, munição, medkit e explosivos a partir do seu estoque (*Stash*).
2. **Incursão (Raid):** Jogador entra em 1 setor procedural subterrâneo com 2 pontos de extração ocultos.
3. **Ação & Decisão:** Explora salas altas/irregulares, combate inimigos, coleta loot/sucata, monitora peso da mochila e o "Relógio da Raid".
4. **Extração ou Morte:**
   * **Extração:** A run termina com o loot **no personagem** (nada é depositado automaticamente). No Abrigo, o jogador decide o que guardar no *Stash*, o que descartar e o que levar na próxima incursão. *(Regra Tarkov-like, definida pelo usuário em 2026-12-09; substitui o depósito automático da versão anterior deste documento — edição autorizada.)*
   * **Morte (Regra Inicial para Teste):** Perde o loot coletado na mochila; mantém a arma equipada base (ou salva itens críticos no slot seguro do Pet, a ser testado).

---

## 4. Mecânicas Principais

### 4.1. Movimentação e Controles (Teclado + Mouse)
* `A / D`: Correr (velocidade escalonada pelo peso atual da mochila).
* `W / Espaço`: Pular / escalar bordas baixas (*ledge climb*).
* `S`: Agachar / descer por plataformas de grade metálica (*one-way platforms*).
* `Mouse`: Mira 360° e direção do cone da lanterna.
* `Clique Esquerdo`: Atirar (aplica recuo dinâmico na mira).
* `Clique Direito` ou `E`: Disparar *Grappling Hook* em superfícies válidas.
* `R`: Recarregar | `G`: Lançar explosivo | `Tab`: Abrir Inventário/Mochila.

### 4.2. Peso e Inventário
* **Grade + Peso:** A mochila possui slots (grade) e limite de peso (kg).
* **Equipamento Vestível:** além das armas, o operador equipa **Colete** (reduz o dano recebido; o básico confere 25%), **Cinto** (armazenamento vestível extra, apenas slots 1×1; o básico dá 3 slots) e **Mochila** (a mochila é um item equipável que define a grade de armazenamento; a padrão é 8×6). Itens vestidos não contam no peso; o conteúdo de mochila e cinto conta. Na morte, os equipamentos permanecem com o personagem; o conteúdo (mochila e cinto) é perdido. *(Adicionado em 2026-12-09 com autorização do usuário, refletindo o implementado na v0.3.2.)*
* **Faixas de Peso:**
  * `< 50%`: Mobilidade total (100% velocidade e pulo).
  * `50% – 85%`: Leve penalidade de velocidade (85%).
  * `85% – 100%`: Pesado (65% velocidade, pulo reduzido).
  * `> 100%`: Sobrecarregado (não pode usar *grappling hook* nem correr).

### 4.3. Armas e Customização
* **Atributos Base:** Dano, Cadência, Recuo (*recoil kick* + dispersão), Capacidade do Carregador, Velocidade de Recarga, Peso e Raio de Ruído.
* **Slots de Customização (4 no Protótipo):** Boca/Cano (ex.: Silenciador, Compensador), Mira, Empunhadura, Carregador.
* **Escopo v0.1:** 3 armas iniciais (Pistola, SMG, Shotgun) + 1 explosivo (Granada/Carga) + 4 acessórios básicos.

### 4.4. Geração Procedural de Fases (*Dead Cells* Style)
* Fases montadas por um grafo de salas/blocos variados: corredores estreitos, **salas altas multi-nível**, poços verticais, passarelas irregulares e salas fechadas.
* **Não é cavável:** Paredes estruturais são indestrutíveis. Apenas **paredes frágeis / barricadas marcadas** podem ser abertas com explosivos.
* **Saídas:** Mínimo de 2 pontos de extração por fase, escondidos em extremidades/setores distintos.

### 4.5. Cenário Vivo e Facções
* **Elementos Reativos (v0.1):** Poças/barris de óleo (inflamáveis ao contato com fogo/tiro/explosão) e paredes frágeis destrutíveis.
* **IA de Facções (v0.1):** 2 arquétipos iniciais (ex.: *Sucateiro* e *Soldado Corporativo*) que patrulham, reagem a ruído de tiros/lanterna e lutam entre si caso se encontrem.

---

## 5. Direção de Arte e UI (Resumo Operacional)
* **Estilo:** "Noir Industrial Recortado" (2D limpo e fosco, sem pixel art).
* **Câmera:** *Zoomed out*, exibindo múltiplos níveis verticais.
* **Personagens:** esquema único **Chibi 1.6H / Super Deformed** para todo humanoide (jogador, inimigos, NPCs): **altura de referência 52 px** (montado, tolerância **48–56 px**) e proporção **~1,6 cabeças** (`52 / 32 = 1,625`); **pés na linha de base (y=0) e collider 24×50 (34 agachado) — estes sim, fixos**. O rig é **minimalista de 4 peças**: `body` unificado (cabeça ~32 px + tronco ~12 px = 44 px), `backpack` atrás do body, `foot` (×2 botas em órbita elíptica) e `hand` (luvas flutuantes na arma, ×1 em pistola / ×2 em armas longas). **Não há costura de pescoço, cotovelo nem joelho**: a arma gira 360° em torno de `body.sockets.weapon_anchor` e a leitura de passada vem da órbita das botas + bobbing/lean/squash & stretch do corpo. As dimensões por peça (`body` 36×44, `foot` 14×10, `hand` 10×10, lógico) são **referência do pipeline de arte**; a arte é entregue em **sprites HD 3× (`pixelDensity: 3`)** e escalada para o tamanho lógico no render. *(Atualizado em 2026-12-13 com autorização do usuário: migração do rig de ~80 px/3 cabeças/7 peças para o Chibi 1.6H de 4 peças.)*
* **Paleta 70/25/5:** 70% escuro/ferrugem/concreto | 25% luz fluorescente fria e vapor | 5% emissivos funcionais (Âmbar = fogo/explosivo, Vermelho = inimigo/alerta, Ciano = extração/high-tech).
* **UI:** Terminal industrial gasto (grafite, âmbar, verde-fosforescente, fonte monoespaçada).

---

## 6. Roadmap de Escopo (v0.1 vs. Futuro)

| Sistema | Protótipo / Vertical Slice (v0.1) | Visão Completa (Pós-Validação) |
| :--- | :--- | :--- |
| **Biomas** | 1 bioma (Setor Industrial / Caldeiras) | 4+ biomas desbloqueáveis (Shopping Soterrado, Metrô, Labs) |
| **Armas** | 3 armas + 1 explosivo + 4 mods | 7 classes completas (incluindo Snipers e Armas Grandes) |
| **Equipamento** | Colete (25% de redução), cinto (3 slots 1×1) e mochila equipável | Peças variadas (durabilidade, raridades, cintos e mochilas maiores) |
| **Inimigos** | 2 facções simples (luta autônoma) | 4+ facções, mutantes, anomalias e chefões |
| **Base** | Tela simples de Stash + Loadout | Base construível 2D, containers específicos e NPCs |
| **Progressão** | Loot e equipamentos | Árvore de talentos RPG, Pets e Modo Survival/Ondas |