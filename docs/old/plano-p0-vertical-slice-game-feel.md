# Plano P0 — Fechar o Vertical Slice v0.1, Correções Críticas e *Game Feel*

**Projeto:** Side Extraction  
**Prioridade:** P0 (Crítico — executar antes de expandir biomas ou meta-progressão)  
**Baseline de código:** HEAD `5ce6185` (Chibi 1.6H, Iluminação/FoW v2, UI Tarkov × Zero Sievert)  
**Fontes da verdade (somente leitura):** `./AGENTS.md`, `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md`, `./docs/old/brainstorm_finalizado_side_extraction.md`

---

## 1. Objetivo do P0

Transformar o protótipo atual em um **Vertical Slice v0.1 completo, responsivo e viciante**, eliminando fricções de usabilidade e gameplay (grapple apelão, bug na caixa de loot, munição não empilhável, falta de auto-sort), cumprindo as promessas ainda abertas do v0.1 (ambiente inflamável estilo *Noita*, ledge climb, munição no cinto), dando **propósito econômico ao loot** (Créditos + Comerciante) e entregando o **sistema de áudio** que dá vida à tensão no escuro.

---

## 2. Divisão Clara de Responsabilidades

> **Regra de ouro (`./AGENTS.md` §2):** Antigravity e OpenCode **nunca editam os arquivos um do outro**. A única ponte entre arte e código é `./public/assets/asset_catalog.json`. Todo item novo de código deve funcionar imediatamente com **fallback geométrico proporcional** caso o PNG ainda não esteja marcado como `"available": true`.

| Frente | Responsável | Território de Arquivos |
| :--- | :--- | :--- |
| Correções de gameplay, física, UI, inventário, economia, fogo/hazards, áudio e testes | **OpenCode** | `./src/**`, `./tests/**`, `./scripts/smoke/**` |
| Upgrade HD 3× dos 16 sprites 1× restantes (Lote Chibi 3), sprites de fogo/óleo/barril explosivo, camadas de fundo/parallax e catálogo | **Antigravity** | `./art-raw/**`, `./scripts/assets/**`, `./public/assets/**`, `./public/assets/asset_catalog.json` |

---

## 3. Responsabilidades do OpenCode (Código, Sistemas, UI e Testes)

Organizado em **4 Work Packages (WP)** independentes ou sequenciais para facilitar a delegação via subagentes.

### WP0.1 — Rebalanceamento do Grappling Hook + Ledge Climb + Polimento de Mira/Lab

#### 1. Rebalanceamento do Grappling Hook
* **Problema atual:** O gancho está excessivamente apelão (alcance de 16 tiles, recolhimento muito rápido e pulo de saída com 100% da força do pulo normal no ar).
* **Arquivos-alvo:** `./src/game/systems/grappleMath.ts`, `./src/game/systems/GrappleSystem.ts`, `./src/game/systems/LocomotionSystem.ts` (e respectivos testes em `./tests/`).
* **Ajustes solicitados (valores-alvo iniciais para calibração em playtest):**
  * **Alcance máximo (`GRAPPLE.maxRange`):** reduzir de `768` px (16 tiles) para **`504` px** (~10,5 tiles; faixa aceitável `480`–`528` px).
  * **Velocidade de recolhimento (`GRAPPLE.reelSpeed`):** reduzir de `900` px/s para **`580` px/s** (faixa `540`–`620` px/s).
  * **Velocidade/impulso de balanço (`GRAPPLE.swingAcceleration` / `maxOmega`):** reduzir `swingAcceleration` de `1200` → **`880` px/s²** e `maxOmega` de `8` → **`6.0` rad/s**.
  * **Altura do pulo após soltar do gancho:** hoje `LocomotionSystem.ts` (ao pular ancorado) aplica `LOCOMOTION.jumpVelocity * this.profile.jumpMultiplier` integralmente. Criar constante `GRAPPLE.releaseJumpMultiplier = 0.72` (reduz ~48% da altura extra do salto pós-hook, já que $h \propto v^2$) e aplicá-la **exclusivamente** no salto disparado enquanto ancorado (`anchored && jumpPressed`), mantendo o pulo normal do chão inalterado.
  * Atualizar testes unitários de `grappleMath` e `LocomotionSystem` para cobrir o multiplicador de pulo pós-hook e os novos limites.

