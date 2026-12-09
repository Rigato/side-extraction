# Handoff v0.4 — Side Extraction

> **Status:** v0.4 — estado atual após o fechamento completo da v0.3.x (v0.3: procgen+extração+abrigo · v0.3.1: correções de playtest · v0.3.2: rework de UI + equipamento). Históricos preservados: `docs/old/handoff v0.3.md` (com a v0.3.1 anotada), `docs/old/handoff v0.2.md`, `docs/old/handoff v0.1.md`.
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
2. `./docs/gdd-preliminar.md` — design. **Protegido.** §3 editado (autorizado) na v0.3: extração Tarkov-like (loot fica no personagem; guarda/descarte manuais no abrigo).
3. `./docs/especificacao-tecnica.md` — técnica. **Protegido, somente leitura.**
4. `./docs/handoff v0.4.md` — este documento (nome exato, com espaço).
5. `./docs/plano-implementação-v0.3.2.md` (decisões E1–E8 + apêndice §8 com as divergências) e `./docs/relatorio-v0.3.md` (resultado das três rodadas, com validações).
6. Histórico: `docs/old/handoff v0.{1,2,3}.md`, planos/relatórios das etapas 1–2, `docs/old/brainstorm_finalizado_side_extraction.md`.

---

## 2. Stack, configuração e comandos

- Node 22 + npm; Vite 7; TS 5.9 strict; React 19; Tailwind 4; Phaser 3.90; Vitest 3 (node, sem Phaser nos testes).
- Phaser: 1920×1080 FIT, gravidade 2200; rotas sem router via `resolveMode` (default `'raid'`).
- Comandos: `npm ci`, `npm run dev` (5173: `/`, `/?test=1`, `/?lab=1`), `typecheck`, `test:run`, `build`, `preview`.

**Baseline atual: 968 testes / 48 arquivos**; typecheck e build verdes; bundle ~1,71 MB bruto / ~480 kB gzip (aviso conhecido de chunk; code splitting pendente).

---

## 3. O que existe

### 3.1 Core loop (v0.3, fechado)

`/` abre a raid com o loadout salvo: setor procedural por seed (8–12 salas, cofre protegido por elite, 2 extrações distantes, determinismo verificado), relógio de **15:00** (expira = morte), extração com canal de 3 s segurando `E` (cancela com dano/sair do raio). Extrair preserva a mochila; morrer/expirar/abandonar (reload) restaura o kit e esvazia o cinto; resultado → **abrigo** → rearmar → nova incursão sem reload. Stash **travada durante a raid** (enforcement no backend de todos os comandos); destravada no abrigo. Save **v3** (mochila persistente + `raidWasActive`).

### 3.2 Jogabilidade (v0.3.1)

Caixas **atravessáveis** (sem corpo físico; fora da sonda da IA via `aiSolids`; projéteis param nelas, grapple ancora). **Pulo agachado** liberado: collider crouched **44 px** (faixa de travessia ≥4 px sobre degraus de 48 px sob teto de 96), velocidade plena no ar, agachamento mantido; ancorado + agachado proibido. Lembrete da v0.3.1: "quinas" suspeitas se resolvem com dump de AABBs antes de calibrar constantes.

### 3.3 Equipamento e inventário (v0.3.2)

