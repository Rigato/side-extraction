# Relatório da Etapa 2 — Side Extraction

> **Data:** 2026-12-08
> **Status:** Etapa 2 concluída e validada (Blocos 3, 4 e 5 do handoff; v0.1 histórico em `docs/old/`).
> **Escopo:** inventário/peso real/stash/loadout; armas/tiro/recuo/mods; inimigos/facções/loot/containers.
> **Fontes:** `docs/gdd-preliminar.md`, `docs/especificacao-tecnica.md`, `docs/handoff v0.2.md`, `docs/plano_implementacao_etapa_2.md`.

> **Nota de estado (2026-12-08):** as seções 7–10 registram rodadas sucessivas. Em caso de divergência, vale a mais recente; o estado consolidado está no `docs/handoff v0.2.md`.

Este relatório resume o que a Etapa 2 entregou, como foi validado e o que permanece como limitação. O GDD e a especificação técnica permanecem protegidos; o GDD recebeu apenas a atualização autorizada da diretriz de proporção registrada na §8.

---

## 1. O que foi implementado

### Bloco 3 — Inventário, peso real e stash/loadout

- Grade de inventário: mochila **8×6**, stash **12×8**, sem rotação no v0.2.
- 15 definições de item: 3 armas, 5 mods, medkit, granada (dado), 2 calibres de munição e 3 tipos de loot.
- Colocação, sobreposição, busca de espaço, remoção, movimentação atômica com rollback, pilhas (`addItem`/`splitStack`) e soma de peso com mods.
- Peso real em kg alimentando o `WeightSystem` existente: **40 kg = ratio 1,0**, aceita até **48 kg = 1,2**; acima de 40 kg sobrecarrega e bloqueia o grapple.
- Stash e loadout persistentes em `localStorage` com schema versionado, validação, backup e recuperação de save corrompido.
- Loadout: arma equipada + 4 slots de mod (`muzzle`, `optic`, `underbarrel`, `magazine`), com validação de slot.
- Regra de morte: perde a mochila; mantém stash, arma equipada e mods.
- UI React: overlay de inventário (Tab), grades stash/mochila, detalhes de item, barra de peso, painel de loadout, overlay de container, HUD de arma e toasts.

### Bloco 4 — Armas, tiro, recuo e mods

- Pistola (semi), SMG (auto) e shotgun (semi, 6 pellets), com cadência, dano, carregador, reserva, recarga (`R`), dispersão dinâmica e recuo com recuperação.
- Dispersão tratada como cone total; pellets determinísticos por RNG.
- 4 mods funcionais alterando dispersão, recuo, ruído, dano, carregador e recarga.
- Projéteis com pool fixo de 64, TTL e **varredura contínua** segmento×AABB (sem tunelar em viga de 16 px), retornando ponto e normal do primeiro contato.
- Muzzle flash procedural no socket `muzzle`; troca de visual da arma no rig; recuo somado à mira pelo provider do `AimSystem`.
- Ruído de tiro publicado no Event Bus e consumido pela IA.
- HUD de arma com nome, munição, reserva, recarga, dispersão e mods.

### Bloco 5 — Inimigos, facções, loot e containers

- 2 arquétipos: **Sucateiro** (45 HP) e **Soldado Corporativo** (85 HP), com visão, cone, alcance, rajada e loot próprios.
- FSM de IA: patrulha com sonda de borda/parede, alerta por ruído, combate por cone + LOS, morte.
- Facções: jogador hostil a ambas; sucateiros e corporativos hostis entre si e brigam sozinhos.
- Combate: HP, i-frames do jogador, morte/respawn, `combat:hit` e `enemy:died`.
- Loot: tabelas ponderadas com seed, drops ao morrer, pickups no chão.
- 4 containers (2 comuns, 2 raros) com corpo estático, conteúdo determinístico, painel React e transferência por Event Bus.
- Interação por `E` com prioridade sobre o grapple quando há alvo.

---

## 2. Arquitetura

