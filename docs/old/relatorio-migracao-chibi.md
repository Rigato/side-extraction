# Migração Chibi 1.6H + sprites HD 3× — relatório (Ondas 1–4)

> **Status:** concluído e publicado (2026-12-13). O Lote Chibi 1 (3 facções + 3 armas + 5 mods) e o Lote Chibi 2A (9 props) já estão em `public/assets/` como PNGs HD 3×; **67/67 entradas `available:true`**.
> **Plano:** `./docs/plano-migracao-chibi-rig.md`. **Gates:** `typecheck` 0 erros · **1144 testes / 70 arquivos** · `build` ok · `smoke:run` PASS · QA visual `hy4-flash#high`.

---

## 1. O que mudou por onda

### Onda 1 — Contrato v0.2 e `pixelDensity`
- `AssetEntry.pixelDensity?: number` (opcional; omitido = 1×), validado como número finito e positivo.
- Novo `src/game/assets/catalogDisplay.ts` com `getCatalogDisplayScale(scene, entry)`: usa o frame real da textura (`entry.width / frame.width`) e cai em `1 / pixelDensity` quando a textura ainda não existe. Fallback 1× continua escala 1; PNG 108×132 de um asset 36×44 lógico escala 1/3.
- Testes novos: `tests/catalogDisplay.test.ts` + casos de `pixelDensity` no validador.

### Onda 2 — Física e matemática Chibi
- `PLAYER_PHYSICS` = **24×50**, agachado **34** (14 px de folga no vão de 1 tile). `HUMANOID_COLLIDER` = 24×50; altura visual **52 px**; proporção **1,625 cabeças**; olho **34 px** (24 agachado).
- `rigMath.ts` reescrito para o rig sem IK: `CHIBI_PROPORTIONS`, `CHIBI_POSE`, órbita elíptica dos pés (nunca abaixo de y=0), bobbing, secondary motion da mochila, squash/stretch de pulo/queda/pouso, lean de corrida/peso/mira e órbita 360° da arma. `solveElbowDown`/`weaponHandTarget` removidos.
- Testes do esquema, colisor, drop-through/crouch e funções puras atualizados.

### Onda 3 — Rig unificado, armas, inimigos, HD e catálogo
- **PlayerRig**: 4 peças (`body`, `backpack`, `foot`×2, `hand` via arma) na hierarquia `root -> rigBody -> footBack | torsoGroup(backpack, body) | footFront | weaponOrbitPivot -> WeaponMount`. Mochila atrás, body na frente; arma gira no `weapon_anchor`; botas em órbita; agachamento com squash.
- **WeaponMount**: luvas rear/front (grip + `foregrip ?? underbarrel`), recuo visual (posição + ângulo) no disparo do jogador **e dos inimigos**, muzzle flash, escala HD via `getCatalogDisplayScale`, fallback procedural mantido.
- **EnemyVisual**: mesmo rig chibi de 4 peças + arma real do catálogo (`weapon_shotgun`/`weapon_smg`) com luva da facção; caminhada, morte, dano e reset preservados. `Enemy.getMuzzlePoint` vem do mount real.
- **Lanterna/FoW**: `Player.eye` (34/24 px) substitui `center` como origem do cone e da luz na raid.
- **`GAMEPLAY_CAMERA_ZOOM = 1.0`** em `src/game/scenes/cameraTuning.ts`, aplicado nas duas cenas.
- **Escala HD aplicada**: TileSprites (`setTileScale`), props, porta/leitor do cofre, loot, FX, preview do Lab, crate do test room; `Container` já usava `setDisplaySize`.
- **Lab**: `rigScale` 3, preview com escala de display, marcadores lógicos (pivô/sockets) preservados.
- **Catálogo bootstrap v0.2** (`public/assets/asset_catalog.json`): `version: 0.2.0`, `grid.characterHeight: 52`; **10 chaves chibi** adicionadas com `pixelDensity: 3`; **23 chaves legadas de 7 peças removidas** (incl. `head_b`, mochilas base e `acc_*`). Com o Lote Chibi 1 aplicado, as **67 entradas estão `available:true`** (0 fallback). As mochilas `operator`, `scavenger_backpack_scrap` e `corporate_backpack_radio` foram preservadas.

