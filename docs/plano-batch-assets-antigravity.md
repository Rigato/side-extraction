# Plano de Lote de Assets — Antigravity (v0.1, pós-SMG)

> **Status:** Especificação para geração em lote, aprovada pelo usuário via orquestrador (2026-12-10).
> **Âncora de estilo:** `weapon_smg` (`public/assets/weapons/smg.png`, raw `art-raw/weapons/smg_raw.jpg`) — aprovada no QA visual e técnico; anexar como referência em TODOS os prompts do lote.
> **Pipeline:** raw com fundo `#FF00FF` em `art-raw/` → `scripts/assets/process_asset.py` (chroma key + recorte) → PNG final em `public/assets/` → entrada no `asset_catalog.json` com `available:true` APENAS após validar (§4).
> **Fontes de verdade (somente leitura):** `./GEMINI.md`, `./AGENTS.md`, `./docs/gdd-preliminar.md` (§5 estilo/paleta), `./docs/especificacao-tecnica.md` (§6 pipeline/contrato).

---

## 1. Regras de aceitação (derivadas do QA da SMG — vale para TODO asset do lote)

1. **Dimensões EXATAS** das entradas do catálogo (`width`/`height` em px, sem escala).
2. **Alpha real:** zero pixels `#FF00FF` residuais; bordas com anti-alias suave (halo escuro leve é aceitável — minimizar com descontaminação de borda no chroma key); sem serrilhado grosseiro.
3. **Preenchimento:** a silhueta opaca deve ocupar ≥90% do quadro declarado (a SMG: bbox 58×23 num quadro 58×26).
4. **Convenção:** ortográfico lateral, apontando para a DIREITA, iluminação neutra, **sem sombra no chão**, sem fundo (transparente), sem pixel art, sem gradiente fotográfico — 2D limpo e fosco, paleta escura/ferrugem (regra 70/25/5 do GDD).
5. **Legibilidade na resolução final:** julgar a 100% (58×26 etc.), não ampliado — se o detalhe some na resolução final, simplificar o desenho, não reduzir uma arte complexa.
6. Chaves de armas = id da arma no código (`weapon_pistol`, `weapon_shotgun`) — integração **sem mudança de código**.
7. **ÂNCORAS MEDIDAS NA ARTE REAL (regra do bug de 2026-12-10):** peças de rig só são aprovadas se os pivots/sockets caírem DENTRO da arte nas juntas anatômicas reais. O fatiamento que redimensiona peças a partir de folhas em escalas relativas erradas DESLOCA as juntas dentro dos quadros — **meça as âncoras em cada PNG final** (base do pescoço, ombro, quadril, joelho, cotovelo, mão, contato da mochila) e atualize `pivot`/`sockets` do catálogo com os valores medidos, NUNCA reutilize os âncoras dos placeholders. Validação obrigatória em `/?lab=1` com o rig grande: marcador amarelo (pivot) e ciano (socket) dentro da arte, cadeia fechada (pés y=0, altura ~80 px, ~3 cabeças). **Screenshot de cena escura NÃO aprova rig.**
8. Folhas brutas: desenhar as peças JÁ nas escalas relativas corretas (cabeça 26 / tronco 28 / pernas 26 na mesma escala) para o fatiamento não distorcer as âncoras relativas.

## 2. Lotes (ordem recomendada; cada lote = uma sessão de geração com a âncora anexada)

### Lote 1 — Armas (fecha o trio; formato já validado)
| Chave nova no catálogo | Dimensões sugeridas | Sockets obrigatórios | Observações |
|---|---|---|---|
| `weapon_pistol` | ~30×18 | `grip`(pivot), `muzzle` (frente/topo), `optic`, `magazine` | Compacta; cano curto |
| `weapon_shotgun` | ~64×22 | `grip`(pivot), `muzzle`, `optic`, `underbarrel` (pump) | Cano longo + bomba |

Pivot/sockets: medir na arte final REAL (o código ancora a mão no pivot e o flash/mods nos sockets) — mesmo método usado na SMG.

