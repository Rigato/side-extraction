# Entrega de Arte — Lote Chibi 2B (8 Tiles + 5 Hero Props HD 3×)

> **Público:** Orquestrador do **OpenCode** (integração leve, QA visual e deploy).
> **Estado no working tree:** os **13 PNGs HD 3× (`pixelDensity: 3`)** do Lote Chibi 2B já foram gerados, validados em repetição `3×3` e composição de sala, publicados em `./public/assets/world/{tiles,props}/` e registrados em `./public/assets/asset_catalog.json` (`76/76` entradas `available: true`; `typecheck`, `1162/1162` testes e `build` verdes).

---

## 0. Regras Operacionais
1. **Modelos de subagente (`docs/handoff v0.7.md` / `v0.6`):** usar **apenas** `opencode-go/hy4-flash#high` ou fallback `opencode-go/deepseek-v4.1-flash#high`.
2. **Fronteira de arte:** não alterar PNGs, `./art-raw/**`, `./scripts/assets/**` nem `./public/assets/asset_catalog.json` (apenas incluir no commit final junto com os ajustes de código/teste abaixo).
3. **Fontes da Verdade (`gdd-preliminar.md`, `especificacao-tecnica.md`, `AGENTS.md`):** não alterar.

---

## 1. Assets Atualizados para HD 3× (`pixelDensity: 3`)

### 8 Tiles (`public/assets/world/tiles/`)
* `tile_industrial_floor` (`48×48` → HD `144×144`, opaco full-bleed)
* `tile_industrial_floor_b` (`48×48` → HD `144×144`, variante com ferrugem/fissuras, opaco)
* `tile_grate_floor` (`48×48` → HD `144×144`, grade metálica perfurada, opaco)
* `tile_industrial_wall` (`48×48` → HD `144×144`, painel rebitado de bunker, opaco)
* `tile_industrial_wall_b` (`48×48` → HD `144×144`, variante com escotilha de manutenção, opaco)
* `tile_metal_platform` (`48×48` → HD `144×144`, laje fina metálica ocupando exatamente os `36 px` superiores; `y >= 38` 100% transparente)
* `tile_platform_endcap_l` (`6×12` → HD `18×36`, `pivot {6, 0}`)
* `tile_platform_endcap_r` (`6×12` → HD `18×36`, `pivot {0, 0}`)

### 5 Hero Props (`public/assets/world/props/`)
* `prop_crate` (`48×48` → HD `144×144`, `pivot {24, 48}`)
* `prop_barrel` (`36×48` → HD `108×144`, `pivot {18, 48}`)
* `prop_barricade_fragile` (`48×48` → HD `144×144`, `pivot {24, 48}`)
* `prop_vault_door` (`48×96` → HD `144×288`, `pivot {24, 96}`, `sockets.reader {46, 48}`)
* `prop_locker` (`48×64` → HD `144×192`, `pivot {24, 64}`)

*Nota: `raidLevelAssembly.ts` e `TestRoomScene.ts` já aplicam `setTileScale(display.x, display.y)` nos tiles, `RaidScene.ts` já aplica `getCatalogDisplayScale` nos props/porta e `Container.ts` usa `setDisplaySize(48, 48)` — portanto nenhum sprite deve estourar 3×.*

---

## 2. Ajustes Cirúrgicos de Código (OpenCode)

1. **Limpar overlay procedural legado em cima da caixa HD (`src/game/entities/Container.ts`, linhas ~739–767):**
   * Hoje `Container.createView` desenha um `decoration` procedural (retângulo cinza + linha horizontal + 4 bolinhas de rebite em `depth 2.5`) **mesmo quando a textura real `prop_crate` existe**, sujando a arte HD 3× de madeira/aço e causando artefato visual no fade de Fog of War (já que o `visual` faz fade e o `decoration` não).
   * **Ação:** só desenhar `decoration` no ramo de fallback geométrico (`!hasTexture`); quando `prop_crate` existir na cena, deixar apenas o `Image` limpo (`this.decoration = null`).
2. **Acoplar `tile_platform_endcap_l` e `tile_platform_endcap_r` nas plataformas one-way (`src/game/scenes/raidLevelAssembly.ts` e `TestRoomScene.ts`):**
   * Nas extremidades esquerda/direita de cada bloco/faixa `metal` (`tile.oneWay`), quando não houver parede sólida encostada naquele lado, instanciar `tile_platform_endcap_l` / `tile_platform_endcap_r` (com `origin` do `pivot` e `setScale(display.x, display.y)` via `getCatalogDisplayScale`, `depth: 0`, somente visual sem colisão), fechando as passarelas metálicas com os suportes rebitados HD 3×.
3. **Incluir `prop_barrel` no pool decorativo de piso (`src/game/scenes/roomProps.ts`):**
   * Adicionar `{ key: 'prop_barrel', width: 36 }` à lista de props de piso (com o mesmo espaçamento determinístico, longe de portas/containers/spawns) para que os novos barris enferrujados com faixa âmbar já apareçam nas salas do setor (preparando terreno para a futura química inflamável).

---

## 3. Validação, QA Visual e Deploy

1. **Gates obrigatórios:**
   ```bash
   npm run typecheck
   npm run test:run
   npm run build
   npm run smoke:run
   ```
   Confirmar `76 LOADED · 0 FALLBACK · 0 FAILED` e `0` erros de console.
2. **QA visual via `hy4-flash#high`:**
   * `/?seed=42` (Raid): conferir nitidez dos tiles HD 3× (`floor/floor_b`, `wall/wall_b`, `grate_floor`, `metal_platform` + endcaps), caixas limpas sem o overlay cinza legado, barris, barricada frágil, porta do cofre + leitor, locker e harmonia com os personagens Chibi 1.6H sob a iluminação v2.
   * `/?test=1` e `/?lab=1`: conferir escala de caixas, plataformas e cards dos novos assets HD 3× no Lab.
3. **Commit & Push:**
   * Revisar `git status` garantindo que apenas os arquivos de arte do Lote 2B (`public/assets/**`, `art-raw/chibi/lote-2/**`, `scripts/assets/process_chibi_v2.py`, `docs/entrega-lote-chibi-2b.md`) e os ajustes de código/teste da §2 entram no commit.
   * Fazer `git push origin main` e informar a URL publicada (`https://rigato.github.io/side-extraction/?seed=42`) para validação do dono.
