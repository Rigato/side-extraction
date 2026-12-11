# Handoff v0.5 — Side Extraction

> **Status:** v0.5 — estado atual após o fechamento da v0.4 (bloco plataforma · iluminação/FoW/lanterna · granada+frágeis · cofre com keycard · a11y/testes React · code splitting · smoke automatizado). Históricos preservados: `docs/old/handoff v0.4.md` (com v0.3.x anotada) e anteriores.
> **Data:** 2026-12-09.
> **Repositório:** https://github.com/Rigato/side-extraction — branch `main`.
> **Jogo (GitHub Pages):** https://rigato.github.io/side-extraction/
> **Rotas:** `/` = **raid procedural** · `/?test=1` = sala de teste · `/?lab=1` = Asset Lab · `/?seed=42` reproduz o setor.
> **Stack:** TypeScript strict + Phaser 3.90 + React 19 + Tailwind CSS 4 + Vite 7 + Vitest 3 (Node 22).
> **Público:** a sessão que vai continuar o projeto. Operacional; o GDD e a especificação continuam as fontes da verdade.

Este handoff descreve **o que existe**, **o que não existe** e **o que não pode ser quebrado**.

---

## 1. Leia primeiro

1. `./AGENTS.md` — regras operacionais, fronteira de arte, commits e deploy.
2. `./docs/gdd-preliminar.md` — design. **Protegido.**
3. `./docs/especificacao-tecnica.md` — técnica. **Protegido, somente leitura.**
4. `./docs/handoff v0.5.md` — este documento (nome exato, com espaço).
5. `./docs/plano-implementação-v0.4.md` (decisões D1–D9 + apêndice §7 das ondas) e `./docs/relatorio-v0.4.md` (resultado da v0.4, com o veredito da revisão adversarial).
6. Histórico: `docs/old/handoff v0.{1..4}.md`, `docs/relatorio-v0.3.md`, planos/relatórios das etapas 1–2.

---

## 2. Stack, configuração e comandos

- Node 22 + npm; Vite 7; TS 5.9 strict; React 19; Tailwind 4; Phaser 3.90; Vitest 3 com **dois projetos**: `node` (suíte original) e `ui` (jsdom + Testing Library, `tests/ui/**`).
- Phaser: 1920×1080 FIT, gravidade 2200; rotas sem router via `resolveMode` (default `'raid'`).
- **Code splitting:** entrada ~137 kB / 39,35 kB gzip + `react-vendor` 60,25 kB no boot; bundle do jogo (69,39 kB) e Phaser (330,08 kB) carregam sob demanda. **Invariantes do split:** a ponte é o specifier `'../../game/main'` em `src/ui/components/PhaserCanvas.tsx`, redirecionado por `resolve.alias` no `vite.config.ts` para `createGame` em `src/main.tsx` (que faz o `import()` real). Alterar essa string sem atualizar o alias regredirá o split para estático (silenciosamente).
- Comandos: `npm ci`, `npm run dev`, `typecheck`, `test:run`, `build`, `preview`, **`smoke:run`** (Playwright/Chromium contra o `vite preview`, porta 4179; baixa o browser se preciso).

**Baseline atual: 1116 testes / 66 arquivos**; typecheck e build verdes (sem aviso de chunk); smoke PASS.

---

## 3. O que existe (v0.4 em cima do core v0.3.x)

### 3.1 O core fechado (v0.3.x, inalterado no espírito)
Raid procedural determinística (8–12 salas, elite do cofre, 2 extrações distantes), relógio 15:00 (expira = morte), extração Tarkov-like com canal de 3 s (`E`), morte/abandono com regras de perda (conteúdo mochila+cinto perdido; equipamentos mantidos), abrigo que rearma e relança sem reload, save v4, stash travada na raid com enforcement no backend, UI TAB Layout B, caixas atravessáveis, pulo agachado, 3 armas + 5 mods, 2 facções que brigam, loot determinístico.

### 3.2 Bloco plataforma (F1)
O tile `metal` é plataforma: laje visual de 12 px no **topo** (superfície de caminhada na mesma altura), colisão one-way (passa **subindo**, colide descendo/em cima — regras puras em `src/shared/platformMath.ts`), **`S` em cima derruba através** (260 ms; não existe agachar sobre ela), **grapple ancora inclusive por baixo** (AABB cheia permanece em `solids`). Zero alteração em grapple/IA/projéteis.

