# Plano P3 — Meta-Progressão, Base 2D Jogável e Visão Completa do Produto

**Projeto:** Side Extraction  
**Prioridade:** P3 (Longo Prazo — executar somente após validação completa do núcleo P0–P2)  
**Pré-requisito:** Loop de raid, economia, crafting, arsenal e múltiplos biomas validados com jogadores  
**Fontes da verdade:** `./docs/old/brainstorm_finalizado_side_extraction.md` (§5), `./docs/especificacao-tecnica.md` (§1)

---

## 1. Objetivo do P3

Entregar a **visão completa de longo prazo** definida no brainstorm original para retenção, progressão e distribuição comercial:
1. **Base 2D Jogável e Construível (estilo *Terraria*)**, substituindo ou complementando o `BaseOverlay`.
2. **Progressão RPG (XP, Níveis e Árvore de Talentos).**
3. **Modo Secundário — Sobrevivência / Ondas (*Brotato* / *Vampire Survivors*).**
4. **Suporte Completo a Gamepad / Portáteis (Steam Deck / ROG Ally) e Empacotamento Desktop.**

> *(Nota de governança: O "Mini Idle Game de Expedições" mencionado historicamente foi descartado deste jogo no próprio brainstorm §5 para virar um projeto mobile independente e não entra neste plano.)*

---

## 2. Divisão Clara de Responsabilidades

| Frente | Responsável | Território de Arquivos |
| :--- | :--- | :--- |
| Cena Phaser da Base 2D, construção de salas, containers temáticos + Quick-Stack, sistema de XP/Talentos, modo Sobrevivência/Ondas, suporte a Gamepad e build desktop (Tauri/Electron) | **OpenCode** | `./src/**`, `./tests/**`, `./scripts/smoke/**`, configs de build na raiz |
| Tiles/módulos de construção da base, móveis temáticos (rack de armas, armário médico, bancada, cofre), NPCs físicos da base, ícones da árvore de talentos, arena do modo ondas e assets de loja/Steam | **Antigravity** | `./art-raw/**`, `./scripts/assets/**`, `./public/assets/**`, `./public/assets/asset_catalog.json` |

---

## 3. Responsabilidades do OpenCode (Código, Sistemas, UI e Testes)

### WP3.1 — Base 2D Jogável e Construível (Estilo *Terraria*)
* **Origem:** Brainstorm §5.
* **Implementação:**
  * Nova cena Phaser `BaseScene.ts` onde o jogador anda livremente pelo seu abrigo subterrâneo (mantendo atalho rápido para menus de inventário/raid para não criar fricção para quem só quer clicar e jogar).
  * **Ampliação modular de salas:** desbloquear/construir alas do abrigo gastando `CR` + materiais (`Sucata`, `Eletrônicos`), expandindo capacidade e liberando estações.
  * **Containers temáticos & *Quick-Stack*:**
    * Rack de Armas, Armário Médico, Caixa de Munição, Cofre de Eletrônicos.
    * Botão **Quick-Stack** (estilo *Terraria*): com 1 clique ao voltar da raid, envia automaticamente itens da mochila para containers próximos que já contenham o mesmo tipo de item.
  * **NPCs físicos com missões/marcos:** Comerciante, Mecânico (armas/reparo/crafting), Médico (cura/buffs pré-raid) e Treinador do Pet (upgrades do Safe Container) — desbloqueados ao cumprir marcos nas raids.

### WP3.2 — Progressão RPG (XP, Níveis e Árvore de Talentos)
* **Origem:** Brainstorm §5.
* **Implementação:**
  * Ganho de XP por extração bem-sucedida, valor de loot extraído, abates, exploração de salas e conclusão de contratos dos NPCs.
  * **Árvore de Talentos (`./src/shared/skills.ts` + `SkillTreeOverlay.tsx`):** 3 ramos enxutos e impactantes:
    * **Combate:** velocidade de recarga, controle de recuo, dano crítico, eficiência de mods.
    * **Logística:** capacidade máxima de peso (+kg), velocidade de busca/saque, rendimento de desmontagem/crafting, desconto no comerciante.
    * **Sobrevivência & Mobilidade:** alcance/recarga do grappling hook, redução de ruído de passos, eficiência de medkits, resistência a hazards (fogo/gás/eletricidade).
  * Persistência versionada no save + opção de `Respec` por créditos.

### WP3.3 — Modo Secundário: Sobrevivência / Ondas (*Brotato* / *Vampire Survivors*)
* **Origem:** Brainstorm §5.
* **Implementação:**
  * Acesso via **item consumível/ticket** (`item_arena_pass`) encontrado raramente em cofres ou comprado por alto valor.
  * Arena fechada de 1 tela (ou 2–3 plataformas verticais) com ondas cronometradas de inimigos, drops instantâneos de energia/XP e escolha de **1 entre 3 upgrades roguelike** a cada onda.
  * Recompensa ao concluir ou extrair entre ondas: créditos extras, materiais raros ou skins/itens exclusivos levados de volta ao Stash principal.

### WP3.4 — Gamepad / Portáteis e Empacotamento Desktop
* **Origem:** Spec §1.
* **Implementação:**
  * Camada unificada de input (`InputSystem`) com suporte completo a **Gamepad** (analógico esquerdo move, analógico direito mira 360° com cursor assistido, gatilhos atiram/grapple, navegação completa por D-pad/LB-RB em todos os overlays de inventário, comerciante e container).
  * Prompts dinâmicos de tecla/botão (Teclado+Mouse vs. Xbox/Steam Deck).
  * Empacotamento **Desktop** (Tauri ou Electron) com save local em disco + preparação para distribuição em **Itch.io** e **Steam** (incluindo tela de configurações gráficas/áudio/controles e resolução adaptativa 16:9 / 16:10 do Steam Deck).

---

## 4. Responsabilidades do Antigravity (Arte, Technical Art e Catálogo)

> Cada frente abaixo só é iniciada quando a respectiva etapa do P3 entrar em produção.

### Arte P3.1 — Base 2D, Estações Temáticas e NPCs (HD 3×)
* Tiles arquitetônicos exclusivos do Abrigo (paredes reforçadas com luz morna/acolhedora contrastando com o frio hostil das raids).
* Props interativos de estação: `prop_base_weapon_rack`, `prop_base_med_cabinet`, `prop_base_ammo_crate`, `prop_base_workbench`, `prop_base_pet_station`, `prop_base_elevator` (entrada para raid).
* Sprites e retratos Chibi 1.6H dos NPCs da base: **Comerciante**, **Mecânico**, **Médico** e **Especialista em Drones/Pets**.

### Arte P3.2 — Ícones de Talentos, Arena de Ondas e Materiais de Loja
* Conjunto de ícones técnicos HD 3× (ou SVG estilizado) para os nós da Árvore de Talentos.
* Cenário dedicado e props de sinalização da Arena de Sobrevivência.
* Key art, cápsulas de loja (Itch.io / Steam), logo final e screenshots oficiais mantendo a identidade "Noir Industrial Chibi 1.6H".

---

## 5. Critérios de Aceite do P3

* [ ] Base 2D navegável com pelo menos 3 salas expansíveis, containers temáticos funcionais e botão `Quick-Stack` testado.
* [ ] Sistema de XP e Árvore de Talentos integrados de forma mensurável aos atributos de combate, peso e mobilidade.
* [ ] Modo Sobrevivência/Ondas jogável de ponta a ponta com upgrades entre ondas e retorno seguro das recompensas ao Stash.
* [ ] 100% jogável em Gamepad (incluindo inventário e comerciante) e build desktop empacotado rodando fora do navegador.
