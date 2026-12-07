# Plano de Implementação — Etapa 1

> **Projeto:** Side Extraction
> **Etapa:** 1 — Fundação técnica + protótipo de movimento/mira/grappling
> **Versão do plano:** 1.0
> **Data:** 2026-12-07
> **Status:** aprovado e implementado — Etapa 1 concluída em 2026-12-07; revisões pós-playtest R1–R7 registradas na seção 20.1. Estado final: personagem de 114 px e grapple com alcance de 1024 px e raycast direcional. Notas de execução e divergências na seção 20.
> **Fontes:** `./agents.md`, `./docs/gdd-preliminar.md`, `./docs/especificacao-tecnica.md`, `./docs/old/brainstorm_finalizado_side_extraction.md`.
> **Documentos protegidos:** `./docs/gdd-preliminar.md` e `./docs/especificacao-tecnica.md`. **Não editar** sem autorização explícita.

---

## 0. Decisões executivas já aprovadas

| ID | Decisão | Resolução adotada |
|---|---|---|
| D1 | Caminhos | **Não renomear arquivos.** Usar os caminhos reais do checkout em todos os prompts e no plano. |
| D2 | Fronteira OpenCode/Antigravity | `agents.md` alterado: OpenCode pode criar build/config na raiz + `src/**`; catálogo inicial é exceção de bootstrap; depois é do Antigravity. |
| D3 | Schema do catálogo | Schema superset com `key`, `grid`, `available`, `fallback`, `pivot`/`sockets` em px, origem topo-esquerda. |
| D4 | Slots/sockets | 4 slots (`muzzle`, `optic`, `underbarrel`, `magazine`); `grip` é socket; `stock` reservado. |
| D5 | Mira/espelhamento | Corpo enfrenta o movimento; braço+arma flipam sozinhos aos ±90°; mochila atrás; arma troca de camada. |
| D6 | Escopo | Sem tiro/projétil/recuo, inimigos, loot, FoW, luz, fogo, geração procedural, inventário/peso real, stash, extração ou áudio. |
| D7 | Resolução | Base **Full HD 1920×1080**, tile 48, personagem **114 px** (10,6% da altura); Quad HD documentado como escala futura. |
| D8 | Grappling | Defaults de teste autorizados; ajuste fino durante a implementação. |
| D9 | Modelo dos subagentes | `opencode-go/deepseek-v4.1-flash` com reasoning `max`; fallback para `high` se a variante não existir. |

### 0.1 Caminhos canônicos (não renomear)

| Uso | Caminho real |
|---|---|
| Regras dos agentes | `./agents.md` |
| GDD protegido | `./docs/gdd-preliminar.md` |
| Especificação protegida | `./docs/especificacao-tecnica.md` |
| Brainstorm histórico | `./docs/old/brainstorm_finalizado_side_extraction.md` |
| Referências de arte | `./art-raw/references/` |
| Plano da Etapa 1 | `./docs/plano_implementacao_etapa_1.md` |

> A especificação técnica ainda cita `AGENTS.md`, `gdd_preliminar.md`, `especificacao_tecnica.md`, `art_raw/` e `OLD/`. Esses nomes estão **desatualizados** neste checkout. O plano e todos os prompts de subagente devem usar a tabela acima. Não editar a especificação para corrigir isso.

---

## 1. Objetivo da Etapa 1

Criar uma base jogável e inspecionável que prove, sem depender de nenhum PNG:

1. O scaffolding Vite + TypeScript strict + Phaser 3 + React + Tailwind funciona.
2. O Event Bus tipado desacopla Phaser e React.
3. O catálogo de assets é carregado, validado e renderizado com fallback geométrico.
4. O personagem modular é montado por código e animado proceduralmente.
5. A mira 360° com espelhamento aos ±90° funciona.
6. Corrida, pulo, agachamento e grappling hook são divertidos o suficiente para iterar.
7. As rotas `/` (sala de teste) e `/?lab=1` (Asset Lab) funcionam no dev e no build.

**Definição de sucesso:** `npm run typecheck`, `npm run test:run` e `npm run build` passam; as duas rotas abrem sem erro fatal; a sala de teste é jogável só com fallbacks; o lab mostra o rig montado, a arma girando, os marcadores e a grade do catálogo.

---

## 2. Escopo

### 2.1 Dentro da Etapa 1

- Scaffolding e tooling (Vite, TS strict, React, Tailwind, Phaser).
- Estrutura `src/game/`, `src/ui/`, `src/shared/`.
- Event Bus tipado + contratos de estado.
- Catálogo inicial `public/assets/asset_catalog.json` com chaves da Etapa 1.
- Loader com validação, `available`, fallback geométrico e status para React.
- Rig modular com 7 partes: `head`, `torso`, `backpack`, `arm_upper`, `arm_lower`, `leg_upper`, `leg_lower`.
- Locomoção procedural: idle, corrida, pulo, queda, agachamento.
- Mira 360° e espelhamento automático aos ±90°.
- Grappling hook com ancoragem, corda, balanço, recolhimento e soltura.
- Sala de teste assimétrica com plataformas, vão, poço vertical, túnel baixo e recuperação de queda.
- Asset Lab com personagem montado, rotação de arma, marcadores de pivot/sockets e grade do catálogo.
- HUD mínimo de debug em React.
- Testes unitários dos módulos puros (Event Bus, validador, matemática de rig, faixas de peso).

### 2.2 Fora da Etapa 1

- Tiro, projéteis, recuo, dispersão, munição real.
- Mods equipáveis; apenas sockets e marcadores.
- Inimigos, IA, facções, loot, containers, stash.
- Fog of War, iluminação, lanterna, emissivos, fogo/óleo.
- Geração procedural, salas trancadas, extração, relógio de raid.
- Inventário, grade, peso real, pet, morte/perda de loot.
- Áudio, música, SFX.
- Pipeline de arte, chroma key, cortes, scripts de imagem.
- Qualquer arquivo em `./art-raw/` ou `./scripts/assets/`.

### 2.3 Peso e tiro na Etapa 1

- O peso é **simulado** por `weightRatio` (0–1,2): fixo em `0,5` na sala de teste e ajustável no lab.
- As faixas do GDD são implementadas em `WeightSystem` e afetam velocidade, pulo, inclinação do tronco e disponibilidade do grappling.
- A arma é visual: gira, encaixa no socket da mão e mostra `muzzle`/`optic` no lab. Não atira.

---

## 3. Stack, versões e comandos

### 3.1 Stack

- Node 22 LTS + npm.
- Vite 7 (majors alvo; fixar versões compatíveis no `package.json` e no lockfile).
- React 19 + React DOM 19.
- Phaser 3.90.x.
- TypeScript 5.9 strict.
- Tailwind CSS 4 via `@tailwindcss/vite`.
- Vitest 3 para testes puros.

> Se Tailwind 4 ou Vite 7 apresentarem incompatibilidade no ambiente, o subagente deve parar e reportar antes de trocar de major. Não misturar Tailwind 3 e 4.

### 3.1.1 Dependências esperadas

| Pacote | Tipo | Major alvo |
|---|---|---|
| `phaser` | dependency | 3.90 |
| `react` | dependency | 19 |
| `react-dom` | dependency | 19 |
| `vite` | devDependency | 7 |
| `@vitejs/plugin-react` | devDependency | compatível com Vite 7 |
| `typescript` | devDependency | 5.9 |
| `tailwindcss` | devDependency | 4 |
| `@tailwindcss/vite` | devDependency | 4 |
| `vitest` | devDependency | 3 |
| `@types/react` | devDependency | 19 |
| `@types/react-dom` | devDependency | 19 |
| `@types/node` | devDependency | compatível com Node 22 |

- Não adicionar router, biblioteca de estado, framework de UI, biblioteca de tween ou de física além do Phaser.
- O lockfile deve ser commitado.
- Se uma versão estável mais nova for necessária para compatibilidade, fixar no `package.json` e registrar no relatório do WP1.

### 3.2 Scripts esperados

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "typecheck": "tsc -b --pretty false",
    "test": "vitest",
    "test:run": "vitest run"
  }
}
```

### 3.3 Configuração base

- `vite.config.ts`: `base: './'` (necessário para Itch/subpath), plugins `@vitejs/plugin-react` e `@tailwindcss/vite`, `build.target: 'es2022'`.
- `tsconfig.json` com referências para `tsconfig.app.json` e `tsconfig.node.json`.
- `tsconfig.app.json`: `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, `moduleResolution: "bundler"`, `jsx: "react-jsx"`, `skipLibCheck: true`, `types: ["vite/client"]`; `include` cobre `src` e `tests`.
- `vitest.config.ts`: ambiente `node`, `include: ["tests/**/*.test.ts"]`; testes importam `describe/it/expect` de `vitest` explicitamente (sem globals).
- `index.html` com `<div id="root">` e `<script type="module" src="/src/main.tsx">`.
- `.gitignore`: `node_modules/`, `dist/`, `.vite/`, `*.local`, `.DS_Store`.

### 3.4 Phaser

- `type: Phaser.AUTO`.
- `width: 1920`, `height: 1080`.
- `scale.mode: Phaser.Scale.FIT`, `autoCenter: Phaser.Scale.CENTER_BOTH`.
- `physics.arcade.gravity.y: 2200`.
- `fps.target: 60`, `forceSetTimeOut: false`.
- `render.antialias: true`, `roundPixels: false` (arte não é pixel art).
- `backgroundColor: '#080a09'`.
- `scene: [BootScene, TestRoomScene, LabScene]`; só a Boot inicia automaticamente.
- `this.input.mouse?.disableContextMenu()` na sala de teste.

