# Plano de Migração — Rig Chibi 1.6H & Sprites HD 3× (v0.2)

> **Público:** Orquestrador do **OpenCode** (código/testes/build) em sincronia paralela com o **Antigravity** (arte/pipeline/catálogo).
> **Decisão do dono (2026-12-12):** Redesign visual dos personagens para **Super Deformed / Chibi 1,6 cabeças (~52 px lógicos)** com **rig minimalista de 4 peças** (sem cotovelo, sem joelho, sem costura de pescoço) + suporte a **sprites HD (`pixelDensity: 3`)** escalados no render, mantendo a direção de arte **Noir Industrial Recortado** (`70/25/5`, sem pixel art) e **`tileSize = 48 px`** nesta fase (reavaliável no futuro).
> **Estudo visual aprovado:** `./art-raw/studies/chibi-redesign/board_01_chibi_proportions_and_rig.png` (Opção **A: CHIBI 1.6 HEADS**) e `./art-raw/studies/chibi-redesign/board_02_ingame_scale_and_world.png`.

---

## 0. Regras Operacionais e Fronteiras (Leia Antes de Começar)

1. **Modelos de subagente (regra dura do `docs/handoff v0.6.md` §2):** usar **apenas** `opencode-go/hy4-flash#high` ou fallback `opencode-go/deepseek-v4.1-flash#high`. Toda verificação visual passa por `hy4-flash#high` + print final para o dono.
2. **Fontes da Verdade (`docs/gdd-preliminar.md`, `docs/especificacao-tecnica.md`, `AGENTS.md`):** **NÃO alterar** neste pacote sem autorização explícita do dono. A §10 deste doc lista as atualizações pendentes para aprovação posterior.
3. **Execução em paralelo sem conflito de arquivos:**
   * **OpenCode** atua em `./src/**`, `./tests/**`, `./scripts/smoke/**` e arquivos de build. **Não** criar/editar nada em `./art-raw/**`, `./scripts/assets/**` nem PNGs em `./public/assets/**`.
   * **Exceção controlada de bootstrap v0.2 no `./public/assets/asset_catalog.json`:** enquanto o Antigravity produz os PNGs HD 3× em `./art-raw/chibi/` e `./scripts/assets/` (sem tocar no `asset_catalog.json` durante a execução do OpenCode), o **OpenCode está autorizado** a aplicar **uma única vez** o bootstrap v0.2 descrito na §3.3 (atualizar `version`, `grid.characterHeight`, adicionar as 10 chaves chibi com `"available": false`, adicionar `foregrip` opcional nas armas longas e remover as 18 chaves legadas de 7 peças do catálogo). Assim o PR/commit do OpenCode fecha **100% verde e atômico** com placeholders geométricos proporcionais.
   * **Depois do commit do OpenCode**, o Antigravity assume novamente o controle exclusivo do `asset_catalog.json`, limpa os PNGs antigos não referenciados, entrega os PNGs HD 3× em `./public/assets/` e muda `"available": true` + `pixelDensity: 3` + pivôs/sockets calibrados.

---

## 1. Resumo das Mudanças Arquiteturais

| Aspecto | Antes (v0.1 — 3 cabeças) | Agora (v0.2 — Chibi 1.6H) |
|---|---|---|
| **Altura visual humanoide** | `80 px` (tolerância `74–84 px`) | **`52 px`** (tolerância `48–56 px`), pés fixos em `y = 0` |
| **Proporção** | `~3,08` cabeças (`26 + 28 + 26`) | **`~1,625` cabeças** (`body 44 px` [cabeça `~32` + tronco `~12`] + `pés/folga 8 px`) |
| **Collider (em pé / agachado)** | `20 × 78` / `44` agachado | **`24 × 50`** / **`34`** agachado (`14 px` de folga em vão de 1 tile `48 px`) |
| **Altura dos olhos (`eyeHeight`)** | `67 px` | **`34 px`** em pé / **`24 px`** agachado |
| **Peças por personagem** | 7 peças + acessórios (`head`, `torso`, `backpack`, `arm_upper`, `arm_lower`, `leg_upper`, `leg_lower`) | **4 peças limpas:** `body` (cabeça+tronco unificados), `backpack` (atrás), `foot` (×2), `hand` (×1–2 na arma) |
| **Braços & Mira 360°** | IK de 2 ossos (`solveElbowDown`), cotovelo quebrando | **Zero IK / zero cotovelo:** arma + luvas flutuantes orbitam 360° em torno de `body.sockets.weapon_anchor` |
| **Pernas & Corrida** | 2 segmentos (`leg_upper` + `leg_lower`) com joelho | **Zero joelho:** 2 botas curtas (`foot`) em órbita elíptica alternada + *bobbing*, *lean* e *squash & stretch* |
| **Resolução dos PNGs** | `1×` literal (ex.: `26×28 px`, traço borrado) | **Suporte a HD (`pixelDensity?: number`, alvo `3×`)** com `width`/`height`/`pivot`/`sockets` sempre em **px lógicos (1×)** |
| **Inimigos** | Rig próprio de 7 peças + arma em retângulos procedurais | **Mesmo rig chibi de 4 peças** + arma real do catálogo (`weapon_shotgun` / `weapon_smg`) com luvas da facção |
| **Grid e Câmera** | `tileSize = 48 px`, `zoom = 1.0` | **Mantidos (`tileSize = 48 px`, `zoom = 1.0`)**, expondo constante `GAMEPLAY_CAMERA_ZOOM = 1.0` para reavaliação futura |

