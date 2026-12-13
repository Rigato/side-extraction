# Plano de Redesign Total da UI — Tarkov × Zero Sievert (Noir Industrial)

> **Público:** Orquestrador do **OpenCode** (implementação em `./src/ui/**`, `./src/index.css` e `./tests/ui/**`).
> **Direção visual aprovada (âncoras para QA visual via `hy4-flash#high`):**
> * **HUD In-Raid:** `./art-raw/studies/ui-redesign/board_ui_01_inraid_hud.png`
> * **Abrigo / Inventário / Bancada de Arma:** `./art-raw/studies/ui-redesign/board_ui_02_abrigo_inventory.png`
> * **Referência histórica de terminal:** `./art-raw/references/Gemini_Generated_Image_8o422x8o422x8o42.jpeg`
> **Assets de UI já publicados pelo Antigravity:** todos os **11 ícones HD 3× (`96×96`, `pixelDensity: 3`)** em `./public/assets/ui/icons/` + `./public/assets/asset_catalog.json` (`79/79` entradas `available: true`, cobrindo **100% dos 19 itens de `ITEM_DEFS`** junto com os sprites HD 3× de armas, mods e personagem!).

---

## 0. Regras Operacionais e Contratos Invioláveis

1. **Modelos de subagente (`docs/handoff v0.7.md`):** usar **apenas** `opencode-go/hy4-flash#high` ou fallback `opencode-go/deepseek-v4.1-flash#high`.
2. **Desacoplamento absoluto (`AGENTS.md` §3):** zero import de Phaser dentro de `./src/ui/**`; toda comunicação continua exclusivamente pelo Event Bus tipado em `./src/shared/gameBus.ts` (snapshot `10 Hz`, `hud:tactical`, `inventory:state`, `container:state`, `run:ended`, `cmd:*`).
3. **Fronteira de arte:** não alterar PNGs, `./art-raw/**`, `./scripts/assets/**` nem `./public/assets/asset_catalog.json` (apenas incluir no commit final os novos ícones HD 3× e pranchas já presentes no working tree).
4. **Fontes da Verdade (`gdd-preliminar.md`, `especificacao-tecnica.md`, `AGENTS.md`):** não alterar.
5. **Acessibilidade & Testes React (`tests/ui/**`):** preservar **100%** dos contratos ARIA (`role="dialog"`, `aria-modal="true"`, `useFocusTrap`, foco de volta ao gatilho), os rótulos/botões verificados pelos testes existentes (listados na §7) e manter alto contraste (`>= 4.5:1`), sem depender apenas de cor (sempre acompanhar ícone/rótulo).

---

## 1. Diagnóstico do Estado Atual (Por Que Refazer Totalmente)

1. **HUD de gameplay poluído (35% da tela ocupada por caixas de debug):** `DebugHud.tsx` exibe permanentemente um header redundante, bloco gigante de controles, botões `RESET GERAL` / `SIMULAR MORTE` com `z-50` invadindo até modais, telemetria `10 HZ` e texto de rodapé de debug no canto inferior direito.
2. **Zero ícones visuais nos inventários:** `ItemCard.tsx`, `EquipmentSlotCard.tsx`, `WeaponPanel.tsx`, `ItemDetails.tsx`, `ContainerOverlay.tsx` e `ResultOverlay.tsx` exibem **caixas de texto puro** mesmo com todos os sprites/ícones HD 3× já disponíveis em `public/assets/`.
3. **Hierarquia visual plana:** tudo são caixas CSS `1px` retangulares com texto `8–10px` monoespaçado idêntico — falta a identidade tátil de terminal industrial gasto (cantos chanfrados, barras segmentadas, destaque forte em números vitais, silhueta do operador Chibi e bancada visual de mods da arma).

---

## 2. Design System — "Noir Industrial Terminal" (`src/index.css` + componentes base)

### 2.1. Paleta & Tokens (`src/index.css` — `@theme`)
Manter os tokens existentes (retrocompatíveis) e enriquecer a profundidade de superfície/borda dentro da paleta **70 / 25 / 5**:

