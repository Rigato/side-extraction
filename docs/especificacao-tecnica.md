# Especificação Técnica — Side Extraction (v0.1)

## 1. Stack e Alvo
* **Gameplay:** TypeScript (strict) + Phaser 3 (WebGL/Canvas, 60 FPS).
* **UI Overlay:** React + Tailwind CSS + SVG (bordas, miras e ícones técnicos).
* **Build / Alvo:** Vite -> Web Desktop (Itch.io v0.1). Arquitetura desacoplada para empacotamento futuro via Tauri/Electron (Steam / Steam Deck / ROG Ally).

## 2. Estrutura de Pastas
* `AGENTS.md` — regras operacionais dos agentes.
* `docs/` — documentação oficial (`brainstorm_side_extraction.md`, `gdd_preliminar.md`, `especificacao_tecnica.md`, `OLD/`).
* `art_raw/` — referências e sheets brutos `#FF00FF` (fora do build).
* `scripts/assets/` — scripts de corte, chroma key e geração de catálogo.
* `public/assets/` — PNGs finais + `asset_catalog.json` (`characters/`, `weapons/`, `world/tiles/`, `world/props/`, `ui/icons/`).
* `src/game/` — Phaser (`assets/`, `entities/`, `systems/`, `scenes/`).
* `src/ui/` — componentes React + Tailwind.
* `src/shared/` — Event Bus tipado e contratos de estado.

## 3. Animação 2D Modular e Combate
* **Rig Procedural:** `Phaser.GameObjects.Container` composto por sprites individuais: `head`, `torso`, `backpack`, `arm_upper`, `arm_lower`, `leg_upper`, `leg_lower`.
* **Mira 360°:** Braço + arma rotacionam em direção ao cursor; espelhar horizontalmente (`scaleX = -1`) quando o ângulo ultrapassar ±90°.
* **Locomoção:** Ciclo senoidal nas pernas e inclinação do tronco calculados por velocidade e penalidade de peso da mochila.
* **Armas e Mods:** Recuo (*recoil*) aplica deslocamento visual na arma e abre o cone de dispersão da mira. Acessórios (`muzzle`, `optic`, `underbarrel`, `magazine`) acoplam nas coordenadas de `sockets` da arma e alteram estabilidade, ruído e capacidade.

## 4. Iluminação, Fog of War e Cenário Reativo
* **Paleta e Luz:** Escuridão ambiente com luz fria/esverdeada fraca (regra 70/25/5).
* **Line of Sight (FoW):** *Raycasting* 2D bloqueado pela geometria sólida; inimigos e containers fora do cone de visão ficam ocultos.
* **Emissivos:** Lanterna do jogador, *muzzle flash*, visores de facções, fogo ativo e *beacon* ciano de extração.
* **Física/Química (v0.1):** Barris de combustível e poças de óleo inflamam ao sofrerem dano balístico/explosivo, gerando fogo contínuo (DoT) e fumaça.

## 5. Geração Procedural (*Dead Cells*-like)
* **Topologia:** Grafo de salas conectadas com alturas e formatos irregulares/assimétricos (evitar grids quadrados), verticalidade calibrada para *grappling hook* e escalada.
* **Restrições da Run:** 1 sala de *spawn* segura, mínimo de 2 pontos de extração ativos em ramos distantes e pelo menos 1 sala trancada/protegida com loot superior.

## 6. Pipeline de Assets (v0.1)
* **Formato v0.1:** **PNGs individuais** com alpha real em `public/assets/`. **Não** usar Texture Atlases nem WebP no protótipo (otimização reservada para pós-validação).
* **Entrada Bruta:** Sprites ortográficos laterais apontando para a **direita**, iluminação neutra, sem sombra no chão e fundo `#FF00FF` em `art_raw/`.
* **Fallback Obrigatório:** Loader do Phaser deve desenhar placeholders geométricos proporcionais se o PNG de uma chave ainda não existir.
* **Inspeção (`/?lab=1`):** Cena de debug que exibe o personagem modular montado, rotação de arma, marcadores de `pivot`/`sockets` e grade de assets carregados.
* **Contrato (`public/assets/asset_catalog.json`):**
```json
{
  "version": "0.1.0",
  "assets": {
    "weapon_smg": {
      "category": "weapons",
      "path": "assets/weapons/smg.png",
      "width": 64,
      "height": 28,
      "pivot": { "x": 22, "y": 20 },
      "sockets": { "muzzle": { "x": 62, "y": 10 }, "optic": { "x": 30, "y": 4 } }
    }
  }
}
```

## 7. Comunicação Phaser <-> React
* Simulação roda isolada no Phaser; React consome apenas estado via Event Bus tipado em `src/shared/`.
* **Phaser -> React:** HP, estamina, munição, peso da mochila, conteúdo de container aberto, proximidade de extração, fim de *run*.
* **React -> Phaser:** equipar/desequipar itens e mods, usar consumível, mover itens (*stash* <-> mochila), iniciar *run*.