---

## 2. Contrato de Sprites HD (`pixelDensity`) no Catálogo e no Phaser

### 2.1. Schema (`src/shared/assets.ts` e `src/game/assets/catalogValidator.ts`)
Adicionar o campo opcional `pixelDensity?: number` em `AssetEntry`:

```ts
export interface AssetEntry {
  key: string;
  category: AssetCategory;
  path: string;
  /** Largura LÓGICA no mundo em px (1×). */
  width: number;
  /** Altura LÓGICA no mundo em px (1×). */
  height: number;
  /**
   * Densidade de pixels do PNG em relação ao tamanho lógico.
   * Omitido = 1 (retrocompatível com PNGs 1×).
   * Ex.: `pixelDensity: 3` -> PNG real tem `width*3 × height*3` px.
   */
  pixelDensity?: number;
  /** Pivot no espaço LÓGICO (0..width, 0..height). */
  pivot: Point;
  /** Sockets no espaço LÓGICO (0..width, 0..height). */
  sockets: Record<string, Point>;
  fallback: AssetFallback;
  tags: string[];
  available: boolean;
}
```

**Regras de validação (`catalogValidator.ts`):**
* Se `record['pixelDensity'] !== undefined`: deve ser número finito e estritamente positivo (`> 0`). Mensagem de erro padronizada: ``${path}.pixelDensity: deve ser um número positivo``.
* Se omitido: pode permanecer `undefined` (consumidores usam `entry.pixelDensity ?? 1`).
* **Invariante crítico:** `width`, `height`, `pivot` e `sockets` continuam **sempre em pixels lógicos (1×)**. Nenhuma matemática de socket, colisão ou distância muda quando um PNG passa de `1×` para `3×`.

### 2.2. Helper Único de Escala Visual (`src/game/assets/catalogDisplay.ts` — novo módulo)
Criar um helper pequeno e reutilizável para que **todo** renderizador do jogo trate `1×` (fallback ou PNG legado) e `2×/3×` (PNG HD) de forma transparente:

```ts
export interface Scale2D {
  readonly x: number;
  readonly y: number;
}

/**
 * Calcula a escala base para que uma textura (seja fallback 1× ou PNG HD 2×/3×)
 * ocupe exatamente `entry.width × entry.height` em unidades lógicas do Phaser.
 */
export function getCatalogDisplayScale(
  scene: Phaser.Scene,
  entry: AssetEntry,
): Scale2D {
  if (scene.textures.exists(entry.key)) {
    const frame = scene.textures.getFrame(entry.key);
    if (frame && frame.width > 0 && frame.height > 0) {
      return {
        x: entry.width / frame.width,
        y: entry.height / frame.height,
      };
    }
  }
  const density = entry.pixelDensity ?? 1;
  return { x: 1 / density, y: 1 / density };
}
```

**Como aplicar sem bugs em cada tipo de GameObject:**
1. **`Phaser.GameObjects.Image` estático ou filho de `Container` (rig, arma, mods, props, loot):**
   * `const s = getCatalogDisplayScale(scene, entry);`
   * `image.setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height);`
   * `image.setScale(s.x, s.y);`
   * **Atenção:** nunca sobrescrever `image.setScale(...)` diretamente em animações de *squash & stretch*, flip ou recuo — aplicar animações em um `Container` pai (`bodyPivot`, `rigBody`, `footPivot`), mantendo o `Image` filho sempre na sua `displayScale` base!
2. **FX animados que escalam o próprio `Image` (`src/game/entities/fx/fxSprites.ts`, `WeaponMount` flash, etc.):**
   * Multiplicar qualquer fator de escala e tween pelo `baseScale = getCatalogDisplayScale(scene, entry).x` (ex.: `setScale(baseScale * 0.7 * strength)` e tween para `baseScale * 1.25 * strength`).
3. **`Phaser.GameObjects.TileSprite` (`raidLevelAssembly.ts` — pisos, paredes, plataformas):**
   * Aplicar `tileSprite.setTileScale(s.x, s.y)` para que um tile HD 3× (`144×144 px`) repita perfeitamente a cada `48×48 px` lógicos!
