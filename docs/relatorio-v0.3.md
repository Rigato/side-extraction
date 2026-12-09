# Relatório — v0.3

> **Etapa:** v0.3 — Geração procedural do setor + extração + abrigo mínimo (Bloco 6 do handoff + hub de base)
> **Data:** 2026-12-09
> **Plano:** `./docs/plano-implementação-v0.3.md` (aprovado pelo usuário em 2026-12-09, com direções incorporadas na rev. A)
> **Repositório:** https://github.com/Rigato/side-extraction — branch `main`
> **Baseline de partida:** 474 testes / 24 arquivos (handoff v0.2)
> **Baseline de chegada:** **808 testes / 41 arquivos**; `typecheck` e `build` verdes; QA de navegador 22 checks + re-QA focado 13 checks, tudo PASS após correções.

---

## 1. O que foi entregue

O core loop do GDD §3 está fechado, com o fluxo Tarkov-like definido pelo usuário:

1. **`/` agora é a raid.** Abre direto num setor procedural com o loadout salvo (primeira vez: kit default). `/?test=1` preserva a sala de teste antiga (respawn/DeathOverlay); `/?lab=1` intacto; `?raid=1` é alias; `?seed=N` reproduz o setor.
2. **Setor procedural determinístico** (`src/shared/procgen/**`): 8 templates de sala (spawn, corredores, salões multi-nível, poços verticais calibrados para grapple, passarelas, câmara de extração, cofre), grafo de 8–12 salas principais com costuras (`stitch-*`), 2 extrações em ramos distantes (distância de grafo ≥ 3), cofre protegido em ramo opcional, empacotamento sem sobreposição, validação exaustiva (alcançabilidade, patrulhas contidas no sólido, spawn segura 480 px, aberturas ≥ 96 px, poços ≥ 288 px, navegável sem grapple obrigatório), retentativa determinística (até 64 tentativas, seeds derivadas FNV-1a). Fuzz de 1000 seeds sem falhas.
3. **População procedural** (`raidPopulation.ts`): inimigos (8–14) e containers (5–9, incluindo 1 `vault_crate` com loot superior no cofre) derivados do layout, sem rederivar seeds.
4. **Extração** (`ExtractionSystem`/`ExtractionPoint`): beacon ciano procedural, canal de 3 s segurando `E` (cancelável ao sair do raio de 64 px do centro ou levar dano), conclusão com latch, prompt integrado ao `InteractionSystem`, guard do grapple preservado.
5. **Relógio de raid 15:00** (`RaidClockSystem`): countdown por acumulação de `delta` (imune ao bug do Clock do Phaser 3.90 e às pausas de UI), avisos em 3:00 e 0:30, **expiração = run encerrada como morte** (perde a mochila).
6. **Ciclo de run completo** (`RaidScene`): `active → extracted|dead` com causa (`killed|timeout|extraction`), stats (baixas do setor, tempo, seed, carga carregada/perdida), `run:ended` retido no `GameBus` para a tela de resultado. `cmd:startRun` regenera sem reload (nova ou mesma seed); `debug:resetRoom` regenera a mesma seed; `Backspace` inerte em raid; `RESET GERAL` reseta save + raid juntos.
7. **Extração estilo Tarkov (decisão do usuário, D12):** nada vai automático para o stash. A mochila fica no personagem; no **abrigo** (`BaseOverlay`) o jogador move mochila↔stash, **descarta** itens (`cmd:discardItem`, pilha inteira, confirmação armada de 2 cliques) ou leva tudo na próxima raid.
8. **Save v3**: mochila **persistente** + flag `raidWasActive`; migrações automáticas v1→v2→v3; chave física `side-extraction:save:v1` (e backup/corrupt) inalteradas; **reload no meio da raid = run abandonada**: mochila reseta para o kit padrão + toast "INCURSÃO INTERROMPIDA" (política `applyAbandonedRun`); morte/timeout restauram o kit e preservam stash/loadout/mods.
9. **Kit básico (D17):** botão EQUIPAMENTO BÁSICO no abrigo, habilitado pelo **grant real** (`buildBasicKitGrant`): desarmado ⇒ pistola + 45× 9mm + 1 medkit; armado sem munição do tipo ⇒ 45× 9mm ou 16× 12g; grant vazio ⇒ desabilitado com explicação.
10. **HUD:** `RaidStatus` (relógio mm:ss com tons normal/warn/critical, proximidade de extração em "metros", canal em s, seed hex) montado no `DebugHud`; rótulos por modo (RAID SECTOR vs TEST ROOM); tela de resultado com copies honestas ("BAIXAS NO SETOR", "KIT PADRÃO RESTAURADO NO ABRIGO" em morte/timeout).

