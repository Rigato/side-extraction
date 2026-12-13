# Plano de Ajustes Finos da UI — Retrato do Operador & Densidade das Janelas de Inventário

> **Público:** Orquestrador do **OpenCode** (`./src/ui/**` e `./tests/ui/**`).
> **Motivação (feedback visual direto do dono em 2026-12-13):**
> 1. No `OperatorPreview.tsx`, a colagem de HTML `<img>` soltos quebrou a anatomia (mochila flutuando sobre o capacete, arma na frente dos olhos, botas separadas).
> 2. As janelas do Abrigo (`BaseOverlay`) e do Inventário na Raid (`InventoryOverlay`) ficaram **grandes demais e com enorme espaço vazio embaixo e entre as colunas**, enquanto as células/ícones da grade ficaram pequenos demais (`30–34 px`).
> **Assets já entregues pelo Antigravity no working tree:** 2 retratos hero coesos HD 3× do Operador Chibi em `./public/assets/ui/icons/` + `./public/assets/asset_catalog.json` (`81/81` entradas `available: true`, `0` regressões).

---

## 0. Regras Operacionais
1. **Modelos de subagente:** usar **apenas** `opencode-go/hy4-flash#high` ou fallback `opencode-go/deepseek-v4.1-flash#high`.
2. **Fronteira de arte:** não alterar PNGs, `./art-raw/**`, `./scripts/assets/**` nem `./public/assets/asset_catalog.json` (apenas incluir no commit final os 2 retratos hero + `asset_catalog.json` + `scripts/assets/process_ui_portraits.py` + este doc já presentes no working tree).
3. **Preservar 100% dos contratos ARIA/testes** em `tests/ui/**` e zero import de Phaser em `src/ui/**`.

---

## 1. Novos Assets Entregues pelo Antigravity (Prontos no Catálogo)

| Chave no Catálogo | Caminho (`public/`) | Dimensão HD 3× | Uso no `OperatorPreview.tsx` |
|---|---|---:|---|
| `ui_portrait_operator` | `assets/ui/icons/portrait_operator.png` | `288×336` (lógico `96×112`) | Retrato coeso do Operador Chibi **COM mochila** (`hasBackpack === true`). |
| `ui_portrait_operator_light` | `assets/ui/icons/portrait_operator_light.png` | `288×336` (lógico `96×112`) | Mesmo Operador Chibi **SEM mochila** (`hasBackpack === false`), mesma escala/baseline (zero pulo ao trocar!). |

---

## 2. Correção 1 — `src/ui/equipment/OperatorPreview.tsx` (Zero Colagem Quebrada)

1. **Substituir a colagem manual de 5 `<Sprite>` soltos** (`backpack`, `foot` ×2, `body`, `weapon`) por **1 único retrato hero limpo**:
   * Quando `hasBackpack === true`: renderizar `assets?.ui_portrait_operator?.path` (`ui_portrait_operator`).
   * Quando `hasBackpack === false`: renderizar `assets?.ui_portrait_operator_light?.path` (`ui_portrait_operator_light`).
   * Fallback seguro se sem catálogo (testes/boot): manter `FallbackChibi`.
2. **Enquadramento limpo no palco tático:**
   * Palco `h-[12.5rem]` (ou `h-[13rem]`) com `tac-grid` + `tac-crosshair` + sombra elíptica suave alinhada exatamente sob as botas do retrato (`flex items-end justify-center pb-5`).
   * Imagem única: `h-[10.5rem] w-auto object-contain select-none pointer-events-none drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]`.
   * **Não** sobrepor a arma flutuando na frente da máscara! A arma ativa já aparece em destaque no card `ARMA 1 [ATIVO]` logo abaixo e no rodapé do palco (`SMG 9mm · M2` ou `SEM ARMA`).