- **Slots de equipamento:** `armor` (**Colete Balístico**: 25% de redução de dano recebido, sem durabilidade), `belt` (**Cinto Tático**: 3 slots **1×1**), `backpack` (**Mochila Padrão** 8×6 — a mochila é item equipável; tamanhos variados são direção v0.4). Constantes em `src/shared/items.ts` (`EquipmentDef`, `BODY_ARMOR_BASIC_REDUCTION`, `BELT_GRID`).
- **UI TAB (Layout B):** faixa ARMA1·ARMA2·ARMADURA·CINTO·MOCHILA; "MOCHILA // ARMAZENAMENTO" e "CINTO // ARMAZENAMENTO" (compacto, abaixo, indicadores sutis coerentes, só quando equipados); **painel de detalhes fixo** (sem resize); **mods só com arma selecionada**; ThinWeightBar; **zero stash na raid** (coluna só no abrigo/sala de teste). O abrigo monta o MESMO `InventoryWorkspace` com stash + `allowUse=false` (medkit não se usa no abrigo).
- **Peso carregado = mochila + cinto**; equipamentos vestidos não contam (como armas). Desequipar mochila/cinto exige conteúdo vazio e devolve o item à **stash** (mid-raid recusa — gestão de equipamento é coisa do abrigo; recusas com toasts claros).
- **UI de caixa:** duas grades CAIXA ⟷ MOCHILA com drag bidirecional e **swap atômico** (`cmd:moveContainerItem`, `containerMath.moveOrSwapBetweenGrids`), sem lista/pegar-tudo, um único FECHAR âmbar, peso fino; limite de 48 kg **contando o cinto** (UI e backend com a mesma fórmula `max(0, 48 − pesoCinto)`). Guardar na caixa para liberar espaço funciona.
- **Save v4:** `loadout.equipment` + **conteúdo do cinto** (`save.belt`) + mochila; migrações v1→v4 em cadeia (aditivas: armadura+cinto na stash, mochila equipada); chave física/backup/corrupt inalteradas.
- **Eventos:** `cmd:equipEquipment/unequipEquipment/moveContainerItem` novos; `cmd:takeLoot/takeAllLoot` REMOVIDOS (o fluxo de lista morreu); `cmd:moveItem/discardItem` aceitam `'belt'`.

### 3.4 Fundação (inalterada desde a v0.2, válido)

`src/game`/`src/ui`/`src/shared` desacoplados (Event Bus tipado com retenção); rig modular 80 px/3,08 cabeças com IK; locomoção procedural; mira 360°; grapple (768 px, pêndulo explícito, RMB/E nunca desancora); 3 armas com recuo estilo Soldat + 5 mods em 4 sockets; 2 facções que brigam entre si; loot determinístico; humanoides 80 px (GDD §5).

---

## 4. Contratos e invariantes que não podem ser quebrados

1. **Sem `any` público; `src/shared/**` sem Phaser/React** (inclui `procgen/` e `containerMath`); `src/ui/**` sem `src/game/**` (exceto `main.ts`); sistemas não importam a cena.
2. **Catálogo é a fonte visual** (`available:false` não faz requisição); arte/catálogo são do Antigravity; zero PNGs criados por código.
3. **Humanoides 80 px**, collider 20×78 (**44 agachado**), pés em `y=0`.
4. **Determinismo:** toda aleatoriedade do setor deriva da seed da run; ordens de array estáveis (comparação binária); `Math.random` só na escolha de seed de run.
5. **Ciclo de run:** `raidWasActive=true` no início; `lost[]` capturado ANTES de limpar (mochila **e** cinto, chamada única concatenada); extração nunca chama `handleDeath`; `run:ended` retido antes de `ui:mode 'result'`; run abandonada (reload) restaura kit e esvazia cinto com toast.
6. **Save:** chave física `side-extraction:save:v1` NUNCA muda (backup/corrupt idem); migrações em cadeia, aditivas, nunca perdem stash; morte mantém equipamentos e perde conteúdos (mochila→kit, cinto→vazio); `handleDeath` agenda save.
7. **Stash travada na raid:** enforcement no backend para TODO comando que envolva a stash (incluindo equipar e descartar); a UI só reflete.
8. **Belt só 1×1** (`canPlaceInBelt`); peso carregado = mochila+cinto em todos os caminhos (ratio, grants, swap, container).
9. **Cleanup de cena null-safe** (guard `this.physics?.world`/`this.time` no SHUTDOWN de restart).
10. **`TestRoomScene` intocada desde a v0.3** (só o autorizado na v0.3.1: caixas passáveis); qualquer mudança exige justificativa.
11. **Grapple:** RMB/E ancora (nunca desancora), Espaço desancora, bloqueio > ratio 1,0, agachar proibido ancorado.
12. **Relógio/canal:** acumulação de `delta` (não `scene.time`); canal só acumula em modo `game`; conclusão `heldMs ≥ 3_000`; expiração = morte.

