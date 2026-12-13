# Plano de Evolução — Iluminação Atmosférica & Fog of War v2

> **Público:** Orquestrador do **OpenCode** (implementação em `./src/**` e `./tests/**`) em conjunto com os **9 novos PNGs de luz e atmosfera** entregues pelo **Antigravity** em `./public/assets/world/props/` + `./public/assets/asset_catalog.json`.
> **Objetivo:** Transformar o sistema atual (furos circulares/triangulares duros, sem luz de cenário e pop-in seco de FoW) numa iluminação **Noir Industrial atmosférica** fiel à arte conceitual (`./art-raw/studies/chibi-redesign/board_02_ingame_scale_and_world.png` e `./art-raw/references/Gemini_Generated_Image_1nqzt41nqzt41nqz.jpeg`), mantendo 60 FPS e todos os contratos de gameplay da v0.4/v0.2.

---

## 0. Regras Operacionais e Fronteiras

1. **Modelos de subagente (`docs/handoff v0.6.md` §2):** usar **apenas** `opencode-go/hy4-flash#high` ou fallback `opencode-go/deepseek-v4.1-flash#high`. Toda verificação visual passa por `hy4-flash#high` + print final para o dono.
2. **Fronteira de arte:** o Antigravity já gerou, validou e publicou os **9 PNGs de iluminação/atmosfera** em `./public/assets/world/props/` e os registrou em `./public/assets/asset_catalog.json` (`available: true`). O OpenCode atua **apenas** em `./src/**` e `./tests/**` (não alterar PNGs, `./art-raw/**` ou `./scripts/assets/**`, exceto commitar a entrega de arte já presente no working tree).
3. **Fontes da Verdade (`gdd-preliminar.md`, `especificacao-tecnica.md`, `AGENTS.md`):** **não alterar**.
4. **Fallback obrigatório:** todo uso dos novos assets `light_*` / `fx_*` deve ter fallback seguro (caso a textura falte, degrada para `Graphics` sem lançar exceção).

---

## 1. Diagnóstico do Sistema Atual (Por Que Estava "Toscão")

Auditoria direta em `src/game/systems/LightingSystem.ts`, `FogOfWarSystem.ts`, `lightingTuning.ts`, `src/shared/visibilityMath.ts` e `RaidScene.ts`:

1. **Bordas recortadas a faca (`fillCircle` / `fillPoints`):** todos os furos na escuridão são círculos e polígonos de alpha chapado (2 círculos duros ao redor do jogador + 2 triângulos secos na lanterna + bolinhas chapadas em beacons/visores/tiros). Zero *falloff* suave.
2. **Cone da lanterna escorregando e piscando:**
   * `LightingSystem.ts:245-257` só projeta `coneScreen` quando o jogador anda `> 16 px`, vira `> 3°` ou a cada `90 ms` — **não acompanha o scroll suave da câmera**, fazendo o cone descolar/travar ao andar!
   * `coneRayCount: 25` (1 raio a cada `2,67°`) provoca serrilhado e *shadow jitter* nas quinas das paredes.
3. **Ausência de feixe volumétrico estilizado:** o cone apenas "apaga o preto" — não existe o feixe suave de luz/poeira saindo da lanterna sobre o cenário escuro.
4. **Cenário morto sem luz ambiente local (falta o "25%" da paleta 70/25/5):** as luminárias fluorescentes de teto (`prop_light_fixture`), terminais (`prop_terminal`) e leitores de keycard (`prop_keycard_reader`) são desenhados em `RaidScene.createRoomProps`, mas **não emitem nenhuma luz**. O subterrâneo inteiro vira um breu uniforme sem poças de luz fria esverdeada.
5. **Visores inimigos uniformes e crus:** `drawEmissives` desenha 2 círculos vermelhos duros para todos os inimigos — mesmo o **Scavenger**, cujo visor é **âmbar**.
6. **Fog of War com pop-in seco e ponto cego colado no jogador:**
   * `setVisible(visible)` liga/desliga inimigos e containers em 1 frame (pisca de forma artificial);
   * Só testa o cone frontal da lanterna — um inimigo ou caixa a 40 px atrás do operador desaparece completamente mesmo estando dentro do halo ao redor do corpo.
