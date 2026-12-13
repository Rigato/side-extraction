# Especificação Técnica — Side Extraction (v0.2)

## 1. Stack e Alvo
* **Gameplay:** TypeScript (strict) + Phaser 3 (WebGL/Canvas, 60 FPS).
* **UI Overlay:** React + Tailwind CSS + SVG (bordas, miras e ícones técnicos).
* **Build / Alvo:** Vite -> Web Desktop (Itch.io v0.1). Arquitetura desacoplada para empacotamento futuro via Tauri/Electron (Steam / Steam Deck / ROG Ally).

## 2. Estrutura de Pastas
* `AGENTS.md` — regras operacionais dos agentes.
* `docs/` — documentação oficial (`gdd-preliminar.md`, `especificacao-tecnica.md`, `handoff v0.7.md`, `plano-iluminacao-fow-v2.md` ativo, `old/` com o histórico).
* `art-raw/` — referências e sheets brutos `#FF00FF` e lotes staged do Antigravity (fora do build); inclui `art-raw/chibi/`.
* `scripts/assets/` — scripts de corte, chroma key e geração de catálogo (incl. pipeline HD do lote Chibi).
* `public/assets/` — PNGs finais + `asset_catalog.json` (`characters/`, `weapons/`, `world/tiles/`, `world/props/`, `ui/icons/`).
* `src/game/` — Phaser (`assets/`, `entities/`, `systems/`, `scenes/`).
* `src/ui/` — componentes React + Tailwind.
* `src/shared/` — Event Bus tipado e contratos de estado.

## 3. Animação 2D — Rig Chibi 1.6H e Combate
* **Proporções fixas:** todo humanoide tem **52 px** de altura visual (tolerância 48–56 px), pés em `y=0`, **collider 24×50** e **34 px agachado**; olho em **34 px** (24 agachado). O corpo unificado tem 36×44 lógicos (cabeça ~32 + tronco ~12), botas 14×10 e luvas 10×10.
* **Rig de 4 peças (sem IK):** `root -> rigBody (facing) -> footBack | torsoGroup(backpack, body) | footFront | weaponOrbitPivot -> WeaponMount`. O `body` é uma peça só (sem costura de pescoço); `backpack` renderiza atrás; `foot` é instanciada ×2 e `hand` ×1 (pistola) ou ×2 (arma longa). **Não há cotovelo nem joelho.**
* **Mira 360°:** arma + luvas orbitam `body.sockets.weapon_anchor` por `weaponOrbitOffset`; a empunhadura traseira fica no socket `grip` e a dianteira em `foregrip ?? underbarrel`. Ao passar de ±90° locais, o conjunto é **espelhado horizontalmente (`scaleX = -1`)** e a rotação é compensada por `resolveArmPose` — a arma nunca fica de ponta-cabeça.
* **Locomoção:** órbita elíptica das botas (nunca abaixo de `y=0`), bobbing do corpo, inclinação por velocidade/peso/mira, *secondary motion* da mochila e **squash & stretch** de pulo/queda/pouso. Agachamento usa escala (1,10 × 0,80), descida de 8 px e pés em ±7 px.
* **Armas e Mods:** recuo visual (posição + ângulo) no disparo do jogador e dos inimigos; muzzle flash. Mods equipados (`muzzle`, `optic`, `underbarrel`, `magazine`) são imagens ancoradas nos sockets homônimos da arma, respeitando `pivot` e `pixelDensity`; a empunhadura dianteira também desloca a imagem do mod de `underbarrel`.

## 4. Iluminação, Fog of War e Cenário Reativo
* **Paleta e Luz:** Escuridão ambiente com luz fria/esverdeada fraca (regra 70/25/5).
* **Line of Sight (FoW):** *Raycasting* 2D bloqueado pela geometria sólida; inimigos e containers fora do cone de visão ficam ocultos.
* **Emissivos:** Lanterna do jogador, *muzzle flash*, visores de facções, fogo ativo e *beacon* ciano de extração.
* **Física/Química (v0.1):** Barris de combustível e poças de óleo inflamam ao sofrerem dano balístico/explosivo, gerando fogo contínuo (DoT) e fumaça.