### Onda 4 — Verificação
- QA visual por `hy4-flash#high` no `/?lab=1` (marcadores on/off, Operator/Scavenger/Corporate, mira 90°/180°/-90°, KIT/COMP), `/?test=1` (spawn, pulo, agachamento, corrida, inimigos) e `/?seed=42` (escala/lanterna). Veredito: **aprovado com ressalvas**.
- Confirmado: Operator com corpo/mochila/botas/luvas conectados; SCAV e CORP com peças de facção distintas; mods KIT/COMP acoplados nos sockets certos; props/mods no tamanho lógico; personagens na escala correta vs tiles de 48 px.
- Correção vinda do QA: o flip da arma em ±90° era vertical (`scaleY`), deixando a arma de ponta-cabeça na mira 180°. Agora é **horizontal (`scaleX`)**, mantendo topo/carregador coerentes.
- Ressalvas restantes (aceitação do dono): em mira -90° o corpo da arma encosta/cruza o capacete (nit antigo de pose) e os marcadores do Lab ficam sobrepostos no peito/botas por vários sockets coincidirem.
- **Gates:** `typecheck` 0 erros · **1144 testes / 70 arquivos** · `build` ok · `smoke:run` PASS · Lab **67 ASSETS · 67 LOADED · 0 FAILED · 0 FALLBACK** · 0 erros de console.
- **Smoke**: ajuste de robustez no passo `b2` (espera o primeiro `update` do Phaser antes da tecla `G`; o mundo ficou mais pesado com 14 rigs). Duas execuções PASS, 0 erros de console.

## 2. Arte HD aplicada
- Lote Chibi 1: 10 PNGs de personagem (body/body_b/foot/hand de operator + body/foot/hand de scavenger/corporate), 3 armas chibi (38×20/44×16/22×16 lógicos) e 5 mods (silenciador, compensador, óptica, empunhadura, carregador) em 3×.
- Lote Chibi 2A: 9 props técnicos em 3× (pipes, light_fixture, vent_duct, cables, terminal, keycard_reader, valve, sign_industrial, rubble).
- O `WeaponMount` foi ligado aos mods: os `defId` do inventário (`mod_suppressor`, `mod_optic`, ...) mapeiam para as chaves visuais (`mod_silencer`, `mod_optic_basic`, ...) e cada imagem é acoplada ao socket homônimo da arma. O Lab ganhou seletores de **facção** (OPER/SCAV/CORP) e **mods** (OFF/KIT/COMP) para QA visual.
- Props novos entram no `roomProps`: `prop_pipes` no piso e `prop_vent_duct`/`prop_light_fixture` no teto, além dos já usados cables/terminal/valve/sign/rubble.
- Renderização HD confirmada: `getCatalogDisplayScale` aplica 1/3 em imagens, `setTileScale` em TileSprites e escala nos FX; `Container` já usa `setDisplaySize`.

## 3. Pendências
1. **GDD/especificação:** atualização de 80→52 px/3→1,6 cabeças/7→4 peças prevista na §10 do plano, **somente com autorização do dono**.
2. **Mods em armas procedural/fallback:** não há sockets; os mods ficam ocultos até a arma de catálogo correspondente.
3. Nits anteriores: **cano/corpo da arma cruzando o capacete na mira -90°** (confirmado no QA chibi), munição no cinto como recarga, RESET GERAL zerando save.

## 4. Arquivos-chave
| Camada | Arquivos |
|---|---|
| Contrato/HD | `src/shared/assets.ts`, `src/game/assets/catalogValidator.ts`, `src/game/assets/catalogDisplay.ts` |
| Física | `src/game/entities/playerPhysics.ts`, `src/game/entities/enemies/enemyProportions.ts`, `src/game/entities/Player.ts` |
| Rig/armas | `src/game/entities/PlayerRig.ts`, `src/game/entities/rig/rigMath.ts`, `src/game/entities/weapons/WeaponMount.ts`, `src/game/entities/weapons/weaponMountResolution.ts`, `src/game/entities/enemies/enemyVisual.ts` |
| Cenas/HD | `src/game/scenes/LabScene.ts`, `src/game/scenes/RaidScene.ts`, `src/game/scenes/TestRoomScene.ts`, `src/game/scenes/raidLevelAssembly.ts`, `src/game/scenes/cameraTuning.ts` |
| Catálogo | `public/assets/asset_catalog.json` |
| Testes | `tests/catalogDisplay.test.ts`, `tests/rigMath.test.ts`, `tests/enemyProportions.test.ts`, `tests/playerPhysics.test.ts`, `tests/weaponMountResolution.test.ts`, `tests/catalogValidator.test.ts`, `tests/raidLevelAssembly.test.ts` |
