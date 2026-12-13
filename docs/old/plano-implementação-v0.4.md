# Plano de Implementação v0.4 — Bloco Plataforma, Luz, Explosivos e Qualidade

> **Status:** Aprovado pelo usuário (2026-12-09). Fonte da verdade: `./docs/gdd-preliminar.md` e `./docs/especificacao-tecnica.md` (protegidos, sem edição prevista nesta versão).
> **Baseline:** handoff `./docs/handoff v0.4.md` — 968 testes / 48 arquivos, typecheck e build verdes.
> **Executor:** orquestrador (esta sessão) **não implementa**; cada pacote vai para um subagente `opencode-go/hy4-flash#high` (fallback `opencode-go/deepseek-v4.1-flash#high`), com posse de arquivos disjunta e gates entre ondas.

---

## 1. Escopo

**Features (definidas pelo usuário):**

| ID | Feature | Resumo |
| :-- | :-- | :-- |
| F1 | **Bloco plataforma** | O tile `metal` ("blocos claros") vira plataforma fina de superfície única (detalhe em §2/D1). |
| F2 | **Iluminação, FoW e lanterna** | Pilar 2 do GDD: escuridão ambiente, cone de lanterna no mouse, Fog of War por raycasting, emissivos funcionais. |
| F3 | **Granada / explosivo** | Tecla `G`, arremesso balístico, fusível/explosão com as constantes já existentes em `weapons.ts`. |
| F4 | **Paredes frágeis + tranca do cofre** | Sólidos `fragile` destrutíveis só por explosão + porta do cofre que abre com **keycard encontrado em sala distante** (decisão do usuário). |

**Itens técnicos (selecionados pelo usuário):**

| ID | Item | Resumo |
| :-- | :-- | :-- |
| T1 | **Cobertura de testes** | Testes de componente React + smoke do ciclo de run; testes unitários embutidos em cada onda de feature. |
| T2 | **Code splitting** | Dividir o bundle (~1,71 MB / ~480 kB gzip) com carregamento sob demanda. |
| T3 | **Focus trap / a11y** | Foco de teclado preso nos overlays React, com retorno ao fechar. |

**Fora do escopo (registrar, não implementar):** áudio (próxima versão, decisão do usuário); fluxo de arte com o Antigravity (suspenso até novo aviso); cenário reativo (óleo/fogo/DoT — spec §4 fica para depois); equipamentos variados; base Terraria-like; biomas. **Playtest de balanceamento da v0.3.2: feito e aprovado pelo usuário** — frente 1 do handoff considerada fechada.

---

## 2. Decisões de design (autorizadas pelo usuário)

* **D1 — Bloco plataforma** (substitui a leitura antiga de "plataformas one-way"):
  * O tile `metal` do contrato (`SectorTile`) passa a significar **bloco plataforma** — é o próprio "bloco claro" atual, retrabalhado.
  * **Visual:** bloco **fino**, sempre **alinhado ao topo dos sólidos vizinhos** (laje fina na face superior da célula de 48 px; a superfície de caminhada não muda de altura → sem regressão de level design/determinismo de geometria).
  * **Física:** o jogador **atravessa de baixo para cima** ao pular; o **grappling hook prende nele vindo por baixo** (e continua prendendo pelas outras direções); **caminhando em cima, pressionar `S` faz o jogador cair através** da plataforma.
  * **Não existe agachar sobre um bloco plataforma**: `S` em cima dele sempre derruba (decisão do usuário; sem distinção toque/segurar, sem S+Espaço).