- `src/shared/` continua sem Phaser/React: itens, inventário, armas, combate, loot, persistência, portas, RNG e contratos de estado/eventos.
- `src/ui/` continua sem importar cenas/entidades/sistemas do Phaser; a única ponte é `src/game/main.ts` + `gameBus`.
- `src/game/` orquestra os sistemas na `TestRoomScene`: inventário, arma, projéteis, ruído, combate, IA, loot e interação.
- Portas congeladas no início da etapa (`InventoryPort`, `ProjectileSpawner`, `Damageable`, `UiModePort`) permitiram que 4 subagentes trabalhassem em paralelo sem editar os mesmos arquivos.
- Event Bus tipado, sem `any` na API pública; retenção de snapshot, inventário, container e modo de UI.

---

## 3. Validação

| Item | Resultado |
|---|---|
| `npm run typecheck` | Passa sem erros. |
| `npm run test:run` | **363 testes / 23 arquivos** passando. |
| `npm run build` | Passa. Bundle `1.581,83 kB` bruto / `443,50 kB` gzip; aviso conhecido de chunk > 500 kB. |
| QA navegador (WP10a) | **12/12 itens do roteiro**, 116 subchecks: 115 PASS + 1 limitação de cobertura. |
| QA focado pós-correções | **F1 PASS** (12/12), **F4 PASS** (container 3/3; pickup na tentativa válida), **F5 PASS** (6/6), smoke `/` 11/11, lab 12 cards/2 sliders. |
| Revisão adversarial (WP10b) | **APTO COM RESSALVAS**: 0 blockers, 3 majors, 6 minors. Os 3 majors e os minors F4–F6 foram corrigidos; F7–F9 ficaram como ressalvas documentadas. |
| Console no preview | 0 erros/exceções nas rotas `/` e `/?lab=1`. |
| Requisições PNG | 0. `public/assets/` continua apenas com o catálogo. |
| Catálogo/arte | `asset_catalog.json` intocado; nenhum PNG, atlas, WebP ou script de imagem criado; `art-raw/` e `scripts/assets/` intactos. |
| Documentos protegidos | GDD e especificação sem diff. |

### Correções da rodada final

- **F1** — timers de recarga/cadência não avançam com a UI aberta: a cena mede a pausa e desloca `reloadingUntil`/`nextShotAt` ao retomar; `update(0)` removido.
- **F2** — `validateLootTable` agora rejeita `defId` inexistente.
- **F3** — `ProjectileSweepResult` passou a devolver `normal` do contato, com testes de hit horizontal, vertical, diagonal, origem dentro e sem contato.
- **F4** — `interaction.update()` antes de `grapple.update()` elimina a corrida do `E` no primeiro frame.
- **F5** — backup do save é recuperado quando o principal está corrompido.
- **F6** — `RESET SAVE` limpa os runtimes de arma, evitando carregador antigo após IDs determinísticos.
- **N2** — caixote da Etapa 1 incluído nos colliders dos inimigos.

---

## 4. Ressalvas e limitações conhecidas

- **Faixas PESADO/CRÍTICO no navegador:** o QA validou NOMINAL (20,94 kg, velocidade 0,85× e pulo 0,92×); PESADO/CRÍTICO e o bloqueio de grapple > 100% dependem de playtest com mais loot ou de um hook de debug de peso. Os limites são cobertos por testes unitários.
- **Muzzle flash/recuo visual:** o estado vivo foi confirmado (flash ~43 ms restante, visível) e o recuo medido (pico ~2,40°), mas o flash de 60 ms não foi capturado em screenshot headless.
- **Recuo afeta a mira real:** o offset é somado ao ângulo usado pelos pellets. É uma semântica de shooter real, mas diverge da frase “somado visualmente” do plano; documentada como decisão.
- **Acessibilidade:** Tab é capturado pelo jogo; overlays têm `role=dialog` mas sem focus trap nem navegação por teclado nas células. Fica para um bloco de UI/acessibilidade.
- **Integração sem testes automatizados dedicados:** WeaponSystem, EnemyAiSystem, InteractionSystem e StatePublisher são validados por QA de navegador e partes puras extraídas; não há testes de cena em Vitest (ambiente node).
- **`combat:hit` em i-frames:** o evento é emitido mesmo quando o dano é bloqueado; sem consumidor hoje.
- **Tiros de inimigos não emitem ruído:** apenas tiros do jogador alimentam o `NoiseSystem`.
- **Arma recém-equipada nasce com carregador cheio** sem consumir reserva; decisão de balanceamento a revisar.
- **Mods são lógicos:** alteram atributos e aparecem no HUD, mas não são desenhados nos sockets da arma.
- **FPS headless:** 20–33 FPS em WebGL software; não representa o alvo de 60 FPS em desktop.
- **Chunk único > 500 kB:** ~1,58 MB bruto, dominado pelo Phaser; code splitting fica para quando o escopo crescer.
- **Granada:** existe como dado/definição e item de loot, mas o lançamento não foi implementado (stretch).
- **Peso só da mochila:** arma equipada e mods não somam ao ratio; decisão a validar em playtest.