### 3.3 Iluminação, FoW e lanterna (F2)
`LightingSystem` + `FogOfWarSystem` (`src/game/systems/`): escuridão ambiente 0,92 com furos de luz (cone de lanterna no mouse, halo ambiente, beacons ciano, muzzle flash, visores, clarão âmbar via `combat:explosion`); inimigos/containers fora da linha de visão ocultos (raycast `visibilityMath`; `metal` não bloqueia visão); **IA hostil reage à lanterna** (alerta com ponto de investigação). Constantes nomeadas em `lightingTuning.ts`; recompute orçamentado; zero alocação por frame; `regenVisionBlockers` ao abrir porta/destruir frágil.

### 3.4 Granada + paredes frágeis + cofre com keycard (F3/F4)
`G` → `cmd:throwGrenade` (consome `item_grenade` da mochila/cinto; sem granada → toast) → `Grenade` balística (`GRENADE_THROW`) → fusível 1600 ms → `ExplosionSystem`: dano radial 60→0/160 px em inimigos **e jogador** (colete reduz 25%), destrói **apenas** `kind:'fragile'` (2–4 por setor, **só em salas opcionais** — validação `v04-guarantee`), ruído 1200 px. **Cofre:** porta (`SectorLayout.vaultDoor`) sela a entrada; `E` com **keycard** (garantido em `keycard_crate` a ≥3 arestas do cofre no grafo contraído) abre, consome a chave e regenera blockers; sem keycard → toast. Elite continua no cofre. HUD "KIT TÁTICO // COFRE" (granadas/keycard/porta) via `hud:tactical` retido.

### 3.5 Qualidade (T1/T2/T3)
`useFocusTrap` em 5 overlays (foco entra, cicla, retorna); 30 testes de componente React (`tests/ui/`, jsdom + Testing Library, com `InventorySystem`/`Container` reais via `gameBus`); code splitting (§2); **smoke automatizado** (`scripts/smoke/run-smoke.mjs`): boot → `G` → `S` → morte simulada → abrigo → relançar → abandono (reload) → `?seed=42` ×2, exit non-zero em falha, screenshots em `scripts/smoke/artifacts/` (gitignored).

---

## 4. Contratos e invariantes que não podem ser quebrados

1. **Sem `any` público; `src/shared/**` sem Phaser/React**; `src/ui/**` sem `src/game/**` **exceto a ponte canônica** (`PhaserCanvas → '../../game/main'` + alias no `vite.config.ts` → `createGame` em `src/main.tsx`); sistemas não importam a cena.
2. **Catálogo é a fonte visual** (`available:false` não faz requisição; zero PNGs por código; a v0.4 não criou nenhuma chave nova — frágil é textura de wall + marcador desenhado por código).
3. **Humanoides:** altura de referência ~80 px com **tolerância 74–84 px montado** (GDD §5 flexibilizado em 2026-12-10, autorizado pelo usuário — sobreposições de junta fazem parte do desenho), ~3 cabeças, **pés em y=0 e collider 20×78 (44 agachado) fixos**.
4. **Determinismo:** toda aleatoriedade do setor deriva da seed (frágeis, keycard e porta incluídos); ordens estáveis; `Math.random` só na escolha de seed de run; `?seed=42` ×2 idêntico (coberto por teste e smoke).
5. **Ciclo de run:** `raidWasActive`; `lost[]` capturado ANTES de limpar (mochila E cinto); extração nunca chama `handleDeath`; `run:ended` retido antes de `ui:mode 'result'`; abandono (reload) restaura kit e esvazia cinto com toast.
6. **Save:** chave física `side-extraction:save:v1` NUNCA muda; migrações em cadeia aditivas; keycard é item comum (mochila/cinto; morte perde, extração preserva) — **sem bump de versão**.
7. **Stash travada na raid** com enforcement no backend para TODO comando; a UI só reflete.
8. **Belt só 1×1**; peso carregado = mochila+cinto em todos os caminhos (incluindo o consumo de granada).
9. **Plataforma (novo):** passa **somente subindo**; `S` em cima **sempre derruba** (sem agachar sobre ela); grapple ancora por baixo; `metal` não bloqueia visão.
10. **Explosão (novo):** destrói **apenas** `kind:'fragile'`; porta do cofre consome o keycard e regenera os blockers de visão; frágeis nunca no caminho garantido.
11. **Cleanup de cena null-safe** no SHUTDOWN de restart (inclui Lighting/FoW/Explosion e listeners do `GameBus`).
12. **`TestRoomScene` intocada** (v0.4 não a tocou; manter a regra de justificativa escrita).
13. **Grapple:** RMB/E ancora (nunca desancora), Espaço desancora, bloqueio > ratio 1,0, agachar proibido ancorado.
14. **Relógio/canal:** acumulação de `delta`; canal só acumula em modo `game`; conclusão `heldMs ≥ 3_000`; expiração = morte.
15. **Vitest:** projeto `node` intocado (sem Phaser); componentes só em `tests/ui/` (jsdom); smoke falha com exit non-zero — gates futuros devem rodar `smoke:run`.