```css
@theme {
  --color-void: #070a09;
  --color-surface-0: #0c110f;   /* fundo de terminal / grid recessivo */
  --color-panel: #121916;       /* corpo de painel metálico fosco */
  --color-panel-2: #1a2420;     /* header / célula elevada / hover */
  --color-steel: #27342e;       /* divisórias internas sutis */
  --color-line: #3c4d45;        /* borda principal de chassi */
  --color-line-hi: #586e63;     /* borda em hover / destaque neutro */
  --color-ink: #dfe6da;         /* texto primário osso-claro (>= 11:1) */
  --color-muted: #93a399;       /* rótulos secundários (>= 5.2:1) */
  --color-amber: #e2a83b;       /* 5% ação primária / arma ativa / alerta */
  --color-cyan: #3fd2c7;        /* 5% extração / stamina / reserva / high-tech */
  --color-rust: #d85c4a;        /* 5% perigo / KIA / crítico / descarte */
  --color-olive: #89b06b;       /* HP saudável / equipamento seguro */
  --color-focus: #6fd3c7;       /* anel de foco único de acessibilidade */
}
```

### 2.2. Linguagem Formal (Industrial Gasto, Sem Poluição)
* **Cantos chanfrados & rebites sutis (componente reutilizável `TerminalFrame` / classes utilitárias CSS):**
  * Chassi principal dos modais (Abrigo, Inventário, Container, Resultado) com borda externa dupla (`border-line` + sombra interna sutil `inset 0 1px 0 rgba(223,230,218,0.06)`), 4 cantoneiras SVG discretas nos vértices e leve filete metálico/ferrugem no topo (`linear-gradient` sutil `1–2px` nos cantos — sem exagerar).
  * Painéis de HUD com fundo translúcido escuro (`bg-surface-0/88 backdrop-blur-[2px]`), borda crisp `1px` (`border-line/90`) e linha superior de acento sutil (`2px`).
* **Tipografia com Hierarquia Real (`tabular-nums` em TODOS os contadores!):**
  * **Números vitais** (munição atual `24`, relógio `11:42`, HP): grandes (`text-2xl` a `text-4xl`), `font-bold`, `tabular-nums`, contraste alto.
  * **Títulos de painel / cabeçalhos:** `text-xs` (`12px`) a `text-sm` (`14px`), `font-semibold`, `uppercase`, `tracking-[0.18em]`.
  * **Corpo / nomes de item / ações:** mínimo `11px`–`12px` legível (eliminar fontes ilegíveis de `8px` em ações e informações importantes; reservar `9px–10px` apenas para micro-badges secundários como `×30` ou `2×2`).
* **Barras Segmentadas Táticas (componente `SegmentedBar`):**
  * Substituir barras lisas sem graça em HP, Stamina, Peso, Carga do Abrigo e Stats de Arma por **barras segmentadas industriais** (ex.: `12` a `20` blocos com gap de `2px`, blocos preenchidos acesos e vazios em `bg-steel/50`, mantendo `role="meter"` + `aria-valuenow`/`aria-valuemax` intactos!).

---

## 3. Mapa Completo de Ícones HD (`src/ui/components/ItemIcon.tsx` — NOVO!)

**Maior salto visual da UI inteira:** todo item do jogo passa a renderizar sua **arte real HD 3×** a partir do `asset_catalog.json` (resolvida via `assetUrl(entry.path)` — respeitando `import.meta.env.BASE_URL` do GitHub Pages!).

Criar um helper puro **`src/ui/inventory/itemAssetMap.ts`** mapeando **100% dos 19 `defId` de `ITEM_DEFS`** para a chave exata do catálogo:

