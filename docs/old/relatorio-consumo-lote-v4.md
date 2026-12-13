# Consumo do lote de arte v4 — Side Extraction

> **Status:** integração concluída (2026-12-11). O lote v4 do Antigravity já estava commitado (`f586f1a`); este relatório cobre a **verificação** do pacote e a **wave de consumo** que colocou as peças em jogo.
> **Escopo:** apenas `src/**`, testes e docs. Nada em `art-raw/`, `scripts/assets/` ou `public/assets/` foi alterado; `asset_catalog.json` e PNGs permanecem como entregues.

---

## 1. Verificação do pacote v4

- **80/80 entradas** do catálogo com `available:true`; nenhum PNG ausente.
- **Dimensões:** as 80 imagens batem com `width`×`height` do catálogo.
- **Alpha:** 76 imagens com transparência real; as 4 opacas são os tiles de piso/parede (esperado).
- Nenhuma imagem vazia ou totalmente transparente.
- Catálogo validado pelo `catalogValidator` no boot do jogo e no Lab (`80 LOADED · 0 FALLBACK`).
- Gates de referência antes da integração: `typecheck` 0 erros · 1129 testes / 67 arquivos · `build` ok · `smoke:run` PASS.

## 2. O que foi integrado

### F1 — Inimigos com arte de facção
- `src/game/entities/enemies/enemyVisual.ts` deixou de desenhar a silhueta em `Graphics` e passou a montar o rig pelas peças `char_<facção>_*` (cabeça, tronco, mochila, braços e pernas) e `acc_*`, usando **somente `pivot`/`sockets` do catálogo**.
- Mochilas usadas: `char_scavenger_backpack_scrap` e `char_corporate_backpack_radio` (âncoras v4 corrigidas) — evita o vão de 13 px das mochilas base.
- Contratos preservados: collider 20×78, pés em y=0, silhueta de 80 px, caminhada, morte, flash de dano e reset. A boca do cano agora vem do transform real do braço (`Enemy.getMuzzlePoint`), mantendo a escala de 42 px do ombro.
- `EnemyAiSystem` recebe o catálogo por injeção (Raid e sala de teste).

### F2 — Mundo e portas
- **Props decorativos determinísticos por sala** (`src/game/scenes/roomProps.ts`): armário, terminal, entulho, válvula no piso; cabos no teto; placa na parede; fumaça em cofre/extração/poço. Planejamento puro, quantizado em 12 px, longe de portas, containers, spawns de inimigos e de outros props. A sala de spawn não recebe props de piso.
- **Porta do cofre:** `prop_vault_door` no AABB de 1×2 tiles + `prop_keycard_reader` ao lado; o corpo estático e a interação `E` não mudaram.
- **Barricada frágil:** passou a usar `prop_barricade_fragile` (arte já marcada com rachaduras âmbar) no lugar de parede tingida + marcador desenhado. Colisão/destruição inalteradas.
- Props e porta não entram em `solids`/`aiSolids` (exceto a porta, como antes), então visão, FoW, IA e física não regridem.

### F3 — Loot de chão
- `LootPickup` usa sprites do lote v4 quando o item tem arte: `loot_ammo_box_9mm`, `loot_ammo_box_12g`, `loot_medkit_world`, `loot_grenade_box`, `loot_scrap_pile`, `loot_keycard_world`. Itens sem arte continuam no losango por categoria (fallback intacto).
- Quantidade empilhada continua legível acima do sprite.

### F4 — FX
- **Muzzle flash:** `WeaponMount` usa `fx_muzzle_flash` no socket `muzzle`; o desenho procedural fica como fallback.
- **Explosão:** `fx_explosion_1/2/3` em sequência de 3 frames, escalada pelo raio da explosão.
- **Poeira:** `fx_dust_puff` na aterrissagem acima do limiar de queda (`LocomotionSystem.onLand`).
- **Gancho:** `fx_grapple_hook` na âncora, com o cabo apontando para o jogador; o desenho antigo fica de fallback.
- **Fumaça:** `fx_smoke` como coluna ambiente em cofre/extração/poço.
- Todos os FX se autodestroem e não bloqueiam o gameplay se a textura faltar.