* **D2 — Iluminação/FoW:** escuridão ambiente + luz fria/esverdeada fraca (regra 70/25/5, spec §4); lanterna cone direcionada pelo mouse; inimigos e containers **fora da linha de visão ficam ocultos**; emissivos funcionais (âmbar = explosão, vermelho = inimigo/visor, ciano = beacon de extração, muzzle flash); IA reage à lanterna além do ruído (GDD §4.5). Constantes nomeadas (intensidade ambiente, ângulo/alcance do cone) para tuning em playtest.
* **D3 — Granada:** item `item_grenade` já definido; arremesso com `G` aiming no mouse, trajetória balística, fusível `GRENADE_FUSE_MS` (1600 ms), dano `GRENADE_DAMAGE` (60) com queda radial em `GRENADE_RADIUS_PX` (160 px). Consome uma unidade da mochila/cinto; sem granada → toast claro (mesmo padrão dos recusões da v0.3.2). Explosão gera evento de ruído grande (integra com `noiseRadius` existente). Dano ao jogador incluído (com queda radial) — é arma tática, não win-button.
* **D4 — Paredes frágeis:** sólidos marcados (`tile: 'fragile'`), visual marcado como barricada (rachadura/âmbar, "marcadas" conforme GDD §4.4); **destrutíveis apenas por explosão**; colocadas pelo procgen **só em ramos opcionais/atalhos — nunca no único caminho garantido** entre spawn e extrações; destruição remove o sólido dos arrays de colisão/IA de forma consistente (mesmo tratamento das caixas atravessáveis da v0.3.1: atualizar `solids` + `aiSolids` + render).
* **D5 — Tranca do cofre:** novo item `item_keycard` (1×1, leve); **loot determinístico em container de um ramo distante do cofre** (decisão do usuário — distância medida no grafo de salas, ramo distinto do cofre); a porta do cofre é um sólido próprio selando a entrada; interação `E` perto da porta **com keycard** → abre e consome o keycard; sem keycard → toast informando o que falta. O elite continua guardando o cofre (proteção + tranca se somam).
* **D6 — Persistência:** sem bump de versão do save — keycard é item comum (mochila/cinto; morte perde como qualquer loot, extração preserva). Chave física/backup/corrupt **intocáveis**.
* **D7 — `TestRoomScene` intocada** (invariante 10 do handoff); qualquer exceção precisa de justificativa escrita aqui antes.
* **D8 — Subagentes:** `opencode-go/hy4-flash#high`; se indisponível/erro de modelo, `opencode-go/deepseek-v4.1-flash#high`. Sem troca silenciosa.
* **D9 — Orquestração:** o orquestrador não escreve código de feature; valida gates (typecheck/test/build + revisão de diff por leitura), faz QA de navegador por painel (rotas `/`, `/?test=1`, `/?lab=1`), coordena ondas e fecha docs/commit/push.

---

## 3. Regras duras (valem para todos os subagentes, sem exceção)

1. Invariantes 1–12 do handoff v0.4 (§4): sem `any` público; `src/shared/**` sem Phaser/React; `src/ui/**` sem `src/game/**` (exceto `main.ts`); sistemas não importam a cena; **determinismo por seed** (toda aleatoriedade do setor deriva da seed; ordens estáveis); cleanup de cena null-safe; belt só 1×1; stash travada na raid com enforcement no backend; `TestRoomScene` intocada.
2. Zero PNGs criados por código; catálogo é a fonte visual (`available:false` → placeholder geométrico proporcional). Nada em `art-raw/` ou `scripts/assets/`.
3. Docs protegidos (`gdd-preliminar.md`, `especificacao-tecnica.md`) sem edição. `docs/handoff v0.4.md` só é tocado no fechamento (ou move para `docs/old/` ao criar o v0.5 — decisão do fechamento).
4. Gate de fim de onda: `npm run typecheck` (0 erros) + `npm run test:run` (verde, sem skips novos) + `npm run build` (passa) + **commit descritivo** (`feat(v0.4): ...`). Nenhum push parcial — o push único acontece no fechamento, após QA e revisão adversarial.
5. Conflito de `package.json`: **um único agente por vez** pode tocar `package.json`/`package-lock.json`/rodar `npm install` (ver onda 4).
6. Cada subagente recebe: este plano (§2 relevante), as invariantes (§3), os arquivos sob sua posse exclusiva e a lista de arquivos **proibidos**.

---

## 4. Ondas

### Onda 1 — Contratos congelados (1 subagente, `src/shared/**` + testes)

Congela os contratos antes de qualquer código de cena/React, para as ondas paralelas dependerem de tipos estáveis (padrão do handoff §8.6).