| `defId` (`ITEM_DEFS`) | Chave em `asset_catalog.json` | Caminho servido (`public/`) |
|---|---|---|
| `weapon_pistol` | `weapon_pistol` | `assets/weapons/pistol.png` (HD 3×) |
| `weapon_smg` | `weapon_smg` | `assets/weapons/smg.png` (HD 3×) |
| `weapon_shotgun` | `weapon_shotgun` | `assets/weapons/shotgun.png` (HD 3×) |
| `mod_suppressor` | `mod_silencer` | `assets/weapons/mods/silencer.png` (HD 3×) |
| `mod_compensator` | `mod_compensator` | `assets/weapons/mods/compensator.png` (HD 3×) |
| `mod_optic` | `mod_optic_basic` | `assets/weapons/mods/optic_basic.png` (HD 3×) |
| `mod_foregrip` | `mod_grip_tactical` | `assets/weapons/mods/grip_tactical.png` (HD 3×) |
| `mod_extended_mag` | `mod_mag_extended` | `assets/weapons/mods/mag_extended.png` (HD 3×) |
| `item_medkit` | `icon_medkit` | `assets/ui/icons/icon_medkit.png` (HD 3×) |
| `item_grenade` | `icon_grenade` | `assets/ui/icons/icon_grenade.png` (HD 3×) |
| `item_keycard` | `icon_keycard` | `assets/ui/icons/icon_keycard.png` (HD 3×) |
| `equip_body_armor_basic` | `icon_body_armor` | `assets/ui/icons/icon_body_armor.png` (HD 3×) |
| `equip_belt_basic` | `icon_tactical_belt` | `assets/ui/icons/icon_tactical_belt.png` (HD 3×) |
| `equip_backpack_basic` | `icon_backpack` | `assets/ui/icons/icon_backpack.png` (HD 3×) |
| `ammo_9mm` | `icon_ammo_9mm` | `assets/ui/icons/icon_ammo_9mm.png` (HD 3×) |
| `ammo_12g` | `icon_ammo_12g` | `assets/ui/icons/icon_ammo_12g.png` (HD 3×) |
| `loot_scrap` | `icon_scrap` | `assets/ui/icons/icon_scrap.png` (HD 3×) |
| `loot_electronics` | `icon_electronics` | `assets/ui/icons/icon_electronics.png` (HD 3×) |
| `loot_medsupplies` | `icon_medsupplies` | `assets/ui/icons/icon_medsupplies.png` (HD 3×) |

**Regras do componente `<ItemIcon defId={...} />`:**
* Usa `object-contain`, `select-none`, `pointer-events-none`, `draggable={false}`, leve drop-shadow escuro `drop-shadow-[0_2px_4px_rgba(0,0,0,0.65)]`.
* Fallback obrigatório: se a imagem falhar ou o `defId` for desconhecido em fixtures de teste, exibe um ícone SVG limpo da categoria (nunca quebra testes nem exibe ícone quebrado!).
* **Atenção GitHub Pages:** resolver o `src` usando o mesmo helper `assetUrl(path)` de `src/game/assets/catalogLoader.ts` (ou equivalente em `src/shared/` usando `import.meta.env.BASE_URL`), para funcionar tanto em `localhost` quanto em `https://rigato.github.io/side-extraction/`!

---

## 4. Redesign Tela por Tela (Âncora: Pranchas UI-1 e UI-2)

### 4.1. HUD Tático In-Raid (`src/ui/hud/DebugHud.tsx` -> refatorar mantendo export `DebugHud` para compatibilidade)
**Referência visual:** `./art-raw/studies/ui-redesign/board_ui_01_inraid_hud.png`.
**Meta:** deixar **≥ 85% do campo de visão completamente livre** e eliminar todo ruído de debug da tela principal da Raid!

1. **Topo Central — Pill de Relógio & Extração (`RaidStatus.tsx` redesenhado):**
   * Compacto, ancorado em `top-4 left-1/2 -translate-x-1/2`:
     * Relógio grande e legível (`11:42`, `role="timer"`, `text-2xl font-bold tabular-nums`), mudando de `ink` → `amber` (< 3:00) → `rust` pulsante (< 0:30).
     * Barra fina de progresso abaixo do relógio.
     * Linha compacta embaixo: indicador de **Extração** (quando próximo: ícone de antena + `EXTR 18m` em ciano; durante canal de 3s: barra âmbar destacada `EXTRAINDO 2.4s`), badge de **Keycard/Cofre** discreto apenas quando relevante (`KEYCARD` verde-ciano quando o jogador carrega um; `COFRE ABERTO` quando aberto) e badge compacto de `SEED`.
   * Na sala de teste (`raidSeed === null`), retorna `null` como hoje.
2. **Topo Direito — Botão Micro de Debug (`[F3] DBG`) + Drawer Retrátil:**
   * Na **Raid (`mode === 'raid'`)**, Telemetria (`FPS`, `POS`, `VEL`, `MIRA`, `GRAPPLE`, `INIMIGOS`, `CATÁLOGO`), Controles, `RESET GERAL` e `SIMULAR MORTE` ficam **RECOLHIDOS por padrão** atrás de um botão discreto `top-4 right-4`: **`[F3] DBG`** (também alternável pela tecla `F3`!).
   * Quando expandido (ou aberto por botão na sala de teste `/?test=1`), abre um drawer limpo no canto superior direito com: Telemetria `10 HZ`, guia compacto de controles, `RESET GERAL` (2 cliques) e `SIMULAR MORTE` — **sem `z-50` invadindo modais!** (Quando um modal abre, o debug drawer fica atrás do modal.)
   * **Remover completamente** o header redundante (`SIDE EXTRACTION // RAID SECTOR · OPERATOR // OPERADOR`) do canto superior esquerdo e o texto inútil do canto inferior direito!