---

## 5. Como rodar e validar

```bash
npm ci && npm run dev        # / (raid), /?test=1, /?lab=1
npm run typecheck            # 0 erros
npm run test:run             # 968 testes / 48 arquivos
npm run build                # passa; aviso de chunk conhecido
npm run preview              # serve as 3 rotas
```

**Checklist rápido (raid):** `/` monta setor + HUD (seed/relógio); TAB sem stash, faixa de equipamento, cinto 1×1; equipar colete → dano de inimigo ~25% menor; caixa com drag bidirecional e swap; morte → "MOCHILA E CINTO EXTRAVIADOS", equipamentos preservados; abrigo → stash destravada, EQUIPAMENTO BÁSICO, ENTRAR NA INCURSÃO; `/?seed=42` ×2 idêntico; reload mid-raid → toast + kit; `/?test=1` stash livre + respawn; `/?lab=1` intacto; console 0 erros; 0 PNGs.

---

## 6. Limitações conhecidas (não apresentar como prontas)

- **Iluminação, FoW e lanterna não existem** (maior lacuna contra os pilares do GDD; próxima grande frente).
- **Blocos de cenário "mais claros" que parecem atravessáveis não são** — mecânica de terreno atravessável/escalável com diferenciação visual é **direção futura registrada pelo usuário** (não é bug).
- **Sem áudio; arte 100% fallback**; caminho `available:true` com PNG real nunca testado (Antigravity).
- **Granada sem lançamento/explosão**; keycard/parede frágil não implementados (cofre é "protegido").
- **Mochilas/cintos de tamanhos variados não existem** (o mecanismo equipável está pronto; é o primeiro passo natural da v0.4).
- **Base Terraria-like é direção, não implementação:** stashes fabricados, colocados no mundo, acessíveis caminhando até eles (o contrato `stashAvailable` já comporta "acessível só quando alcançável").
- **Durabilidade de armadura não existe** (25% fixo).
- **Chunk ~1,71 MB / ~480 kB gzip**; code splitting pendente; focus trap/a11y pendente.
- **Cobertura pendente:** sem testes de componente React (o major do desequipar passou por isso); integração `Container→InventorySystem` com cinto pesado; `lost[]` com cinto só por inspeção; providers de cena (`StatePublisher`, sistemas) sem Vitest dedicado; smoke de navegador do ciclo de run é manual/CDP.
- **Nits aceitos:** `swapBackpackGrid` não registra ids movidos em `usedIds`; swap impossível com as duas grades lotadas; `equipment?/belt?` opcionais no tipo publicado (backend sempre publica); magic `version: 3` no shell de abandono.
- **Balanceamento é hipótese:** 15:00, 25% de armadura, densidades, elite do cofre, 3 slots de cinto — tudo constante nomeada, ajustável em playtest.

---

## 7. Próximas frentes (v0.4)

1. **Playtest de balanceamento** com a UI nova (armadura/cinto mudam o feel do combate e do peso).
2. **Iluminação, FoW e lanterna (Bloco 2)** — pilar 2 do GDD; agora integra com a raid.
3. **Mochilas/cintos/armaduras variados** (mecanismo pronto: `EquipmentDef.backpackGrid/beltSlots/damageReduction`; loot tables e save já suportam).
4. **Terreno atravessável/escalável com diferenciação visual** (os "blocos claros").
5. **Base Terraria-like** (stashes fabricados no mundo).
6. Granada + parede frágil; keycard como variação.
7. Qualidade: testes de componente React, smoke automatizado do ciclo de run, code splitting, focus trap.

---

## 8. Como iniciar a próxima sessão