* **Posse:** `src/shared/**`, `tests/**` (novos arquivos), `docs/plano-implementação-v0.4.md` (apenas para anotar divergências em apêndice).
* **Entregas:**
  1. `sector.ts`: semântica documentada de `metal` = bloco plataforma (D1); novo `SectorTile 'fragile'` (D4); representação da **porta do cofre** (ex.: `tile: 'vault_door'` em `solids` ou campo dedicado no `SectorLayout`) — escolher a representação menos invasiva e documentar; campo opacional para o container do keycard ou uso de `guaranteed: 'item_keycard'`.
  2. `items.ts`: `item_keycard` (1×1, peso simbólico, nome/descrição no idioma dos itens).
  3. `loot.ts`: entrada do keycard em loot table apropriada (o procgen decide o container garantido; a tabela só precisa aceitá-lo).
  4. `events.ts`/`gameBus`: eventos novos (`cmd:throwGrenade` se o arremesso passar pelo barramento, `cmd:openVaultDoor`, e o que a UI precisar publicar — ex.: contagem de granadas no estado publicado para HUD).
  5. Matemática pura testável em Node: **`visibilityMath`** (raycast segmento×retângulos para FoW/lanterna), **`explosionMath`** (dano com queda radial + teste de círculo×retângulo para paredes frágeis), e regras do bloco plataforma enquanto expressáveis em dados puros (ex.: "sólido é atravessável por baixo" dado o tipo).
  6. Vitest para tudo acima; `?seed=42` ×2 continua idêntico (a geometria do setor não muda nesta onda).
* **Gate 1:** §3.4 verde + commit.

### Onda 2 — Features em paralelo (3 subagentes, arquivos disjuntos, **RaidScene intocada**)

Sistemas/entidades com API própria; a integração na cena fica toda na Onda 3 (evita dois agentes no mesmo arquivo quente).

* **2A — Bloco plataforma** (D1):
  * **Posse:** `src/shared/procgen/roomTemplates.ts` (se a emissão precisar de ajuste fino), `src/game/scenes/raidLevelAssembly.ts`, `src/game/entities/Player.ts`, `src/game/entities/playerPhysics.ts`, grapple (`Grapple`/onde ancorar), `src/game/assets/fallbackFactory.ts` (visual fino), testes correspondentes.
  * **Entregas:** colisor de superfície única (atravessa de baixo para cima); laje fina visual alinhada ao topo; detecção "em cima de plataforma" + **`S` derruba** (sem agachar sobre ela, D1); hook ancora em plataforma inclusive por baixo; agachado/ancorado continua coerente com as regras da v0.3.1; testes da parte pura de `planLevelAssembly`.
* **2B — Iluminação, FoW e lanterna** (D2):
  * **Posse:** novos `src/game/systems/LightingSystem.ts` / `FogOfWarSystem.ts`, `src/shared/visibilityMath` (consumo), `src/game/systems/EnemyAiSystem.ts` (reação à lanterna), `src/game/config.ts` (constantes de luz), `src/game/systems/NoiseSystem.ts` (se a lanterna precisar emitir "ruído visual" para a IA).
  * **Entregas:** overlay de escuridão + luz ambiente fraca; cone de lanterna apontando ao mouse; FoW ocultando inimigos/containers fora da visão (usa `solids`, respeitando plataformas: lanterna atravessa bloco plataforma? **Sim — a plataforma é fina e não bloqueia visão**); emissivos (beacon ciano, muzzle flash, visores, clarão âmbar da explosão); IA reage à lanterna no cone; tudo com constantes nomeadas.
* **2C — Granada, explosão e parede frágil** (D3/D4):
  * **Posse:** novos `src/game/entities/Grenade.ts` + `src/game/systems/ExplosionSystem.ts`, `src/game/systems/CombatSystem.ts` (dano de explosão), `src/game/systems/ProjectileSystem.ts` (clarão/muzzle do lançamento se couber), `src/shared/explosionMath` (consumo), testes correspondentes.
  * **Entregas:** arremesso balístico com mira do mouse e fusível; dano radial (inimigos + jogador, com queda); **destruição de sólidos `fragile`** (atualiza `solids`/`aiSolids`/render de forma consistente e null-safe); evento de ruído grande na explosão; HUD state (contagem de granadas) publicado conforme contrato da Onda 1.