3. **Inferior Esquerdo — Cluster de Vitais & Cinto Rápido (`bottom-5 left-5`, largura compacta ~`18.5rem`):**
   * **HP:** label `HP 100/100` + **badge de Colete** ao lado (escudo SVG + `25%` quando colete estiver equipado; oculto ou `0%` apagado sem colete) + **barra segmentada oliva** (vira `rust` pulsante em `<= 25%`).
   * **STAMINA:** barra segmentada fina **ciano**.
   * **PESO:** linha compacta `14.2 / 40 KG · LEVE` + barra fina colorida pela faixa (`olive` / `cyan` / `amber` / `rust`).
   * **Faixa de Cinto Rápido (3 slots `1×1` visuais lado a lado):** lê `useInventory()` (sem polling extra!) e exibe os **3 slots reais do cinto equipado** com `<ItemIcon />` dos itens presentes (ex.: Granada com badge `[G]`, Medkit, Keycard, munição) e células vazias discretas! Dá leitura imediata do kit tático sem precisar de tabela de texto!
4. **Inferior Direito — Dock de Arma & Munição (`WeaponPanel.tsx` redesenhado, `bottom-5 right-5`, largura ~`18.5rem`):**
   * Painel chanfrado limpo exibindo:
     * **Silhueta real HD da arma ativa** (`<ItemIcon defId={activeDefId} />`, em tamanho generoso ~`h-12`) + **4 indicadores luminosos de mods** (`MUZ`, `OPT`, `GRP`, `MAG` — acesos em verde/âmbar/ciano quando acoplados, apagados quando vazios).
     * À direita: contador grande `24 / 30` (`text-3xl font-bold tabular-nums`, âmbar em munição baixa) + reserva `90` em ciano + **mini barra segmentada de munição** (e badge pulsante `RECARREGANDO` durante reload) + micro indicador de dispersão (`1.6°`).
     * Logo abaixo: **2 abas compactas `[1] SMG` e `[2] PISTOL`** (destaque âmbar no slot ativo, apagado no secundário/vazio).
5. **Inferior Central — Prompt Contextual Diegético (`bottom-6 left-1/2 -translate-x-1/2`):**
   * Pílula chanfrada âmbar de alto contraste com borda iluminada: `[E] ABRIR CAIXA`, `[E] EXTRAIR`, `[E] ABRIR COFRE`.

---

### 4.2. Tela de Abrigo (`BaseOverlay.tsx`) & Inventário TAB (`InventoryOverlay.tsx` + `InventoryWorkspace.tsx`)
**Referência visual:** `./art-raw/studies/ui-redesign/board_ui_02_abrigo_inventory.png`.
Manter a excelente decisão arquitetural da v0.3.2 (**`InventoryWorkspace` único compartilhado entre `BaseOverlay` e `InventoryOverlay`**), elevando o layout para **3 colunas estilo Escape from Tarkov × Zero Sievert**:

* **Moldura Externa (`TerminalFrame`):**
  * Header limpo com título (`ABRIGO // REARMAR E RETORNAR` no Abrigo; `OPERADOR // INCURSÃO` na Raid; `EQUIPAMENTO E ARMAZENAMENTO` na sala de teste) + badges compactos (`SEED`, `REV`, status de carga `kg / 40 kg`).
  * Rodapé limpo com dicas curtas + barra segmentada de peso (`ThinWeightBar`) + botões primários bem destacados:
    * No Abrigo: **`EQUIPAMENTO BÁSICO`** (ciano) + **`ENTRAR NA INCURSÃO`** (botão primário sólido/chamativo âmbar estilo Tarkov "READY / DEPLOY"!).
    * No Inventário TAB: `RESET SAVE` (só quando `stashAvailable`, 2 cliques) + **`FECHAR [TAB]`**.