### F5 — Variações de tile
- `variantTextureMap` escolhe `tile_industrial_floor_b`, `tile_industrial_wall_b` e `tile_grate_floor` (poços) por sala, de forma determinística (`seed + roomId`). Fixtures/layouts sem `rooms` continuam nas texturas base.

### Correção de junta do operador (fora do lote v4)
- A arte da cabeça já estava correta (v3); o problema era **ordem de render**. Em `PlayerRig`, `headImage` agora entra **antes** do tronco (`[backpack, head, torso, arm]`), então os 5,5 px de sobreposição do capacete ficam atrás do ombro em vez de desenhar a base escura por cima do peito.
- Validado no `/?lab=1` a ~5×, marcadores ligados e desligados: sem costura escura, socket `neck` cabeça↔tronco alinhado, capacete inteiro acima dos ombros. Sem mudança em colisão, mira, agachamento ou animação.
- O olho do dono continua sendo a régua de aceitação.

## 3. Testes e gates após a integração

- `npm run typecheck` — 0 erros.
- `npm run test:run` — **1137 testes / 69 arquivos** (novos: `roomProps.test.ts`, `lootSprites.test.ts`, variações de tile).
- `npm run build` — ok.
- `npm run smoke:run` — PASS, **0 erros de console**, `80 LOADED · 0 FALLBACK`, ciclo completo de run.
- QA visual por subagente de visão (`hy4-flash#high`): rigs das duas facções aprovados nos recortes (sem peça solta/quebrada) e todos os assets v4 legíveis na folha de contato. Props/porta/barricada entram na cena, mas ficam em salas fora do enquadramento inicial e sob a escuridão da lanterna — a **conferência final em jogo é do dono** (ver pendência 6).
- **FPS (headless/Chromium software):** amostras de ~30 fps na sala de teste e ~26 fps na raid; medido também no `HEAD` anterior (stash) com os mesmos ~29/25 fps — **sem regressão** mensurável pela integração. Em hardware real o número é outro; a telemetria do HUD mostra o valor ambiente.

## 4. Pendências que continuam abertas

1. **Cabeça do rig do operador — correção aplicada, aguardando o dono.** A arte v3 já estava correta (26×28, pescoço largo, pivô novo); o problema era a ordem de render. `PlayerRig` agora adiciona `headImage` **antes** do tronco, então a base do capacete (5,5 px de sobreposição) some atrás do ombro. Validado no Lab a ~5× com marcadores ligados/desligados: sem costura escura atravessando o peito, socket `neck` alinhado e proporção preservada. **Aceitação final continua sendo o olho do dono.**
2. **Âncoras das mochilas base** `char_scavenger_backpack` / `char_corporate_backpack` (`back:{18.5,11}`) — continuam no catálogo para o Lab; gameplay já usa as versões v4. Correção é do Antigravity.
3. **Cano da arma cruzando o capacete** em certas poses do operador (item 1.4 do v3).
4. Notas do usuário: munição no cinto como fonte de recarga e RESET GERAL zerando o save.
5. Nits da revisão adversarial v0.4.
6. **Conferência visual do dono:** props v4, barricada frágil e porta do cofre aparecem em salas distantes/sob a escuridão; a validação de "como ficou em jogo" fica com o dono (mesma régua do rig: olho do dono).

## 5. Arquivos-chave desta wave

| Área | Arquivos |
|---|---|
| Inimigos | `src/game/entities/enemies/enemyVisual.ts`, `src/game/entities/Enemy.ts`, `src/game/systems/EnemyAiSystem.ts` |
| Props | `src/game/scenes/roomProps.ts`, `src/game/scenes/RaidScene.ts` |
| Tiles/frágil | `src/game/scenes/raidLevelAssembly.ts` |
| Loot | `src/game/entities/LootPickup.ts`, `src/game/systems/LootSystem.ts` |
| FX | `src/game/entities/fx/fxSprites.ts`, `src/game/entities/weapons/WeaponMount.ts`, `src/game/systems/GrappleSystem.ts`, `src/game/systems/LocomotionSystem.ts` |
| Junta do operador | `src/game/entities/PlayerRig.ts` |
| Testes | `tests/roomProps.test.ts`, `tests/lootSprites.test.ts`, `tests/raidLevelAssembly.test.ts` |
