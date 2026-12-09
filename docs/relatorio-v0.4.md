# Relatório v0.4 — Bloco Plataforma, Luz, Explosivos e Qualidade

> **Status:** Fechamento da v0.4 (2026-12-09). Plano: `./docs/plano-implementação-v0.4.md`. Histórico: `./docs/relatorio-v0.3.md`.
> **Baseline de entrada:** 974 testes / 48 arquivos, chunk de entrada ~1,74 MB / ~489 kB gzip, handoff v0.4.
> **Baseline de saída:** **1116 testes / 66 arquivos**; typecheck 0 erros; build sem aviso de chunk; **entrada 136,90 kB / 39,35 kB gzip** (+ react-vendor 60,25 kB no boot), jogo 69,39 kB e Phaser 330,08 kB sob demanda; smoke Playwright PASS (10 etapas, 0 erros de console).
> **Commits:** `ad9a95c` (onda 1) → `9e56ff7`/`2d4c164`/`fa9506d` (ondas 2C/2B/2A) → `cf8b65c` (onda 3) → `f19406c`+`3fdb15e` (4F/4E) → `72bfd3b` (4G). Worktrees paralelos nas ondas 2 e 4; merges verificados com gates independentes pelo orquestrador.

---

## 1. O que a v0.4 entregou

### 1.1 F1 — Bloco plataforma (D1)
O tile `metal` ("blocos claros") virou plataforma: **laje visual fina (12 px) alinhada ao topo** (a superfície de caminhada não mudou de altura); física one-way via flags de face do corpo Arcade (`platformMath` puro: passa subindo, colide descendo/em cima); **`S` em cima sempre derruba** (260 ms de face superior desligada, sem agachar sobre ela — decisão do usuário); **grappling hook ancora inclusive por baixo** (AABB cheia preservada em `solids`, grapple/IA/projéteis inalterados). APIs: `Player.requestDropThrough()`, `isDroppingThrough`, `oneWayPlatforms`, `fragileMarkerBySolid` (raidLevelAssembly).

### 1.2 F2 — Iluminação, FoW e lanterna (D2)
Pilar 2 do GDD fechado: escuridão ambiente (overlay `RenderTexture` 0,92 com furos por `erase`), cone de lanterna no mouse (25 raios, recompute ≤90 ms), FoW ocultando inimigos/containers fora da visão (raycast `visibilityMath`; `metal` não bloqueia), emissivos (beacon ciano, muzzle flash, visores, clarão âmbar do `combat:explosion`), e **IA hostil reage à lanterna** (alerta com ponto de investigação; visão, não ruído — `NoiseSystem` intacto). Constantes em `lightingTuning.ts` (reexportadas por `config.ts`), orçamentos de recompute, zero alocação por frame (buffers reutilizáveis).

### 1.3 F3 — Granada / explosivo (D3)
`G` emite `cmd:throwGrenade` (ponto de mira do ponteiro), consome 1 unidade (`item_grenade`, mochila/cinto, peso inalterado), entidade balística com `GRENADE_THROW` → fusível 1600 ms → `ExplosionSystem`: dano radial 60→0 em 160 px em inimigos **e jogador** (colete reduz 25% — decisão registrada), destrói **apenas** `kind:'fragile'`, ruído 1200 px, publica `hud:tactical`. Sem granada → toast claro.

### 1.4 F4 — Paredes frágeis + tranca do cofre (D4/D5)
Procgen determinístico: 2–4 barricadas frágeis **só em salas opcionais** (remover a sala não desconecta spawn↔extrações; validação nova `v04-guarantee`); **keycard garantido** em `keycard_crate` a **≥3 arestas** do cofre no grafo contraído (seed 42 → `main-7`; sala do keycard nunca recebe frágil); **porta do cofre** (`SectorLayout.vaultDoor`) sela a entrada de piso da sala do cofre (seed 42 → `main-10`), corpo estático + moldura âmbar + interação `E` que **consome o keycard** e regenera os blockers de visão; sem keycard → toast. Elite continua guardando. Visual de frágil: textura wall + rachaduras âmbar por código (zero PNGs, zero chaves novas de catálogo).