* **Gate 2:** cada agente roda §3.4 na sua posse; o orquestrador confere `git diff --stat` (nenhum arquivo fora da posse) + commit por subfeature.

### Onda 3 — Integração na raid (1 subagente)

* **Posse:** `src/game/scenes/RaidScene.ts`, `src/shared/procgen/sectorBuilder.ts` (colocação de frágeis/keycard/porta), `src/game/systems/raidPopulation.ts`, `src/game/systems/InteractionSystem.ts` (porta do cofre), `src/ui/raid/**` + `src/ui/hud/**` (granadas/keycard no HUD), `src/shared/sector.ts` (ajuste fino se a representação pedir), testes de integração/procgen.
* **Entregas:** `G` lança granada (consome; toast se não tiver); porta do cofre com interação `E` + keycard (D5); procgen determinístico: 2–4 paredes frágeis em ramos opcionais, container garantido de keycard em sala distante (distância no grafo, ramo distinto do cofre), porta selando o cofre **sem quebrar a validação do setor** (validação atualiza regra: o cofre pode ficar atrás da porta, pois a chave é garantida no layout); HUD (granadas + indicador de keycard); iluminação/FoW/plataforma ligados na cena com cleanup null-safe no SHUTDOWN; **determinismo re-verificado** (`?seed=42` ×2 idêntico; validação do procgen atualizada nos testes).
* **Gate 3:** §3.4 + checklist manual da raid no `npm run dev` (orquestrador no painel de navegador): pulo atravessa plataforma de baixo, `S` derruba, hook ancora por baixo, lanterna/FoW funcionais, granada explode e abre parede frágil, keycard distante abre o cofre, morte/extração/abrigo intactos.

### Onda 4 — Qualidade (paralela com restrição de deps, depois sequencial)

* **4E — React: focus trap/a11y + testes de componente** (T1/T3):
  * **Posse:** `src/ui/**`, `tests/**` (componentes), `package.json`/`package-lock.json`/`vitest.config.*` (**único agente nesta onda com permissão de `npm install`**: jsdom/happy-dom + Testing Library).
  * **Entregas:** focus trap nos overlays (TAB/abrigo/resultado/caixa) com retorno do foco; navegação por teclado consistente; suíte de testes de componente cobrindo `InventoryWorkspace` (fluxos que passaram o major da v0.3.2: equipar/desequipar, swap, recusas mid-raid), `BaseOverlay`, overlays de resultado — alvo: os buracos citados no handoff §6/§9.
* **4F — Code splitting** (T2, em paralelo com 4E, **sem tocar deps**):
  * **Posse:** `vite.config.ts`, `index.html`, `src/main.ts` (estratégia de import/lazy), `docs/` se precisar anotar.
  * **Entregas:** chunks separados (React/UI vs Phaser/game sob demanda ou `manualChunks`), sem quebrar as 3 rotas; reduzir o chunk inicial de ~480 kB gzip; medir antes/depois no relatório.
* **4G — Smoke automatizado do ciclo de run** (T1, **após 4E**, único dono de deps nesta subfase):
  * **Posse:** `scripts/smoke/**` (fora de `scripts/assets/`), `package.json`, `docs/` (nota de como rodar).
  * **Entregas:** script de smoke (Playwright/puppeteer) que abre a build/preview, roda o ciclo raid→morte→abrigo→nova incursão com comandos sintéticos e falha com saída non-zero em erro de console; **se o ambiente bloquear download de browser, registrar a limitação e manter o checklist manual como oficial** (não inventar contorno arriscado).
* **Gate 4:** §3.4 + `git diff --stat` conferido + commit.

### Onda 5 — QA e fechamento (orquestrador + revisor adversarial)