#### 2. Ledge Climb (Escalar Bordas Baixas)
* **Origem:** GDD §4.1 (`W / Espaço: Pular / escalar bordas baixas`) e Brainstorm §2.
* **Arquivos-alvo:** `./src/game/systems/LocomotionSystem.ts`, `./src/shared/platformMath.ts` (ou novo módulo puro `ledgeMath.ts`).
* **Comportamento:**
  * Quando o jogador está no ar próximo à quina superior de um bloco sólido na direção em que se move (e há espaço livre acima da borda para o corpo do operador caber), permitir subir suavemente a borda (auto-mantle ao segurar `W`/`Espaço` + direção da parede, respeitando checagem de teto).
  * Deve ser uma função geométrica pura testada em Vitest + integração limpa no `LocomotionSystem`, sem atravessar teto ou ficar preso em quinas.

#### 3. Polimento de Mira Extrema (`±90°`) e Asset Lab (`/?lab=1`)
* **Origem:** `./docs/handoff v0.8.md` §4.
* **Mira extrema:** limitar/compensar o offset do `WeaponMount` próximo de `-90°` (cima) para não atravessar o capacete Chibi, e próximo de `+90°` (baixo) para o cano/empunhadura não afundar abaixo da linha dos pés (`y = 0`).
* **Asset Lab (`/?lab=1`):** ajustar o posicionamento/escala dos labels e marcadores de sockets no `AssetLabScene` para não se sobreporem em armas compactas.

---

### WP0.2 — Correções de UI/Inventário, Stacking de Munição, Auto-Sort e Munição no Cinto

#### 1. Bug do 1º Item na Caixa de Loot (`ContainerOverlay`)
* **Sintoma reportado:** Ao abrir uma caixa de loot, o primeiro item parece selecionado, mas clicar e arrastá-lo para a mochila não funciona até clicar em outro item e voltar para o primeiro.
* **Causa raiz identificada no código:**
  * Ao abrir o diálogo via teclado (`E`), `useFocusTrap` (`./src/ui/hooks/useFocusTrap.ts`) chama `focusFirst(node)`, focando o primeiro `<button>` da grade subjacente (`data-cell-index="0"`) em `./src/ui/inventory/InventoryGrid.tsx`.
  * Essa célula de fundo tem `focus-visible:z-10` e `focus-visible:outline-focus` (linha 265), o que (a) dá aparência visual de item selecionado e (b) **eleva a célula de fundo para `z-10`, ficando acima do `ItemCard`** (que só recebe `z-10` quando `selected === true`, em `./src/ui/inventory/ItemCard.tsx` linha 178). Assim, o `pointerdown` acerta a célula vazia atrás do item e nunca dispara `onPointerDown` do `ItemCard`.
* **Correção obrigatória:**
  * Garantir hierarquia de camadas estrita em `InventoryGrid.tsx` e `ItemCard.tsx`: `ItemCard` deve ficar sempre numa camada de stacking **acima** das células de fundo (ex.: células em `z-0`, `focus-visible:z-[2]`; `ItemCard` base em `z-10`, `selected` em `z-[15]`, drag preview em `z-20`).
  * Em `ContainerOverlay.tsx`, evitar que o foco inicial do `useFocusTrap` simule seleção visual enganosa ou bloqueie cliques no primeiro item (ex.: focar o botão de fechar ou o próprio container `role="dialog"` com `tabIndex={-1}`, ou manter o primeiro item clicável/arrastável no primeiro gesto sem pré-requisito de trocar foco).
  * Adicionar teste de regressão (Vitest/RTL ou teste de camada/interação) garantindo que o 1º item de um container aberto inicia drag imediatamente no primeiro `pointerdown`.

#### 2. Empilhamento (Stacking) de Munição do Mesmo Calibre
* **Sintoma reportado:** Hoje não é possível combinar dois stacks parciais de munição do mesmo calibre (`ammo_9mm` com `ammo_9mm`, `ammo_12g` com `ammo_12g`).
* **Arquivos-alvo:** `./src/shared/inventoryMath.ts`, `./src/shared/containerMath.ts`, `./src/game/systems/InventorySystem.ts`, `./src/ui/inventory/inventoryViewMath.ts`, `./src/ui/inventory/InventoryWorkspace.tsx`, `./src/ui/container/ContainerOverlay.tsx`.
* **Comportamento esperado:**
  * **Arrastar stack A sobre stack B do mesmo `defId` empilhável (`isStackable(def)` / `stackMax > 1`):**
    * Se `B.quantity < def.stackMax`, transferir o máximo possível de `A` para `B` (`moved = Math.min(A.quantity, def.stackMax - B.quantity)`).
    * Se `A.quantity` zerar, remover a instância `A` da origem.
    * Se sobrar resto em `A` (`A.quantity > 0`), manter `A` na origem com a quantidade restante (ou respeitar limite de peso quando movendo para mochila/cinto).
    * Funcionar em **todos** os fluxos: mesma grade (Stash→Stash, Mochila→Mochila, Cinto→Cinto), entre grades (Stash↔Mochila↔Cinto) e Container↔Mochila.
    * Feedback visual no `DragGhost` / preview de célula indicando `MERGE / EMPILHAR` (ex.: borda ciano/oliva) em vez de erro de colisão ou swap desnecessário quando `B` ainda tem espaço.
  * **Transferência rápida (clique/botão mover sem coordenada):** tentar primeiro completar stacks parciais existentes na grade de destino antes de alocar nova célula.

