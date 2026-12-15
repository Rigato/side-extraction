# Handoff v0.8 — Side Extraction

> **Status:** pós-**Lote Chibi 2B** + **Iluminação/FoW v2** (2026-12-13). O jogo está na v0.4 funcional, com o rig Chibi 1.6H, **76/76 assets** carregados, cenário HD 3× e iluminação atmosférica em produção.
> **Repositório:** https://github.com/Rigato/side-extraction — branch `main` (HEAD no fechamento: `10c4a1f`; conferir `git log --oneline -5`).
> **Jogo (GitHub Pages):** https://rigato.github.io/side-extraction/ · `/?test=1` sala de teste · `/?lab=1` Asset Lab · `/?seed=42` setor reproduzível.
> **Stack:** TypeScript strict + Phaser 3.90 + React 19 + Tailwind 4 + Vite 7 + Vitest 3 (Node 22).

---

## 1. Leia primeiro

1. `./AGENTS.md` — regras operacionais, fronteira de arte, commits e deploy.
2. `./docs/gdd-preliminar.md` — design. Atualizado em 2026-12-13: §5 descreve 52 px / 1,6 cabeças / collider 24×50 (34 agachado) / rig de 4 peças.
3. `./docs/especificacao-tecnica.md` — técnica. Atualizada em 2026-12-13: rig Chibi, `pixelDensity`, pipeline HD 3× e contrato v0.2 do catálogo.
4. `./GEMINI.md` — regras do Antigravity (agente de arte).
5. `./docs/handoff v0.8.md` — este documento.
6. `./docs/old/` — histórico completo (handoffs v0.1–v0.7, planos, relatórios, lotes de arte, plano de iluminação v2 e entrega do Lote 2B). **Nada aqui é regra vigente**, só contexto.

> **Organização de `docs/`:** a raiz guarda apenas as fontes da verdade (`gdd-preliminar.md`, `especificacao-tecnica.md`), este handoff e documentos **novos** do Antigravity ainda em uso. Todo documento consumido vai para `docs/old/`; **não mover** documentos novos do Antigravity enquanto ele estiver trabalhando.

## 2. ⚠️ MODELOS DE SUBAGENTE (regra dura do usuário)

**Só `opencode-go/hy4-flash#high`** ou, como fallback, **`opencode-go/deepseek-v4.1-flash#high`**.
Nenhum outro modelo — nem para visão, nem para QA. Motivo: cota do plano Go. Se um modelo falhar por cota/limite, troque para o outro autorizado, nunca para um terceiro.

**Visão:** o `hy4-flash` lê imagens; o orquestrador (GLM-5.3/DeepSeek) não. Toda verificação visual passa por subagente `hy4-flash#high` + print final para o dono.

## 3. Estado atual (não regredir)

### 3.1 Jogo (v0.4)
Bloco plataforma one-way (laje fina, `S` derruba, hook por baixo) · iluminação/FoW/lanterna reagindo à luz · granada balística + explosão radial + paredes frágeis · cofre com porta e keycard em sala distante · focus trap/a11y nos 5 overlays · 30 testes de componente React · code splitting · smoke Playwright do ciclo de run.

### 3.2 Personagens — Chibi 1.6H
- **52 px** montado (tolerância 48–56), pés em `y=0`, collider **24×50**, agachado **34**, olho **34/24**.
- **Rig de 4 peças:** `body` (36×44, cabeça+tronco), `backpack` atrás, `foot` ×2 e `hand` ×1/×2 na arma. **Sem costura de pescoço, sem cotovelo, sem joelho.**
- Arma + luvas orbitam `weapon_anchor` a 360°; flip **horizontal** (`scaleX`) em ±90°; recuo visual no jogador e nos inimigos; mão dianteira em `foregrip ?? underbarrel`.
- Animação: órbita elíptica das botas, bobbing, lean por velocidade/peso/mira, secondary motion da mochila, squash & stretch de pulo/queda/pouso.
- Inimigos usam o mesmo rig chibi + arma real do catálogo (scavenger = shotgun; corporate = SMG).

### 3.3 Arte — 76/76 carregados
- **76/76 assets disponíveis** no catálogo (`available: true`); 43 declaram **`pixelDensity: 3`** (13 personagens, 8 armas, 8 tiles e 14 props de mundo). Os outros 33 são **FX/luz/ícones/loot em 1× por design**.
- **Lote Chibi 2B (13 PNGs HD 3×, `pixelDensity: 3`):**
  - Tiles: `tile_industrial_floor`, `tile_industrial_floor_b`, `tile_grate_floor`, `tile_industrial_wall`, `tile_industrial_wall_b`, `tile_metal_platform`, `tile_platform_endcap_l`, `tile_platform_endcap_r`.
  - Hero props: `prop_crate` (48×48, pivot base), `prop_barrel` (36×48), `prop_barricade_fragile`, `prop_vault_door` (48×96, leitor), `prop_locker` (48×64).