1. **Revisão adversarial** (subagente novo, sem posse de arquivo): lê o diff completo da v0.4 contra as invariantes (§3) e o handoff §4; caça: determinismo quebrado, `any` público, acesso indevido de camada, cleanup faltando no restart, stash enforcement furado, TestRoomScene tocada.
2. **QA de navegador** (orquestrador): `/` (raid completa com as 4 features), `/?test=1`, `/?lab=1`, `/?seed=42` ×2 idêntico, reload mid-raid, console limpo, FPS alvo 60.
3. **Fechamento:** `docs/relatorio-v0.4.md` (resultado, contagem de testes, medidas do bundle, divergências em apêndice §8 do plano); handoff novo (`docs/handoff v0.5.md`, histórico para `docs/old/`); commit final; `git push origin main`; informar etapa publicada + URLs (`https://rigato.github.io/side-extraction/` e `/?lab=1`).

---

## 5. Riscos e mitigações

| Risco | Mitigação |
| :-- | :-- |
| Dois agentes no mesmo arquivo (RaidScene é o quente) | Onda 2 proibida de tocar `RaidScene`; integração única na Onda 3. |
| `npm install` concorrente corrompe o lockfile | §3.5: um dono de deps por subfase (4E, depois 4G); 4F sem deps. |
| Quebra do determinismo do procgen (frágeis/keycard/porta) | Tudo derivado da seed com ordens estáveis; re-verificação `?seed=42` ×2 nos gates 1/3/5. |
| Regressão do core loop fechado (v0.3.x) | Invariantes §3 nos briefs; revisão adversarial; smoke do ciclo de run. |
| Plataforma fina alterar alturas de caminhada | Superfície de caminhada não muda (laje alinhada ao topo da célula existente). |
| FoW/raycast custoso (FPS) | Raycast por segmento em `visibilityMath` pura com testes; limitar frequência de atualização se o QA medir queda. |
| Modelo `hy4-flash` falhar em alguma sessão | Fallback documentado (D8), sem troca silenciosa. |

---

## 6. Ordem de execução e estado

| Onda | Estado |
| :-- | :-- |
| 1 — Contratos congelados | **concluída** — commit `ad9a95c`; +48 testes (1022/52); divergência `SectorSolid.kind`/`vaultDoor` registrada em §7 |
| 2A/2B/2C — Features paralelas | **concluída** — merges em `9e56ff7` (2C), `037e670` (2B), `f74ab07` (2A), `fa9506d` (merge final) |
| 3 — Integração na raid | **concluída** — commit `feat(v0.4): onda 3 — integração raid: granada, porta do cofre/keycard, frágeis no procgen, iluminação/fow e HUD tático`; gate typecheck/test/build verdes (1081 testes / 58 arquivos); QA manual de navegador fica com o orquestrador |
| 4E/4F — React a11y+testes · code splitting | **concluída** — 4E `e57956f` (focus trap em 5 overlays + 30 testes de componente, vitest dual node/ui) merged `3fdb15e`; 4F `f19406c` (manualChunks + ponte por alias; entrada ~39 kB gzip, −80%) |
| 4G — Smoke automatizado | **concluída** — `72bfd3b`; `npm run smoke:run` PASS (10 etapas, 0 erros de console, `?seed=42` ×2); screenshots em `scripts/smoke/artifacts/` (gitignored) |
| 5 — Revisão adversarial + QA + fechamento | **concluída** — revisor independente: invariantes 1–12 limpos; **veredito BLOQUEADO** por 1 major (porta do cofre respondia `E` só no ar) + 1 minor D1 (crouch persistia sobre a plataforma) → corrigidos em `bcf6903` (+3 testes, **1119/66**, smoke PASS); minors/nits deferidos ao handoff v0.5 §6/§9; QA visual pelo smoke + agente (orquestrador sem leitura de imagem — passe final do usuário na URL); fechamento autorizado |

## 7. Apêndice — decisões de execução (preenchido durante a versão)