4. **`createFallbackTexture` (`fallbackFactory.ts`):**
   * Continua gerando fallbacks no tamanho lógico `entry.width × entry.height` (`1×`). Como `getCatalogDisplayScale` divide `entry.width / frame.width`, o fallback recebe escala `1.0` automaticamente e o PNG HD 3× recebe `0.3333` automaticamente!
5. **`LabScene` (marcadores de `pivot`/`sockets`):**
   * Os marcadores desenham pontos a partir de `entry.pivot` e `entry.sockets` em espaço **lógico** (`localX = socket.x - pivot.x`, `localY = socket.y - pivot.y`).
   * **Cuidado:** se o marcador multiplicar pelo `worldTransformMatrix` da `image`, lembrar que a `image` está escalada por `1 / pixelDensity`! Logo, ao projetar pontos lógicos usando a matriz da `image`, multiplicar `(localX, localY)` por `(frame.width / entry.width, frame.height / entry.height)` — **OU** (mais limpo) projetar a partir do `Container` pai em espaço lógico (escala `1×`), sem precisar compensar `pixelDensity`!

---

## 3. Contrato do Catálogo v0.2 (`public/assets/asset_catalog.json`)

### 3.1. Cabeçalho `version` e `grid`
```json
{
  "version": "0.2.0",
  "grid": {
    "tileSize": 48,
    "characterHeight": 52,
    "unit": "px"
  }
}
```

### 3.2. Esquema Canônico dos Personagens Chibi 1.6H (4 peças por facção)
Todos os humanoides (**Operador**, **Scavenger**, **Corporate**) compartilham a mesma estrutura geométrica de **4 peças** (todas exportadas em `pixelDensity: 3` quando a arte entrar):

| Peça | Dimensão lógica (`1×`) | PNG HD (`3×`) | `pivot` (lógico) | `sockets` obrigatórios (lógico) | Papel no rig |
|---|---:|---:|---|---|---|
| `body` | `36 × 44` | `108 × 132` | `{ "x": 18, "y": 44 }` | `back: {7, 31}`, `weapon_anchor: {25, 34}`, `eye: {24, 18}`, `feet_origin: {18, 44}` | Cabeça (~32 px) + tronco (~12 px) unificados; zero costura de pescoço; lateral fechada sem cava de braço |
| `backpack` | `20 × 24` | `60 × 72` | `{ "x": 16, "y": 12 }` | `back: {16, 12}` | Renderizada **atrás** do `body`, ancorada em `body.sockets.back` |
| `foot` | `14 × 10` | `42 × 30` | `{ "x": 7, "y": 10 }` | `sole: {7, 10}`, `ankle: {7, 2}` | Instanciada **×2** (`foot_back` e `foot_front`), sola cravada em `y = 0` |
| `hand` | `10 × 10` | `30 × 30` | `{ "x": 5, "y": 5 }` | `grip: {5, 5}` | Luva flutuante da facção, instanciada **×1** (pistola) ou **×2** (SMG/shotgun) nos sockets da arma |

**Verificação da altura montada (`52 px`):**
* `foot` tem sola em `y = 0` e altura `10 px` (topo da bota em `y = -10`).
* `body` ancora seu `pivot` (`y = 44`, base do tronco) em `RIG_PROPORTIONS.bodyBaseY = -8` (deixando `8 px` de bota visível + `2 px` de sobreposição natural sob a barra do colete).
* Topo do capacete em idle: `-8 - 44 = -52 px` -> **altura total = `52 px`**, proporção `52 / 32 = 1,625` cabeças (**1.6H**).

### 3.3. Lista Exata das Chaves Chibi para o Bootstrap v0.2
**Novas chaves a adicionar (com `"available": false` no bootstrap do OpenCode):**