### Lote 2 — Rig do operador (8 peças; gerar em UMA folha e fatiar)
**Estratégia de cota:** uma única arte bruta com as 8 partes em proporção real (altura total 80 px: cabeça 26, tronco 28, pernas 26), fatiar via `process_asset.py`. Garante proporção/estilo coerentes e gasta 1 geração.
| Chave | Dim | Pivot | Sockets |
|---|---|---|---|
| `char_operator_head` | 26×26 | (13, 26) | neck (13,26) |
| `char_operator_torso` | 30×28 | (15, 28) | neck (15,0) · shoulder (24,5) · stock (21,6) · back (3,28) · hip (15,28) |
| `char_operator_backpack` | 20×24 | (10, 24) | back (20,24) |
| `char_operator_arm_upper` | 12×8 | (0, 4) | shoulder (0,4) · elbow (12,4) — horizontal |
| `char_operator_arm_lower` | 10×8 | (0, 4) | elbow (0,4) · hand (10,4) — horizontal |
| `char_operator_leg_upper` | 10×14 | (5, 1) | hip (5,1) · knee (5,14) — vertical |
| `char_operator_leg_lower` | 10×14 | (5, 1) | knee (5,1) · foot (5,14) — vertical |
Validação: pés em `y=0` do rig montado, total 80 px, ~3 cabeças, silhueta limpa.

### Lote 3 — Tiles do mundo (3 texturas; maior cobertura visual por geração)
| Chave | Dim | Regra |
|---|---|---|
| `tile_industrial_floor` | 48×48 | Concreto escuro com sujeira; **seamless** (bordas emendam em grade 2×2 sem emenda visível) |
| `tile_industrial_wall` | 48×48 | Painel concreto/ferrugem escuro; seamless |
| `tile_metal_platform` | 48×48 | **ATENÇÃO (v0.4):** arte APENAS na faixa superior ~12–14 px (laje/grade metálica fina); o resto do quadro 48×48 fica 100% TRANSPARENTE. O jogo renderiza esse tile como plataforma fina alinhada ao topo — arte preenchendo o quadro inteiro apareceria como bloco gordo e quebraria a mecânica |
Sugestão de cota: as 3 tiles podem nascer de UMA folha bruta (mesma paleta) e serem fatiadas.

### Lote 4 — Props + variações baratas
- `prop_crate` 48×48 (pivot 24,48 — base no chão).
- **Recolors de facção SEM gastar geração:** a GDD §5 diz que a variação entre humanoides é paleta — pedidos de paleta *Sucateiro* (oliva/ferrugem) e *Soldado Corporativo* (cinza/azulado frio) sobre a MESMA folha do rig via script local de recolor em `scripts/assets/` (cota zero).

## 3. Fase 2 (SÓ depois de um aviso do fluxo OpenCode — exige chaves novas + código consumindo)
Granada (projétil), keycard, porta do cofre, beacon de extração, ícones de UI (medkit/granada/keycard), mods (silenciador/compensador/ótica/empunhadura/carregador — anexam nos sockets das armas). **Não gerar antes do aviso:** chaves sem consumidor no código não aparecem no jogo.

## 4. Validação obrigatória de cada asset (na ordem)
1. `npm run test:run` — o guardião valida `available:true` ⇒ PNG existe no path (teste `catalogValidator`).
2. `npm run dev` → `/?lab=1` — card do asset deve mostrar **LOADED** (não FALHOU); clicar no card e conferir pivot amarelo e sockets ciano.
3. `npm run smoke:run` — ciclo completo sem erro de console.
4. QA visual (orquestrador, subagente com visão): transparência, estilo vs âncora, legibilidade na resolução final.

## 5. Otimização de cota (resumo)
1. **Specs travadas antes de gerar** (tabelas acima) — regeneração por spec errada é o maior desperdício.
2. **Família por sessão**, âncora SMG anexada em todo prompt (menos rejeição por inconsistência de estilo).
3. **Folhas conjuntas + fatiamento local** (rig, tiles) — cota cobrada por geração, não por asset final.
4. **Recolors por script** (facções) — cota zero.
5. Ordem por impacto visual: rig (o jogador, sempre em cena) → tiles (cobrem o mundo) → armas (fecha o trio) → props. Se a cota apertar, cortar do fim.