#### 3. Botão `AUTO-SORT` no Stash e na Mochila do Personagem
* **Arquivos-alvo:** `./src/shared/inventoryMath.ts`, `./src/shared/events.ts`, `./src/game/systems/InventorySystem.ts`, `./src/ui/inventory/StoragePanel.tsx`, `./src/ui/base/BaseOverlay.tsx`, `./src/ui/inventory/InventoryOverlay.tsx`.
* **Algoritmo puro (`sortGrid` em `src/shared/inventoryMath.ts`):**
  1. **Consolidar pilhas empilháveis:** antes de posicionar, fundir todos os itens com mesmo `defId` e `stackMax > 1` no menor número possível de stacks cheios + no máximo 1 stack parcial.
  2. **Ordenação determinística por tipo/categoria:**
     * Ordem de categorias: `weapon` → `equipment` → `mod` → `ammo` → `consumable` → `explosive` → `loot`.
     * Desempate dentro da categoria: maior área (`w * h`) primeiro, depois maior altura (`h`), depois `defId` alfabético, depois maior `quantity` (garante empacotamento compacto sem buracos).
  3. **Empacotamento atômico:** posicionar na grade (varredura topo→base, esquerda→direita); se por qualquer caso extremo de geometria algum item não couber no novo layout, **abortar sem perda de dados** (nunca descartar itens) e manter o layout anterior.
* **Integração via Event Bus:**
  * Novo comando tipado `cmd:sortGrid` com `{ target: 'stash' | 'backpack' }`.
  * `InventorySystem` executa `sortGrid`, persiste quando `target === 'stash'` (ou fora de raid) e republica o estado de inventário.
* **UI:**
  * Botão tático discreto `[ ORDENAR ]` (ou ícone de grade + texto `ORDENAR`) no cabeçalho do `StoragePanel` da **Mochila** (no Abrigo e no Inventário in-raid) e no cabeçalho do **Stash** (no Abrigo). Desabilitado quando a grade tiver ≤ 1 item.

#### 4. Munição no Cinto Contando para Recarga
* **Problema atual:** `countAmmo` e `consumeAmmo` em `./src/game/systems/InventorySystem.ts` (linhas 372–410) percorrem apenas `this.backpack.items`, ignorando `this.beltGrid`.
* **Correção:**
  * `countAmmo(type)` deve somar mochila + cinto (`this.beltGrid`).
  * `consumeAmmo(type, amount)` deve consumir primeiro do cinto (acesso rápido tático) e o restante da mochila, atualizando e persistindo corretamente o cinto quando consumido.
  * Atualizar `baseViewMath.ts` e HUD para refletir o total combinado de munição disponível.

---

### WP0.3 — Ambiente Reativo e Inflamável (Estilo *Noita*)