1. `char_operator_body` — `assets/characters/operator/body.png` (`36×44`, `pixelDensity: 3`, fallback `capsule` `#7b856b` `"OP BODY"`, tags `["player", "rig:body"]`)
2. `char_operator_body_b` — `assets/characters/operator/body_b.png` (`36×44`, `pixelDensity: 3`, fallback `capsule` `#6f7862` `"OP BODY B"`, tags `["player", "rig:body", "variant"]`)
3. `char_operator_foot` — `assets/characters/operator/foot.png` (`14×10`, `pixelDensity: 3`, fallback `capsule` `#3f4638` `"FOOT"`, tags `["player", "rig:foot"]`)
4. `char_operator_hand` — `assets/characters/operator/hand.png` (`10×10`, `pixelDensity: 3`, fallback `circle` `#4c5444` `"HAND"`, tags `["player", "rig:hand"]`)
5. `char_scavenger_body` — `assets/characters/scavenger/body.png` (`36×44`, `pixelDensity: 3`, fallback `capsule` `#8c6844` `"SCAV BODY"`, tags `["enemy", "faction:scavenger", "rig:body"]`)
6. `char_scavenger_foot` — `assets/characters/scavenger/foot.png` (`14×10`, `pixelDensity: 3`, fallback `capsule` `#4b3a29` `"SCAV FOOT"`, tags `["enemy", "faction:scavenger", "rig:foot"]`)
7. `char_scavenger_hand` — `assets/characters/scavenger/hand.png` (`10×10`, `pixelDensity: 3`, fallback `circle` `#5f4933` `"SCAV HAND"`, tags `["enemy", "faction:scavenger", "rig:hand"]`)
8. `char_corporate_body` — `assets/characters/corporate/body.png` (`36×44`, `pixelDensity: 3`, fallback `capsule` `#3f4c59` `"CORP BODY"`, tags `["enemy", "faction:corporate", "rig:body"]`)
9. `char_corporate_foot` — `assets/characters/corporate/foot.png` (`14×10`, `pixelDensity: 3`, fallback `capsule` `#262f38` `"CORP FOOT"`, tags `["enemy", "faction:corporate", "rig:foot"]`)
10. `char_corporate_hand` — `assets/characters/corporate/hand.png` (`10×10`, `pixelDensity: 3`, fallback `circle` `#313c47` `"CORP HAND"`, tags `["enemy", "faction:corporate", "rig:hand"]`)

**Mochilas reaproveitadas (chaves já existentes — manter no catálogo; atualizar `sockets.back` para `{ "x": 16, "y": 12 }` e `pivot` para `{ "x": 16, "y": 12 }` apenas quando a arte chibi entrar, ou usar `socketOffset` corretamente com as mochilas atuais até o Lote Chibi 1):**
* Operador: `char_operator_backpack`
* Scavenger: `char_scavenger_backpack_scrap`
* Corporate: `char_corporate_backpack_radio`
*(Nota: as antigas `char_scavenger_backpack` e `char_corporate_backpack` redundantes podem ser removidas na limpeza das chaves legadas.)*

**Chaves legadas de 7 peças a remover do `asset_catalog.json` na migração v0.2:**
* `char_operator_head`, `char_operator_head_b`, `char_operator_torso`, `char_operator_arm_upper`, `char_operator_arm_lower`, `char_operator_leg_upper`, `char_operator_leg_lower`
* `char_scavenger_head`, `char_scavenger_torso`, `char_scavenger_backpack`, `char_scavenger_arm_upper`, `char_scavenger_arm_lower`, `char_scavenger_leg_upper`, `char_scavenger_leg_lower`, `acc_scavenger_pauldron`
* `char_corporate_head`, `char_corporate_torso`, `char_corporate_backpack`, `char_corporate_arm_upper`, `char_corporate_arm_lower`, `char_corporate_leg_upper`, `char_corporate_leg_lower`, `acc_corporate_armband`
*(Os PNGs órfãos antigos em `public/assets/characters/` serão apagados pelo Antigravity ao entregar o Lote Chibi 1 — o OpenCode **não** deve apagar PNGs.)*

**Armas (chaves existentes preservadas):**
* `weapon_smg`, `weapon_pistol`, `weapon_shotgun` continuam com as mesmas chaves!
* Adicionar suporte ao socket opcional **`foregrip`** nas armas longas (`weapon_smg`, `weapon_shotgun`) — enquanto `foregrip` não existir no JSON da arma, `WeaponMount` faz fallback automático para `sockets.underbarrel` (que já existe nas duas!) para posicionar a mão dianteira (`handFront`).
* Quando o Antigravity entregar as armas chibi HD 3× (Lote Chibi 1), as dimensões lógicas alvo serão:
  * `weapon_pistol`: `22 × 16` (`66 × 48` HD 3×)
  * `weapon_smg`: `38 × 20` (`114 × 60` HD 3×)
  * `weapon_shotgun`: `44 × 16` (`132 × 48` HD 3×)

---

## 4. Novo Rig Minimalista Chibi (`PlayerRig.ts`, `rigMath.ts`, `WeaponMount.ts`, `enemyVisual.ts`)

### 4.1. Hierarquia de Containers e Ordem de Render (de trás para frente)
Tanto o jogador (`PlayerRig`) quanto os inimigos (`EnemyVisual`) devem seguir **a mesma arquitetura limpa** (idealmente extraindo um componente compartilhado `ChibiRig` ou helper comum em `src/game/entities/rig/`):