## 5. Geração Procedural (*Dead Cells*-like)
* **Topologia:** Grafo de salas conectadas com alturas e formatos irregulares/assimétricos (evitar grids quadrados), verticalidade calibrada para *grappling hook* e escalada.
* **Restrições da Run:** 1 sala de *spawn* segura, mínimo de 2 pontos de extração ativos em ramos distantes e pelo menos 1 sala trancada/protegida com loot superior.

## 6. Pipeline de Assets (v0.2 — HD 3× e contratos lógicos)
* **Formato:** **PNGs individuais** com alpha real em `public/assets/`. **Não** usar Texture Atlases nem WebP no protótipo (otimização reservada para pós-validação).
* **Entrada bruta:** sprites ortográficos laterais apontando para a **direita**, iluminação neutra, sem sombra no chão e fundo `#FF00FF` em `art-raw/`. Lotes staged ficam em `art-raw/chibi/` até a aplicação.
* **HD / `pixelDensity`:** o catálogo declara `width`/`height`/`pivot`/`sockets` sempre em **px lógicos (1×)** e `pixelDensity` como a densidade do PNG (omitido = 1×). Um asset 36×44 com `pixelDensity: 3` tem PNG real de 108×132; nenhuma matemática de socket/colisão muda. O helper `getCatalogDisplayScale` lê o frame real e aplica `1/3` em `Image`/`Sprite`; `TileSprite` usa `setTileScale`; `Container` usa `setDisplaySize`.
* **Fallback obrigatório:** o loader desenha placeholders geométricos no **tamanho lógico** (`width × height`) quando o PNG ainda não existir; com o frame 1×, a escala de display é automaticamente 1.
* **Inspeção (`/?lab=1`):** cena de debug com rig Chibi grande (escala 3), seletores de facção (Operator/Scavenger/Corporate) e de mods (OFF/KIT/COMP), rotação de arma 360°, marcadores de `pivot`/`sockets` (ligáveis) e grade de assets carregados. O preview de asset também respeita `pixelDensity`.
* **Contrato (`public/assets/asset_catalog.json`):**
```json
{
  "version": "0.2.0",
  "grid": { "tileSize": 48, "characterHeight": 52, "unit": "px" },
  "assets": {
    "char_operator_body": {
      "category": "characters",
      "path": "assets/characters/operator/body.png",
      "width": 36,
      "height": 44,
      "pixelDensity": 3,
      "pivot": { "x": 18, "y": 44 },
      "sockets": {
        "back": { "x": 7.5, "y": 31 },
        "weapon_anchor": { "x": 25, "y": 34 },
        "eye": { "x": 24, "y": 14.5 },
        "feet_origin": { "x": 18, "y": 44 }
      },
      "fallback": { "shape": "capsule", "color": "#7b856b", "label": "OP BODY" },
      "tags": ["player", "rig:body"],
      "available": true
    },
    "weapon_smg": {
      "category": "weapons",
      "path": "assets/weapons/smg.png",
      "width": 38,
      "height": 20,
      "pixelDensity": 3,
      "pivot": { "x": 11.5, "y": 13 },
      "sockets": {
        "grip": { "x": 11.5, "y": 13 },
        "foregrip": { "x": 28.5, "y": 9 },
        "stock": { "x": 1.5, "y": 8 },
        "muzzle": { "x": 37, "y": 6.2 },
        "optic": { "x": 20.5, "y": 3.8 },
        "underbarrel": { "x": 28.5, "y": 9.8 },
        "magazine": { "x": 20.5, "y": 14 }
      },
      "fallback": { "shape": "weapon", "color": "#7b8274", "label": "SMG" },
      "tags": ["weapon", "ranged"],
      "available": true
    }
  }
}
```

## 7. Comunicação Phaser <-> React
* Simulação roda isolada no Phaser; React consome apenas estado via Event Bus tipado em `src/shared/`.
* **Phaser -> React:** HP, estamina, munição, peso da mochila, conteúdo de container aberto, proximidade de extração, fim de *run*.
* **React -> Phaser:** equipar/desequipar itens e mods, usar consumível, mover itens (*stash* <-> mochila), iniciar *run*.