* **Origem:** GDD §4.5 e Spec §4 (escopo original do v0.1).
* **Arquivos-alvo (novos e existentes):** `./src/shared/fireMath.ts` (novo), `./src/game/systems/FireHazardSystem.ts` (novo), `./src/game/scenes/roomProps.ts`, `./src/game/systems/LightingSystem.ts`, `./src/game/systems/ExplosionSystem.ts`, `./src/game/systems/ProjectileSystem.ts`.
* **Escopo mínimo funcional v0.1:**
  1. **Barris Inflamáveis/Explosivos (`prop_barrel_explosive` ou variante reativa de `prop_barrel`):**
     * Possuem HP baixo (2–3 tiros ou 1 explosão próxima).
     * Ao destruir: detonam com dano radial menor que a granada, criam uma **poça de fogo** no chão ao redor e emitem pulso de luz âmbar + screen shake.
     * Reação em cadeia: explosão ou fogo de um barril detona barris adjacentes com pequeno atraso (~180–250 ms) para leitura visual satisfatória.
  2. **Poças de Óleo (`prop_oil_pool`):**
     * Geradas proceduralmente em salas industriais (próximas a barris, caldeiras ou corredores de combate).
     * Inofensivas enquanto apagadas; ao receber impacto de projétil incendiário/explosão/barril/fogo vizinho, **incendeiam** por duração limitada (ex.: 6–8 s) e propagam fogo para poças adjacentes sobrepostas.
  3. **Fogo com Dano Contínuo (DoT) e Iluminação:**
     * Zonas de fogo causam dano periódico (ex.: tick a cada 0,4 s) tanto ao **jogador** quanto a **inimigos** (incentivando emboscadas táticas!).
     * Cada foco de fogo registra uma fonte de luz emissiva âmbar oscilante no `LightingSystem`, iluminando salas escuras dinamicamente.
  4. **Fallback obrigatório:** enquanto os PNGs do Antigravity não estiverem em `asset_catalog.json` com `available: true`, renderizar barril vermelho/âmbar listrado, mancha escura brilhante de óleo e chamas procedurais geométricas/partículas.

---

### WP0.4 — Economia Funcional (`CR`) + Comerciante no Abrigo + Sistema de Áudio

#### 1. Economia (`CR`) e Comerciante no Abrigo
* **Origem:** Brainstorm §1, §4 e §5.
* **Arquivos-alvo:** `./src/shared/economy.ts` (novo), `./src/shared/persistence.ts`, `./src/shared/events.ts`, `./src/game/systems/InventorySystem.ts`, `./src/ui/base/BaseOverlay.tsx`, `./src/ui/base/TraderPanel.tsx` (novo).
* **Regras:**
  * Adicionar campo `credits: number` ao estado persistido (`localStorage` — migração retrocompatível iniciando saves existentes/novos com ex. `500 CR`).
  * **Venda (`cmd:sellItem`):** No Abrigo, permitir vender qualquer item do Stash ou Mochila por fração justa do `def.value` (ex.: `60%` para equipamentos/armas/mods, `100%` para itens categoria `loot` como `Sucata`, `Eletrônicos`, `Suprimentos médicos`), + botão rápido `VENDER TODO LOOT` (vende apenas itens de categoria `loot`, preservando `item_keycard` ou alertando).
  * **Compra (`cmd:buyItem`):** Catálogo fixo v0.1 no Comerciante com munição (`9mm`, `12g`), `Medkit`, `Granada`, armas base, os 5 mods e equipamento básico (colete, cinto, mochila). Debita `credits` e posiciona automaticamente no Stash (ou na Mochila se o Stash estiver cheio, validando espaço antes de debitar).
  * **UI:** Aba alternável no `BaseOverlay` (`LOADOUT & STASH` | `COMERCIANTE`) + indicador permanente de saldo `CR` no cabeçalho do Abrigo, seguindo rigorosamente a linguagem visual Noir Industrial do redesign.

#### 2. Sistema de Áudio (SFX + Ambiência Industrial)
* **Origem:** GDD §2, Brainstorm §1 e `./docs/handoff v0.8.md` §4.7.
* **Arquivos-alvo:** `./src/game/systems/AudioSystem.ts` (novo), `./src/game/audio/proceduralSfx.ts` (novo), `./src/shared/events.ts`, `./src/ui/hud/AudioControls.tsx` (ou integração discreta no topo do HUD/Abrigo).
* **Arquitetura:**
  * Motor leve em **Web Audio API** com 2 barramentos (`sfx` e `ambience`) + `masterMute`, persistidos em `localStorage`.
  * **Síntese procedural de alta qualidade como base imediata** (sem travar esperando packs externos), com arquitetura pronta para trocar qualquer chave por arquivo `.ogg/.mp3` se desejado depois.
  * **Desbloqueio seguro:** retomar `AudioContext` automaticamente no primeiro clique/tecla do usuário (conformidade com autoplay de navegadores).
  * **Eventos sonoros obrigatórios:**
    * Combate: disparo de `Pistola`, `SMG`, `Shotgun`, variante **silenciada** (quando `mod_suppressor` acoplado), clique seco (sem munição), recarga, impacto de projétil, dano recebido, morte.
    * Mobilidade & Ambiente: passos leves/pesados (escala com banda de peso), pulo/pouso, disparo/engate/recolhimento do grappling hook, explosão de granada/barril, crepitar de fogo, abertura de porta/cofre com keycard.
    * Extração & UI: zumbido/pulso do beacon de extração, clique/arraste/encaixe/auto-sort de inventário, compra/venda no comerciante.
    * Ambiência: drone subterrâneo industrial contínuo sutil (ventilação metálica + zumbido fluorescente baixo) durante a raid, com ducking suave ao abrir overlays.