---

## 4. Estrutura de pastas

```text
.
├── agents.md
├── package.json
├── package-lock.json
├── index.html
├── vite.config.ts
├── vitest.config.ts
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.node.json
├── .gitignore
├── docs/
│   ├── gdd-preliminar.md                 # protegido, não editar
│   ├── especificacao-tecnica.md          # protegido, não editar
│   ├── plano_implementacao_etapa_1.md    # este arquivo
│   └── old/
│       └── brainstorm_finalizado_side_extraction.md
├── public/
│   └── assets/
│       └── asset_catalog.json            # único arquivo criado pelo OpenCode
├── src/
│   ├── main.tsx
│   ├── index.css
│   ├── vite-env.d.ts
│   ├── game/
│   │   ├── main.ts
│   │   ├── config.ts
│   │   ├── assets/
│   │   │   ├── bootstrap.ts
│   │   │   ├── catalogLoader.ts
│   │   │   ├── catalogValidator.ts
│   │   │   └── fallbackFactory.ts
│   │   ├── entities/
│   │   │   ├── Player.ts
│   │   │   ├── PlayerRig.ts
│   │   │   └── rig/
│   │   │       ├── rigMath.ts
│   │   │       ├── rigTypes.ts
│   │   │       └── rigPreviewFactory.ts
│   │   ├── systems/
│   │   │   ├── LocomotionSystem.ts
│   │   │   ├── AimSystem.ts
│   │   │   ├── GrappleSystem.ts
│   │   │   ├── WeightSystem.ts
│   │   │   └── StatePublisher.ts
│   │   └── scenes/
│   │       ├── BootScene.ts
│   │       ├── TestRoomScene.ts
│   │       └── LabScene.ts
│   ├── shared/
│   │   ├── assets.ts
│   │   ├── eventBus.ts
│   │   ├── events.ts
│   │   ├── gameBus.ts
│   │   ├── math.ts
│   │   ├── routes.ts
│   │   └── state.ts
│   └── ui/
│       ├── App.tsx
│       ├── components/
│       │   ├── ErrorPanel.tsx
│       │   ├── LoadingScreen.tsx
│       │   └── PhaserCanvas.tsx
│       ├── hud/
│       │   ├── DebugHud.tsx
│       │   └── Meter.tsx
│       ├── hooks/
│       │   ├── useCatalog.ts
│       │   └── useGameState.ts
│       └── lab/
│           ├── AssetLabOverlay.tsx
│           ├── CatalogCard.tsx
│           └── CatalogGrid.tsx
└── tests/
    ├── catalogValidator.test.ts
    ├── eventBus.test.ts
    ├── rigMath.test.ts
    ├── routes.test.ts
    └── weightSystem.test.ts
```

**Regras de estrutura:**

- `public/assets/` contém **somente** `asset_catalog.json` nesta etapa. Nenhum PNG, nenhuma subpasta de categoria.
- `src/game/assets/` contém código de catálogo/loader/fallback, não imagens.
- `src/shared/` não importa Phaser nem React.
- `src/ui/` não importa cenas do Phaser diretamente; apenas `createGame` de `src/game/main.ts` e o `gameBus`.
- `art-raw/` e `scripts/assets/` não são tocados.

---

## 5. Escala, coordenadas e convenções

### 5.1 Escala canônica

| Item | Valor |
|---|---|
| Resolução base | 1920 × 1080 |
| Tile | 48 px |
| Personagem | **114 px** de altura (2,375 tiles, **10,6% da tela**) |
| Cabeça | **26 px** (≈**4,38 cabeças**) |
| Tronco | 38 px |
| Pernas | 50 px (quadril aos pés) |
| Câmera | zoom 1.0, `Scale.FIT` |
| Unidade do mundo | 1 px = 1 unidade |

**Quad HD (futuro):** 2560×1440, tile 64, personagem ≈152 px, cabeça ≈34,7 px. Todos os valores de movimento/grapple escalam por `4/3`. Não implementar agora.

### 5.2 Coordenadas

- Origem de `pivot` e `sockets`: **canto superior esquerdo da imagem**, em pixels, Y para baixo.
- `pivot`: ponto de rotação do sprite. O loader/rig configura `setOrigin(pivot.x / width, pivot.y / height)`.
- `sockets`: pontos nomeados no espaço local da imagem (mesma origem topo-esquerda).
- Alinhamento: o socket do filho coincide com o socket do pai; o `pivot` do filho continua sendo o centro de rotação.
- Ângulo: graus, `0°` = direita, positivo = horário na tela (Y para baixo), normalizado em `(-180°, 180°]`.

### 5.3 Hierarquia do rig

```text
PlayerRoot (pés, mundo)
├── LegPivot (hip)
│   └── LegUpper
│       └── KneePivot
│           └── LegLower
└── TorsoPivot (hip)
    ├── Backpack
    ├── Torso
    ├── Head
    └── ArmPivot (shoulder)
        └── ArmUpper
            └── ElbowPivot
                └── ArmLower
                    └── HandPivot
                        └── Weapon
```

- `PlayerRoot` fica nos pés do personagem.
- `hip` local: `(0, -50)`.
- `TorsoPivot` posiciona o torso no quadril; o torso rotaciona em torno do quadril.
- A cabeça, a mochila e o braço são filhos do `TorsoPivot`; acompanham a inclinação.
- As pernas são irmãs do `TorsoPivot` e não inclinam com o tronco.
- O braço é um container rotativo; a arma é filha da mão.
- A arma encaixa pelo socket `grip` no socket `hand` do antebraço.

### 5.4 Camadas

Ordem padrão, de trás para frente:

1. `backpack`
2. `torso`
3. `head`
4. `arm + weapon` (na frente)

Quando a mira aponta para trás (`|ângulo local| > 90°`), mover o container do braço para entre `backpack` e `torso`; a arma fica atrás do corpo, mas na frente da mochila. Ao voltar, restaurar a ordem.

### 5.5 Espelhamento e mira

Algoritmo de referência:

```text
facing = última direção horizontal não nula (-1 ou 1)
root.scaleX = facing

anguloMundo = atan2(pointer.worldY - shoulder.worldY, pointer.worldX - shoulder.worldX)
anguloLocal = normalizar(anguloMundo - (facing === 1 ? 0 : 180))

se |anguloLocal| > 90:
  arm.scaleX = -1
  arm.rotation = anguloLocal - sign(anguloLocal) * 180
senão:
  arm.scaleX = 1
  arm.rotation = anguloLocal

arm.rotation -= torso.rotation   // compensa a inclinação do tronco
```

- O corpo enfrenta o movimento, não o cursor. A mochila permanece atrás.
- O braço+arma flipam sozinhos; o torso não.
- A cabeça pode inclinar levemente na direção da mira (`clamp(anguloLocal * 0.05, -6°, 6°)`), mas isso é polimento.
- O braço desenhado na horizontal, apontando para a direita; em idle, `aimAngle ≈ 80°` para parecer caído.

---

## 6. Contrato do catálogo de assets

### 6.1 Schema

```ts
export type AssetCategory =
  | 'characters'
  | 'weapons'
  | 'world/tiles'
  | 'world/props'
  | 'ui/icons';

export type FallbackShape = 'rect' | 'capsule' | 'circle' | 'weapon';

export interface Point {
  x: number;
  y: number;
}

export interface AssetFallback {
  shape: FallbackShape;
  color: string;       // #RRGGBB
  label?: string;
}

export interface AssetEntry {
  key: string;
  category: AssetCategory;
  path: string;        // relativo à raiz pública, sem "/" inicial
  width: number;
  height: number;
  pivot: Point;
  sockets: Record<string, Point>;
  fallback: AssetFallback;
  tags: string[];
  available: boolean;  // false = usar fallback sem tentar carregar o PNG
}

export interface AssetCatalog {
  version: string;
  grid: {
    tileSize: number;
    characterHeight: number;
    unit: 'px';
  };
  assets: Record<string, AssetEntry>;
}
```

### 6.2 Regras

1. `key` da entrada deve ser idêntica à chave do objeto em `assets`.
2. `path` é relativo à raiz pública. O loader monta a URL com `new URL(path, publicBase)`, onde `publicBase = new URL(import.meta.env.BASE_URL, window.location.href)`.
3. `available: false` significa: **não fazer requisição de imagem**; criar a textura de fallback a partir de `width`, `height`, `pivot`, `sockets` e `fallback`.
4. `available: true` significa: tentar carregar o PNG; se falhar, criar fallback e registrar em `failedKeys`.
5. Chave ausente do catálogo é erro fatal de desenvolvimento; não criar fallback silencioso.
6. Dimensões, pivot e sockets são sempre do catálogo, nunca hardcoded na cena.
7. O catálogo é **visual**. Dano, cadência, recuo, capacidade, peso e ruído ficam em TypeScript de gameplay, não no JSON.
8. O Antigravity só muda `available` para `true` depois de entregar o PNG e confirmar dimensões/pivot/sockets.

### 6.3 JSON inicial completo

> Este é o conteúdo exato de `public/assets/asset_catalog.json` na Etapa 1. Todas as entradas começam com `available: false`.