**Balanço da etapa:** +334 testes (474→808), 41 arquivos de teste, ~14,5k linhas em 58 arquivos, 11 commits locais, zero mudanças na `TestRoomScene`, zero PNGs, catálogo intocado, `art-raw/`/`scripts/assets/` intactos, GDD e especificação intactos exceto **uma edição autorizada** (§ abaixo).

---

## 2. Processo (ondas e subagentes)

Conforme o plano §10–11, orquestrador sem código direto; subagentes `opencode-go/deepseek-v4.1-flash#max` (reasoning max, sem troca silenciosa de modelo):

| Onda | WP | Pacote | Testes |
|---|---|---|---:|
| 0 | WP0/WP0b/WP0c | Contratos, save v3, retenção de `run:ended`, correção de fixture | +28 |
| 1 | WP1 / WP2 / WP3 (paralelos) | Procgen / regras de raid / UI resultado-base-status | 99 / 83 / 40 |
| 2 | WP4 / WP5 / WP6 (paralelos) | RaidScene+assembly / extração+relógio / população | 12 / 20 / 28 |
| 3 | WP7 (serial, sub-gates 7A/7B/7C) | Rotas, ciclo de run, save v3, abrigo, HUD | +12 (e 189 revalidados) |
| 4 | WP8 / WP9 (paralelos, read-only) | QA navegador / revisão adversarial | — |
| 5 | WP10a/b/c/d (por dono) | Correções pós-QA | +2 |
| 6 | Orquestrador | Gates, checkpoints por onda, docs, push | — |

Gates oficiais entre ondas (typecheck + suíte completa + build), checkpoint local a cada onda aprovada, push único no final.

**QA de navegador (WP8, Chromium headless via CDP):** determinismo de `/?seed=42` ×2 confirmado (SHA-256 do layout idêntico; seed 43 difere); ciclo extração→resultado→abrigo→stash/descarte/kit→reload persistente; morte com `lost` correto; timeout via atalho de debug documentado; sala de teste e lab sem regressão; 0 erros de console; 0 requisições PNG.

**Revisão adversarial (WP9):** veredito INAPTO até a correção do blocker; após WP10, APTO COM RESSALVAS (registradas abaixo). Checklist de contratos/invariantes integralmente OK (TestRoomScene com diff zero, fronteiras respeitadas, sem `any`, determinismo, save v3/migrações OK).

---

## 3. Blocker/major corrigidos (WP10)

1. **Blocker — restart da raid:** `RaidScene.cleanup` acessava `this.physics.world.resume()` durante o `SHUTDOWN` de `scene.restart` (plugin Arcade já destruído), matando o loop do Phaser e congelando o abrigo. Corrigido com guard null-safe (+ `time`). Re-QA validou reinícios repetidos, RESET GERAL e reset com a mesma seed. O mesmo guard latente existe em `TestRoomScene.cleanup` (caminho nunca exercido — registrado como nit conhecido, arquivo não tocado por decisão de escopo).
2. **Major — gate do kit básico:** o botão só habilitava "desarmado"; o caso D17 "armado sem munição" era inalcançável. Corrigido: a UI importa `buildBasicKitGrant` de `src/shared/raid` e habilita pelo grant real, com tooltip por caso; munição considerada = reserva da mochila (mesma fonte do backend, `countAmmo`).
3. **Minors:** `resetSave` zera `raidWasActive` explicitamente; medkit sem "USAR" no abrigo (a próxima run recria o player full HP); copies do resultado ("BAIXAS NO SETOR", "KIT PADRÃO RESTAURADO NO ABRIGO"); `localeCompare` → ordem binária nos `stitches` (determinismo independente de ICU); `INITIAL_BACKPACK_KIT` deduped (import de `persistence.ts`); comentários do `SaveSystem` atualizados para v3; `Backspace` literalmente inerte (`onReset: () => undefined`); rótulos do HUD por modo; badge `RAID` no loading.

---

## 4. Desvios e decisões registradas (vs. o plano)