---

## 5. Como rodar e validar

```bash
npm ci && npm run dev        # / (raid), /?test=1, /?lab=1
npm run typecheck            # 0 erros
npm run test:run             # 1116 testes / 66 arquivos
npm run build                # passa sem aviso de chunk
npm run preview              # serve as 3 rotas
npm run smoke:run            # ciclo completo automatizado (Playwright)
```

**Checklist rápido (raid):** `/` monta setor escuro com lanterna no cursor; plataformas finas: pular por baixo atravessa, `S` em cima derruba, grapple prende por baixo; TAB com focus trap (Tab não vaza do overlay); `G` com granada de uma caixa: arremesso → explosão abre barricada frágil (âmbar); KIT TÁTICO no HUD mostra granadas/keycard; cofre: porta âmbar na entrada, `E` sem keycard → toast, keycard em caixa distante → `E` abre e consome; inimigos fora do cone de luz ocultos; morte → resultado → abrigo → relança sem reload; `/?seed=42` ×2 idêntico; console 0 erros; 0 PNGs novos.

---

## 6. Limitações conhecidas (não apresentar como prontas)

- **Sem áudio** (adiado pelo usuário); **arte: 80/80 entradas reais no catálogo** (Antigravity, 2026-12-10: rig do operador + 2 facções com pescoço v3, 3 armas, 3 tiles A + 3 B + endcaps, 9 props estruturais — incl. barricada frágil e porta do cofre —, 6 loot de chão, 6 FX, 8 ícones; pipeline `slice_batch.py`/`process_etapa2.py`/`process_v4.py` + guardião de teste `available:true ⇒ PNG existe`); fluxo Antigravity ATIVO.
- **Arte entregue mas AINDA NÃO CONSUMIDA em gameplay** (chaves existem, código não lê): mochilas/acessórios de facção, `char_operator_head_b`, props de cenário (o procgen ainda usa só os tiles A + caixa), loot de chão (o pickup ainda é desenhado por código), FX (muzzle flash, explosão, dust, grapple, smoke), porta do cofre/barricada frágil com arte própria, tiles B. **Próxima wave OpenCode = consumir essas chaves** (uma família por pacote).
- **Cenário reativo NÃO implementado** (óleo/fogo/DoT/fumaça — spec §4): frágeis e granada existem, barris inflamáveis não.
- **Equipamentos variados não existem** (mecanismo `EquipmentDef` pronto; primeira frente natural da v0.5).
- **Base Terraria-like e terreno escalável** continuam direção, não implementação.
- Kit padrão **sem granada** (por design de loot; `G` → toast orientando a caixa de suprimentos) — ajustável em playtest.
- **Achados da revisão adversarial v0.4, deferidos para a v0.5 (não bloqueantes):** `segmentIntersectsRect` em `visibilityMath.ts` aloca por raio×blocker (risco de GC spike; slab method allocation-free como `raycastDistance` resolve); granada no cinto com mochila lotada falha o arremesso com toast (permitir consumo direto do cinto); `hud:tactical` publica objeto novo a cada `inventory:state` (re-render do `RaidStatus` mesmo sem mudança) e `GameBus.reset()` não notifica; nits: `focusFirst` escreve `tabIndex=-1` e o caminho `active=false` não chama `release()`; assertividade reduzida no teste de bounds de `procgenValidation`.
- `needsGameBundle` sem teste direto (importa Phaser via `App` em Node); nits v0.3.2 herdados (`swapBackpackGrid`/`usedIds`, swap com duas grades lotadas, `equipment?/belt?` opcionais no tipo publicado, `version: 3` mágica).
- **QA visual final do usuário pendente** na URL publicada (o orquestrador da v0.4 não lê imagens; smoke + agente confirmaram o render, o passe final de olho é do dono).

---

## 7. Próximas frentes (v0.5)

1. **Equipamentos variados** (mochilas/cintos/armaduras com `backpackGrid`/`beltSlots`/`damageReduction` variados + loot tables).
2. **Cenário reativo** (barris/poças de óleo inflamáveis, fogo DoT, fumaça — spec §4; a explosão e os emissivos já existem como base).
3. **Áudio** (adiado da v0.4).
4. **Base Terraria-like** (stashes fabricados no mundo).
5. Arte real com o Antigravity (`available:true` nunca testado).
6. Nits v0.3.2 + `needsGameBundle` teste + CI com `smoke:run`.

---

## 8. Como iniciar a próxima sessão

