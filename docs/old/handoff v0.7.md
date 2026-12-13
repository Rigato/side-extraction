# Handoff v0.7 — Side Extraction

> **Status:** pós-migração **Chibi 1.6H + sprites HD 3×** (2026-12-13). O jogo está na v0.4 funcional com o rig novo, **67/67 assets HD** e mods visuais ligados.
> **Repositório:** https://github.com/Rigato/side-extraction — branch `main` (HEAD no fechamento: conferir `git log --oneline -5`).
> **Jogo (GitHub Pages):** https://rigato.github.io/side-extraction/ · `/?test=1` sala de teste · `/?lab=1` Asset Lab · `/?seed=42` setor reproduzível.
> **Stack:** TypeScript strict + Phaser 3.90 + React 19 + Tailwind 4 + Vite 7 + Vitest 3 (Node 22).

---

## 1. Leia primeiro

1. `./AGENTS.md` — regras operacionais, fronteira de arte, commits e deploy.
2. `./docs/gdd-preliminar.md` — design. **Atualizado em 2026-12-13 (autorizado):** §5 agora descreve 52 px / 1,6 cabeças / collider 24×50 (34 agachado) / rig de 4 peças.
3. `./docs/especificacao-tecnica.md` — técnica. **Atualizada em 2026-12-13:** rig Chibi, `pixelDensity`, pipeline HD 3× e contrato v0.2 do catálogo.
4. `./GEMINI.md` — regras do Antigravity (o outro agente, que trabalha só em arte).
5. `./docs/handoff v0.7.md` — este documento.
6. `./docs/plano-iluminacao-fow-v2.md` — **novo plano ativo** do Antigravity para iluminação atmosférica/FoW v2 (9 PNGs `light_*`/`fx_*`). **Não mover** este documento para `old/` enquanto estiver em uso.
7. `./docs/old/` — histórico completo (handoffs v0.1–v0.6, planos e relatórios de etapas/v0.3/v0.4, lotes de arte v1–v4, plano/report da migração Chibi, instruções antigas do Antigravity). **Nada aqui é regra vigente**, só contexto.

> **Organização de `docs/`:** a raiz guarda apenas as fontes da verdade (`gdd-preliminar.md`, `especificacao-tecnica.md`), este handoff e documentos **novos** do Antigravity. Todo documento já consumido vai para `docs/old/`; **não mover** documentos novos do Antigravity enquanto ele estiver trabalhando.

## 2. ⚠️ MODELOS DE SUBAGENTE (regra dura do usuário)

**Só `opencode-go/hy4-flash#high`** ou, como fallback, **`opencode-go/deepseek-v4.1-flash#high`**.
Nenhum outro modelo — nem para visão, nem para QA. Motivo: cota do plano Go. Se um modelo falhar por cota/limite, troque para o outro autorizado, nunca para um terceiro.

**Visão:** o `hy4-flash` lê imagens; o orquestrador (GLM-5.3) não. Toda verificação visual passa por subagente `hy4-flash#high` + print final para o dono.

## 3. Estado atual (não regredir)

### 3.1 Jogo (v0.4)
Bloco plataforma one-way (laje fina, `S` derruba, hook por baixo) · iluminação/FoW/lanterna reagindo à luz · granada balística + explosão radial + paredes frágeis · cofre com porta e keycard em sala distante · focus trap/a11y nos 5 overlays · 30 testes de componente React · code splitting · smoke Playwright do ciclo de run.

### 3.2 Personagens — Chibi 1.6H
- **52 px** montado (tolerância 48–56), pés em `y=0`, collider **24×50**, agachado **34**, olho **34/24**.
- **Rig de 4 peças:** `body` (36×44, cabeça+tronco), `backpack` atrás, `foot` ×2 e `hand` ×1/×2 na arma. **Sem costura de pescoço, sem cotovelo, sem joelho.**
- Arma + luvas orbitam `weapon_anchor` a 360°; flip **horizontal** (`scaleX`) em ±90°; recuo visual no jogador e nos inimigos; mão dianteira em `foregrip ?? underbarrel`.
- Animação: órbita elíptica das botas, bobbing, lean por velocidade/peso/mira, secondary motion da mochila, squash & stretch de pulo/queda/pouso.
- Inimigos usam o mesmo rig chibi + arma real do catálogo (scavenger = shotgun; corporate = SMG).

### 3.3 Arte — 67/67 HD 3×
- Lote Chibi 1: 3 facções completas (body/body_b/foot/hand), 3 armas chibi (pistol 22×16, SMG 38×20, shotgun 44×16 lógicos) e 5 mods.
- Lote Chibi 2A: 9 props técnicos (pipes, light_fixture, vent_duct, cables, terminal, keycard_reader, valve, sign_industrial, rubble).
- PNGs reais são **3×** (`pixelDensity: 3`); `width`/`height`/`pivot`/`sockets` do catálogo são sempre **lógicos (1×)**.
- `getCatalogDisplayScale` resolve a escala pelo frame real (ou `1/pixelDensity`); `TileSprite` usa `setTileScale`; `Container` usa `setDisplaySize`.
- **Mods ligados** ao `WeaponMount`: `mod_suppressor→mod_silencer`, `mod_optic→mod_optic_basic`, `mod_foregrip→mod_grip_tactical`, `mod_extended_mag→mod_mag_extended`, `mod_compensator→mod_compensator`.
- Lab: `rigScale 3`, seletor de facção **OPER/SCAV/CORP**, presets de mods **OFF/KIT/COMP**, marcadores ligáveis.