```json
{
  "version": "0.1.0",
  "grid": {
    "tileSize": 48,
    "characterHeight": 114,
    "unit": "px"
  },
  "assets": {
    "char_operator_head": {
      "key": "char_operator_head",
      "category": "characters",
      "path": "assets/characters/operator/head.png",
      "width": 24,
      "height": 26,
      "pivot": { "x": 12, "y": 26 },
      "sockets": {
        "neck": { "x": 12, "y": 26 }
      },
      "fallback": { "shape": "capsule", "color": "#a0a688", "label": "HEAD" },
      "tags": ["player", "rig:head"],
      "available": false
    },
    "char_operator_torso": {
      "key": "char_operator_torso",
      "category": "characters",
      "path": "assets/characters/operator/torso.png",
      "width": 37,
      "height": 38,
      "pivot": { "x": 18.5, "y": 38 },
      "sockets": {
        "neck": { "x": 18.5, "y": 0 },
        "shoulder": { "x": 29.6, "y": 8 },
        "back": { "x": 0, "y": 38 },
        "hip": { "x": 18.5, "y": 38 }
      },
      "fallback": { "shape": "rect", "color": "#6b7761", "label": "TORSO" },
      "tags": ["player", "rig:torso"],
      "available": false
    },
    "char_operator_backpack": {
      "key": "char_operator_backpack",
      "category": "characters",
      "path": "assets/characters/operator/backpack.png",
      "width": 26,
      "height": 35,
      "pivot": { "x": 13, "y": 34 },
      "sockets": {
        "back": { "x": 26, "y": 34 }
      },
      "fallback": { "shape": "rect", "color": "#555d49", "label": "PACK" },
      "tags": ["player", "rig:backpack"],
      "available": false
    },
    "char_operator_arm_upper": {
      "key": "char_operator_arm_upper",
      "category": "characters",
      "path": "assets/characters/operator/arm_upper.png",
      "width": 24,
      "height": 10,
      "pivot": { "x": 0.8, "y": 5.2 },
      "sockets": {
        "shoulder": { "x": 0.8, "y": 5.2 },
        "elbow": { "x": 24, "y": 5.2 }
      },
      "fallback": { "shape": "capsule", "color": "#87907a", "label": "ARM U" },
      "tags": ["player", "rig:arm_upper", "axis:horizontal"],
      "available": false
    },
    "char_operator_arm_lower": {
      "key": "char_operator_arm_lower",
      "category": "characters",
      "path": "assets/characters/operator/arm_lower.png",
      "width": 21,
      "height": 10,
      "pivot": { "x": 0.8, "y": 4.8 },
      "sockets": {
        "elbow": { "x": 0.8, "y": 4.8 },
        "hand": { "x": 21, "y": 4.8 }
      },
      "fallback": { "shape": "capsule", "color": "#7d8770", "label": "ARM L" },
      "tags": ["player", "rig:arm_lower", "axis:horizontal"],
      "available": false
    },
    "char_operator_leg_upper": {
      "key": "char_operator_leg_upper",
      "category": "characters",
      "path": "assets/characters/operator/leg_upper.png",
      "width": 14,
      "height": 27,
      "pivot": { "x": 7, "y": 2 },
      "sockets": {
        "hip": { "x": 7, "y": 2 },
        "knee": { "x": 7, "y": 27 }
      },
      "fallback": { "shape": "capsule", "color": "#59644f", "label": "LEG U" },
      "tags": ["player", "rig:leg_upper", "axis:vertical"],
      "available": false
    },
    "char_operator_leg_lower": {
      "key": "char_operator_leg_lower",
      "category": "characters",
      "path": "assets/characters/operator/leg_lower.png",
      "width": 14,
      "height": 27,
      "pivot": { "x": 7, "y": 2 },
      "sockets": {
        "knee": { "x": 7, "y": 2 },
        "foot": { "x": 7, "y": 27 }
      },
      "fallback": { "shape": "capsule", "color": "#48523e", "label": "LEG L" },
      "tags": ["player", "rig:leg_lower", "axis:vertical"],
      "available": false
    },
    "weapon_smg": {
      "key": "weapon_smg",
      "category": "weapons",
      "path": "assets/weapons/smg.png",
      "width": 58,
      "height": 26,
      "pivot": { "x": 14.5, "y": 18 },
      "sockets": {
        "grip": { "x": 14.5, "y": 18 },
        "muzzle": { "x": 56, "y": 8 },
        "optic": { "x": 26, "y": 3 },
        "underbarrel": { "x": 37, "y": 16 },
        "magazine": { "x": 22, "y": 19 }
      },
      "fallback": { "shape": "weapon", "color": "#787d70", "label": "SMG" },
      "tags": ["weapon", "weapon:smg"],
      "available": false
    },
    "tile_industrial_floor": {
      "key": "tile_industrial_floor",
      "category": "world/tiles",
      "path": "assets/world/tiles/industrial_floor.png",
      "width": 48,
      "height": 48,
      "pivot": { "x": 0, "y": 0 },
      "sockets": {},
      "fallback": { "shape": "rect", "color": "#343b34", "label": "FLOOR" },
      "tags": ["world", "tile"],
      "available": false
    },
    "tile_industrial_wall": {
      "key": "tile_industrial_wall",
      "category": "world/tiles",
      "path": "assets/world/tiles/industrial_wall.png",
      "width": 48,
      "height": 48,
      "pivot": { "x": 0, "y": 0 },
      "sockets": {},
      "fallback": { "shape": "rect", "color": "#2a312a", "label": "WALL" },
      "tags": ["world", "tile"],
      "available": false
    },
    "tile_metal_platform": {
      "key": "tile_metal_platform",
      "category": "world/tiles",
      "path": "assets/world/tiles/metal_platform.png",
      "width": 48,
      "height": 48,
      "pivot": { "x": 0, "y": 0 },
      "sockets": {},
      "fallback": { "shape": "rect", "color": "#46504a", "label": "GRATE" },
      "tags": ["world", "tile"],
      "available": false
    },
    "prop_crate": {
      "key": "prop_crate",
      "category": "world/props",
      "path": "assets/world/props/crate.png",
      "width": 48,
      "height": 48,
      "pivot": { "x": 24, "y": 48 },
      "sockets": {},
      "fallback": { "shape": "rect", "color": "#6b583c", "label": "CRATE" },
      "tags": ["world", "prop"],
      "available": false
    }
  }
}
```

### 6.4 Chaves reservadas para o v0.1 (não criar agora)

Estas chaves entram no catálogo quando o Antigravity entregar os assets. Não fazem parte do JSON inicial para não inflar a grade da Etapa 1.

- Armas: `weapon_pistol`, `weapon_shotgun`.
- Mods: `mod_suppressor`, `mod_compensator`, `mod_optic`, `mod_foregrip`, `mod_extended_mag`.
- Explosivo: `item_grenade`.
- Inimigos: `enemy_scavenger_head`, `enemy_scavenger_torso`, `enemy_corporate_head`, `enemy_corporate_torso`.
- Mundo: `tile_fragile_wall`, `prop_barrel`, `prop_pipe`, `prop_extraction_beacon`.
- UI: ícones técnicos em SVG no React; não precisam de PNG no v0.1.

---

## 7. Event Bus e contratos de estado

### 7.1 Estado

```ts
export interface Vec2 {
  x: number;
  y: number;
}

export type Facing = -1 | 1;
export type GrapplePhase = 'idle' | 'attached' | 'reeling' | 'cooldown';
export type RunStatus = 'idle' | 'active' | 'extracted' | 'dead';

export interface PlayerState {
  position: Vec2;
  velocity: Vec2;
  grounded: boolean;
  crouching: boolean;
  facing: Facing;
  aimAngle: number;     // graus, 0 = direita, positivo = horário
  weightRatio: number;  // 0..1.2
  grapple: GrapplePhase;
}

export interface RunState {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  ammo: number;
  reserveAmmo: number;
  backpackWeightKg: number;
  maxBackpackWeightKg: number;
  extractionProximity: number | null;
  status: RunStatus;
}

export interface GameState {
  tick: number;
  player: PlayerState;
  run: RunState;
  fps: number;
}
```

### 7.2 Catálogo

```ts
export type CatalogLoadState = 'idle' | 'loading' | 'ready' | 'error';

export interface CatalogStatus {
  state: CatalogLoadState;
  total: number;
  loaded: number;
  fallback: number;
  failed: number;
  error?: string;
}

export interface CatalogReport {
  catalog: AssetCatalog;
  fallbackKeys: string[];
  failedKeys: string[];
}
```

### 7.3 Eventos

```ts
export type EquipSlot = 'muzzle' | 'optic' | 'underbarrel' | 'magazine';
export type ContainerId = 'stash' | 'backpack';

export interface GameEventMap {
  'state:snapshot': GameState;
  'catalog:status': CatalogStatus;
  'catalog:loaded': CatalogReport;

  'debug:setAimAngle': { angle: number };
  'debug:setWeightRatio': { ratio: number };
  'debug:setMarkers': { enabled: boolean };
  'debug:selectAsset': { key: string | null };
  'debug:resetRoom': undefined;

  // Reservados para etapas futuras; declarados agora para fixar o contrato.
  'cmd:startRun': undefined;
  'cmd:equip': { slot: EquipSlot; assetKey: string };
  'cmd:useConsumable': { itemKey: string };
  'cmd:moveItem': { from: ContainerId; to: ContainerId; index: number };
}
```

### 7.4 API do bus

- `TypedEventBus<M>` com `on`, `once`, `off`, `emit`, `clear`.
- `on` retorna uma função de unsubscribe.
- Nenhum `any` na API pública; casts internos ficam confinados ao bus.
- `GameBus` envolve o bus e mantém:
  - `lastSnapshot: GameState | null` + `getSnapshot()`.
  - `lastCatalog: CatalogReport | null` + `getCatalog()`.
  - `lastCatalogStatus: CatalogStatus | null` + `getCatalogStatus()`.