* **Coluna Esquerda — `[OPERADOR // LOADOUT]` (~`17.5rem`):**
  * **Paper-Doll do Operador Chibi 1.6H (novo componente `OperatorPreview`):**
    * Quadro com fundo de grade tática sutil (`radial-gradient` escuro + linhas de mira finas) exibindo o **Operador Chibi 1.6H montado** com suas imagens reais do catálogo (`char_operator_backpack` atrás se mochila equipada, `char_operator_body`, `char_operator_foot` ×2 e a arma ativa à frente!) — se o jogador desequipar a mochila ou trocar de arma, o boneco no painel **reflete ao vivo**! (Fallback limpo se sem catálogo nos testes!)
  * **5 Slots de Equipamento Visuais (`EquipmentStrip` / `EquipmentSlotCard` redesenhados):**
    * **Linha de Armas (2 cards maiores lado a lado):** `ARMA 1` e `ARMA 2` exibindo o **sprite real HD 3× da arma**, badge `ATIVO` âmbar, badge `M2` de quantidade de mods e peso!
    * **Linha de Equipamento Vestível (3 cards quadrados):** `ARMADURA` (ícone do colete + `-25%`), `CINTO` (ícone do cinto + `3×1`), `MOCHILA` (ícone da mochila + `8×6`). Slots vazios têm silhueta tracejada discreta + hint.
  * **Barra Segmentada de Peso Corporal** logo abaixo (`14.2 / 40.0 KG — LEVE`).

* **Coluna Central — `[ARMAZENAMENTO // GRADE]` (flex-1, estilo Tetris Zero Sievert / Tarkov):**
  * **Cinto Tático (`3×1`):** faixa superior com 3 células grandes e nítidas (destaque oliva).
  * **Mochila (`8×6`):** grade tática recessiva (`bg-surface-0` com grid fino `border-steel/60`), célula confortável (`36px`–`42px` responsivo via `cellSize`), preview de drop verde/ciano (válido), âmbar (swap) e vermelho (inválido).
  * **Stash Persistente (`12×8`):** exibida **apenas quando `stashAvailable === true`** (Abrigo e sala de teste; completamente oculta na Raid — preservando o teste `InventoryOverlay`!).
  * **Novo `ItemCard` (Visual Tarkov × Zero Sievert):**
    * Exibe **`<ItemIcon defId={item.instance.defId} />` centralizado ocupando ~75% da célula**, com nome curto nítido no topo esquerdo (em itens `>= 2×1` ou tooltip completo no hover), badge de pilha **`×60`** no canto inferior direito em fundo escuro legível, badge de mods **`M2`** em ciano no canto inferior esquerdo, e barra vertical/borda sutil colorida por categoria (`amber` arma, `cyan` mod/consumível, `olive` munição, `rust` explosivo, `ink` equipamento, `steel` loot).
    * **`DragGhost` atualizado:** mostra também o `<ItemIcon />` real seguindo o ponteiro durante o arraste!

* **Coluna Direita — `[BANCADA // INSPEÇÃO]` (`ItemDetails.tsx` redesenhado, largura fixa ~`21rem`):**
  * **Quando uma ARMA está selecionada (equipada ou na grade) — Modo "Weapon Bench" (estilo referência do dono!):**
    * Cabeçalho com nome da arma, badge de status (`SLOT 1 ATIVO` / `NA MOCHILA`), peso e valor em `CR`.
    * **Visualizador da Arma:** palco escuro com grade técnica exibindo o **sprite HD 3× ampliado da arma** (e mini-ícones dos mods acoplados ao redor/embaixo).
    * **4 Cards de Slot de Mod (`MUZZLE`, `OPTIC`, `UNDERBARREL`, `MAGAZINE`):** cada card mostra o `<ItemIcon />` do mod acoplado (ou contorno tracejado `VAZIO`), nome do mod e botão contextual direto (`ACOPLAR` quando há mod compatível em mãos / `REMOVER` quando ocupado).
    * **4 Barras Segmentadas de Atributos Reais** (calculados a partir de `WEAPON_DEFS` + `MOD_DEFS` em `src/shared/weapons.ts` — sem inventar stats falsos!):
      * **DANO** (`damage * pellets`, mostrando delta positivo/negativo em ciano/ferrugem quando mod altera!)
      * **ESTABILIDADE** (inverso de `recoilKickDeg` / `spreadBaseDeg` efetivo)
      * **CADÊNCIA** (`rpm` efetivo)
      * **CAPACIDADE** (`magazineSize` efetivo)
    * Rodapé de ações claras (`EQUIPAR` / `DESEQUIPAR`, `MOVER`, `DESCARTAR` 2 cliques).
  * **Quando qualquer outro item está selecionado (Medkit, Granada, Munição, Colete, Cinto, Mochila, Mod, Keycard, Loot):**
    * Quadro de destaque com **`<ItemIcon />` ampliado (`64×64`)**, badge de categoria, descrição (quando existir em `def.description`), grid limpo de propriedades (`PESO`, `VALOR`, `GRADE`, `PILHA`, efeito específico como `CURA +35 HP` / `REDUÇÃO -25% DANO` / `3 SLOTS 1×1` / `GRADE 8×6` / modificadores de `MOD_DEFS`) e botões de ação grandes e claros (`USAR`, `EQUIPAR`, `ACOPLAR NA ARMA ATIVA`, `MOVER`, `DESCARTAR`).

