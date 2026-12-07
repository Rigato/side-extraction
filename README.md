# Side Extraction

Protótipo de *extraction shooter* 2D lateral, com tema industrial subterrâneo. A Etapa 1 entrega a fundação técnica, o personagem modular de 114 px, a sala de teste de movimento/mira/grappling e o Asset Lab.

## Ambiente de teste

- Jogo: https://rigato.github.io/side-extraction/
- Asset Lab: https://rigato.github.io/side-extraction/?lab=1

O deploy é feito pelo GitHub Actions a cada push em `main`.

## Stack

- TypeScript strict
- Phaser 3
- React 19
- Tailwind CSS 4
- Vite 7
- Vitest 3

## Rodar localmente

```bash
npm ci
npm run dev
```

Rotas:

- `http://localhost:5173/` — sala de teste
- `http://localhost:5173/?lab=1` — Asset Lab

Validação:

```bash
npm run typecheck
npm run test:run
npm run build
npm run preview
```

## Controles da sala de teste

| Input | Ação |
|---|---|
| `A` / `D` | Correr; ancorado, bombear o balanço (funciona com o botão solto) |
| `W` / `Espaço` | Pular; ancorado, solta a corda e aplica o pulo |
| `S` | Agachar |
| Mouse | Mirar 360° |
| Botão direito / `E` | Grappling toggle: ancora no primeiro sólido na direção do mouse; segundo clique solta sem redisparar (alcance 1024 px) |
| Scroll do mouse | Ajustar a corda: para cima recolhe, para baixo solta |
| `Backspace` | Resetar a sala |

O HUD mostra `JUMP DETACH` enquanto a corda está presa e o label `ALCANCE 1024 px`; soltar o botão/tecla não solta a corda. O gancho usa raycast direcional: ancora no primeiro sólido na direção da mira, mesmo que o cursor esteja no vazio.

A arma é visual nesta etapa; não há tiro, inimigos, loot ou extração.

## Estrutura

```text
src/game/      # Phaser: cenas, entidades, sistemas, loader/fallback
src/ui/        # React: HUD e Asset Lab
src/shared/    # Event Bus tipado, estado, catálogo, rotas
public/assets/ # asset_catalog.json (PNGs entram pelo fluxo do Antigravity)
docs/          # GDD, especificação, plano e brainstorm
art-raw/       # referências de arte (fora do build)
```

## Assets

A Etapa 1 roda 100% com fallback geométrico. O catálogo inicial tem 12 chaves com `available: false`; o loader não faz requisições de PNG. Quando o Antigravity entregar um PNG, ele atualiza `public/assets/asset_catalog.json` com dimensões, `pivot`, `sockets` e `available: true`.

## Documentação

- `docs/gdd-preliminar.md` — fonte da verdade de design
- `docs/especificacao-tecnica.md` — fonte da verdade técnica
- `docs/plano_implementacao_etapa_1.md` — plano e notas de execução da Etapa 1
- `agents.md` — regras operacionais dos agentes