### 1.5 T1/T2/T3 — Qualidade
- **Focus trap/a11y:** `useFocusTrap` em 5 overlays (TAB, abrigo, resultado, caixa + DeathOverlay incluso por ser modal) — foco entra, Tab cicla sem vazar, retorna ao fechar; zero mudança visual.
- **Testes de componente React:** vitest com dois projetos (node intacto + `ui` jsdom), 30 testes com `InventorySystem`/`Container` reais via `gameBus` — cobrindo os fluxos do major da v0.3.2 (desequipar mochila com conteúdo, swap atômico, recusas mid-raid, belt 1×1).
- **Code splitting:** `manualChunks` + ponte por alias (`'../../game/main'` → `createGame` em `src/main.tsx` com `import()` real): entrada caiu ~80% em gzip; Phaser sob demanda; sem aviso de chunk (limite 1500 kB justificado só para o monólito Phaser).
- **Smoke automatizado:** `npm run smoke:run` (Playwright/Chromium contra `vite preview`, porta 4179): boot → `G` → `S` → morte simulada → resultado → abrigo → relançar sem reload → abandono com reload → `?seed=42` ×2 → 0 erros de console; exit non-zero em falha; screenshots em `scripts/smoke/artifacts/` (gitignored).

## 2. QA

- **Smoke (automatizado):** PASS ponta a ponta; 0 erros/avisos de console; determinismo `SEED 0x0000002A` nas duas cargas; `12/12 FALLBACK` no catálogo; inimigos 14.
- **QA de navegador (orquestrador):** raid carregou sem erros no dev server; painel sem tela ativa impediu input/captura interativos. **QA visual:** inspecionado pelo agente do smoke (escuridão/cone/FoW e plataformas finas renderizando, abrigo com stash destravada); o modelo do orquestrador não lê imagens — **passe visual final recomendado ao usuário na URL publicada** (checklist: lanterna/FoW, plataforma fina + `S` derrubando + hook por baixo, granada de uma caixa de suprimentos abrindo uma frágil, keycard → cofre).
- **Dado de QA do smoke:** o kit padrão não inclui granada (`G` → toast "SEM GRANADAS — PROCURE UMA CAIXA DE SUPRIMENTOS") — comportamento aceito; granadas vêm do loot.

## 3. Revisão adversarial

Revisor independente (sessão nova, sem posse de arquivo) sobre `git diff 9ab7d5a..72bfd3b`, re-executando gates e smoke próprios (todos verdes, números conferidos):

- **Invariantes handoff §4 (1–12): limpos** — inclusive `TestRoomScene` byte a byte intocada, save/migrações sem diff, determinismo em 24 seeds, ponte ui→game canônica com alias preservada.
- **Veredito: BLOQUEADO** por 1 major de feature: a porta do cofre só respondia `E` no ar (ponto de interação no meio da AABB ficava a ~79,6 px de um jogador em pé, acima do alcance de 72 px; confirmado por execução direta do `InteractionSystem`).
- **Corrigido em `bcf6903`:** ponto movido para a base do vão (`door.y + door.height − 24`, ~41,6 px em pé) com teste usando a AABB real (48×96) + cobertura negativa; e o minor de D1 (`setCrouching` sobre plataforma agora força o estado de agachamento a desligar, mantendo só o `requestDropThrough`; crouch normal v0.3.1 preservado e testado). +3 testes → **1119/66**, gates e smoke verdes.
- **Deferidos para a v0.5 (não bloqueantes, registrados no handoff v0.5 §6/§9):** alocação por raio em `segmentIntersectsRect` (risco de GC), granada no cinto com mochila lotada falha o arremesso, `hud:tactical` sem dedupe/no-reset, nits de focus trap e do teste de bounds de validação.

**Estado final: APROVADO PARA PUSH** (após `bcf6903`).

## 4. Limitações conhecidas / pendências herdadas e novas

- **Áudio:** inexistente (adiado pelo usuário para a próxima versão). **Arte:** 100% fallback; fluxo Antigravity suspenso por decisão do usuário.
- QA visual final do usuário pendente na URL; `needsGameBundle` sem teste direto (importar `main.tsx` em Node puxa Phaser).
- Kit padrão sem granada (por design de loot) — ajustável em playtest.
- Nits v0.3.2 herdados (handoff §6: `swapBackpackGrid`/`usedIds`, swap com duas grades lotadas, `equipment?/belt?` opcionais no tipo publicado, `version: 3` mágica no shell de abandono).
- Próximas frentes (v0.5): equipamentos variados (mecanismo pronto), cenário reativo (óleo/fogo/DoT, spec §4), base Terraria-like, terreno escalável, áudio, arte real (Antigravity), fumaça/granada visual com assets.