```text
root (x, y nos pés, y = 0 na linha do chão)
└─ rigBody (aplica facing: scaleX = ±1)
   ├─ footBackPivot      -> footBackImage   (tint 0xc4ccc4 para profundidade)
   ├─ torsoGroup         (posição base y = -8; aplica bobY, lean, squash/stretch)
   │  ├─ backpackPivot   -> backpackImage   (ancorado em body.sockets.back — ATRÁS do body)
   │  └─ bodyImage                          (cabeça+tronco unificados — NA FRENTE da mochila)
   ├─ footFrontPivot     -> footFrontImage  (tint normal 0xffffff)
   └─ weaponOrbitPivot   (ancorado no weapon_anchor transformado de torsoGroup)
      └─ weaponMount.container              (gira para localAim, aplica recoil)
         ├─ handRearImage  (atrás ou na frente da arma, no socket `grip`)
         ├─ weaponImage    (+ mods acoplados nos sockets optic/muzzle/underbarrel/magazine)
         ├─ handFrontImage (opcional em armas longas, no socket `foregrip` ?? `underbarrel`)
         └─ muzzleFlash    (no socket `muzzle`)
```

**Por que essa ordem elimina todos os bugs anteriores:**
* `backpack` fica sempre atrás do `body` -> costura invisível.
* `body` é peça única -> zero costura de pescoço, zero cabeça flutuando.
* `footBack` atrás e `footFront` à frente -> passada com leitura de profundidade clara, zero joelho desencaixado.
* `weaponMount` na frente de tudo, orbitando `weapon_anchor` -> mira 360° limpa sem cotovelo quebrado e sem cano atravessando a cabeça.

### 4.2. Matemática Pura do Novo Rig (`src/game/entities/rig/rigMath.ts`)
Remover `solveElbowDown` e `weaponHandTarget` (IK de 2 ossos — não são mais usados) e substituir pelas funções puras testáveis em Node do Rig Chibi:

```ts
export const CHIBI_PROPORTIONS = {
  /** Altura visual total em pé (px lógicos). */
  totalHeight: 52,
  /** Altura visual da cabeça (para cálculo de proporção ~1.6H). */
  headVisualHeight: 32,
  /** Base do `body` acima dos pés (y = 0). */
  bodyBaseY: -8,
  /** Afastamento lateral dos pés em idle (±px). */
  footStanceX: 5,
  /** Afastamento lateral dos pés agachado (±px). */
  crouchFootStanceX: 7,
  /** Altura dos olhos/visor acima dos pés (em pé / agachado). */
  eyeHeight: 34,
  crouchEyeHeight: 24,
} as const;

export const CHIBI_POSE = {
  /** Avanço radial da arma a partir de `weapon_anchor` (px lógicos). */
  longWeaponOrbitRadius: 4,
  pistolOrbitRadius: 7,
  /** Recuo visual da arma ao disparar (px para trás e graus de kick). */
  recoilKickPx: 5,
  recoilKickDegrees: 7,
  recoilDecayRate: 18,
  /** Agachamento (encaixa dentro do collider de 34 px). */
  crouchBodyOffsetY: 8,
  crouchScaleX: 1.1,
  crouchScaleY: 0.8,
  crouchLeanDegrees: 8,
  /** Squash & Stretch no ar e no pouso. */
  jumpStretchScaleX: 0.88,
  jumpStretchScaleY: 1.14,
  fallStretchScaleX: 0.93,
  fallStretchScaleY: 1.07,
  landSquashScaleX: 1.18,
  landSquashScaleY: 0.82,
  landRecoverMs: 130,
  /** Corrida (órbita elíptica dos pés + bobbing + secondary motion da mochila). */
  walkStrideX: 6.5,
  walkLiftY: 4.5,
  walkFootTiltDegrees: 14,
  walkBodyBobY: 2.5,
  walkBackpackLagRad: 0.55,
  walkBackpackBobY: 1.5,
  /** Limites de inclinação (lean). */
  maxRunLeanDegrees: 7,
  maxWeightLeanDegrees: 8,
  maxAimBodyTiltDegrees: 5,
} as const;
```

**Comportamento obrigatório de cada estado (para deixar o jogo vivo e "crocante"):**
1. **Idle:** respiração sutil em `torsoGroup` (`bobY = sin(t * 2.6) * 0.8`, `scaleY = 1 + sin(t * 2.6) * 0.02`, `scaleX = 1 - sin(t * 2.6) * 0.015`). Pés parados em `x = -5` (`footBack`) e `x = +5` (`footFront`), `y = 0`.
2. **Corrida (`grounded && |vx| > 8`):**
   * `phase` avança proporcionalmente a `|vx|` (reduzindo a amplitude/velocidade conforme `weightRatio`).
   * Cada pé (`pBack = phase`, `pFront = phase + π`):
     * `x = baseX + cos(p) * walkStrideX * speedFactor`
     * `y = -Math.max(0, Math.sin(p)) * walkLiftY * speedFactor` *(nunca afunda abaixo de `y = 0`!)*
     * `angle = cos(p) * walkFootTiltDegrees * speedFactor`
   * `torsoGroup`: `bobY = -Math.abs(Math.sin(phase)) * walkBodyBobY * speedFactor`; `angle = clamp(runLean + weightLean + aimTilt)`.
   * `backpackPivot`: micro-balanço vertical atrasado (`sin(phase * 2 - 0.55) * walkBackpackBobY * speedFactor`) e rotação `±3°` — dá sensação tátil imediata do peso da mochila!