- `publishState`, `publishCatalog`, `publishCatalogStatus` atualizam o retido e emitem.
- React usa os valores retidos no primeiro render, evitando perder eventos quando monta depois do Phaser.
- Cleanup: hooks React retornam unsubscribe; cenas removem listeners no `shutdown`.

### 7.5 Tabela de eventos

| Evento | Direção | Payload | Frequência | Dono |
|---|---|---|---|---|
| `catalog:status` | Phaser → React | `CatalogStatus` | boot e mudanças | `BootScene` / `createGame` |
| `catalog:loaded` | Phaser → React | `CatalogReport` | boot | `BootScene` |
| `state:snapshot` | Phaser → React | `GameState` | 10 Hz | `StatePublisher` |
| `debug:setAimAngle` | React → Phaser | `{ angle }` | interação | `LabScene` |
| `debug:setWeightRatio` | React → Phaser | `{ ratio }` | interação | `LabScene` / `TestRoomScene` |
| `debug:setMarkers` | React → Phaser | `{ enabled }` | interação | `LabScene` |
| `debug:selectAsset` | React → Phaser | `{ key }` | interação | `LabScene` |
| `debug:resetRoom` | React → Phaser | `undefined` | interação | ambas as cenas |
| `cmd:*` | React → Phaser | vários | futuro | sem handler na Etapa 1 |

### 7.6 Regra de desacoplamento

- `src/ui/**` não importa `src/game/scenes/**`, `src/game/entities/**` nem `src/game/systems/**`.
- A única ponte é `createGame` em `src/game/main.ts` e `gameBus` em `src/shared/gameBus.ts`.
- O React nunca chama métodos de cena; emite comandos no bus.
- O Phaser nunca importa React.

---

## 8. Loader, validação e fallback

### 8.1 Fluxo de boot

```text
React
  └── PhaserCanvas
        └── createGame(mode, parent)
              ├── gameBus.publishCatalogStatus({ state: 'loading' })
              ├── loadCatalogOnce()
              │     ├── fetch(`${BASE_URL}assets/asset_catalog.json`)
              │     └── validateCatalog(json)
              ├── monta GameBootData { catalog, fallbackKeys, availableKeys }
              ├── new Phaser.Game(config)
              └── BootScene
                    ├── preload: enfileira só availableKeys
                    ├── create: cria fallback para fallbackKeys + failedKeys
                    ├── publica catalog:loaded / catalog:status('ready')
                    └── scene.start(mode === 'lab' ? Lab : TestRoom)
```

- `loadCatalogOnce()` memoiza a promise; em caso de erro, limpa o cache para permitir retry.
- Se o catálogo não carregar, `createGame` rejeita; `PhaserCanvas` mostra `ErrorPanel`.
- Se um PNG `available: true` falhar, o jogo continua com fallback e o erro é reportado em `failedKeys`.
- `available: false` não gera requisição de imagem; o fallback é criado direto.

### 8.2 Validação

`validateCatalog(input: unknown): AssetCatalog` deve falhar com mensagem contendo o caminho do campo, por exemplo:

```text
assets.char_operator_head.pivot.x: deve estar entre 0 e width
```

Checagens mínimas:

- Raiz objeto; `version` string; `grid` com `tileSize`/`characterHeight` inteiros positivos e `unit: 'px'`.
- `assets` objeto não vazio.
- `key` igual à chave do mapa.
- `category` no enum.
- `path` string, sem `/` inicial, sem `..`, terminando em `.png`.
- `width`/`height` inteiros positivos.
- `pivot` dentro de `[0, width] × [0, height]`.
- `sockets` objeto; cada ponto dentro dos limites; nomes não vazios.
- `fallback.shape` no enum; `fallback.color` `#RRGGBB`; `label` opcional.
- `available` boolean.
- `tags` array de strings.

### 8.3 FallbackFactory

`createFallbackTexture(scene, entry)`:

- Se `scene.textures.exists(entry.key)`, não recria.
- Cria `Graphics` em memória, desenha a forma e chama `generateTexture(key, width, height)`.
- `rect`: retângulo com inset de 1 px, contorno escuro.
- `capsule`: retângulo arredondado com raio `min(w,h)/2`.
- `circle`: círculo central.
- `weapon`: corpo retangular + cano + carregador, na cor da entrada.
- `tile_*`: adiciona linhas de grade internas para leitura visual.
- `label` é metadado para UI/lab; não é desenhado na textura.

### 8.4 Resolução de URL

```ts
const publicBase = new URL(import.meta.env.BASE_URL, window.location.href);
export const catalogUrl = new URL('assets/asset_catalog.json', publicBase).toString();
export const assetUrl = (path: string) => new URL(path, publicBase).toString();
```

Isso funciona em dev (`/`) e no build com `base: './'` (Itch/subpath).

---

## 9. Personagem, locomoção e mira

### 9.1 Dimensões e sockets

| Parte | Tamanho | Pivot | Sockets |
|---|---:|---|---|
| `head` | 24×26 | 12,26 | `neck` 12,26 |
| `torso` | 37×38 | 18.5,38 | `neck` 18.5,0; `shoulder` 29.6,8; `back` 0,38; `hip` 18.5,38 |
| `backpack` | 26×35 | 13,34 | `back` 26,34 |
| `arm_upper` | 24×10 | 0.8,5.2 | `shoulder` 0.8,5.2; `elbow` 24,5.2 |
| `arm_lower` | 21×10 | 0.8,4.8 | `elbow` 0.8,4.8; `hand` 21,4.8 |
| `leg_upper` | 14×27 | 7,2 | `hip` 7,2; `knee` 7,27 |
| `leg_lower` | 14×27 | 7,2 | `knee` 7,2; `foot` 7,27 |
| `weapon_smg` | 58×26 | 14.5,18 | `grip` 14.5,18; `muzzle` 56,8; `optic` 26,3; `underbarrel` 37,16; `magazine` 22,19 |

> Valores finais do R6 (substituem os do R1): o operador montado tem **114 px** (~**4,38 cabeças** de 26 px), com `HIP_Y = -50`, `LEG_STANCE_X = 6` e pés visuais em `y=0`. A corrente de sockets `hip`/`knee`/`foot` fecha 50 px abaixo do quadril; o tronco soma 38 px e a cabeça, 26 px (50 + 38 + 26 = 114). O socket `torso.back` fica em `(0,38)` e o `backpack.back` em `(26,34)`, de modo que a mochila aparece atrás do torso. O `neck` do torso fica no topo da imagem (`18.5,0`) e o `back` na base; a mochila não usa offsets mágicos.

- O braço é desenhado na horizontal (ombro à esquerda, mão à direita); em idle, gira para ~80° e parece caído.
- As pernas são desenhadas na vertical (quadril no topo, pé embaixo).
- A arma é desenhada na horizontal; em repouso aponta para a direita.
- O rig usa os sockets para posicionar; não usar offsets mágicos para encaixe.

### 9.2 Locomoção procedural

- `runPhase += (|vx| / 120) * dt * 2π`; a 360 px/s, ~3 ciclos/s.
- Perna: `legUpper.rotation = sin(runPhase) * 30°`; `legLower.rotation = max(0, -sin(runPhase + 0.4)) * 35°`.
- Braço: pequeno contra-balanço quando não está mirando; na mira, o braço segue o cursor e o contra-balanço é reduzido.
- Tronco: `tilt = clamp(vx / 360 * 6°, -6°, 6°) + weightTilt`; `weightTilt = weightRatio * 4°`.
- Cabeça: `head.rotation = -torso.rotation * 0.5` + inclinação de mira opcional.
- Idle: respiração senoidal de 0,5 px no torso e 0,3 px na cabeça.
- Pulo: pernas recolhidas (`legUpper -20°`, `legLower 35°`), braço levemente erguido.
- Queda: pernas estendidas, tronco levemente para trás.
- Agachamento: `rigBody.scaleY = 0.68`, collider 77 px, velocidade 50%; pose estilizada (squash), refinável depois.

### 9.3 Movimento

| Parâmetro | Valor |
|---|---|
| Velocidade base de corrida | 360 px/s |
| Aceleração no chão | 3000 px/s² |
| Aceleração no ar | 1800 px/s² |
| Atrito no chão | 2400 px/s² |
| Pulo | -1050 px/s (altura aprox. 250 px) |
| Corte do pulo ao soltar | 0,55 |
| Gravidade | 2200 px/s² |
| Coyote time | 100 ms |
| Jump buffer | 120 ms |
| Velocidade máxima de queda | 1400 px/s |
| Altura do collider | 112 px (77 agachado) |
| Largura do collider | 22 px |

- `A/D` movem; `W/Espaço` pulam; `S` agacha; `Backspace` reseta a sala.
- `S` não atravessa plataformas nesta etapa (drop-through fica para depois).
- Se o jogador tentar levantar sob um teto baixo, permanece agachado até haver espaço.

### 9.4 Faixas de peso

| `weightRatio` | Velocidade | Pulo | Grapple | Inclinação extra |
|---|---:|---:|---|---:|
| `< 0,50` | 100% | 100% | sim | 0° |
| `0,50–0,85` | 85% | 92% | sim | 2° |
| `0,85–1,00` | 65% | 78% | sim | 4° |
| `> 1,00` | 45% (caminhada) | 65% | não | 6° |

- A sala de teste usa `0,5`; o lab tem slider `0–1,2`.
- O HUD mostra a faixa e o peso em kg (`ratio * 40 kg`, máximo 40 kg).

---

## 10. Grappling hook

### 10.1 Parâmetros