3. **Remover rótulo técnico de dev:** tirar o badge `CHIBI 1.6H` do canto superior esquerdo do palco; manter apenas badges úteis ao jogador (`BLINDADO -25%` / `SEM COLETE`, `CINTO 3×1` quando equipado, e nome real da arma ativa + mods no rodapé).

---

## 3. Correção 2 — Compactar Janelas + Aumentar Células e Ícones

### 3.1. Eliminar o Deserto Vazio nas Janelas (`BaseOverlay.tsx`, `InventoryOverlay.tsx`, `ContainerOverlay.tsx`)
* **Causa raiz atual:** `BaseOverlay.tsx:105` e `InventoryOverlay.tsx` forçam `h-[calc(100dvh-1rem)]` e largura larga `max-w-[86rem]`, esticando a caixa até o fundo da tela mesmo quando o conteúdo é mais baixo!
* **Correção obrigatória:**
  * Trocar `h-[calc(100dvh-1rem)] md:h-[calc(100dvh-1.5rem)]` por **`h-auto max-h-[92dvh]`** (centralizado na tela com `flex items-center justify-center`). A janela passa a **abraçar exatamente a altura do conteúdo** (com scroll interno somente se o viewport for muito baixo, como `720p`).
  * **Largura ajustada ao conteúdo (`w-fit`):**
    * **Abrigo (`BaseOverlay`) e Inventário com Stash (`stashAvailable === true`):** `w-fit max-w-[min(96vw,84rem)]`.
    * **Inventário na Raid (`InventoryOverlay` com `stashAvailable === false`):** `w-fit max-w-[min(94vw,64rem)]` — janela visivelmente mais compacta e elegante, sem o espaço morto onde ficava a stash!
    * **Container (`ContainerOverlay`):** também usar `h-auto max-h-[92dvh] w-fit max-w-[min(95vw,76rem)]` com células maiores.

### 3.2. Aumentar Células e Ícones da Grade (`src/ui/inventory/inventoryViewMath.ts`)
Subir `responsiveCellSize` e `DEFAULT_CELL_SIZE` para que os ícones HD 3× fiquem grandes, táteis e preencham bem a coluna central sem vãos:

```ts
export const DEFAULT_CELL_SIZE = 40;

export function responsiveCellSize(viewportWidth?: number, viewportHeight?: number): number {
  const width =
    viewportWidth ??
    (typeof window === 'undefined' ? 1440 : window.innerWidth);
  const height =
    viewportHeight ??
    (typeof window === 'undefined' ? 900 : window.innerHeight);

  // Em telas Full HD / QHD (ex.: 1920×1080+), células grandes e táteis:
  if (width >= 1500 && height >= 860) {
    return 44;
  }
  // Em telas médias (1366×768, 1440×900):
  if (width >= 1280 && height >= 760) {
    return 38;
  }
  // Em 1280×720 ou menor: cabe tudo sem estourar altura/largura
  return 34;
}
```
* **Resultado com `cellSize = 44 px` (em 1080p/1440p):**
  * `MOCHILA (8×6)` = **`352 × 264 px`** (antes era `272 × 204 px` — **+67% de área**!).
  * `STASH (12×8)` = **`528 × 352 px`** (antes era `408 × 272 px` — preenche toda a coluna central!).
  * `CINTO (3×1)` = pode usar `Math.max(size, 44)` para manter os 3 slots 1×1 bem clicáveis e grandes!
* Garantir que `BaseOverlay`, `InventoryOverlay` e `ContainerOverlay` usem `responsiveCellSize()` como default (e atualizem no `resize`, mantendo a prop `cellSize` explícita para testes/overrides).

### 3.3. Alinhar Colunas e Remover Vazio Interno (`src/ui/inventory/InventoryWorkspace.tsx`)
* Trocar o grid de 3 colunas de `xl:grid-cols-[17.5rem_minmax(0,1fr)_21rem] xl:items-start` para:
  * **`lg:grid-cols-[18.5rem_auto_21.5rem] lg:items-stretch`** (quando `stashAvailable === true` ou `false` — como a coluna central é `auto`, ela abraça exatamente a largura da maior grade (`STASH 12×8` no Abrigo ou `MOCHILA 8×6` na Raid), **eliminando 100% do vão morto entre a grade e o painel `BANCADA // INSPEÇÃO`!**).