- **D12 × GDD §3:** a extração não deposita automaticamente no stash (regra Tarkov do usuário). **GDD §3 editado no fechamento com autorização explícita** — única edição em documento protegido nesta etapa; especificação intocada.
- **Morte = kit restaurado:** `handleDeath()` reseta a mochila para o kit inicial (coerente com a política de abandono e com a definição de sucesso §1 do plano; o texto §5.5 dizia "limpa").
- **`run:ended` é retido** no `GameBus` (`publishRunEnded`/`getRunEnded`), divergindo do plano §6.2 ("não retido") — decisão WP0b do orquestrador para o `ResultOverlay` montar após o evento.
- **`SaveData` é uma visão de escrita compatível** (backpack/raidWasActive opcionais até o writer persistir); `parseSave` devolve `SaveV3` estrito. Leniência de parse v3-sem-campos documentada como transitória.
- **`RunState` com campos de raid opcionais** (`?`) em vez de obrigatórios (decisão WP0 para o StatePublisher compilar antes do WP7; consumidores usam `?? null`).
- **Sala de teste herda a mochila persistente** do personagem (coerente com a regra Tarkov; `/?test=1` é sandbox).
- **Costuras `stitch-*`:** o layout tem 15–23 salas no array (8–12 principais + costuras que exprimem as portas); renderizadas como corredores.
- **Cofre com 3 eletrônicos garantidos** (2 da tabela `vault_crate` + 1 do layout); ajuste a 1 linha se o playtest quiser ×2.
- **Beacon com `interactionKind 'pickup'`** (interface congelada só admite `container|pickup`).
- **`kills` = baixas de inimigos no setor** (inclui facções se matando); label honesto no resultado.
- **`getGameBootContext().mode` mapeia `raid→test`** (inofensivo; BootScene resolve a URL; candidato a limpeza futura).
- **Fixture `BASIC_KIT_GRANT_FULL` corrigida pela própria sessão do WP0** (dono do arquivo) durante a onda 1, antes do checkpoint — não houve violação de posse, mas o commit da onda agrupou a edição.
- **Math.random** apenas na escolha de seed de run (boot sem `?seed` e `cmd:startRun` sem seed); todo o procgen é determinístico a partir da seed.

---

## 5. Limitações conhecidas (não apresentar como prontas)

- **Iluminação, FoW e lanterna continuam sem existir** (Bloco 2) — a raid acontece em "escuro relativo" atual; a linha de visão dos inimigos é lógica.
- **Granada segue sem lançamento/explosão**; parede frágil/keycard não implementados (cofre é "protegido", não "trancado").
- **Arte 100% fallback**; caminho `available:true` com PNG real ainda não exercitado.
- **Chunk único ~1,71 MB bruto / ~480 kB gzip** (aviso conhecido; code splitting pendente).
- **Combate de elite do cofre e trajeto a pé até o beacon não foram jogados ponta a ponta pelo QA** (teleporte/remoção de debug usados; o canal, o resultado e o save foram reais).
- **Timeout validado com atalho de debug** (`RaidClockSystem.reset(6000)`), não com 15 min reais.
- **FPS headless 26–31 sob carga** (SwiftShader); alvo de 60 em desktop não validado.
- **Cobertura de testes pendente:** systems de cena (ExtractionSystem/RaidClockSystem/StatePublisher providers) sem testes dedicados; reinício de cena só é coberto por smoke de navegador manual; `parseBootSeed`/seed de boot sem teste unitário; retentativa determinística do procgen sem teste que force falha; overlays React sem testes de componente (só view math + smoke SSR).
- **Nits registrados:** guard latente em `TestRoomScene.cleanup`; `PIXELS_PER_METER` duplicado (extractionMath × resultViewMath); `lastRunEnded` não limpo em `run:started`; `sector.ts` com `LootTableId | 'vault_crate'` redundante; comentário `GridItem` não usado em `persistence.ts`.
- **Balanceamento é hipótese:** relógio 15:00, densidades, guarda corporativo da extração e elite do cofre precisam de playtest com mouse real.

---

## 6. Evidências

- QA de navegador: `/tmp/opencode/wp8-*.log|json|png` (WP8) e `/tmp/opencode/wp8b-*` (re-QA focado).
- Logs de validação do orquestrador: suíte 808/41, `typecheck`/`build` verdes em todos os gates.
- Commits da etapa (11): rename AGENTS.md · plano · contratos WP0 · retenção WP0b · onda 1 (WP1–WP3) · onda 2 (WP4–WP6) · integração WP7 · correções WP10 · labels WP10d · (docs finais no fechamento).

---

## 7. Próximos passos sugeridos