| Parâmetro | Valor |
|---|---|
| Alcance máximo | **1024 px** |
| Comprimento mínimo da corda | 160 px |
| Balanço horizontal | `A/D` aplicam 780 px/s² no corpo enquanto ancorado |
| Controle da corda | roda do mouse, `0,55 px` por unidade de `deltaY` (scroll para cima recolhe; para baixo solta) |
| Auto-reel | nenhum; a corda só muda pela roda |
| Cooldown após soltar | 150 ms |
| Input de engate | botão direito ou `E`, em modo **toggle**: pressionar ancora |
| Botão/tecla solto | a corda permanece; `A/D` e a roda continuam ativos |
| Soltura | novo clique/pressão de RMB/E solta sem reancorar; `Espaço` solta e aplica o pulo |
| Raycast | **direcional** da mão até o primeiro sólido na direção do mouse, com raio fixo de 1024 px |
| Superfícies | qualquer retângulo sólido da sala |
| Peso | bloqueado se `weightRatio > 1,0` |

### 10.2 Fluxo

1. No input pressionado, calcular a origem no socket `hand` e a direção normalizada até `pointer.worldX/worldY`.
2. Estender o raio nessa direção por `GRAPPLE.maxRange = 1024` px, independentemente da distância do cursor. O cursor pode estar no vazio antes ou depois do sólido; o que importa é a direção da mira.
3. Fazer raycast contra a lista de retângulos sólidos; escolher a **primeira** interseção ao longo do raio.
4. Se não houver interseção dentro de 1024 px (ou se o peso bloquear o engate), falhar e mostrar feedback curto no HUD.
5. `anchor = ponto de interseção`; `ropeLength = clamp(distância dos pés, 160, 1024)`; fase `attached`.
6. O botão/tecla pode ser solto: a corda permanece presa e a fase continua `attached` (com `reeling` apenas como feedback visual de 120 ms após a roda).
7. Enquanto ancorado, independentemente do botão:
   - a roda ajusta `ropeLength` em `deltaY * 0,55`, sempre dentro de `[160, 1024]`; não existe recolhimento automático;
   - `A/D` somam `780 px/s²` ao eixo horizontal para bombear o balanço;
   - `Espaço` solta a corda e aplica o pulo normal (`-1050 * jumpMultiplier`), consumido pelo `LocomotionSystem`.
8. Um segundo clique/pressão de RMB/E solta a corda sem reancorar no mesmo input: fase `cooldown` por 150 ms e depois `idle`.
9. Se `distância > ropeLength`, corrigir a posição para a circunferência e projetar a velocidade na tangente:

```text
nx = (anchor.x - player.x) / dist
ny = (anchor.y - player.y) / dist
player.x = anchor.x - nx * ropeLength
player.y = anchor.y - ny * ropeLength
radial = vx * nx + vy * ny
se radial < 0: vx -= radial * nx; vy -= radial * ny
```

10. Aplicar um damping pequeno (0,995) para evitar oscilação infinita.
11. Ao soltar (segundo clique ou pulo), fase `cooldown` até `time + 150 ms`; depois `idle`.
12. Desenhar a corda com `Graphics`: linha ciano de 2 px, leve curvatura (sag) e âncora de 4 px.

> A correção do passo 9 é validada por varredura contínua do collider contra os sólidos (segmento contra retângulo expandido), não por um número fixo de amostras. Isso impede que um delta grande de roda atravesse uma viga fina de 16 px sem alterar o feel do balanço.

### 10.3 Integração com o rig

- A corda parte da posição world do socket `hand` do braço.
- Se o rig ainda não estiver pronto no primeiro frame, usar o ombro como fallback.
- A corda não altera a rotação do braço; o braço continua mirando no cursor.
- O estado `grapple` é publicado no `GameState`.

### 10.4 Aceite

- Atravessar o vão de 480 px da sala de teste.
- Engatar em alvos entre 640 e **1024 px**.
- Clicar no vazio com um sólido na direção da mira: o gancho ancora no **primeiro sólido** do raio, mesmo sem o cursor sobre ele.
- Mirar um alvo a ~900 px: ancora; mirar além de 1024 px: permanece `IDLE` e mostra feedback.
- Soltar o botão/tecla e continuar `ATTACHED`; recolher no poço vertical de ~600 px usando a roda.
- Bombear o balanço com `A/D` com o botão solto.
- Soltar com um segundo clique: a corda vai para `COOLDOWN`/`IDLE` sem reancorar no mesmo input.
- Pular ancorado: `Espaço` solta a corda e aplica o impulso; depois do cooldown, é possível reancorar.
- Soltar no meio do balanço sem teletransportar/tunelar.
- Com `weightRatio > 1,0`, o grapple não engata.

---

## 11. Rotas, cenas e UI

### 11.1 Rotas

- `/` → `TestRoomScene` + `DebugHud`.
- `/?lab=1` → `LabScene` + `AssetLabOverlay`.
- Sem react-router. `resolveMode(search)` em `src/shared/routes.ts`:

```ts
export type GameMode = 'test' | 'lab';
export function resolveMode(search: string): GameMode {
  return new URLSearchParams(search).get('lab') === '1' ? 'lab' : 'test';
}
```

### 11.2 App e canvas

- `App.tsx` resolve o modo e monta:
  - `PhaserCanvas mode={mode}`
  - overlay (`DebugHud` ou `AssetLabOverlay`)
- `PhaserCanvas`:
  - cria o jogo em `useEffect` com `createGame(mode, container)`;
  - mostra `LoadingScreen` durante o boot;
  - mostra `ErrorPanel` se o catálogo falhar;
  - `cancelled` flag para StrictMode;
  - cleanup `game.destroy(true)`.
- O canvas ocupa a tela; overlays são absolutos e `pointer-events-none`, com painéis interativos `pointer-events-auto`.

### 11.2.1 Tema visual (Tailwind 4)

| Token | Valor | Uso |
|---|---|---|
| `--color-void` | `#080a09` | fundo do app |
| `--color-panel` | `#101513` | painéis |
| `--color-panel-2` | `#161d1a` | cards/hover |
| `--color-line` | `#2a3531` | bordas |
| `--color-ink` | `#c8d0c4` | texto principal |
| `--color-muted` | `#7d8a80` | texto secundário |
| `--color-amber` | `#d9a441` | alerta/fogo/energia |
| `--color-cyan` | `#4fd1c5` | high-tech/grapple/extração |
| `--color-rust` | `#b84a3a` | perigo/erro |
| `--color-olive` | `#7f9f6a` | saúde/ok |

- Fonte monoespaçada do sistema (`ui-monospace`, `SFMono-Regular`, Menlo, Consolas).
- Painéis com borda de 1 px, cantos de 2 px, labels em maiúsculas e `letter-spacing` leve.
- Sem gradientes chamativos; contraste alto e leitura rápida.
- Ícones/barras em SVG inline; nenhum PNG de UI.

### 11.3 HUD de debug

Conteúdo mínimo:

- Identificação: `OPERATOR // TEST RIG` e badge `MOCK`.
- HP e stamina como barras (valores fixos 100/100).
- Peso: barra 0–100% + faixa + kg.
- Munição: `30 / 120`.
- FPS, coordenadas, velocidade, `grounded`, `crouching`, ângulo da mira, fase do grapple (incluindo `reeling` enquanto a roda ajusta a corda).
- Desengate: linha `JUMP` com `DETACH` quando a corda está presa; `—` quando solta.
- Alcance: linha `ALCANCE` com `1024 px` (label estático e informativo do HUD; o valor real é `GRAPPLE.maxRange`).
- Status do catálogo: `12/12 fallback` ou `X loaded / Y fallback`.
- Controles: `A/D correr/balanço`, `SCROLL corda`, `ESPAÇO pular / soltar corda`, `RMB/E grapple / soltar`, `S agachar`, `Backspace reset`.
- Botão `RESET` que emite `debug:resetRoom`.

### 11.4 Asset Lab

Layout (canvas 1920×1080):

| Área | Retângulo / posição |
|---|---|
| Overlay esquerdo (catálogo) | `x=24..404`, `y=24..1056` |
| Personagem montado | root em `(760, 860)`, escala 2× (288 px de altura) |
| Preview do asset selecionado | centro em `(1380, 700)`, escala 2,5× |
| Overlay direito (controles/metadados) | `x=1576..1896`, `y=24..1056` |
| Legenda de marcadores | rodapé do canvas, `y=1010` |

- Fundo escuro com grade.
- Personagem montado no centro-esquerda, sobre um pedestal.
- Overlay React à esquerda: grade do catálogo (12 cards, scroll).
- Overlay React à direita: controles e metadados.
- Preview do asset selecionado entre o rig e o painel direito, com pivot/sockets.

Controles:

- Slider de ângulo da mira (`-180..180`), padrão `0`.
- Slider de peso (`0..1.2`), padrão `0.5`.
- Toggle de marcadores.
- Clique em um card seleciona o asset.
- Botão `RESET VIEW` emite `debug:resetRoom`.

Marcadores:

- Pivot: círculo amarelo, raio 5 px, label `P`.
- Sockets: quadrados ciano, 6 px, label com o nome.
- Escala dos marcadores acompanha o zoom do lab.
- O preview do asset selecionado usa o mesmo esquema.

Grade do catálogo:

- Card com `key`, `category`, `width×height`, status `FALLBACK`/`LOADED` e um swatch da cor de fallback.
- Se `available: false`, badge `FALLBACK`.
- Se `available: true` e textura carregada, badge `LOADED`.
- Se `available: true` e falhou, badge `FAILED`.
- A grade lê `CatalogReport` retido no `GameBus`, então funciona mesmo se o React montar depois do boot.