---

### 4.3. Overlay de Container / Saque (`ContainerOverlay.tsx`)
* Mesmo chassi `TerminalFrame` industrial do inventário (caixa militar/suprimentos à esquerda, mochila + cinto do operador à direita, inspeção compacta no centro ou rodapé).
* **Todos os itens exibindo `<ItemIcon />` HD 3×** nas duas grades + `DragGhost` com ícone.
* Header com título do container (`Caixa de Suprimentos` / `Caixa Blindada`), contador de itens + **valor total estimado em `CR`** dentro da caixa!
* Manter intactos os atributos `[data-drop-grid="container"]`, `[data-drop-grid="backpack"]`, `role="group"` (`CAIXA, grade 8 por 4`), botão `MOVER PARA MOCHILA` e botão `FECHAR` (todos cobertos por `tests/ui/ContainerOverlay.test.tsx`).

---

### 4.4. Telas de Resultado & Morte (`ResultOverlay.tsx` e `DeathOverlay.tsx`)
* **Visual "DEBRIEFING DE OPERAÇÃO" estilo Escape from Tarkov:**
  * Faixa superior dramática com padrão diagonal industrial sutil (ciano em **`EXTRAÍDO`** / vermelho-ferrugem em **`OPERADOR MORTO`**), carimbo de causa (`EXTRAÇÃO`, `ABATIDO`, `TEMPO ESGOTADO`), título de grande impacto e subheadline preservados.
  * Grade de estatísticas com ícones SVG (`BAIXAS`, `TEMPO`, `SEED`).
  * **Seção de Carga Preservada (Extração)** com destaque de `ITENS`, `PESO` e **`VALOR EM CR`** em âmbar grande.
  * **Seção de Carga Perdida (Morte)** listando cada item perdido **com seu `<ItemIcon defId={row.defId} />` HD 3× ao lado do nome e badge `×N`**!
  * Botão CTA largo estilo militar (`IR PARA A BASE` / `RESPAWN [BACKSPACE]`).

---

### 4.5. `LoadingScreen.tsx` & `ToastStack.tsx`
* **`LoadingScreen.tsx`:** terminal de inicialização industrial com barra segmentada de progresso do catálogo (`79` assets), cor de fundo `void` e logo tipográfico limpo `SIDE EXTRACTION // SUBTERRANEAN SECTOR`.
* **`ToastStack.tsx`:** notificações táticas compactas com borda lateral colorida (`4px` ciano/âmbar/ferrugem/oliva) e entrada/saída suave, posicionadas fora do caminho do HUD (`top-20 left-1/2 -translate-x-1/2` ou `top-16 right-5`).

---

## 5. Responsividade & Regras de `game-ui-ux`

* **Resoluções alvo obrigatórias no QA:** `1920×1080` (Full HD) **e** `1280×720` (laptop/Steam Deck).
* **Safe-area margins:** mínimo `16px–20px` das bordas da tela no HUD; nenhum elemento do HUD pode sobrepor outro em `1280×720`.
* **Modais sem overflow quebrado:** `max-h-[calc(100dvh-2rem)]`, corpo rolável interno (`min-h-0 flex-1 overflow-y-auto`), header e footer sempre visíveis sem rolar a página inteira.
* **Grid adaptativo:** em viewports `< 1280px`, reduzir `cellSize` levemente (ex.: `34px` em `>= 1440px`, `28px–30px` em `1280×720`) para que as 3 colunas do Abrigo caibam sem scroll horizontal!
* **Acessibilidade:** preservar `useFocusTrap`, foco visível (`outline-focus`), navegação por teclado (`Tab` / `Shift+Tab`), contraste mínimo `4.5:1`.

---