---

## 4. Responsabilidades do Antigravity (Arte, Technical Art e Catálogo)

> **Governança (`./GEMINI.md` §5.2):** Antes de gerar cada lote novo de imagens ou criar scripts em `./scripts/assets/`, apresentar o plano visual curto e aguardar aprovação do usuário.

### Arte P0.1 — Lote Chibi 3 (Upgrade HD 3× dos 16 sprites 1× restantes)
Converter os 16 PNGs legados (v4, 1×) listados em `./public/assets/asset_catalog.json` para **HD 3× (`pixelDensity: 3`)**, harmonizados com a estética Noir Industrial Chibi 1.6H:
* **World Loot (6):** `loot_scrap_pile`, `loot_ammo_box_9mm`, `loot_ammo_box_12g`, `loot_medkit_world`, `loot_grenade_box`, `loot_keycard_world`.
* **World FX (10):** `fx_grenade`, `fx_extraction_beacon`, `fx_explosion_flash`, `fx_muzzle_flash`, `fx_dust_puff`, `fx_explosion_1`, `fx_explosion_2`, `fx_explosion_3`, `fx_grapple_hook`, `fx_smoke`.

### Arte P0.2 — Sprites de Ambiente Reativo / Inflamável (Integração com WP0.3)
Gerar e catalogar em `./public/assets/world/props/` e `./public/assets/fx/` com `pixelDensity: 3`:
* `prop_barrel_explosive` (barril industrial vermelho/âmbar desgastado com símbolo de inflamável — distinta leitura visual do `prop_barrel` comum).
* `prop_oil_pool` (mancha de óleo industrial escuro com reflexo frio sutil no piso).
* `fx_fire_1`, `fx_fire_2`, `fx_fire_3` (3 frames de chama estilizada Noir Industrial com núcleo âmbar/laranja emissivo para loop no `FireHazardSystem`).

### Arte P0.3 — Profundidade de Cenário (Parallax / Fundo de Salas)
* Criar 2 a 3 painéis modulares de fundo industrial escuro (`bg_industrial_pipes`, `bg_industrial_machinery`, `bg_industrial_arches`) em paleta 70% escura de baixíssimo contraste (para nunca competir com a silhueta do personagem ou inimigos), registrando no `asset_catalog.json` para o OpenCode aplicar em camada de parallax sutil.

### Arte P0.4 — Ícones Extras de UI (Comerciante & Auto-Sort)
* Caso necessário após o layout do `TraderPanel`, gerar retrato Chibi do **Comerciante** (`ui_portrait_trader`, HD 3×) no mesmo padrão do `ui_portrait_operator` para reforçar a atmosfera no Abrigo.

---

## 5. Critérios de Aceite do P0

* [ ] Grappling hook perceptivelmente mais tático (alcance menor, recolhimento controlado, pulo pós-hook reduzido) sem quebrar navegação nas salas procedurais.
* [ ] Abrir qualquer caixa de loot e arrastar o **1º item no primeiro clique** funciona 100% das vezes.
* [ ] Arrastar munição do mesmo calibre combina pilhas respeitando `stackMax`; munição no cinto conta na reserva e é consumida na recarga.
* [ ] Botão `ORDENAR` funciona no Stash e na Mochila, agrupando por categoria e fundindo pilhas parciais sem jamais perder itens.
* [ ] Ledge climb funcional em bordas baixas; mira extrema não atravessa capacete/chão; sockets legíveis no `/?lab=1`.
* [ ] Barris explosivos e poças de óleo reagem a tiros/explosões, causam dano a jogador e inimigos e iluminam o ambiente.
* [ ] Jogador vende loot extraído por `CR` e compra suprimentos/gear no Comerciante com persistência em save.
* [ ] SFX e ambiência industrial funcionam sem erros no console, com controle de volume e mute.
* [ ] Todos os 81+ assets do jogo em HD 3× (exceto texturas procedurais 1× de iluminação), `npm run typecheck`, `npm run test:run` e `npm run build` passando limpos.