### 3.4 Gates de referência (2026-12-13)
`typecheck` 0 erros · **1144 testes / 70 arquivos** · `build` ok · `smoke:run` PASS · Lab **67 ASSETS · 67 LOADED · 0 FAILED · 0 FALLBACK** · 0 erros de console.

## 4. Pendências (ordem sugerida)

1. **Iluminação/FoW v2 (novo plano ativo):** `./docs/plano-iluminacao-fow-v2.md` pede RenderTexture em 1/2 escala, cone suave com oclusão, feixe volumétrico `ADD`, luminárias/terminais/leitores emitindo luz, visores por facção, vinheta/névoa/poeira e FoW com fade + memória tática. **Antes de implementar, conferir se os 9 PNGs `light_*`/`fx_*` e as entradas `available:true` já estão no working tree/catálogo**; o plano diz que sim, mas a última verificação local ainda não os encontrou. Não mover o documento para `old/`.
2. **Poses extremas da arma (código):** em mira **-90°** o corpo da arma encosta/cruza o capacete; em **+90°** o cano desce abaixo da linha do piso. Ajustar raio/limite de órbita ou prioridade de render; validar no Lab 360° e no `?test=1`.
3. **Marcadores do Lab:** vários sockets coincidem no peito/botas e os marcadores ficam sobrepostos. Se atrapalhar o QA, agrupar por peça/seleção ou desenhar só o socket do asset selecionado.
4. **Antigravity — próximos lotes:** Lote Chibi 2B (tiles/ambiente HD 3×) e Lote Chibi 3 (loot/FX/ícones HD), se ainda não entregues. Conferir `docs/` por documento novo e **não movê-lo** para `old/` enquanto estiver em uso.
5. **Notas do usuário:** (a) munição no cinto deve contar como fonte de recarga igual à mochila; (b) RESET GERAL deve zerar o save.
6. **Nits da revisão adversarial v0.4:** `segmentIntersectsRect` alocando por raio, granada no cinto com mochila lotada, dedupe do `hud:tactical`.
7. **Conteúdo adiado:** áudio, cenário reativo inflamável (óleo/fogo), variedade de equipamentos, base Terraria-like.

## 5. Como rodar e validar

```bash
npm ci && npm run dev        # / (raid), /?test=1, /?lab=1
npm run typecheck            # 0 erros
npm run test:run             # 1144 testes / 70 arquivos
npm run build                # passa
npm run smoke:run            # ciclo completo (Playwright)
```

- **Rig/arte:** `/?lab=1` em 1920×1080, rig grande, marcadores ON e OFF, facções OPER/SCAV/CORP, mira 0/90/180/-90, mods OFF/KIT/COMP.
- **Gameplay:** `/?test=1` (corrida, pulo, crouch, drop-through, lanterna, inimigos) e `/?seed=42`.
- **Aceitação final = olho do dono**, não quórum de modelos.

## 6. Arquivos-chave

| Área | Arquivos |
|---|---|
| Rig/junta | `src/game/entities/PlayerRig.ts`, `src/game/entities/rig/rigMath.ts`, `src/game/entities/enemies/enemyVisual.ts`, `src/game/entities/weapons/WeaponMount.ts` |
| Física | `src/game/entities/playerPhysics.ts`, `src/game/entities/enemies/enemyProportions.ts`, `src/game/entities/Player.ts` |
| Catálogo/HD | `public/assets/asset_catalog.json`, `src/game/assets/{catalogValidator,catalogDisplay,bootstrap,fallbackFactory}.ts` |
| Cenas | `src/game/scenes/{RaidScene,TestRoomScene,LabScene,raidLevelAssembly,roomProps}.ts` |
| UI | `src/ui/**` (+ `useFocusTrap`), ponte `src/ui/components/PhaserCanvas.tsx` ↔ `src/main.tsx` + alias no `vite.config.ts` |
| Testes | `tests/*.test.ts(x)` (70 arquivos), `tests/ui/**`, `scripts/smoke/run-smoke.mjs` |
| Docs | `docs/gdd-preliminar.md`, `docs/especificacao-tecnica.md`, `docs/handoff v0.7.md`, `docs/old/**` |

## 7. Regras que continuam valendo

- **Nunca** alterar `docs/gdd-preliminar.md` ou `docs/especificacao-tecnica.md` sem autorização explícita (esta rodada teve autorização; a próxima não tem).
- Não editar `art-raw/**`, `scripts/assets/**` nem PNGs (`public/assets/**`) — território do Antigravity; exceção: commitar o que ele entregou.
- **Catálogo:** o OpenCode não altera `asset_catalog.json` fora de bootstrap autorizado; depois disso é território do Antigravity.
- Conferir `git status` antes de commitar; manter `dist/` e `node_modules/` fora do git; push em `main` dispara o deploy.

## 8. Resumo em uma frase

O jogo está na v0.4 com o rig **Chibi 1.6H** e **67/67 assets HD 3×** integrados (personagens, armas, mods, props), gates verdes e deploy publicado; o próximo foco é polir as poses extremas da arma/marcadores do Lab e receber os próximos lotes de arte do Antigravity.