- **Tiles HD:** `TileSprite` com `setTileScale(display.x, display.y)`; a plataforma metal ocupa só os **12 px** lógicos superiores.
- **Endcaps:** `tile_platform_endcap_l/r` (6×12) são acoplados nas pontas **livres** das plataformas `metal` na raid e na `TestRoomScene`, com pivô/escala do catálogo, `depth: 0` e **sem colisão**. A detecção considera paredes/vizinhos metal encostados.
- **Caixas/containers:** com `prop_crate` presente, o `Container` usa só o `Image` HD limpo; o overlay procedural antigo (moldura/linha/rebites) existe **apenas no fallback geométrico**. Isso também corrigiu o descompasso no fade do FoW.
- **Props de piso:** o pool determinístico agora inclui `prop_barrel`; portas/containers/spawn continuam protegidos pelas regras de `roomProps`.
- **Mods ligados** ao `WeaponMount`: `mod_suppressor→mod_silencer`, `mod_optic→mod_optic_basic`, `mod_foregrip→mod_grip_tactical`, `mod_extended_mag→mod_mag_extended`, `mod_compensator→mod_compensator`.
- **Lab:** `rigScale 3`, seletor de facção **OPER/SCAV/CORP**, presets de mods **OFF/KIT/COMP**, marcadores ligáveis; clicar nos cards mostra preview com pivô/sockets.

### 3.4 Iluminação atmosférica & Fog of War v2
- **`LightingSystem`:** `darknessRT` + `coneRT` em `RenderTexture` de **1/2 resolução** (`rtScale = 0.5`, `setScale(2)`); cone com `light_mask_cone` + **shadow quads** e penetração de **6 px** na face das paredes; feixe volumétrico `light_beam_volumetric` em `ADD`; poças com `light_mask_radial`; luminárias com `light_fixture_cone` + flicker determinístico; bloom `light_glow_soft`; visores `light_visor_glow` por facção (**âmbar Scavenger**, **vermelho Corporate**); vinheta, névoa e poeira com pools/fallback seguro.
- **Projeção sem lag:** o raycast é híbrido (33 raios-base + vértices, teto de 96) e recomputa a cada **45 ms / 4 px / 0,8°**; o `worldToRT` roda **todo frame**, então o cone acompanha a câmera mesmo no scroll suave.
- **FoW v2:** cone com LOS + **percepção próxima 360° de 115 px** com LOS livre; budget de recompute **50 ms / 8 px / 1,5°**; fade-in **120 ms**, fade-out **350 ms**; containers já descobertos ficam em alpha **0,35** como memória tática; visores acompanham o alpha do corpo.
- **Gotcha do Phaser 3.90/WebGL:** `darknessRT.erase([outraRT])` é aceito pela API mas **não apaga pixels** no capture+blit. A solução em produção usa `Image` proxies apontando para `coneRT.texture`/`holesRT.texture` no batch de erase. **Não voltar** a passar RT direto para `erase`.
- **Aceitação visual:** QA `hy4-flash#high` em `/?seed=42`, `/?test=1` e `/?lab=1` deu **PASS**; o cone tem laterais suaves e extremidade arredondada em sala aberta, sombras reais encostam nas paredes, visores e container limpo confirmados. O spawn em corredor estreito pode exibir **corte reto de oclusão de parede** (correto, não é borda da máscara).
- **Performance:** o headless do QA usa SwiftShader e não serve como métrica de FPS; a validação final de 60 FPS é no navegador real do dono.

### 3.5 Gates de referência (2026-12-13)
- `typecheck` **0 erros**.
- **1166 testes / 71 arquivos** (`npm run test:run`).
- `build` ok.
- `smoke:run` **PASS**: `76 LOADED · 0 FALLBACK · 0 FAILED`, **0** erros/avisos de console.
- Lab: **76 ASSETS · 76 LOADED · 0 FALLBACK · 0 FAILED**.
- Catálogo ao vivo conferido no GitHub Pages: **76/76 disponíveis**, 13 assets do Lote 2B com `pixelDensity: 3`.

## 4. Pendências (ordem sugerida)