1. Ler a seção 1, nesta ordem; confirmar baseline (**968/48**, typecheck/build verdes).
2. `git status`/`git log --oneline -5`; não sobrescrever trabalho não commitado.
3. Não renomear caminhos canônicos; handoff atual: `docs/handoff v0.4.md`.
4. Não tocar em `art-raw/`, `scripts/assets/` ou PNGs.
5. **Subagentes: `opencode-go/deepseek-v4.1-flash#high`** (mudança do usuário na v0.3.2; `#max` foi o padrão até a v0.3.1); sem troca silenciosa.
6. Plano curto antes de implementar; pacotes com posse de arquivos; contratos congelados primeiro; gates entre ondas; QA de navegador + revisão adversarial ao final (o duplo-revisor pegou o único major da v0.3.2).
7. Atualizar handoff/relatório ao concluir; validar; commit descritivo; `git push origin main`; informar URL.

**Antes do push:** `public/assets/` só com catálogo e PNGs aprovados; `art-raw/`/`scripts/assets/` intactos; docs protegidos intatos exceto edições autorizadas.

---

## 9. Pendências imediatas

- Playtest de balanceamento da raid completa (armadura/cinto incluídos).
- Primeiro PNG real (Antigravity) e validação do `available:true`.
- Testes de componente React (o maior buraco de cobertura da v0.3.2).
- Granada; code splitting; focus trap/a11y.
- FPS em desktop real (alvo 60).

---

## 10. Arquivos-chave

| Área | Arquivos |
|---|---|
| Regras/fontes | `AGENTS.md`, `docs/gdd-preliminar.md`, `docs/especificacao-tecnica.md` |
| Handoff/plano/relatório | `docs/handoff v0.4.md`, `docs/plano-implementação-v0.3.2.md`, `docs/relatorio-v0.3.md` |
| Contratos | `src/shared/{state,events,gameBus,ports,items,persistence,routes,loot,combat,inventoryMath,containerMath,sector,raid}.ts` |
| Procgen | `src/shared/procgen/**` |
| Raid (cena/fluxo) | `src/game/scenes/{RaidScene,raidLevelAssembly,TestRoomScene,BootScene}.ts`, `src/game/config.ts` |
| Sistemas | `src/game/systems/{InventorySystem,SaveSystem,LootSystem?->Container,InteractionSystem,CombatSystem,WeaponSystem,ProjectileSystem,EnemyAiSystem,ExtractionSystem,RaidClockSystem,raidPopulation,locomotionMath}.ts` |
| Entidades | `src/game/entities/{Player,playerPhysics,PlayerRig,Enemy,Container,LootPickup,ExtractionPoint}.ts` |
| UI | `src/ui/inventory/{InventoryWorkspace,InventoryOverlay,ItemDetails,InventoryGrid,ItemCard,ThinWeightBar,inventoryViewMath}.tsx?`, `src/ui/equipment/**`, `src/ui/base/BaseOverlay.tsx`, `src/ui/raid/**`, `src/ui/container/**`, `src/ui/hud/{DebugHud,RaidStatus,DeathOverlay}.tsx`, `src/ui/hooks/**` |
| Testes | `tests/*.test.ts` (48 arquivos, 968 testes; fixtures `tests/fixtures/etapa{2,3,4}.ts`) |

---

## 11. Resumo em uma frase

A v0.3.x fecha com o core loop completo e maduro: raid procedural por seed com relógio de 15:00 e extração Tarkov-like (loot no personagem, morte perde mochila e cinto e mantém equipamentos), abrigo que rearma e relança, save v4 persistindo equipamento e as duas grades de armazenamento, UI de inventário/equipamento/caixa reworkada (detalhes fixos, mods contextuais, drag bidirecional, stash travada na raid), armadura com 25% de redução e cinto 3×1×1, caixas atravessáveis e pulo agachado — 968 testes verdes, dupla revisão (QA + adversarial) limpa; a v0.4 herda iluminação/FoW, equipamentos variados, terreno atravessável e a base Terraria-like como frentes principais.