---

## 5. Próximos passos

1. Playtest de balanceamento (peso, recuo, dispersão, HP/dano dos inimigos, loot).
2. Bloco 2 do handoff: iluminação, FoW e lanterna (agora com inventário e combate para integrar).
3. Bloco 6: geração procedural da raid e extração (fecha o core loop com a morte já implementada).
4. Bloco 7: progressão/base.
5. Acessibilidade e testes de integração dos sistemas de cena.
6. Code splitting quando o bundle crescer.

---

## 6. Links

- Repositório: https://github.com/Rigato/side-extraction
- Jogo (GitHub Pages): https://rigato.github.io/side-extraction/
- Asset Lab: https://rigato.github.io/side-extraction/?lab=1

---

## 7. Rodada de polish pós-playtest (2026-12-08)

Segunda rodada sobre a Etapa 2, com 6 pedidos do usuário após playtest. Contratos de loadout de 2 armas congelados antes das frentes paralelas.

| Pedido | Resultado |
|---|---|
| Grapple: segurar para recolher, soltar para parar | `reelSpeed 900 px/s`, mínimo 160 px; soltar mantém a corda; novo toque solta |
| Grapple: gravidade/pêndulo | Folga cai livre; taut remove só a radial; `A/D` na tangente (`1200`), damping `0,999` |
| Grapple: alcance −25% | **768 px** (era 1024), HUD e docs atualizados |
| Duas armas + troca | 2 slots, `activeIndex`, teclas `1`/`2`, munição/runtime por arma, mods no slot, HUD dos dois |
| Recuo estilo Soldat | Vertical + lateral por calibre, acumula/recupera, afeta a mira; pistola 3°, SMG 0,8°, shotgun 8° |
| Segunda passada de UI | Drag-and-drop com ghost/preview/swap, fallback por clique, teclado/aria, cores, quantidade e peso |
| Proporção do personagem | Investigada: R1/R6 mudaram escala/silhueta mas mantiveram ~4,38 cabeças; nova proporção exigiria passada calibrada — adiada |

Também foi implementado o **swap atômico** no `moveItem` (mesma grade, destino ocupado por um item, rollback sem estado parcial) para o fallback do drag-and-drop em grade lotada.

**Validação da rodada:** `npm run typecheck`, `npm run test:run` (**431 testes / 23 arquivos**) e `npm run build` verdes; QA focado em navegador **60/60 subchecks**, cobrindo hold-to-reel por RMB/E, roda, gravidade com folga, swing A/D com botão solto, alcance 768 (727 px ancora, 851 px não), duas armas com munição preservada e persistência do slot ativo, recuo por arma, drag/swap/clique na UI, container e regressões do lab.

**Limitações da rodada:** recuo é angular (em ±90° exatos o vertical não altera o ângulo, geometricamente correto); o recuo da arma guardada não decai enquanto inativa; o HUD do slot inativo mostra carregador 0 e capacidade base; valores de feel do grapple e do recuo são primeira passada para playtest. A proporção do personagem continua ~4,38 cabeças até uma nova passada de direção de arte.