3. **Pulo / Queda / Aterrissagem:**
   * Ao sair do chão (`vy < -60`): aplica stretch (`0.88, 1.14`) amortecido; pés recolhem levemente (`y = -2`, `angle = +15°`).
   * Em queda (`vy > 80`): stretch leve (`0.93, 1.07`), pés pendem (`angle = -12°`).
   * Ao pousar (transição `!wasGrounded && grounded`): dispara pulso de squash (`1.18, 0.82`) que interpola de volta para `(1, 1)` em ~`130 ms` (suavizado por lerp exponencial).
4. **Agachamento (`crouching`):**
   * `torsoGroup` desce `+8 px` e interpola para `(scaleX: 1.10, scaleY: 0.80, lean: +8°)`;
   * Pés abrem para `±7 px`;
   * Altura visual máxima agachada fica `≤ 36 px`, casando com o collider `crouchHeight = 34 px`.
5. **Mira 360° & Recuo (`WeaponMount`):**
   * `localAim = worldAimToLocal(aimAngleDegrees, facing)`.
   * Se `isAimFlipped(localAim)` (caso do Asset Lab girando 360° sem inverter `facing`): inverter `scaleY = -1` no container da arma e ajustar rotação conforme `resolveArmPose`, para a arma nunca ficar de ponta-cabeça.
   * Posição do `weaponOrbitPivot`: `weapon_anchor` (em coordenadas de `rigBody`, acompanhando o `bobY` e agachamento do `torsoGroup`) + `(cos(rad) * orbitRadius, sin(rad) * orbitRadius)`.
   * **Recuo visual (`triggerRecoil(strength = 1)`):** empurra a arma `-recoilKickPx * strength` no eixo local X e rotaciona `-recoilKickDegrees * strength`, recuperando suavemente a cada frame. Ligar no disparo do jogador (e inimigos!).
   * **Luvas flutuantes (`handRear` / `handFront`):**
     * `WeaponMount` recebe a chave de luva da facção (`handKey: string`, ex.: `char_operator_hand`, `char_scavenger_hand`, `char_corporate_hand`).
     * `handRear` sempre posicionada no socket `grip` da arma (relativo à origem do mount = `{0, 0}`).
     * `handFront` visível em armas longas (`gripPose === 'long'`), posicionada em `sockets.foregrip ?? sockets.underbarrel` (relativo ao `grip`); oculta em pistola (`gripPose === 'pistol'`).
   * **Mods visuais na arma (ganho imediato):** se `WeaponMount` puder opcionalmente aceitar um mapa de mods equipados (`{ muzzle?: string, optic?: string, underbarrel?: string, magazine?: string }`), renderizar as imagens `mod_*` nos respectivos sockets da arma usando `getCatalogDisplayScale` (respeitando `pivot` do mod e `socket` da arma).

---

## 5. Física, Collider, Inimigos e Iluminação

### 5.1. `src/game/entities/playerPhysics.ts`
Atualizar `PLAYER_PHYSICS`:
```ts
export const PLAYER_PHYSICS = {
  width: 24,
  height: 50,
  crouchHeight: 34,
} as const;
```
* **Invariantes preservados:**
  * Pés fixos em `y = 0`;
  * `height = 50` deixa `2 px` do topo do capacete (`52 px`) fora do corpo físico (mesma margem de `2 px` da v0.1);
  * `crouchHeight = 34 < 48` (1 tile) com `14 px` de folga em degraus/dutos de 1 tile e `62 px` de folga em túneis de 2 tiles (`96 px`).
* Verificar `LocomotionSystem.ts` e `GrappleSystem.ts` (ambos já consomem `PLAYER_PHYSICS`, validar se algum teste ou offset assume `78` ou `44` hardcoded).