## 6. Contratos de Testes Existentes a Preservar (`tests/ui/**`)

Antes de fechar cada onda, confirmar que **nenhum** seletor/rótulo esperado pelos testes React existentes quebrou (ou só ajustar se estritamente necessário com justificativa):
* `BaseOverlay.test.tsx`: `dialog` `name: 'Abrigo'`, textos `SEED 0x0000002A`, `REV 007`, `ABRIGO // REARMAR E RETORNAR`, botões `ENTRAR NA INCURSÃO` e `EQUIPAMENTO BÁSICO`.
* `InventoryOverlay.test.tsx`: `dialog` `name: 'Inventário'`, botão `/FECHAR \[TAB\]/`, texto `OPERADOR // INCURSÃO` (sem `RESET SAVE` nem `STASH` na raid), botões `/^MOCHILA:/`, `DESEQUIPAR MOCHILA`, `/^Colete Balístico,/`, `/^Equipar ARMADURA$/i`.
* `InventoryWorkspace.test.tsx`: seleções/arrastes/trocas de mochila, cinto e armadura.
* `ContainerOverlay.test.tsx`: `dialog` `name: 'Caixa Caixa de Suprimentos'`, `group` `/^CAIXA, grade 8 por 4$/`, `data-drop-grid="container"` e `data-drop-grid="backpack"`, `button[title*="..."]` contendo `instanceId`, botões `MOVER PARA MOCHILA` e `FECHAR`.
* `ResultOverlay.test.tsx`: `dialog` `name: 'Resultado da incursão'`, headings `OPERADOR MORTO` e `EXTRAÍDO`, regiões `Carga perdida` e `Carga preservada`, textos de subheadline/kitNotice, `AGUARDANDO RESULTADO...`, botão `IR PARA A BASE`.
* `DeathOverlay.test.tsx`: `dialog` `name: 'Operador morto'`, botão `RESPAWN [BACKSPACE]`.

---

## 7. Plano de Execução por Ondas e Gates (OpenCode)

1. **Onda 1 — Design System & Componentes Base:** atualizar `src/index.css`, criar `TerminalFrame.tsx`, `SegmentedBar.tsx`, `src/ui/inventory/itemAssetMap.ts` e `src/ui/components/ItemIcon.tsx` (com fallback SVG + testes unitários do mapa de 19 itens contra `asset_catalog.json`!).
2. **Onda 2 — Novo HUD Tático In-Raid (`board_ui_01_inraid_hud.png`):** redesenhar `DebugHud.tsx` (Vitals + Cinto Rápido 3×1 + Debug Drawer `[F3]`), `WeaponPanel.tsx` (silhueta HD + 4 pips de mods + munição grande + abas `[1]/[2]`), `RaidStatus.tsx` (pill central limpo) e `ToastStack.tsx` / `LoadingScreen.tsx`.
3. **Onda 3 — Novo Abrigo, Inventário & Bancada de Arma (`board_ui_02_abrigo_inventory.png`):** criar `OperatorPreview.tsx` (boneco Chibi 1.6H ao vivo), redesenhar `ItemCard.tsx` e `DragGhost.tsx` com `<ItemIcon />` HD 3×, `EquipmentStrip.tsx` / `EquipmentSlotCard.tsx`, `ItemDetails.tsx` (Weapon Bench Inspector com 4 callouts de mod + barras segmentadas de stats reais), `InventoryWorkspace.tsx`, `InventoryOverlay.tsx` e `BaseOverlay.tsx`.
4. **Onda 4 — Container, Debriefing (Resultado/Morte), Gates & QA Visual:** redesenhar `ContainerOverlay.tsx`, `ResultOverlay.tsx` (com `<ItemIcon />` nos itens perdidos) e `DeathOverlay.tsx`; rodar:
   ```bash
   npm run typecheck
   npm run test:run
   npm run build
   npm run smoke:run
   ```
   Fazer **QA visual via `hy4-flash#high`** comparando com `board_ui_01_inraid_hud.png` e `board_ui_02_abrigo_inventory.png` em **`1920×1080` e `1280×720`** (HUD na raid `/?seed=42`, Inventário `TAB`, Container aberto, Resultado e Abrigo); commitar tudo (incluindo os 11 novos ícones HD 3× + `asset_catalog.json` + pranchas + `scripts/assets/process_ui_icons.py` + este doc já no working tree), fazer `git push origin main` e informar a URL publicada para conferência do dono.