* Na coluna esquerda (`<aside>`): se o `OperatorPreview` + `EquipmentStrip` + `ThinWeightBar` forem mais curtos que a coluna central no Abrigo, alinhar limpo no topo (`flex flex-col gap-2.5`) sem buracos estranhos.
* Na coluna direita (`ItemDetails`): remover altura travada curta `xl:h-[32rem]` que deixava um bloco vazio embaixo — usar **`lg:self-stretch`** com `max-h-full` para o painel `BANCADA // INSPEÇÃO` acompanhar exatamente a altura das grades com simetria visual impecável!

### 3.4. Ícones Maiores e Zero Texto Cortado em `ItemCard.tsx` e `EquipmentSlotCard.tsx`
1. **`src/ui/inventory/ItemCard.tsx`:**
   * **Eliminar texto truncado esmagado (`"EL..."`, `"ME..."`, `"MO..."`) em itens estreitos!** Só exibir o label `name` dentro do card quando **`footprint.w >= 2`** (armas `2×1`/`3×2`/`4×2`, colete `2×2`, cinto `2×1`, mochila `2×2`).
   * Em itens de 1 coluna (`1×1` e `1×2`, como Medkit, Eletrônicos, Sucata, Munição, Granada, Keycard, Mods): exibir o **`<ItemIcon />` centralizado ocupando ~`82%` da largura/altura útil** (`Math.round(Math.min(bounds.width - 4, bounds.height - 4) * 0.84)`), com apenas o badge de pilha (`×60`) no canto inferior direito e tooltip completo no hover!
   * Em itens `w >= 2`: ícone ocupando `~76%` da altura restante abaixo do título curto.
2. **`src/ui/equipment/EquipmentSlotCard.tsx`:**
   * Dar mais clareza aos 3 cards vestíveis (`COLETE`, `CINTO`, `MOCHILA` — aumentando o ícone de `32px` para **`40px`** e evitando truncamento feio tipo `ARM...` / `MOC...` no cabeçalho do card; **atenção:** preservar `aria-label` contendo `MOCHILA:`, `ARMADURA:` e `CINTO:` para manter 100% dos testes em `tests/ui/` verdes!).
   * Nos 2 cards de arma (`ARMA 1`, `ARMA 2`): ampliar a imagem da arma (`h-11` / `44px`) para máximo impacto visual.

---

## 4. Gates, QA Visual & Deploy (OpenCode)

1. Rodar e aprovar os 4 gates:
   ```bash
   npm run typecheck
   npm run test:run
   npm run build
   npm run smoke:run
   ```
   Confirmar `81 LOADED · 0 FALLBACK · 0 FAILED`.
2. **QA visual obrigatório via `hy4-flash#high`** comparando diretamente com os problemas dos prints do dono:
   * **Print 1 — Abrigo (`1920×1080` e `1280×720`):** confirmar retrato coeso do Operador Chibi (testar com e sem mochila!), células grandes (`44px` em 1080p / `34px` em 720p), ícones grandes sem texto `"EL..."` cortado, **zero espaço vazio gigante no fundo ou entre a Mochila e a Bancada**, janela compacta abraçando o conteúdo!
   * **Print 2 — Inventário na Raid (`TAB` em `/?seed=42`):** janela compacta sem Stash, sem espaço vazio.
   * **Print 3 — Container aberto (`E` numa caixa):** janela compacta com ícones grandes e nítidos.
3. Commitar tudo (incluindo os 2 novos retratos HD 3× + `asset_catalog.json` + `scripts/assets/process_ui_portraits.py` + `./docs/plano-ajustes-ui-inventario.md`), fazer `git push origin main` e informar a URL publicada para o dono conferir.