7. **Hot path de raycast alocando GC:** `segmentIntersectsRect` (`src/shared/visibilityMath.ts:89`) aloca um array de 4 tuplas (`edges`) a cada teste de raio × blocker.

---

## 2. Assets de Luz e Atmosfera Entregues pelo Antigravity

Todos já publicados em `./public/assets/world/props/` e registrados em `./public/assets/asset_catalog.json` (`available: true`, `pixelDensity: 1` com curvas exponenciais + dither sutil anti-banding, alpha real):

| Chave no Catálogo | Dimensão | `pivot` | Uso no Phaser |
|---|---:|---|---|
| `light_mask_radial` | `256×256` | `{128, 128}` | Carimbo de `erase` suave no `darknessRT` (halo do operador, beacons, luminárias, terminais, flashes de tiro/explosão). Escalar pelo raio desejado (`radius / 128`). |
| `light_mask_cone` | `512×256` | `{0, 128}` | Máscara do cone da lanterna com penumbra angular suave e queda exponencial na distância (base para recorte de sombra no `coneRT`). |
| `light_beam_volumetric` | `512×256` | `{0, 128}` | Feixe volumétrico estilizado branco-esverdeado com raios sutis, usado no `beamRT` em `BlendModes.ADD` para o efeito cinematográfico da lanterna. |
| `light_fixture_cone` | `192×160` | `{96, 0}` | Cone descendente suave de luz fluorescente fria (`#8ff0d2`), ancorado no topo/centro de cada `prop_light_fixture` (`ADD` + leve `erase` no `darknessRT`). |
| `light_glow_soft` | `128×128` | `{64, 64}` | Bloom exponencial branco puro **tingível via `setTint(cor)`** em `BlendModes.ADD` (beacons ciano, fogo/explosões/tiros âmbar, leitores/terminais ciano, lâmpadas frias). |
| `light_visor_glow` | `48×32` | `{24, 16}` | Brilho horizontal anamórfico curto **tingível via `setTint(cor)`** em `BlendModes.ADD` para visores de inimigos (**âmbar** `0xffa834` Scavenger, **vermelho** `0xff4438` Corporate). |
| `fx_atmosphere_vignette` | `640×360` | `{0, 0}` | Vinheta escura cinematográfica suave (`scrollFactor: 0`, escalada para cobrir o viewport, `alpha ~0.42`). |
| `fx_fog_wisp` | `256×96` | `{128, 48}` | Faixa macia de vapor/névoa subterrânea (`alpha ~0.08–0.14`, drift horizontal lento) perto do piso de salas/poços. |
| `fx_dust_mote` | `16×16` | `{8, 8}` | Partícula suave de poeira industrial suspensa no ar (pool fixo, movimento senoidal lento). |

---

## 3. Arquitetura de Renderização v2 (`LightingSystem.ts`)

### 3.1. Resolução de `RenderTexture` em `1/2` Escala (`RT_SCALE = 0.5`)
* Criar os `RenderTexture` de iluminação (`darknessRT` e `coneRT`) em **metade da resolução do viewport** (`Math.ceil(width / 2) × Math.ceil(height / 2)`) com `.setScale(2)` e filtragem bilinear (`antialias: true` já está ativo em `config.ts`).
* **Benefício duplo:** **4× menos fill-rate na GPU** (mantendo 60 FPS mesmo com múltiplas luzes e sombras) e suavização natural extra nas bordas das sombras!
* `worldToRT(worldX, worldY)` = `worldToScreen(worldX, worldY) * RT_SCALE`.

### 3.2. Técnica Bulletproof de Lanterna Suave + Oclusão Real de Paredes (Zero Stencil/Mask Bugs)
**Não** usar `GeometryMask` em `RenderTexture.erase` (frágil em WebGL/Canvas no Phaser 3). Usar o método determinístico de **Shadow Quads no `coneRT`**:

