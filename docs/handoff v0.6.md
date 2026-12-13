# Handoff v0.6 — Side Extraction

> **Status:** v0.6 — estado após a v0.4 (fechada) + três lotes de arte do Antigravity (v1–v4) + a **reintegração do rig v3, entregue e publicada mas NÃO aceita pelo dono**.
> **Data:** 2026-12-11.
> **Repositório:** https://github.com/Rigato/side-extraction — branch `main` (HEAD no fechamento deste handoff: `d151e94`, conferir `git log`).
> **Jogo (GitHub Pages):** https://rigato.github.io/side-extraction/ · `/?test=1` sala de teste · `/?lab=1` Asset Lab · `/?seed=42` setor reproduzível.
> **Stack:** TypeScript strict + Phaser 3.90 + React 19 + Tailwind 4 + Vite 7 + Vitest 3 (Node 22).
> **Público:** a sessão que vai continuar o projeto. **Leia a §2 antes de qualquer coisa: há um problema aberto e uma regra de modelos que não pode ser violada.**
>
> **Atualização pós-handoff (2026-12-11):** a **wave de consumo do lote v4** (pendência 3 da §6) foi integrada, verificada e publicada — inimigos agora montam o rig com as peças de facção do catálogo; loot, props, porta/barricada, FX e tiles B também foram ligados. Detalhes em `./docs/relatorio-consumo-lote-v4.md`. A **pendência 1 (cabeça do operador)** recebeu a correção de ordem de render (cabeça atrás do tronco), validada no Lab a ~5× com marcadores ligados/desligados; **falta apenas o olho do dono** para aceitar.
>
> **Atualização 2026-12-13:** migração **Chibi 1.6H + `pixelDensity` 3×** (Ondas 1–4) integrada: rig de 4 peças, collider 24×50/34, personagem 52 px, órbita 360° da arma com luvas e recuo, escala HD em tiles/props/loot/FX, catálogo v0.2 com 67 entradas (10 chibi `available:false`). Relatório em `./docs/relatorio-migracao-chibi.md`. O Lote Chibi 1 do Antigravity está **staged** em `art-raw/chibi/lote-1/`; falta aplicar os PNGs/catálogo em `public/assets/`.

---

## 1. Leia primeiro

1. `./AGENTS.md` — regras operacionais, fronteira de arte, commits e deploy.
2. `./docs/gdd-preliminar.md` — design (**§5 flexibilizada em 2026-12-10 com autorização do usuário**: altura 74–84 px montado é tolerância; pés y=0 e collider são fixos).
3. `./docs/especificacao-tecnica.md` — técnica. **Protegido, somente leitura.**
4. `./GEMINI.md` — regras do Antigravity (o outro agente, que trabalha só em arte).
5. `./docs/handoff v0.6.md` — este documento.
6. `./docs/plano-batch-assets-antigravity-v4.md` — o último plano de lote (v2 §0 e v3 §3 são as réguas de aceitação; v1–v3 ficam como histórico).
7. `./docs/relatorio-v0.4.md` — resultado da v0.4.

## 2. ⚠️ MODELOS DE SUBAGENTE (regra dura do usuário)

**Só `opencode-go/hy4-flash#high`** ou, como fallback, **`opencode-go/deepseek-v4.1-flash#high`**.
Nenhum outro modelo — nem para visão, nem para QA. Motivo: cota do plano Go. Numa rodada anterior foram usados Kimi/GPT-6/Gemini/Claude sem autorização e o usuário reprovou explicitamente. Se um modelo falhar por cota, troque para o outro autorizado, nunca para um terceiro.

**Visão:** o `hy4-flash` lê imagens; o modelo orquestrador (GLM-5.3) **não** lê. Toda verificação visual passa por subagente `hy4-flash#high`.

## 3. O problema aberto (o motivo deste handoff)

### 3.1 O que o dono diz
Depois de três tentativas (calibração de pivots/sockets, arte nova com pescoço largo, sobreposição), o dono continua vendo **cabeça (e antes a mochila) desconectadas do tronco**. A mochila foi resolvida e ele **aprovou** ("o Depois da mochila parece OK"). A **cabeça não**.

### 3.2 O que está publicado (verificado, não presumido)
- `public/assets/characters/operator/head.png` = **26×28**, `pivot/neck = {12.5, 22.5}`; catálogo com **80 entradas, todas `available:true`**.
- Confirmado por leitura direta do site publicado: o PNG servido tem 26×28 e o catálogo servido tem o pivot novo. **O deploy NÃO é o problema.**
- Gates: `typecheck` 0 erros · **1129 testes / 67 arquivos** · `build` ok · `smoke:run` PASS · Lab `80 LOADED · 0 FAILED` · 0 erros de console.

