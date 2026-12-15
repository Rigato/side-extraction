# Side Extraction

Jogo 2D lateral *extraction shooter* (PvE) de tema industrial subterrâneo sombrio. O estado atual (pós-Ondas P0–P4) inclui Menu Principal com 3 slots de save, Base 2D construível com NPCs, 4 biomas procedurais, progressão RPG, modo Arena, IA tática, extração ruidosa e extração silenciosa condicional.

## Ambiente de teste

- Jogo: https://rigato.github.io/side-extraction/
- Asset Lab: https://rigato.github.io/side-extraction/?lab=1

O deploy é feito pelo GitHub Actions a cada push em `main`.

## Stack

- TypeScript strict
- Phaser 3.90
- React 19
- Tailwind CSS 4
- Vite 7
- Vitest 3 + Playwright (smoke)

## Rodar localmente

```bash
npm ci
npm run dev
```

Rotas (precedência `lab > arena > base > test > raid > menu`):

- `/` — Menu Principal (3 slots de save)
- `/?lab=1` — Asset Lab (todos os assets do catálogo, rig, pivots e sockets)
- `/?raid=1` — raid direta (`?seed=42&biome=industrial`)
- `/?base=1` — Base direta
- `/?arena=1` — Arena de Sobrevivência direta
- `/?test=1` — Sala de Teste (QA)
- `?anomalies=1` — override de depuração para religar anomalias (desligadas por padrão)

Validação:

```bash
npm run typecheck
npm run test:run
npm run build
npm run smoke:run
npm run preview
```

## Controles principais (raid)

| Input | Ação |
|---|---|
| `A` / `D` | Correr (velocidade afetada pelo peso) |
| `W` / `Espaço` | Pular / escalar bordas |
| `S` | Agachar / descer por plataforma one-way |
| Mouse | Mirar 360° e direcionar a lanterna |
| Clique esquerdo | Atirar |
| Clique direito / `E` | Grappling hook |
| `E` | Interagir (containers, estações, extrações e gatilhos) |
| `R` | Recarregar |
| `G` | Lançar granada/explosivo |
| `Tab` | Inventário / mochila |
| `Ctrl`/`Cmd` + clique | Fast move entre Caixa ↔ Mochila e Stash ↔ Mochila/Cinto |
| `F10` | Configurações (áudio, gamepad, penumbra, Hard Reset) |

## Estrutura

```text
src/game/      # Phaser: cenas, entidades, sistemas, loader/fallback e áudio
src/ui/        # React: HUD, overlays, Base, Menu, Arena, Asset Lab
src/shared/    # Event Bus tipado, estado, matemática pura, procgen, persistência, assets
tests/         # Vitest (node + ui/jsdom) e contratos de assets
scripts/smoke/ # Smoke Playwright do build de produção
public/assets/ # 198 assets catalogados (HD 3×) + asset_catalog.json
art-raw/       # referências e lotes brutos (fluxo Antigravity)
docs/          # GDD, especificação técnica, pendências ativas e histórico em old/
```

## Documentação

- `docs/gdd-preliminar.md` — fonte da verdade de design
- `docs/especificacao-tecnica.md` — fonte da verdade técnica
- `docs/pendencias-arte-ia.md` — backlog ativo de upgrade de assets vetoriais para IA
- `docs/old/` — planos, handoffs e relatórios históricos (não são regra vigente)
- `AGENTS.md` / `GEMINI.md` — governança e regras operacionais dos agentes