1. **Raycast híbrido de vértices (`computeConeRays` em módulo puro):**
   * Coletar os raios regulares dentro de `[aimDeg - halfAngle, aimDeg + halfAngle]` (ex.: `33` raios base) **+** ângulos dos vértices (`±0.0008 rad`) dos `FogBlocker` opacos que caem dentro da AABB do cone (limitando orçamento máximo a ~`96` raios ordenados por ângulo, reaproveitando buffers pré-alocados sem GC!).
   * Para cada raio `i`: `dist = raycastDistance(origin, angle_i, rangePx, blockers)`.
   * **Truque pro de leitura de cenário (`WALL_PENETRATION_PX = 6`):** quando o raio bate num blocker (`dist < rangePx`), guardar `litDist = Math.min(rangePx, dist + 6)`. Isso deixa os primeiros `6 px` da face frontal de paredes, pisos e barricadas **pegarem a luz da lanterna** (como na arte conceitual!), em vez de ficarem pretos exatamente na borda.
2. **Desenho do `coneRT` (em `1/2` resolução, atualizado todo frame usando a posição atual da câmera!):**
   * `coneRT.clear();`
   * Posicionar um `Image` oculto (`coneMaskStamp`, textura `light_mask_cone`, `origin(0, 0.5)`) em `originRT`, com `rotation = aimRad` e escala para cobrir `rangePx × (rangePx * tan(halfAngle) * 2)` em coordenadas do RT, e chamar `coneRT.draw(coneMaskStamp)`.
   * Para cada par de raios adjacentes `(i, i + 1)`: se `dist_i < rangePx - 1 || dist_{i+1} < rangePx - 1`, construir no `shadowGraphics` (reaproveitado, zero alocação) o **quad de sombra** atrás da parede:
     * `A = originRT + dir(a_i) * litDist_i`
     * `B = originRT + dir(a_{i+1}) * litDist_{i+1}`
     * `C = originRT + dir(a_{i+1}) * (rangePx + 48) * RT_SCALE`
     * `D = originRT + dir(a_i) * (rangePx + 48) * RT_SCALE`
   * Chamar `coneRT.erase(shadowGraphics)` -> agora `coneRT` contém a **forma exata da lanterna**, com borda angular suave, queda exponencial à distância E sombra cirurgicamente colada em toda parede/porta!
3. **Duplo aproveitamento do `coneRT`:**
   * **Abertura na escuridão (`darknessRT`):**
     1. `darknessRT.clear()` → `darknessRT.fill(darknessColor, darknessAlpha)` (sugestão: cor `#050a08`, alpha `0.89` — escuridão profunda mas rica em tom frio).
     2. `darknessRT.erase(coneRT)` — abre o cone suave com oclusão real!
     3. Carimbar `light_mask_radial` (`erase`) nos pontos suaves:
        * **Halo próximo do operador** (`radius ~135 px`, `alpha ~0.88` + halo secundário mais amplo `radius ~240 px`, `alpha ~0.22`) — substitui os 2 círculos duros!
        * **Luminárias fluorescentes de teto (`prop_light_fixture`)** (`radius ~165 px`, `alpha ~0.52 * flicker`) — cria poças de luz fria nas salas!
        * **Beacons de extração** (`radius ~110 px`, `alpha ~0.68 * pulse`).
        * **Terminais e leitores de keycard** (`radius ~64 px`, `alpha ~0.42`).
        * **Flashes de tiro e explosão** (`light_mask_radial` escalado por `flash.radiusPx`, `alpha = 0.92 * ratio`).
        * **Visores de inimigos visíveis** (`radius ~26 px`, `alpha ~0.55`).
   * **Feixe volumétrico visível (`beamOverlay`):**
     * Exibir um `Image` ou o próprio `coneRT` (ou um `beamRT` idêntico estampado com `light_beam_volumetric` + `erase(shadowGraphics)`) **logo acima do `darknessRT` (ou abaixo com `ADD`)** em `BlendModes.ADD`, tint `0xb8f5e0`, `alpha ~0.22`!
     * **Atenção ao custo:** exibir o próprio `coneRT` em `BlendModes.ADD` com `setTint(0xb8f5e0)` e `setAlpha(0.18)` custa **ZERO** passes extras de RT e já entrega um feixe volumétrico suave e 100% recortado pelas paredes! (Se quiser o detalhe extra de raios internos do `light_beam_volumetric`, basta usar `light_beam_volumetric` em vez de `light_mask_cone` num segundo carimbo ou combinar os dois — testar o visual no `hy4-flash#high`!)