### 3.3 ⚠️ Achado técnico — provável causa raiz (leia antes de tentar de novo)
`src/game/entities/PlayerRig.ts:259`:
```ts
this.torsoPivot.add([backpack, torso, this.headImage, this.armPivot]);
```
A **cabeça é adicionada DEPOIS do tronco**, logo **renderiza NA FRENTE dele**. A "sobreposição de 5,5 px que mergulha na gola" **não fica oculta atrás do tronco** como a da mochila: ela é desenhada **por cima**, e a borda inferior da cabeça (com contorno escuro) vira uma **linha atravessando o pescoço/peito**. A mochila funcionou porque é o **primeiro** item da lista (atrás).

**Consequência:** qualquer nova arte de cabeça continuará lendo como "encaixada por cima" enquanto a ordem de render não mudar ou a arte não remover o contorno na junta.

### 3.4 Caminhos possíveis (escolher com o dono; não repetir medição como aprovação)
1. **Peça de junta (`neck`/gorget) desenhada por cima dos dois** — sprite novo (ex.: 12×8) em `torsoPivot`, adicionado DEPOIS de `headImage`, cobrindo a costura com cor contínua. É a solução mais segura: independe da ordem e da arte das duas peças.
2. **Arte sem contorno na junta** — borde inferior da cabeça e topo do tronco sem stroke na região do pescoço, cor contínua entre as peças. Combinar com (1) se necessário.
3. **Trocar a ordem de render** (`torso` depois de `headImage`) — só funciona se o topo do tronco for transparente na zona do pescoço; senão a borda do tronco corta a cabeça (problema invertido). Testar em `/?lab=1`.

### 3.5 Regra de aceitação (a régua que sobreviveu)
- **A pergunta é "quão larga é a conexão", nunca "existe contato?"** — contato de 6 px sob capacete de 26 px = cabeça flutuando.
- Validação **só** no `/?lab=1`, rig grande, marcadores DESLIGADOS, zoom 4×. Screenshot de cena escura **não** aprova rig.
- Quórum de modelos **não** substitui o dono. O dono aprovou mochila ("parece OK") e reprovou cabeça com as mesmas métricas "aprovadas". **Aceitação final = olho do dono.**

## 4. O que existe (estado do jogo)

### 4.1 v0.4 (fechada, não regredir)
Bloco plataforma one-way (laje fina 12 px, `S` derruba, hook por baixo) · Iluminação/FoW/lanterna com IA reagindo à luz · Granada balística + explosão radial + paredes frágeis · Cofre com porta e keycard em sala distante · Focus trap/a11y nos 5 overlays · 30 testes de componente React · Code splitting (entrada ~39 kB gzip; Phaser sob demanda) · Smoke Playwright do ciclo de run (`npm run smoke:run`).

### 4.2 Arte (Antigravity) — **80/80 entradas reais**
Operador (7 peças) + 2 facções (7 peças cada: scavenger, corporate) + mochilas/acessórios de facção + `operator_head_b` · 3 armas (SMG, pistola, shotgun) · 5 mods · 3 tiles A + 3 tiles B + 2 endcaps · 9 props estruturais (incl. `prop_barricade_fragile`, `prop_vault_door`, `prop_keycard_reader`) · 6 loot de chão · 6 FX (muzzle, dust, explosão ×3, grapple, smoke) · 8 ícones de UI.
Pipeline: `scripts/assets/slice_batch.py`, `process_etapa2.py`, `process_v4.py`, `process_asset.py`.

### 4.3 ⚠️ Arte entregue e NÃO consumida em gameplay
`Enemy.ts` ainda é procedural (as facções têm peças prontas) · procgen ainda usa só tiles A + caixa (9 props novos parados) · loot de chão desenhado por código (6 sprites parados) · FX por código (muzzle/explosão/dust/grapple/smoke parados) · barricada frágil e porta do cofre com arte própria não usadas · tiles B sem variação por seed.

## 5. Contratos e invariantes (v0.4 + adições)

Os invariantes 1–15 do `docs/old/handoff v0.5.md` §4 seguem valendo, com duas atualizações:
- **Humanoides:** referência ~80 px com tolerância **74–84** montado (GDD §5 flexibilizada); **pés em y=0 e collider 20×78 (44 agachado) são fixos**.
- **Ponte ui→game:** `src/ui/components/PhaserCanvas.tsx` importa `'../../game/main'`, redirecionado por alias no `vite.config.ts` para `createGame` em `src/main.tsx` (que faz o `import()` real). Alterar esse specifier sem atualizar o alias **quebra o code splitting silenciosamente**.