### 5.2. `src/game/entities/enemies/enemyProportions.ts` e `enemyVisual.ts`
Atualizar o esquema compartilhado para refletir o Chibi 1.6H:
```ts
export const HUMANOID_COLLIDER = Object.freeze({
  width: 24,
  height: 50,
});

export const HUMANOID_TOTAL_HEIGHT = 52;
export const HUMANOID_TARGET_HEAD_COUNT = 1.625; // 52 / 32
```
* Atualizar `HUMANOID_SCHEME` / `ENEMY_RIG` para os novos segmentos (`body: 44`, `feet: 8`, `headVisual: 32`, `eyeHeight: 34`, `topY: -52`, `bodyBaseY: -8`, `weaponAnchorY: -18`, `muzzleReach` coerente com a arma chibi ~`36 px`).
* Migrar `ENEMY_RIG_KEYS` em `enemyVisual.ts` para o esquema de 4 peças + arma do catálogo:
  ```ts
  export const ENEMY_RIG_KEYS = {
    scavenger: {
      body: 'char_scavenger_body',
      backpack: 'char_scavenger_backpack_scrap',
      foot: 'char_scavenger_foot',
      hand: 'char_scavenger_hand',
      weapon: 'weapon_shotgun',
    },
    corporate: {
      body: 'char_corporate_body',
      backpack: 'char_corporate_backpack_radio',
      foot: 'char_corporate_foot',
      hand: 'char_corporate_hand',
      weapon: 'weapon_smg',
    },
  } as const;
  ```
* `EnemyVisual` monta o **mesmo rig chibi de 4 peças** + `WeaponMount` (com a luva da facção!), eliminando os retângulos procedurais de arma dos inimigos e mantendo `getMuzzlePoint()`, flash de dano, animação de caminhada, morte e reset 100% funcionais.

### 5.3. Origem de Lanterna / FoW / Visão e Câmera
* **Lanterna & FoW (`RaidScene.ts`, `TestRoomScene.ts`, `LightingSystem.ts`, `FogOfWarSystem.ts`):** verificar onde a altura dos olhos/lanterna do jogador é calculada (ex.: `player.y - 54` ou `player.center.y`) e alinhar ao novo `eyeHeight` (`34 px` em pé / `24 px` agachado) ou ao `weapon_anchor` / `muzzle` real para o feixe da lanterna sair alinhado à arma/máscara chibi (não flutuando 20 px acima do capacete!).
* **Câmera (`RaidScene.ts`, `TestRoomScene.ts`):** manter `GAMEPLAY_CAMERA_ZOOM = 1.0` como constante nomeada (fácil de ajustar se o dono decidir aproximar a câmera depois de ver os sprites HD 3× em jogo).

---

## 6. Asset Lab (`/?lab=1` — `src/game/scenes/LabScene.ts`)

Atualizar o Asset Lab para inspecionar o novo rig chibi em detalhes:
1. Aumentar `LAB.rigScale` de `2` para **`3`** (ou `3.5`) para compensar a altura menor (`52 px`), mantendo o boneco grande e nítido na inspeção!
2. Garantir que o preview do asset selecionado (`renderAssetPreview`) e o rig montado usem `getCatalogDisplayScale`, mantendo a escala visual consistente tanto para `1×` quanto para `3×` HD.
3. Garantir que os **marcadores de `pivot` e `sockets`** continuem precisos em coordenadas lógicas (testar visualmente com marcadores ligados e desligados!).
4. *(Opcional recomendado, baixo esforço)* Permitir alternar no Lab (por tecla rápida ou botão discreto no overlay) entre:
   * **Facções:** `Operator` / `Scavenger` / `Corporate`
   * **Poses de teste:** `Idle` / `Run` / `Crouch` / `Jump` (além da rotação 360° e slider de peso existentes) — isso acelera demais a validação da arte do Antigravity!

---

## 7. Mapeamento de Arquivos Impactados (OpenCode)

| Camada | Arquivos a atualizar / criar |
|---|---|
| **Contratos & Catálogo** | `src/shared/assets.ts` (`pixelDensity?: number`), `src/game/assets/catalogValidator.ts`, **novo** `src/game/assets/catalogDisplay.ts`, bootstrap v0.2 em `public/assets/asset_catalog.json` |
| **Física & Proporções** | `src/game/entities/playerPhysics.ts`, `src/game/entities/enemies/enemyProportions.ts`, conferir `src/game/entities/Player.ts`, `src/game/systems/LocomotionSystem.ts`, `src/game/systems/GrappleSystem.ts` |
| **Rig & Armas** | `src/game/entities/rig/rigMath.ts`, `src/game/entities/PlayerRig.ts`, `src/game/entities/weapons/WeaponMount.ts`, `src/game/entities/weapons/weaponMountResolution.ts`, `src/game/entities/enemies/enemyVisual.ts`, `src/game/entities/Enemy.ts` |
| **Escala HD nas Cenas/FX** | `src/game/scenes/LabScene.ts`, `src/game/scenes/RaidScene.ts`, `src/game/scenes/TestRoomScene.ts`, `src/game/scenes/raidLevelAssembly.ts`, `src/game/scenes/roomProps.ts`, `src/game/entities/LootPickup.ts`, `src/game/entities/fx/fxSprites.ts`, `src/game/entities/Grenade.ts`, `src/game/entities/ExtractionPoint.ts` |
| **Testes** | `tests/catalogValidator.test.ts`, `tests/rigMath.test.ts`, `tests/playerPhysics.test.ts`, `tests/enemyProportions.test.ts`, `tests/weaponMountResolution.test.ts`, **novo** `tests/catalogDisplay.test.ts` (cobertura de `pixelDensity` 1× vs 3× e fallback) |