- **Onda 1 entregue (contratos congelados):** `sector.ts` documenta `metal` como bloco plataforma (passagem subindo, `S` derruba, hook ancora por baixo, não bloqueia visão); `items.ts` ganha `item_keycard` (loot comum 1×1, 0,1 kg, com descrição); `weapons.ts` ganha `GRENADE_THROW`; novos módulos puros `visibilityMath`, `explosionMath`, `platformMath` e `tacticalHudMath`.
- **Porta do cofre:** representação escolhida = campo dedicado `SectorLayout.vaultDoor` (com `id`, `roomId` e AABB), e não um tile em `solids` — zero alteração de geometria/ordens, determinismo de `?seed=42` preservado; `cmd:openVaultDoor` consome o keycard e `hud:tactical` é retido no `GameBus` (granadas, keycard, porta).
- **Divergência registrada (arquivo proibido):** `SectorTile` **não** foi ampliado literalmente com `'fragile'`/`'vault_door'` porque `src/game/scenes/raidLevelAssembly.ts` (fora da posição desta onda) declara `TILE_TEXTURE_KEYS: Readonly<Record<SectorTile, string>>`; ampliar o union quebraria o typecheck. A v0.4 usa `SectorSolidKindV04`/`SectorTileKind` e o campo opcional `SectorSolid.kind` (`{ tile: 'wall', kind: 'fragile' }`), com helpers puros; a Onda 2C/3 migra para `SectorTile` quando atualizar o mapa de texturas.
- **Decisão de barramento:** `cmd:throwGrenade` existe em `GameEventMap` (não fica só na cena) com o ponto de mira em px, para teclado/UI/smoke usarem o mesmo caminho; `combat:explosion` carrega o clarão âmbar e o ruído permanece em `noise:emitted`.
- **Testes:** baseline 974/48 → **1022 testes / 52 arquivos** (4 arquivos novos; extensões dos existentes); `npm run typecheck` 0 erros, `npm run test:run` verde, `npm run build` verde (aviso de chunk conhecido). Sem alteração em `src/game/**`, `src/ui/**`, arte, docs protegidos ou no algoritmo do procgen.
- **Onda 2 (decisão do orquestrador):** as três sub-ondas rodam em **worktrees git isolados** (sessões aninhadas), cada uma com branch próprio a partir do `main` pós-Onda 1 — elimina corrida de índice/lockfile e interferência de gates simultâneos na mesma árvore. Merge no `main` pelo orquestrador conforme cada agente entrega seu gate; conflito só é possível se um agente violar a posse de arquivos.
- **Onda 3 — porta do cofre:** `SectorLayout.vaultDoor` é emitido pelo procgen com a AABB da entrada de piso da sala `vaultRoomId` (ex.: seed 42 → `main-10`, 2016,1008 48×96). A cena cria um corpo estático + visual com moldura âmbar, registra-o em `solids`/`aiSolids` e como alvo `E`; abrir consome o keycard, destrói o collider/corpo e chama `visionBlockersFromSector(..., null)`. Entre spawn/extrações nada muda: o cofre continua ramo opcional e a chave é garantida fora dele.
- **Onda 3 — keycard:** um `common_crate` existente é convertido em `keycard_crate` (tabela com 1 `item_keycard` garantido) numa sala a ≥3 arestas do cofre no grafo contraído, escolhida por RNG derivado da seed com ordem binária estável. Converter (em vez de adicionar) preserva contagens/posições e o `?seed=42` ×2. O proibido de editar `loot.ts`/`items.ts` não foi tocado.
- **Onda 3 — frágeis:** 2–4 barricadas por setor, uma por sala principal opcional (remover a sala não desconecta spawn das extrações), ocupando a AABB livre de uma porta de piso. A validação ganhou `vault-door`/`v04-guarantee`; a sala do keycard é sempre excluída, então a chave nunca depende de granada. `buildSectorAttempt` (sem retentativa) pode devolver um setor com menos barricadas; somente `buildSector` publica setores validados.
- **Onda 3 — cena:** `Lighting`/`Fog`/IA compartilham UM array mutável de blockers (`rebuildVisionBlockers()` altera in-place ao abrir a porta ou abater uma frágil). Granada `G` → `cmd:throwGrenade` → `useItem` (consome 1 de mochila/cinto; cinto é trazido para a mochila, peso mochila+cinto inalterado) → `ExplosionSystem`. Sem granada/keycard, toasts no padrão v0.3.2. `hud:tactical` é publicado no `inventory:state`, no arremesso e na abertura; `RaidStatus` lê só o barramento. Cleanup SHUTDOWN permanece null-safe e `TestRoomScene`/docs protegidos/arte intactos.