### 3.3. Origem da Lanterna + Projeção Sem Atraso de Câmera
* **Zero atraso de câmera:** manter os pontos do raycast (`coneWorld`) em **coordenadas de mundo** (recomputando o raycast quando mover `> 4 px`, virar `> 0,8°` ou a cada `45 ms`), mas converter `worldToRT` **em todo `update()`**! Assim o cone acompanha o scroll da câmera a 60 FPS com zero lag ou tremedeira.
* **Origem visual da lanterna:** em `RaidScene`, passar a origem da lanterna a partir do `muzzle` ou `weapon_anchor` da arma (com leve recuo de `6 px` em direção ao peito para o início do feixe nascer exatamente na arma, e fallback para `player.eye` se desarmado). O `FogOfWarSystem` continua usando `player.eye` para a linha de visão tática.

### 3.4. Luzes Ambientais do Cenário e Emissivos HD (`ADD`)
1. **Luminárias Fluorescentes (`prop_light_fixture`):**
   * Em `RaidScene.createRoomProps`, coletar as coordenadas de cada `prop_light_fixture` (`fixturePoints: LightingPoint[]`), cada `prop_terminal` (`terminalPoints`) e o `prop_keycard_reader` (`readerPoints`) e passá-los nas opções de `LightingSystem`.
   * Para cada luminária fluorescente visível na câmera (*frustum culling* simples por AABB da câmera!):
     * Renderizar um `Image` pooled de `light_fixture_cone` (`origin(0.5, 0)`, `BlendModes.ADD`, `alpha ~0.22 * flicker`) descendo do teto;
     * Renderizar um `light_glow_soft` achatado (`scaleY = 0.35`, tint `0x9ff5dc`, `alpha ~0.25 * flicker`, `ADD`) colado no tubo fluorescente;
     * **Flicker industrial determinístico:** ~25% das luminárias (determinado por hash do `id`/coordenada — sem `Math.random`) recebem uma pequena oscilação de brilho ocasional (`0.65..1.0`), trazendo vida imediata ao bunker!
2. **Emissivos com Bloom HD (pool de `Phaser.GameObjects.Image` em `BlendModes.ADD`, acima do `darknessRT`):**
   * **Beacons ciano (`getBeaconPoints`):** 2 camadas de `light_glow_soft` (`ADD`, ciano `0x22d3ee` amplo pulsando + núcleo `0x9cf7ff` compacto), alinhados ao topo do beacon.
   * **Visores inimigos (`getVisorPoints`):** estender `LightingPoint` com `color?: number` (ou `faction?: 'scavenger' | 'corporate'`) para que:
     * **Scavenger** brilhe em **âmbar quente (`0xffa834`)**;
     * **Corporate** brilhe em **vermelho tático (`0xff4438`)**;
     * Posicionados na altura real do olho chibi (`enemy.y - 34`, acompanhando `facing` ±`4 px` no X) usando **`light_visor_glow`** em `ADD`!
   * **Terminais e leitores de keycard:** pequeno `light_glow_soft` ciano (`0x22d3ee`, `alpha ~0.22`, `ADD`) — sutil, sem poluir.
   * **Tiros e Explosões (`flashes`):** `light_glow_soft` em `ADD` (âmbar `0xffb347` para jogador/explosão, vermelho `0xff5545` para inimigo) com fade cúbico suave (`ratio * ratio`).