1. Ler a seção 1, nesta ordem; confirmar baseline (**1116/66**, typecheck/build/smoke verdes).
2. `git status`/`git log --oneline -5`; não sobrescrever trabalho não commitado.
3. Não renomear caminhos canônicos; handoff atual: `docs/handoff v0.5.md`.
4. Não tocar em `art-raw/`, `scripts/assets/` ou PNGs.
5. **Subagentes: `opencode-go/hy4-flash#high`** (decisão do usuário na v0.4; fallback `opencode-go/deepseek-v4.1-flash#high`); sem troca silenciosa.
6. Plano curto antes de implementar; pacotes com posse de arquivos; contratos congelados primeiro; gates entre ondas; **ondas paralelas em worktrees isolados** (funcionou na v0.4: zero conflitos de merge); QA de smoke + revisão adversarial ao final.
7. Atualizar handoff/relatório ao concluir; validar; commit descritivo; `git push origin main`; informar URL.

**Antes do push:** `public/assets/` só com catálogo e PNGs aprovados; `art-raw/`/`scripts/assets/` intactos; docs protegidos intatos exceto edições autorizadas.

---

## 9. Pendências imediatas

- QA visual do usuário na URL publicada (checklist §5) — rig/armas/tiles reais já validados por smoke + visão; falta o olhar final do dono.
- Playtest das novas constantes (escuridão 0,92, cone, ruído 1200 px, colete vs explosão, densidade de frágeis).
- Achados deferidos da revisão adversarial (§6): allocation-free em `visibilityMath`, granada direto do cinto, dedupe do `hud:tactical`, nits de focus trap e de validação.
- **Notas do usuário no painel de conhecimento:** (1) munição no cinto deve contar como fonte de recarga igual à mochila; (2) botão RESET GERAL deve zerar o save.
- **Fase 2 de arte (precisa wave OpenCode primeiro):** rig dos INIMIGOS consumir catálogo (`Enemy.ts` ainda procedural — as 2 facções já têm 7 peças + mochila + acessório prontos no catálogo); props de cenário no procgen; loot de chão e FX por catálogo; barricada frágil/porta do cofre com arte própria; tiles B com variação por seed.
- **Rig v3:** cabeças regeneradas (26×28, pescoço largo, sobreposição 5,5 px) e quadril preenchido entregues; **aceitação visual final pendente do dono** (print no Lab a 4×). Item 1.4 do v3 (cano da SMG cruzando o capacete em algumas poses) é do mount/pose em código — aberto.
- Largada do Antigravity: variar a ferrugem por tile de piso; folhas brutas nas escalas relativas corretas.

---

## 10. Arquivos-chave

| Área | Arquivos |
|---|---|
| Regras/fontes | `AGENTS.md`, `docs/gdd-preliminar.md`, `docs/especificacao-tecnica.md` |
| Handoff/plano/relatório | `docs/handoff v0.5.md`, `docs/plano-implementação-v0.4.md`, `docs/relatorio-v0.4.md` |
| Contratos | `src/shared/{state,events,gameBus,ports,items,persistence,routes,loot,combat,inventoryMath,containerMath,sector,raid,weapons}.ts` |
| Matemática pura v0.4 | `src/shared/{platformMath,visibilityMath,explosionMath,tacticalHudMath}.ts` |
| Procgen | `src/shared/procgen/**` (frágeis/keycard/porta: `sectorBuilder.ts`, `validation.ts`) |
| Raid | `src/game/scenes/{RaidScene,raidLevelAssembly,TestRoomScene,BootScene}.ts`, `src/game/config.ts` |
| Sistemas v0.4 | `src/game/systems/{LightingSystem,FogOfWarSystem,lightingTuning,ExplosionSystem,CombatSystem,EnemyAiSystem,enemyAiMath,InteractionSystem}.ts` |
| Entidades v0.4 | `src/game/entities/{Grenade,Player,playerPhysics}.ts` |
| UI | `src/ui/**` (+`hooks/useFocusTrap.ts`), ponte: `src/main.tsx` + alias no `vite.config.ts` |
| Smoke | `scripts/smoke/{run-smoke.mjs,README.md}` |
| Testes | `tests/*.test.ts(s)` (66 arquivos; `tests/ui/` componentes; fixtures `tests/fixtures/`) |

---

## 11. Resumo em uma frase

A v0.4 fecha os dois maiores pilares pendentes do GDD — tensão no escuro (escuridão, lanterna, FoW, IA reagindo à luz) e cenário reativo destrutível (granada balística, barricadas frágeis, cofre trancado com keycard em sala distante) — junto com o bloco plataforma one-way (fino, `S` derruba, hook por baixo), focus trap/a11y, 140 novos testes (1116 total), code splitting (~80% menor no boot) e smoke automatizado do ciclo de run; a v0.5 herda equipamentos variados, cenário reativo inflamável, áudio e a base Terraria-like como frentes principais.