---

## 8. Rodada de correção pós-playtest 2 (2026-12-08)

Rodada seguinte à §7, com 6 novos pedidos do usuário. A proporção, que na §7 tinha sido adiada, foi implementada.

| Pedido | Resultado |
|---|---|
| Pêndulo do grapple funcionando de fato | Pêndulo explícito em taut (`theta/omega`, gravidade do corpo desligada, `angularDamping 0,35`, `maxOmega 8`); gravidade normal em folga; velocidade tangencial preservada ao soltar |
| RMB/E continua recolhendo; só o pulo desancora | RMB/E apenas ancora/recolhe; segundo pressionar não solta; Espaço desancora e pula; agachar bloqueado enquanto preso |
| Recuo mais pronunciado, retícula e screen shake | Pistola 4,2°, SMG 1,1°, shotgun 10,5°; retícula dinâmica com abertura pela dispersão; cursor oculto em gameplay; shake shotgun > pistola > SMG |
| Equipar mods compreensível | Slot mostra tipo aceito e mod atual; compatível destacado; duplo clique acopla; incompatível desabilitado com motivo |
| Mais contraste na UI | Tokens `muted/line/panel/ink` elevados, labels maiores, foco visível |
| Proporção 3 cabeças + poses | Rig de **80 px / 3,08 cabeças**, collider 20×78, `HIP_Y=-26`; IK de 2 ossos com cotovelo para baixo; coronha no ombro para armas longas e braço dobrado para pistola |

**Validação:** `typecheck`, `test:run` (**467 testes / 23 arquivos**) e `build` verdes; QA focado em navegador **83/83 checks**, 0 blockers/majors. Cobertura: pêndulo em ângulo oscilando, recolhimento RMB/E sem desancorar, Espaço desancorando/pulando, agachar bloqueado, folga caindo até taut, retícula deslocando 22,6 px com recuo e gap crescendo, shake hierarquizado, mods compatíveis/duplo clique, contraste, 80 px/3,08 cabeças com cotovelo abaixo e coronha a 0,000 px do apoio, túnel, plataformas, câmera, alcance 768 e regressões de 2 armas/inventário/container/morte/save/lab.

**Ressalvas:** engate em viga acima com o jogador ainda apoiado na plataforma não o arranca do chão (o pêndulo atua sem apoio); nomes de cards 1×1 e motivos de socket são truncados na grade (completos em detalhes/tooltip); marcadores do lab densos. O **GDD §5** foi atualizado para o esquema de 3 cabeças com autorização explícita do usuário; a especificação técnica permanece inalterada.

---

## 9. Ajustes de HUD e humanoides (2026-12-08)

Rodada de refinamento de interface e padronização dos humanoides.

| Pedido | Resultado |
|---|---|
| Mesma proporção/tamanho/esquema para todos os humanoides | Inimigos no mesmo esquema do operador: 80 px / 3,08 cabeças, cabeça 26, tronco 28, pernas 26, collider 20×78. Diretriz registrada no GDD §5 e no handoff. |
| Cursor visível novamente | Removido o esconder do cursor; a retícula permanece. |
| Telemetria colapsável e recolhida | Inicia recolhida; botão com `aria-expanded` e +/−. |
| Operator status menor e colapsável | Compactado e com toggle; em viewport < 800 px inicia recolhido e o expandido fica em 144 px com scroll, com RESET GERAL (confirmação em 2 cliques; sala + stash/loadout/mochila) e SIMULAR MORTE em rodapé fixo sempre clicável; Backspace segue como reset rápido da sala. |
| Painel de arma no topo esquerdo | Movido para o canto; header reorganizado abaixo dele. |

**Validação:** `typecheck`, `test:run` (**474 testes / 24 arquivos**) e `build` verdes; QA focado PASS, com sobreposição minor em 1280×720 corrigida e revalidada **9/9** (bounds: header 455 < Vitals 468). Nits restantes: cards 1×1 truncados, marcadores do lab densos e bounds do inimigo morto abaixo do piso.