---

## 12. Sala de teste assimétrica

### 12.1 Mundo

- Tamanho: 3840 × 2160 px (80 × 45 tiles).
- Câmera com bounds 0..3840 / 0..2160, follow com lerp 0.12 e deadzone 320×180.
- Chão, paredes e plataformas usam `tile_industrial_floor`, `tile_industrial_wall` e `tile_metal_platform` como `TileSprite` + corpo estático. Com `available:false`, são texturas de fallback.
- Fundo: retângulos e linhas em `Graphics`, com scrollFactor 0.2/0.4; sem assets.

### 12.2 Layout

```text
y=0
┌──────────────────────────────────────────────────────────────┐
│                                                              │
│   [viga do vão 1200..1680, y=960]                            │
│                         [viga 2640..2880, y=600]             │
│                         [alto 2880..3600, y=800]             │
│                                                              │
│   [2160..2640, y=1200]                                       │
│                                                              │
│   [1680..2160, y=1440]        [vão 480 px]                   │
│   [720..1200, y=1440]                                        │
│                                                              │
│   [spawn 240..960, y=1680]                                   │
│                         [túnel: teto 1872..1920, piso 2016]  │
│   [pit: chão 2016 sob o vão]                                 │
└──────────────────────────────────────────────────────────────┘
```

Coordenadas de referência:

| Elemento | Retângulo |
|---|---|
| Chão | `0, 2016, 3840, 144` |
| Parede esquerda | `0, 0, 48, 2160` |
| Parede direita | `3792, 0, 48, 2160` |
| Spawn | `240, 1680, 720, 48` |
| Plataforma 2 | `720, 1440, 480, 48` |
| Viga do vão | `1200, 960, 480, 48` |
| Plataforma 3 | `1680, 1440, 480, 48` |
| Plataforma 4 | `2160, 1200, 480, 48` |
| Viga do poço | `2640, 600, 240, 16` |
| Plataforma alta | `2880, 800, 720, 48` |
| Teto do túnel | `2880, 1872, 720, 48` |
| Caixote decorativo | `600, 1632, 48, 48` |

O “pit” é o vão entre as plataformas 2 e 3; o fundo é o chão em `y=2016`.

Âncoras visuais de grapple (dicas; o raycast aceita qualquer sólido):

- `(1440, 1008)` — face inferior da viga do vão.
- `(2760, 616)` — face inferior da viga do poço.
- `(1680, 1480)` — borda da plataforma 3 para sair do pit.

### 12.3 Spawn e reset

- Spawn: pés em `(480, 1680)`.
- Reset (`Backspace` ou `debug:resetRoom`): reposiciona o player, zera velocidade, solta grapple, centraliza a câmera.

### 12.4 Aceite da sala

- Correr e pular entre spawn e plataforma 2.
- Atravessar o vão de 480 px com grapple.
- Recolher no poço até o topo.
- Passar pelo túnel de 96 px agachado.
- Cair no pit e sair com grapple.
- Mirar 360° e ver o braço/arma fliparem aos ±90°.
- Nenhum erro fatal no console; todos os tiles são fallback.

---

## 13. Fatiamento para subagentes

### 13.1 Visão geral

```text
WP1 (Fundação)
  └── WP2 (Catálogo + Loader + Lab)
        └── WP3 (Rig + Física + Grapple + Sala de Teste)
              └── WP4 (QA/Integração)
```

- WP1 é pré-requisito de todos.
- WP2 e WP3 são independentes em propriedade de arquivos, mas a execução é **sequencial** porque o WP3 consome o catálogo/loader entregues pelo WP2.
- WP2 usa o stub de rig do WP1 no lab; o WP3 substitui esse stub pela implementação real.
- WP4 roda depois do WP3 e faz a integração/validação.
- O orquestrador faz a validação final após o WP4.

### 13.2 Propriedade de arquivos e stubs

| Arquivo | WP1 | WP2 | WP3 | WP4 |
|---|---|---|---|---|
| Configs da raiz, `src/main.tsx`, `src/index.css` | cria | — | — | corrige se necessário |
| `src/shared/**` | cria | — | — | corrige |
| `src/game/config.ts`, `src/game/main.ts` | cria | — | — | corrige |
| `src/game/assets/bootstrap.ts` | stub | **implementa** | — | corrige |
| `src/game/assets/catalogValidator.ts` | stub | **implementa** | — | corrige |
| `src/game/assets/catalogLoader.ts` | stub | **implementa** | — | corrige |
| `src/game/assets/fallbackFactory.ts` | stub | **implementa** | — | corrige |
| `public/assets/asset_catalog.json` | — | **cria** | — | valida |
| `src/game/scenes/BootScene.ts` | stub | **implementa** | — | corrige |
| `src/game/scenes/LabScene.ts` | stub | **implementa** | — | corrige |
| `src/game/scenes/TestRoomScene.ts` | stub | — | **implementa** | corrige |
| `src/game/entities/rig/rigTypes.ts` | **cria** (`IRigPreview`) | usa | usa | corrige |
| `src/game/entities/rig/rigPreviewFactory.ts` | stub | usa | **implementa** | corrige |
| `src/game/entities/Player.ts`, `PlayerRig.ts`, `rig/rigMath.ts` | — | — | **cria** | corrige |
| `src/game/systems/**` | — | — | **cria** | corrige |
| `src/ui/App.tsx`, `PhaserCanvas`, `LoadingScreen`, `ErrorPanel` | cria | — | — | corrige |
| `src/ui/hud/DebugHud.tsx`, `Meter.tsx` | placeholder | — | **implementa** | corrige |
| `src/ui/lab/**` | placeholder | **implementa** | usa | corrige |
| `src/ui/hooks/**` | cria | ajusta se necessário | — | corrige |
| `tests/eventBus.test.ts`, `routes.test.ts` | cria | — | — | mantém |
| `tests/catalogValidator.test.ts` | — | **cria** | — | mantém |
| `tests/rigMath.test.ts`, `weightSystem.test.ts` | — | — | **cria** | mantém |

**Regra:** cada subagente só edita os arquivos marcados como seus. Se precisar mudar um arquivo de outro pacote, deve parar e reportar ao orquestrador; não editar.

### 13.3 WP1 — Fundação, scaffolding, contratos e Event Bus

**Objetivo:** deixar o projeto compilando com as duas rotas em modo placeholder, todos os tipos/contratos compartilhados e o Event Bus testado.

**Arquivos principais:**

- Root: `package.json`, `package-lock.json`, `index.html`, `vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`, `.gitignore`.
- `src/main.tsx`, `src/index.css`, `src/vite-env.d.ts`.
- `src/shared/*`: `assets.ts`, `eventBus.ts`, `events.ts`, `gameBus.ts`, `math.ts`, `routes.ts`, `state.ts`.
- `src/game/main.ts`, `src/game/config.ts`.
- Stubs: `src/game/assets/bootstrap.ts`, `catalogValidator.ts`, `catalogLoader.ts`, `fallbackFactory.ts`; `src/game/scenes/BootScene.ts`, `TestRoomScene.ts`, `LabScene.ts`; `src/game/entities/rig/rigTypes.ts` (interface) e `rigPreviewFactory.ts` (stub).
- `src/ui/App.tsx`, `src/ui/components/PhaserCanvas.tsx`, `LoadingScreen.tsx`, `ErrorPanel.tsx`, `src/ui/hooks/useGameState.ts`, `useCatalog.ts`.
- Placeholders: `src/ui/hud/DebugHud.tsx`, `src/ui/lab/AssetLabOverlay.tsx`.
- `tests/eventBus.test.ts`, `tests/routes.test.ts`.

**Contratos que o WP1 deve fixar:**

- `GameEventMap`, `GameState`, `PlayerState`, `RunState`, `CatalogStatus`, `CatalogReport`.
- `AssetCatalog`, `AssetEntry`, `Point`, `FallbackShape`, `AssetCategory`.
- `GameMode`, `SceneKeys`, `resolveMode`.
- `IRigPreview` (em `src/game/entities/rig/rigTypes.ts`):
  ```ts
  export interface IRigPreview {
    root: Phaser.GameObjects.Container;
    setAim(angle: number, facing: Facing): void;
    setWeightRatio(ratio: number): void;
    setMarkersVisible(visible: boolean): void;
    setSelectedAsset(key: string | null): void;
    update(time: number, delta: number): void;
    destroy(): void;
  }
  ```
- `RigPreviewFactory`: `(scene, catalog) => IRigPreview`.
- `GameBootData`: `{ catalog, fallbackKeys, availableKeys }`.
- `createGame(mode, parent): Promise<Phaser.Game>`.
- `loadGameData(): Promise<GameBootData>` (stub no WP1; real no WP2).

**Aceite do WP1:**

- [ ] `npm install` conclui e gera lockfile.
- [ ] `npm run typecheck` passa.
- [ ] `npm run test:run` passa (Event Bus e rotas).
- [ ] `npm run build` passa.
- [ ] `npm run dev`: `/` e `/?lab=1` mostram o shell placeholder.
- [ ] `?lab=1` seleciona o modo lab sem router.
- [ ] `src/ui/**` não importa cenas/entidades/sistemas do Phaser.
- [ ] O Event Bus mantém snapshot e notifica unsubscribe corretamente.

### 13.4 WP2 — Catálogo, loader, fallback e Asset Lab

**Objetivo:** implementar o contrato do catálogo, o boot com fallback 100% e o lab com grade, preview e marcadores.