1. **Playtest de balanceamento** da raid (relógio, densidades, elite do cofre, canal de 3 s, Tarkov-flow de stash) — a URL publicada é o ambiente oficial de teste.
2. **Iluminação/FoW/lanterna (Bloco 2):** agora faz ainda mais sentido — a raid é o produto central e "explorar no escuro" é o pilar 2 do GDD.
3. Granada (lançamento/explosão) e, com ela, parede frágil destrutível como acesso alternativo ao cofre; keycard como variação futura.
4. Cobertura: smoke automatizado do ciclo de run (o teste que teria pego o blocker), testes dos providers do StatePublisher, extração da seed de boot para módulo puro testável.
5. Code splitting do bundle; acessibilidade (focus trap) segue pendente da v0.2.
6. Tela de abrigo completa (Bloco 7) substituindo o hub atual quando o design amadurecer.

---

## 8. Apêndice — correções v0.3.1 (pós-playtest, 2026-12-09)

Três pedidos do usuário para viabilitar o playtest do procgen, entregues na sequência:

1. **Stash inacessível na raid:** UI de inventário contextual ("MOCHILA // INCURSÃO" com stash bloqueada na raid; abrigo com stash; sala de teste livre) + enforcement de backend em todos os comandos que envolvem a stash. Direção futura registrada: **base estilo Terraria** — stashes fabricados, colocados no mundo, acessíveis caminhando até eles.
2. **Caixas atravessáveis:** `Container.passable` (sem corpo físico), fora do caminho de personagens e da sonda da IA (`aiSolids`); projéteis continuam parando nelas e o grapple ancora.
3. **Pulo agachado:** liberado com collider agachado de 44 px (1 bloco com 4 px de folga) e velocidade horizontal plena no ar.

O QA flagou uma "quina" da seed 42 que se revelou, após diagnóstico com dump de AABBs, uma parede selada da câmara de extração lida erroneamente como degrau — o mecanismo de pulo agachado está validado em geometria real e sintética. Detalhes e evidências em `docs/plano-implementação-v0.3.md` §17.1 e `/tmp/opencode/wp8c-|wp8d-|wp8e-*`.

**Validação final da v0.3.1: 839 testes / 44 arquivos** (baseline v0.3: 808/41); typecheck/build verdes.

---

## 9. Apêndice — v0.3.2 (fechamento da v0.3.x, 2026-12-09)

Última rodada funcional da v0.3.x (rework de UI + equipamento), antes do handoff v0.4:

1. **UI de inventário reworkada (Layout B):** faixa de equipamento (ARMA1·ARMA2·ARMADURA·CINTO·MOCHILA), "MOCHILA // ARMAZENAMENTO" e "CINTO // ARMAZENAMENTO" (compacto, logo abaixo, indicadores sutis coerentes, só quando equipados), painel de detalhes com **altura fixa** (fim do resize ao selecionar), **mods só com arma selecionada**, ThinWeightBar, e **zero stash na raid** (a coluna só existe no abrigo/sala de teste).
2. **Slots de equipamento:** Body Armor (Colete Balístico, **25% de redução de dano**, sem durabilidade) e Cinto Tático (**3 slots 1×1**); **mochila virou item equipável** (Mochila Padrão 8×6; tamanhos variados ficam para a v0.4). Equipar/desequipar com recusas atômicas; morte mantém equipamentos e perde os conteúdos (mochila → kit, cinto → vazio).
3. **UI de loot de caixa repensada:** duas grades (CAIXA ⟷ MOCHILA) com drag bidirecional e swap atômico, sem lista, sem pegar-tudo, um único FECHAR âmbar, peso fino; limite de 48 kg contando o cinto (UI e backend com a mesma fórmula).
4. **Save v4** (mochila E cinto persistidos, `loadout.equipment`, migrações v1→v4 aditivas com armadura+cinto na stash e mochila equipada); eventos `cmd:takeLoot/takeAllLoot` removidos; `cmd:equipEquipment/unequipEquipment/moveContainerItem` novos.
5. **QA/revisão:** 34 checks de navegador (tudo PASS exceto 1 major corrigido — desequipar mochila deixava o item invisível; dois revisores independentes convergiram) + revisão adversarial APTO COM RESSALVAS (majors/minors corrigidos na rodada WP8).

Detalhes e divergências em `docs/plano-implementação-v0.3.2.md` §8; evidências em `/tmp/opencode/wp6v032/`.

**Validação final da v0.3.x: 968 testes / 48 arquivos**; typecheck/build verdes. Handoff da próxima rodada: `docs/handoff v0.4.md`.