3. **Camada Atmosférica Sutil (Depth acima da escuridão / abaixo da UI React):**
   * **Vinheta (`fx_atmosphere_vignette`):** 1 único `Image` fixo na câmera (`setScrollFactor(0)`, `setDisplaySize(width, height)`, `alpha: 0.40`, `depth: this.depth + 3`).
   * **Névoa / Vapor rasteiro (`fx_fog_wisp`):** pool leve (~`6–10` sprites no setor ou por sala perto do piso, `alpha: 0.08–0.13`, `tint: 0x8fb8aa`, drift horizontal suave e *wrap* dentro da sala; visível apenas onde há luz ou abaixo do `darknessRT`!).
   * **Poeira em suspensão (`fx_dust_mote`):** pool fixo (~`18–24` motes leves em coordenadas de tela/mundo com *wrap* na câmera, `alpha: 0.14–0.28`, movimento lento senoidal, depth **abaixo** do `darknessRT` — assim a poeira **só brilha magicamente quando passa na frente da lanterna ou sob uma luminária fluorescente!!**).

---

## 4. Fog of War v2 (`FogOfWarSystem.ts` + `visibilityMath.ts` + `RaidScene.ts`)

### 4.1. Otimização Zero-Alocação (`src/shared/visibilityMath.ts`)
* Refatorar `segmentIntersectsRect` para testar os 4 semi-planos inline com variáveis locais escalares (eliminando o array `edges` alocado em toda chamada). Manter 100% da semântica matemática e todos os testes existentes passando.
* Adicionar helper puro `isPointInNearRadius(origin, target, radiusPx, blockers)`: verdadeiro quando `hypot(dx, dy) <= radiusPx` **E** `!isSegmentOccluded(origin, target, blockers)`.
* Adicionar helper puro `computeVisibilityConeRays(origin, cone, blockers, baseRayCount)` retornando ângulos/distâncias ordenados (incluindo vértices dos blockers no cone) — 100% testável em Node!

### 4.2. Percepção Próxima 360° + Memória Tática (`FogOfWarSystem.ts`)
1. **Percepção próxima (`nearRadiusPx`, default `115 px` em `FOG_TUNING`):**
   * Um alvo (`enemy` ou `container`) é considerado visível se estiver **no cone da lanterna com LOS livre** **OU** **dentro de `nearRadiusPx` com LOS livre** (não atravessa paredes, continua respeitando `metal` como transparente!).
   * Resolve imediatamente o bug desconfortável de inimigos/caixas colados atrás do jogador sumirem no meio do combate.
2. **Transição suave de alpha & Memória de containers (`RaidScene.ts`):**
   * Em vez de `setVisible(false)` instantâneo:
     * **Inimigos:** quando visíveis, `targetAlpha = 1` (fade-in rápido `~120 ms`); ao saírem de visão, fade-out suave em `~350 ms` até `alpha = 0` (e `setVisible(false)` ao atingir `0.02`). Enquanto `alpha > 0.15`, o visor emissivo acompanha o mesmo `alpha`!
     * **Containers (caixas/lockers):** permanecem ocultos (`alpha = 0`) antes de serem vistos pela primeira vez; uma vez descobertos (`discovered = true`), quando saem do cone descem suavemente para `alpha = 0.35` (sob a escuridão de `0.89`, ficam como uma **memória tática sutil** da sala já explorada, sem sumir do nada!).
     * **Loot de chão:** se já houver visibilidade, pode seguir a mesma regra (visível no cone/nearRadius ou sob a escuridão natural do `darknessRT`).
3. **Orçamento de recompute mais responsivo:**
   * Reduzir `FOG_TUNING.recomputeIntervalMs` de `100` para `50 ms`, `moveEpsilonPx` de `18` para `8 px`, `aimEpsilonDeg` de `4` para `1.5°` (agora barato com `segmentIntersectsRect` zero-alocação!).