**Arquivos principais:**

- `public/assets/asset_catalog.json` (JSON da seção 6.3).
- `src/game/assets/bootstrap.ts`, `catalogValidator.ts`, `catalogLoader.ts`, `fallbackFactory.ts`.
- `src/game/scenes/BootScene.ts` (substitui o stub).
- `src/game/scenes/LabScene.ts` (substitui o stub).
- `src/ui/lab/AssetLabOverlay.tsx`, `CatalogGrid.tsx`, `CatalogCard.tsx` (substituem placeholders).
- `src/ui/hooks/useCatalog.ts` (ajuste se necessário).
- `tests/catalogValidator.test.ts`.

**Dependências:**

- Usa `IRigPreview`/`RigPreviewFactory` do WP1. Até o WP3 entregar o rig real, o stub do WP1 deve desenhar um manequim simples para o lab não quebrar.
- Não editar `PlayerRig.ts` nem `TestRoomScene.ts`.

**Aceite do WP2:**

- [ ] JSON valida; 12 entradas; todas `available:false`.
- [ ] Boot carrega o catálogo; 12 fallbacks são criados; **zero requisições de PNG**.
- [ ] `catalog:status` e `catalog:loaded` são publicados e retidos no `GameBus`.
- [ ] `/?lab=1` mostra a grade com 12 cards, status `FALLBACK` e swatch.
- [ ] Clicar em um card emite `debug:selectAsset`; o preview do asset aparece com pivot/sockets.
- [ ] Toggle de marcadores funciona no preview do asset selecionado; o rig stub do WP1 pode exibir marcadores simples, e o WP3 habilita os marcadores no rig real.
- [ ] Sliders de ângulo/peso emitem os eventos corretos.
- [ ] `npm run typecheck`, `npm run test:run` e `npm run build` passam.

### 13.5 WP3 — Rig, física, mira, grappling e sala de teste

**Objetivo:** implementar o personagem modular, a locomoção, a mira, o grappling e a sala de teste; substituir o stub do rig no lab.

**Arquivos principais:**

- `src/game/entities/Player.ts`, `PlayerRig.ts`, `rig/rigMath.ts`, `rig/rigPreviewFactory.ts`.
- `src/game/systems/LocomotionSystem.ts`, `AimSystem.ts`, `GrappleSystem.ts`, `WeightSystem.ts`, `StatePublisher.ts`.
- `src/game/scenes/TestRoomScene.ts` (substitui o stub).
- `src/ui/hud/DebugHud.tsx`, `Meter.tsx` (substituem placeholders).
- `tests/rigMath.test.ts`, `tests/weightSystem.test.ts`.

**Dependências:**

- Usa o catálogo/loader do WP2 para obter as texturas (fallback ou PNG).
- Usa `IRigPreview` do WP1; implementa a factory real.
- Não editar `LabScene.ts`, `AssetLabOverlay.tsx`, `BootScene.ts` nem o JSON.

**Aceite do WP3:**

- [ ] Personagem montado com as 7 partes; sem offsets mágicos; usa pivot/sockets.
- [ ] Idle, corrida, pulo, queda e agachamento funcionam.
- [ ] Mira segue o cursor em 360°; braço+arma flipam aos ±90°; arma encaixa no `hand`.
- [ ] Grapple engata, balança, recolhe e solta; cooldown; bloqueio acima de 100% de peso.
- [ ] Faixas de peso afetam velocidade, pulo e inclinação.
- [ ] Sala de teste: vão de 480 px, poço vertical, túnel de 96 px, pit com recuperação.
- [ ] Câmera segue com bounds; reset funciona.
- [ ] HUD atualiza a 10 Hz via Event Bus.
- [ ] Lab mostra o rig real; sliders de mira/peso e toggle de marcadores funcionam.
- [ ] `npm run typecheck`, `npm run test:run` e `npm run build` passam.

### 13.6 WP4 — QA, integração e validação final

**Objetivo:** rodar a suíte completa, corrigir problemas de integração entre WP1–WP3 e provar as duas rotas no build.

**Arquivos:** qualquer arquivo do projeto, exceto documentos protegidos e território de arte. O WP4 deve preferir correções mínimas e reportar cada arquivo tocado.

**Aceite do WP4:**

- [ ] `npm ci` (ou `npm install` se o lockfile ainda não existir) conclui.
- [ ] `npm run typecheck` passa sem erros.
- [ ] `npm run test:run` passa.
- [ ] `npm run build` passa.
- [ ] `npm run preview`: `/` e `/?lab=1` abrem sem erro fatal.
- [ ] Console do navegador sem erros não tratados; sem texturas faltando de forma fatal.
- [ ] `/` é jogável com fallback; `/?lab=1` mostra rig, grade, marcadores e controles.
- [ ] `public/assets/` contém apenas `asset_catalog.json`; nenhum PNG, script ou pasta de arte.
- [ ] Nenhum import direto de cena no React.
- [ ] Relatório final com comandos, resultados e riscos remanescentes.

### 13.7 Prompt padrão dos subagentes

Cada subagente deve receber um prompt com este conteúdo (adaptado ao pacote):

```text
Você é o Subagente {N} do projeto Side Extraction, responsável pelo pacote {WPn}.

Leia integralmente, nesta ordem, antes de escrever qualquer código:
1. ./agents.md
2. ./docs/especificacao-tecnica.md
3. ./docs/plano_implementacao_etapa_1.md

Contexto adicional permitido: ./docs/gdd-preliminar.md (protegido, somente leitura).

Regras:
- Use os caminhos reais do checkout. Não renomeie arquivos.
- Não edite ./docs/gdd-preliminar.md nem ./docs/especificacao-tecnica.md.
- Não crie nem altere ./art-raw/ ou ./scripts/assets/; não gere imagens.
- Não crie PNGs em ./public/assets/; só o catálogo JSON é permitido no bootstrap.
- Atue apenas nos arquivos do seu pacote (lista abaixo). Se precisar de outro arquivo,
  pare e reporte ao orquestrador.
- TypeScript strict, sem `any` na API pública.
- React não acessa cenas do Phaser; use o Event Bus.
- Rode os comandos de aceite do seu pacote antes de finalizar.

Arquivos do seu pacote:
{lista}

Critérios de aceite:
{checklist do WP}

Ao final, reporte:
- arquivos criados/alterados;
- comandos executados e resultados;
- o que ficou pendente ou precisa de integração;
- riscos técnicos encontrados.
```

**Modelo:** `opencode-go/deepseek-v4.1-flash`, reasoning `max`.
**Fallback:** se a variante `max` não existir, usar `high`; se o modelo não existir, parar e reportar. Não trocar silenciosamente.

---

## 14. Ordem de execução e integração

1. **WP1** roda sozinho. O orquestrador valida `typecheck`, `test`, `build` e as rotas placeholder.
2. **WP2** roda em seguida: catálogo, loader, fallback e lab com o rig stub do WP1.
3. **WP3** roda em seguida: rig real, física, mira, grappling e sala de teste; substitui o stub no lab.
4. O orquestrador faz uma inspeção intermediária: confirma que WP2 e WP3 não invadiram arquivos um do outro.
5. **WP4** roda com todos os arquivos integrados e corrige apenas o necessário.
6. O orquestrador roda a validação final:
   - `npm run typecheck`
   - `npm run test:run`
   - `npm run build`
   - `npm run preview` + abertura de `/` e `/?lab=1`
   - inspeção visual do lab e da sala de teste
7. Se algo falhar, o orquestrador devolve ao subagente responsável com o erro exato; não corrige código por conta própria, salvo ajuste trivial de integração autorizado.

---

## 15. Critérios de aceite globais

### 15.1 Build e testes

- [ ] `npm run typecheck` sem erros.
- [ ] `npm run test:run` sem falhas.
- [ ] `npm run build` sem erros.
- [ ] `npm run preview` serve as duas rotas.

### 15.2 Rota `/`

- [ ] Sala assimétrica carrega só com fallbacks.
- [ ] Corrida, pulo, coyote, buffer e agachamento funcionam.
- [ ] Mira 360° e flip aos ±90° funcionam.
- [ ] Grapple engata, balança, recolhe e solta.
- [ ] Câmera segue e respeita bounds.
- [ ] HUD mostra estado via Event Bus.
- [ ] Reset funciona.

### 15.3 Rota `/?lab=1`

- [ ] Personagem montado com as 7 partes.
- [ ] Arma gira e encaixa no `hand`.
- [ ] Marcadores de pivot/sockets aparecem e podem ser ocultados.
- [ ] Grade do catálogo mostra as 12 entradas e o status.
- [ ] Sliders de mira e peso funcionam.
- [ ] Preview do asset selecionado mostra pivot/sockets.
- [ ] Layout legível em 1920×1080 e em janela menor via `Scale.FIT`.

### 15.4 Arquitetura

- [ ] React não importa cenas/entidades/sistemas do Phaser.
- [ ] Todo estado chega por `gameBus`.
- [ ] Catálogo é a única fonte de dimensões/pivot/sockets.
- [ ] Nenhum PNG é obrigatório.
- [ ] Nenhum arquivo de arte/script de imagem foi criado.

---

## 16. Riscos e mitigação

