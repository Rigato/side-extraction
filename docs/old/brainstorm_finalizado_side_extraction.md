# Brainstorm Finalizado: Side Extraction

> **Status:** Finalizado, corrigido e verificado (consolidado a partir dos 14 áudios + anotações + decisões de plataforma, stack e direção de arte).
> **Nota:** Este documento registra a visão ampla e todas as ideias coletadas. Para implementação, consulte as fontes da verdade em `docs/gdd_preliminar.md` e `docs/especificacao_tecnica.md`.

---

## 1. Visão Geral e Core Loop
* **Working Title:** **Side Extraction**.
* **Conceito Central:** *Extraction shooter* PvE em perspectiva 2D lateral combinando exploração procedural vertical/horizontal, combate ágil, *looting* profundo, *crafting*, sobrevivência e *base building*.
* **Core Loop (4 Passos):**
  1. **Preparar na Base:** Montar loadout, mochila, pet, explosivos e ferramentas de mobilidade.
  2. **Incursão (Raid):** Explorar um setor subterrâneo procedural com *fog of war*, gerenciar peso/desgaste/tempo, enfrentar facções autônomas e anomalias, e localizar uma das saídas.
  3. **Extrair:** Retornar vivo com o loot (ou contar com o pet para salvar itens críticos).
  4. **Expandir:** Construir e organizar a base, atrair NPCs por *milestones*, customizar armas, evoluir habilidades e desbloquear novos biomas.

---

## 2. Gameplay, Movimentação e Combate
* **Game Feel (*Crispy & Snappy*):** Movimentação rápida e responsiva com pulo, escalada e *grappling hook* para atravessar salas altas e rotas verticais.
* **Peso e Mochilas:** Mochilas definem espaço e limite de peso; carregar mais loot reduz agilidade, criando tensão constante entre ganância e capacidade de fuga.
* **Gunplay 2D Lateral (*Soldat*):** Mira livre em 360°, física de projéteis e recuo (*recoil*) distinto por arma.
* **Classes de Armas:**
  1. Pistolas / Revólveres
  2. Shotguns
  3. SMGs / PDWs
  4. Carabinas semi-automáticas
  5. Assault Rifles
  6. Snipers
  7. Armas Grandes (Barret, RPG, Lançador de Granada)
* **Explosivos:** Coletáveis e fabricáveis (granadas, cargas de demolição) para combate e abertura de passagens.
* **Customização de Armas (*Tarkov-lite*):** 4 a 5 slots universais (Boca/Cano, Mira, Empunhadura, Carregador, Coronha) com *trade-offs* claros de recuo, ruído, peso e recarga.

---

## 3. Biomas, Geração Procedural e Cenário Vivo
* **Biomas Desbloqueáveis (*Zero Sievert*):** Setores subterrâneos temáticos (Galeria Comercial/Shopping Soterrado, Setor de Caldeiras e Óleo, Túneis Alagados, Laboratórios de Contenção), liberados por objetivos.
* **Geometria Orgânica e Vertical (*Dead Cells*):** Salas variadas, altas e disformes (evitando blocos excessivamente quadrados/simétricos), com múltiplas saídas ocultas e salas secretas/trancadas por chaves.
* **Destrutibilidade Seletiva (NÃO é *Terraria*):** O cenário não é minerável/cavável livremente; apenas elementos estratégicos (paredes frágeis, barricadas, pisos rachados) podem ser destruídos com explosivos ou armas pesadas.
* **Cenário Vivo (*Noita*):** Interações sistêmicas entre elementos (poças de óleo + fogo, vazamentos de gás, cabos elétricos na água).
* **Fog of War:** Linha de visão dinâmica (*line of sight*) reforçada pelo cone da lanterna; inimigos e containers só são revelados quando visíveis.
* **Extrações sob Pressão (*Helldivers 2*):** Saídas avançadas podem exigir ativar um sinalizador/elevador e segurar a posição contra ondas de inimigos.

---

## 4. Sobrevivência, Loot, Mundo e Facções
* **Ambientação:** Megaestrutura Subterrânea Industrial misturando *low-tech* enferrujado com *high-tech* degradado (referências: Zion de *Matrix*, *Alien*, *Barotrauma*). Clima sujo, tenso e claustrofóbico.
* **Facções Autônomas (*Zero Sievert*):** Sucateiros, corporações militares, pesquisadores e facções de elite que patrulham, combatem e se looteiam de forma autônoma pelo mapa.
* **Sobrevivência e Tempo (*Don't Starve* + *Quasimorph* + *Pocket Zone*):** Escassez real de munição/suprimentos, desmontagem de sucata em campo, desgaste/reparo de itens e escalada de perigo conforme o tempo passa na raid.
* **Pets como Container Seguro:** Caso haja perda de loot na morte, o Pet funciona como container seguro que retorna à base, podendo evoluir capacidade e oferecer utilidades passivas.

---

## 5. Base Building, Progressão e Modos
* **Base Funcional (*Terraria*):** Construção de cômodos, containers temáticos (caixa de armas, maleta médica, caixa de munição) com *Quick-Stack* e recrutamento de NPCs (vendedor, mecânico, médico) por *milestones*.
* **Progressão RPG:** Ganho de XP para desbloquear talentos em uma mini árvore de habilidades.
* **Modo Survival / Ondas (*Brotato* / *Vampire Survivors*):** Modo secundário com custo de entrada (item consumível), ondas de inimigos e *perks* roguelike.
* **Mini Idle Game de Expedições:** *Movido para um futuro projeto mobile separado.*

---

## 6. Direção de Arte, Plataforma e Stack
* **Plataforma Inicial:** Web / PC (validação via Itch.io em formato *Vertical Slice*), com possibilidade futura de empacotamento para Steam/portáteis.
* **Stack:** HTML5 + TypeScript + Phaser 3 (jogo) + React/Tailwind (UI/inventário).
* **Arte ("Noir Industrial Recortado"):** Sem pixel art. Arte 2D limpa/fosca, personagens **levemente compactos (~4–4,5 cabeças)** animados de forma **2D Modular por código**, câmera *zoomed out*, paleta **70/25/5** (70% escuro industrial, 25% luz fria/vapor, 5% emissivos âmbar/vermelho/ciano) e UI estilo terminal industrial gasto.