1. **Poses extremas da arma (código):** em mira **-90°** o corpo da arma encosta/cruza o capacete; em **+90°** o cano desce abaixo da linha do piso. Ajustar raio/limite de órbita ou prioridade de render; validar no Lab 360° e no `?test=1`.
2. **Marcadores do Lab:** vários sockets coincidem no peito/botas e os marcadores ficam sobrepostos. Se atrapalhar o QA, agrupar por peça/seleção ou desenhar só o socket do asset selecionado.
3. **Notas do usuário:** (a) munição no cinto deve contar como fonte de recarga igual à mochila; (b) RESET GERAL deve zerar o save.
4. **Antigravity — próximos lotes:** Lote Chibi 3 (loot/FX/ícones HD), se ainda não entregue. Conferir `docs/` por documento novo e **não movê-lo** para `old/` enquanto estiver em uso.
5. **Barris / química inflamável:** `prop_barrel` já está no cenário; óleo/fogo reativo e explosões em cadeia seguem adiados (conteúdo futuro).
6. **Aceitação do dono:** conferir no navegador real o contraste da iluminação v2 e o FPS; o QA headless não mede GPU real.
7. **Conteúdo adiado:** áudio, variedade de equipamentos, base Terraria-like.

## 5. Como rodar e validar

```bash
npm ci && npm run dev        # / (raid), /?test=1, /?lab=1, /?seed=42
npm run typecheck            # 0 erros
npm run test:run             # 1166 testes / 71 arquivos
npm run build                # passa
npm run smoke:run            # ciclo completo (Playwright)
```

- **Rig/arte:** `/?lab=1` em 1920×1080, rig grande, marcadores ON e OFF, facções OPER/SCAV/CORP, mira 0/90/180/-90, mods OFF/KIT/COMP; clicar nos cards dos tiles/props do Lote 2B.
- **Gameplay:** `/?test=1` (corrida, pulo, crouch, drop-through, lanterna, inimigos, endcaps das plataformas) e `/?seed=42`.
- **Aceitação final = olho do dono**, não quórum de modelos.

## 6. Arquivos-chave

| Área | Arquivos |
|---|---|
| Rig/junta | `src/game/entities/PlayerRig.ts`, `src/game/entities/rig/rigMath.ts`, `src/game/entities/enemies/enemyVisual.ts`, `src/game/entities/weapons/WeaponMount.ts` |
| Física | `src/game/entities/playerPhysics.ts`, `src/game/entities/enemies/enemyProportions.ts`, `src/game/entities/Player.ts` |
| Catálogo/HD | `public/assets/asset_catalog.json`, `src/game/assets/{catalogValidator,catalogDisplay,bootstrap,fallbackFactory}.ts` |
| Cenas | `src/game/scenes/{RaidScene,TestRoomScene,LabScene,raidLevelAssembly,roomProps}.ts` |
| Iluminação/FoW | `src/game/systems/{LightingSystem,FogOfWarSystem,lightingTuning}.ts`, `src/shared/visibilityMath.ts` |
| UI | `src/ui/**` (+ `useFocusTrap`), ponte `src/ui/components/PhaserCanvas.tsx` ↔ `src/main.tsx` + alias no `vite.config.ts` |
| Testes | `tests/*.test.ts(x)` (71 arquivos), `tests/ui/**`, `scripts/smoke/run-smoke.mjs` |
| Docs | `docs/gdd-preliminar.md`, `docs/especificacao-tecnica.md`, `docs/handoff v0.8.md`, `docs/old/**` |

## 7. Regras que continuam valendo

- **Nunca** alterar `docs/gdd-preliminar.md` ou `docs/especificacao-tecnica.md` sem autorização explícita.
- Não editar `art-raw/**`, `scripts/assets/**` nem PNGs (`public/assets/**`) — território do Antigravity; exceção: commitar o que ele entregou.
- **Catálogo:** o OpenCode não altera `asset_catalog.json` fora de bootstrap autorizado; depois disso é território do Antigravity.
- Conferir `git status` antes de commitar; manter `dist/` e `node_modules/` fora do git; push em `main` dispara o deploy.
- Documentos consumidos vão para `docs/old/`; não apagar. Documento novo do Antigravity fica na raiz de `docs/` enquanto estiver em uso.
- Modelos de subagente: somente `opencode-go/hy4-flash#high` ou fallback `opencode-go/deepseek-v4.1-flash#high`.

## 8. Resumo em uma frase

O jogo está na v0.4 com Chibi 1.6H, **76/76 assets** (43 HD 3×, incluindo o Lote 2B), iluminação/FoW v2 publicada e gates verdes; o próximo foco é polir as poses extremas da arma/marcadores do Lab e receber o próximo lote de arte do Antigravity.