| Risco | Mitigação |
|---|---|
| Tailwind 4/Vite 7 incompatíveis no ambiente | Parar e reportar; não misturar com Tailwind 3 sem autorização. |
| Phaser 3.90 + TS strict com tipos de terceiros | `skipLibCheck: true`; manter strict no código do projeto. |
| StrictMode cria dois jogos | Flag `cancelled` + `game.destroy(true)` + `loadCatalogOnce`. |
| Evento perdido porque React monta depois | `GameBus` retém snapshot, catálogo e status. |
| Loader falha e derruba a cena | `available:false` evita requisições; `available:true` com erro cai em fallback e reporta. |
| Mira com `scaleX` erra o pivô | Usar `setOrigin(pivot/width, pivot/height)` e a matemática da seção 5.5. |
| Corda tunela/puxa para dentro da parede | Correção rígida + projeção de velocidade + damping; testar no vão/poço. |
| `base: './'` quebra caminhos no Itch | `publicBase` com `import.meta.env.BASE_URL`; nunca usar `/assets/...` absoluto. |
| WP2 e WP3 conflitam | Execução sequencial + propriedade de arquivos da seção 13.2. |
| Modelo `max` indisponível | Fallback para `high`; reportar. |
| Agachamento squash distorce o rig | Aceitável no protótipo; refinar depois com IK/pose. |

---

## 17. Não objetivos explícitos

- Não criar uma sala procedural; a sala é manual e assimétrica.
- Não criar um sistema de inventário; o peso é um número de debug.
- Não criar tiro; a arma é visual.
- Não criar IA, loot, extração, FoW, luz ou fogo.
- Não criar pipeline de arte, scripts de chroma key ou atlas.
- Não otimizar para mobile/gamepad nesta etapa.
- Não adicionar dependências além das listadas sem autorização.

---

## 18. Checklist de validação manual

1. `npm install` / `npm ci`.
2. `npm run dev`.
3. Abrir `/`; confirmar HUD, sala, player, câmera.
4. Correr, pular, agachar; confirmar coyote/buffer e colisão.
5. Mirar em 360°; confirmar flip aos ±90° e arma no hand.
6. Grapple no vão; balançar; recolher; soltar; cair no pit e sair.
7. Resetar com `Backspace`; confirmar spawn.
8. Abrir `/?lab=1`; confirmar rig montado.
9. Mover slider de mira; confirmar rotação e flip.
10. Mover slider de peso; confirmar inclinação e faixa.
11. Alternar marcadores; confirmar pivot/sockets.
12. Clicar nos 12 cards; confirmar preview e metadados.
13. Confirmar status `12/12 fallback` e zero PNGs em `public/assets/`.
14. `npm run build` e `npm run preview`; repetir 3–13 nas duas rotas.
15. Confirmar que `public/assets/` só tem `asset_catalog.json` e que `art-raw/`/`scripts/assets/` não foram tocados.

---

## 19. Aprovação

**Status:** aprovado em 2026-12-07 e executado na sequência WP1 → WP2 → WP3 → WP4. A validação final está registrada na seção 20.

Fluxo previsto e cumprido:

1. O orquestrador criou os subagentes com o modelo definido e os prompts da seção 13.7.
2. Executou WP1 → WP2 → WP3 → WP4, em sequência.
3. Validou o build e as duas rotas.
4. Reportou o resultado final e os riscos remanescentes.

---

## 20. Notas de implementação (Etapa 1)

> Apêndice de execução do WP4. Registra divergências entre o plano aprovado e o código entregue; não altera escopo, contratos nem decisões executivas.

- **Espelhamento do rig:** o corpo usa `rigBody.scaleX = facing` e o braço resolve a pose em espaço local com `local = world` para `facing = 1` e `local = 180 - world` para `facing = -1` (normalizado em `(-180, 180]`). Com o flip do braço (`scaleX = -1`), a rotação aplicada é `local - sign(local) * 180`; a composição `R(arm) * S(-1, 1)` faz a arma apontar para o ângulo mundial correto. É equivalente à formulação inicial do plano, mas escrita para evitar somas de 360°. Coberto por `tests/rigMath.test.ts`.
- **Caixote como degrau sólido:** o `prop_crate` em `600, 1632, 48, 48` não é apenas decorativo. Com `weightRatio = 0,5`, o pulo nominal é `-966 px/s` e sobe ~212 px, menos que os 240 px entre o spawn (`y=1680`) e a plataforma 2 (`y=1440`). O caixote fornece um degrau de 48 px (`600..648`, topo `1632`) e foi adicionado aos sólidos estáticos e à lista de raycast do grapple, mantendo a rota “correr e pular” do aceite.
- **Proporção do operador (R1, consolidada no R6):** o R1 reescalou o rig para 142 px e validou a mochila atrás do torso, pés em `y=0` e sockets sem offsets mágicos. O R6 substituiu essa escala pela versão final de **114 px** (~4,38 cabeças de 26 px), com `HIP_Y = -50`, `LEG_STANCE_X = 6`, `torso.back` em `(0,38)` e `backpack.back` em `(26,34)`. A tabela da §9.1 é a fonte atual; a referência visual continua em `art-raw/references/`.
- **Favicon:** `index.html` declara um `link rel="icon"` com SVG inline em `data:` (fundo escuro + losango ciano/âmbar). Nenhum arquivo foi criado em `public/`; o 404 de `/favicon.ico` deixa de ocorrer e `public/assets/` continua só com `asset_catalog.json`.
- **Labels corrigidos:** o lab exibe `RIG MODULAR // 7 PARTES + SMG` (o rig stub do WP1 não existe mais) e a sala de teste exibe `ALTO // 800PX`, coerente com a plataforma alta em `y=800`.
- **Corda do grapple:** o comprimento inicial é medido dos pés (`player.x/y`) até a âncora, a mesma origem usada pela restrição rígida, e não da mão. Isso evita um “snap” de 60–100 px no momento do engate; a corda visual continua saindo do socket `hand`. O raycast e o alcance máximo continuam medidos a partir da mão.

### 20.1 Revisão pós-playtest (R1–R7)

> Rodada de correções após o primeiro playtest da Etapa 1. Mantém o escopo original: iluminação, FoW e lanterna continuam **fora** da Etapa 1.

- **R1 — Silhueta e leitura:** rig reproporcionado (head 30×32, torso 46×48, backpack 32×44, arms 30×13 + 26×12, legs 18×34 + 17×34), mochila visível atrás, pés em `y=0` e ~4,44 cabeças. Sala de teste e lab receberam um leve lift de contraste para inspeção em monitor comum; não é iluminação final. Essa escala foi substituída pelo R6; a tabela da §9.1 é a atual.
- **R2 — Grapple:** alcance 1280 px (depois reduzido para 1024 px no R7), corda mínima 160 px, cooldown 150 ms, swing por `A/D` (`swingAcceleration 780`), corda controlada pela roda (`wheelReelFactor 0,55`) e sem auto-reel. O pulo ancorado original, que mantinha a corda presa, foi substituído pelo fluxo toggle do R4.
- **R3 — QA e robustez:** `canReach` deixou de usar 4 amostras fixas e passou a fazer varredura contínua do collider contra os sólidos (`pathClearsSolids` em `grappleMath`), cobrindo o caso de delta grande de roda atravessar uma viga fina de 16 px. Foram adicionados 4 testes (61 no total naquele momento, 6 arquivos). Rotas `/` e `/?lab=1` validadas em Chromium headless/CDP; 0 erros de console, 0 requisições PNG, favicon sem 404, lab com 12/12 fallback.
- **R4 — Grapple toggle (correção de controle):** o input virou toggle. Pressionar RMB/E ancora e o botão/tecla pode ser solto sem soltar a corda; um segundo clique solta sem reancorar (fase `cooldown` de 150 ms); `Espaço` solta a corda e aplica o pulo; `A/D` e a roda funcionam com o botão solto. O HUD trocou `JUMP ANCHOR` por `JUMP` com `DETACH` quando preso e ganhou a linha `ALCANCE` com `1280 px` (atualizada para `1024 px` no R7; o valor real é `GRAPPLE.maxRange`). Validado em Chromium headless/CDP: ancoragem a ~1219 px, botão solto mantendo `ATTACHED`, segundo clique `ATTACHED → COOLDOWN → IDLE` sem reancorar, swing e roda com botão solto, pulo soltando e subindo.
- **R5 — QA do toggle:** roteiro de toggle, roda, pulo, alcance, lab, console e PNG reexecutado em Chromium headless/CDP via `npm run preview`; todos os checks passaram, sem mudança de código.
- **R6 — Escala final do operador:** catálogo e rig reescalados em conjunto para **114 px** (10,6% de 1080), cabeça 24×26 (26 px), tronco 37×38 (38 px), pernas 14×27 + 14×27 (50 px do quadril ao pé), `grid.characterHeight = 114`, `HIP_Y = -50` e `LEG_STANCE_X = 6`. Collider **22×112** (77 agachado), pose de agachamento `0.68` e 114/26 ≈ **4,38 cabeças**. Todas as entradas continuam `available:false`.
- **R7 — Raycast direcional e alcance 1024:** `tryAttach` passou a usar `raycastInDirection(hand, cursor, 1024, solids)`: a direção é normalizada e o raio se estende por 1024 px, ancorando no **primeiro sólido** mesmo com o cursor no vazio. O limite deixou de ser a distância do cursor. `GRAPPLE.maxRange = 1024`, HUD `ALCANCE 1024 px`, toggle e demais controles preservados. QA do R7: 22 checks no preview, clique no vazio ancorando no primeiro sólido, alvo a ~900 px ancorando, alvo >1024 px permanecendo `IDLE`, 67 testes, typecheck/build e 0 console/0 PNG.
- **Fora da Etapa 1 (inalterado):** iluminação, FoW, lanterna, emissivos, fogo/óleo, tiro/recuo, inimigos, loot, inventário/peso real, geração procedural, stash/extração e progressão.