## 6. Pendências (ordem sugerida)

1. **Cabeça do rig** (§3) — escolher um dos caminhos, implementar, validar no Lab 4× e **pedir o ok do dono**.
2. **Âncoras das mochilas de facção:** `char_scavenger_backpack` e `char_corporate_backpack` ainda têm `back: {x: 18.5, y: 11}` (a âncora que produzia o vão de 13 px). `char_scavenger_backpack_scrap` já está em 5.5; `char_corporate_backpack_radio` em 8.5 (parcial). Corrigir antes de os inimigos consumirem o catálogo.
3. **Wave de consumo (maior salto visual):** `Enemy.ts` consumir catálogo das facções; depois props no procgen; loot de chão; FX; barricada/porta com arte; tiles B por seed.
4. **Item 1.4 do v3:** cano da arma cruzando o capacete em certas poses (mount/pose, código).
5. **Notas do usuário (painel de conhecimento):** (a) munição no cinto deve contar como fonte de recarga igual à mochila; (b) RESET GERAL deve zerar o save.
6. Nits da revisão adversarial v0.4 (handoff v0.5 §6): `segmentIntersectsRect` alocando por raio, granada no cinto com mochila lotada, dedupe do `hud:tactical`.
7. Áudio (adiado pelo usuário), cenário reativo inflamável (óleo/fogo), variedade de equipamentos, base Terraria-like.

## 7. Como rodar

```bash
npm ci && npm run dev        # / (raid), /?test=1, /?lab=1
npm run typecheck            # 0 erros
npm run test:run             # 1129 testes / 67 arquivos
npm run build                # passa
npm run smoke:run            # ciclo completo (Playwright)
```

## 8. Como iniciar a próxima sessão

1. Ler §1 e **§2 (modelos)** e **§3 (problema aberto)**.
2. `git status` / `git log --oneline -5`; não sobrescrever trabalho não commitado. **Conferir se há arte não commitada do Antigravity** (ele deixa `art-raw/`, `scripts/assets/` e `public/assets/` untracked; catálogo referenciando PNG ausente quebra o deploy).
3. **Nunca** alterar `docs/gdd-preliminar.md` ou `docs/especificacao-tecnica.md` sem autorização explícita.
4. Não tocar em `art-raw/`, `scripts/assets/` ou PNGs (território do Antigravity) — exceto commitar o que ele entregou.
5. Plano curto antes de implementar; gates entre pacotes; commit descritivo; `git push origin main`; informar a URL.
6. Verificação visual: subagente `hy4-flash#high` + **print para o dono** antes de declarar aprovado.

## 9. Arquivos-chave

| Área | Arquivos |
|---|---|
| Rig (o problema aberto) | `src/game/entities/PlayerRig.ts` (render order na linha ~259), `src/game/entities/weapons/WeaponMount.ts`, `src/game/systems/rigMath.ts` |
| Catálogo | `public/assets/asset_catalog.json` (80 entradas), `src/game/assets/{catalogValidator,bootstrap,fallbackFactory}.ts` |
| Arte | `public/assets/{characters,weapons,world,ui}/**`, `art-raw/**`, `scripts/assets/*.py`, `GEMINI.md` |
| Gameplay v0.4 | `src/game/scenes/RaidScene.ts`, `src/game/systems/{LightingSystem,FogOfWarSystem,ExplosionSystem,CombatSystem,EnemyAiSystem}.ts` |
| UI | `src/ui/**` (+ `hooks/useFocusTrap.ts`), ponte em `vite.config.ts` + `src/main.tsx` |
| Testes | `tests/*.test.ts(x)` (67 arquivos), `tests/ui/**`, `scripts/smoke/run-smoke.mjs` |
| Docs | `docs/handoff v0.6.md`, `docs/plano-batch-assets-antigravity-v{1..4}.md`, `docs/relatorio-v0.4.md` |

## 10. Resumo em uma frase

O jogo está completo na v0.4 e com **80 assets de arte reais** em jogo, mas o **encaixe visual da cabeça do rig continua reprovado pelo dono** — o deploy está correto e a causa provável é a **ordem de render** (`headImage` desenhado sobre o tronco, linha ~259 de `PlayerRig.ts`), e o próximo passo é uma peça de junta/cor contínua validada no Lab a 4× e aprovada pelo olho do dono, antes de qualquer nova produção de arte.