---

## 8. Plano de Execução por Ondas e Gates (OpenCode)

1. **Onda 1 — Contrato v0.2 & `pixelDensity`:** atualizar `src/shared/assets.ts`, `catalogValidator.ts`, criar `catalogDisplay.ts` + testes unitários.
2. **Onda 2 — Física & Matemática Chibi:** atualizar `playerPhysics.ts`, `enemyProportions.ts`, `rigMath.ts` (órbita de pés, bobbing, lean, squash/stretch, órbita 360° da arma sem IK) + testes unitários.
3. **Onda 3 — Rig Unificado, Armas, Inimigos & Escala HD:** migrar `PlayerRig.ts`, `WeaponMount.ts`, `enemyVisual.ts`, `LabScene.ts`, origem da lanterna/FoW em `RaidScene`/`TestRoomScene`, aplicar `getCatalogDisplayScale` nos renderizadores de sprites/tiles/FX e aplicar o bootstrap v0.2 em `public/assets/asset_catalog.json`.
4. **Onda 4 — Verificação, QA Visual & Publicação:**
   * Rodar todos os gates:
     ```bash
     npm run typecheck
     npm run test:run
     npm run build
     npm run smoke:run
     ```
   * Conferir `/?lab=1` (rig grande com marcadores ligados e desligados, rotação 360°) e `/?test=1` (corrida, pulo, agachamento sob bloco, lanterna, combate com inimigos) via subagente `hy4-flash#high`.
   * Revisar `git status` garantindo que `./art-raw/**`, `./scripts/assets/**` e PNGs não foram tocados.
   * Commitar com mensagem descritiva, fazer `git push origin main` e informar ao dono a URL publicada para conferência.

---

## 9. Sincronia com os Lotes de Arte do Antigravity (Paralelo)

Enquanto o OpenCode executa as Ondas 1–4, o **Antigravity** produz os sprites HD 3× em `./art-raw/chibi/` e `./scripts/assets/` seguindo exatamente o contrato da §3:

* **Lote Chibi 1 (Prioridade Máxima — entrega logo após o push do OpenCode):**
  * 3 facções completas em HD 3× (`body`, `backpack`, `foot`, `hand` + `operator/body_b` = 13 PNGs);
  * 3 armas chibi *chunky* HD 3× (`weapon_pistol`, `weapon_smg`, `weapon_shotgun`) + 5 mods HD 3× (`mod_silencer`, `mod_compensator`, `mod_optic_basic`, `mod_grip_tactical`, `mod_mag_extended`);
  * Limpeza dos PNGs antigos de 7 peças em `public/assets/characters/` e atualização final de `available: true` + `pixelDensity: 3` + pivôs/sockets calibrados em `asset_catalog.json`.
* **Lote Chibi 2 (Harmonização do Mundo em HD 3×):**
  * Tiles (`48×48` lógicos -> `144×144` HD 3×) e props estruturais (`crate`, `barrel`, `vault_door`, `barricade_fragile`, `locker`, `terminal`, `pipes`, `light_fixture`, etc.) com traço mais firme e silhueta harmonizada à Prancha 2.
* **Lote Chibi 3 (Polimento — Loot, FX e Ícones HD):**
  * Sprites de loot de chão, FX (muzzle, explosão, poeira, grapple, fumaça, beacon) e revisão final de ícones.

---

## 10. Proposta de Atualização das Fontes da Verdade *(NÃO aplicar sem autorização explícita do dono)*

Quando a migração v0.2 for validada pelo dono no navegador, os trechos abaixo deverão ser atualizados sob autorização:
* **`./docs/gdd-preliminar.md` §5 (Direção de Arte e UI):** trocar referência de altura `~80 px` / `~3 cabeças` / collider `20×78 (44 agachado)` para **`~52 px` (tolerância `48–56 px`) / `~1,6 cabeças` (Super Deformed / Chibi) / collider `24×50 (34 agachado)`**, rig minimalista de 4 peças (`body`, `backpack`, `foot`, `hand`) com *squash & stretch*.
* **`./docs/especificacao-tecnica.md` §3 e §6:** substituir a lista de 7 peças do rig pela arquitetura de 4 peças sem cotovelo/joelho, documentar `pixelDensity` no contrato do `asset_catalog.json` (PNGs HD escalados para tamanho lógico) e atualizar o exemplo de JSON.