### 4.3. Preview na Sala de Teste (`/?test=1`)
* Opcional recomendado: adicionar um toggle simples (ex.: tecla `L`) na `TestRoomScene` (desligado por padrão para não alterar testes/smoke da sala de teste!) ou manter o sistema ativo na `RaidScene` (`/`, `/?seed=42`) onde o jogador e o QA validam tudo em contexto real.

---

## 5. Mapeamento de Arquivos Impactados (OpenCode)

| Módulo | Mudanças |
|---|---|
| `src/shared/visibilityMath.ts` | `segmentIntersectsRect` zero-alocação + `isPointInNearRadius` + `computeVisibilityConeRays` (vértices + raios base) |
| `src/game/systems/lightingTuning.ts` | Novos parâmetros: `rtScale: 0.5`, `wallPenetrationPx: 6`, `beamAlpha`, `fixtureLightRadiusPx`, `fixtureLightAlpha`, `vignetteAlpha`, `nearVisionRadiusPx: 115`, cores de visor por facção (`amber` / `red`) |
| `src/game/systems/FogOfWarSystem.ts` | Suporte a `nearRadiusPx` + callbacks preservados + recompute responsivo (`50 ms` / `8 px` / `1.5°`) |
| `src/game/systems/LightingSystem.ts` | RenderTexture `1/2` resolução, `coneRT` com `light_mask_cone` + `erase(shadowGraphics)`, feixe volumétrico `ADD`, `light_mask_radial` para furos suaves, luminárias fluorescentes com `light_fixture_cone` + flicker determinístico, bloom `light_glow_soft` / `light_visor_glow` por facção, vinheta + poeira + névoa, projeção `worldToRT` todo frame |
| `src/game/scenes/RaidScene.ts` | Passar `fixturePoints`, `terminalPoints`, `readerPoints`, origem da lanterna na arma/olho, cor de visor por facção (`scavenger` = âmbar, `corporate` = vermelho), fade suave de alpha no FoW + memória de containers descobertos |
| `tests/` | Atualizar/adicionar testes em `visibilityMath.test.ts`, `fogOfWar.test.ts`, `lightingSystem.test.ts` (zero alocação, vértices, `nearRadiusPx`, fallback de textura, `LightingPoint.color`) |

---

## 6. Plano de Execução por Ondas e Gates (OpenCode)

1. **Onda 1 — Matemática Pura & FoW v2:** otimizar `segmentIntersectsRect`, implementar `computeVisibilityConeRays` e `isPointInNearRadius`, atualizar `FogOfWarSystem` e `lightingTuning.ts` + testes unitários.
2. **Onda 2 — Novo `LightingSystem` Atmosférico:** migrar `LightingSystem.ts` para `RT_SCALE = 0.5`, `coneRT` + shadow quads + feixe volumétrico `ADD`, carimbos `light_mask_radial`, luzes fluorescentes (`light_fixture_cone` + flicker), bloom `light_glow_soft` / `light_visor_glow` por facção, vinheta e partículas leves (poeira/névoa) com fallback seguro.
3. **Onda 3 — Integração na `RaidScene`:** ligar luminárias/terminais/leitores, cor de visor por facção, origem da lanterna na arma e fade suave/memória de FoW.
4. **Onda 4 — Verificação, QA Visual & Publicação:**
   * Rodar todos os gates: `npm run typecheck`, `npm run test:run`, `npm run build`, `npm run smoke:run`.
   * **QA visual obrigatório via `hy4-flash#high`** em `/?seed=42` (e `/?lab=1`): conferir suavidade do cone, sombra colada nas paredes sem *jitter*, feixe volumétrico, luz verde-fria das luminárias de teto, visores âmbar/vermelho, beacon ciano, vinheta e ausência de regressão de FPS.
   * Commitar tudo (incluindo os 9 novos PNGs + `asset_catalog.json` + `scripts/assets/generate_lighting_assets.py` do Antigravity), fazer `git push origin main` e informar a URL publicada (`https://rigato.github.io/side-extraction/?seed=42`) para o olho do dono.
