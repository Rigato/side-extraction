# Plano P6.5 — Blocos em Plataformas, Stack Prioritário no Cinto e Remoção de Caixas Decorativas

> **Origem:** Playtest pós-P6.4 (`c7b7225`) + prints de QA em raid  
> **Responsável pela implementação:** OpenCode (Engenharia de Código e Orquestração — `./src/**` e `./tests/**`)  
> **Arte/Catálogo:** Nenhuma alteração necessária.

---

## Escopo e Objetivos

### 1. Remover blocos sólidos (`wall`/`cover`) em cima de plataformas elevadas (`metal`)
* **Problema (confirmado por prints):** Em `src/shared/procgen/roomTemplates.ts` (~L1509–1515 em plataformas laterais e ~L1573–1586 em varandas de `ambush_u`, além de qualquer outro template semelhante), o gerador coloca sólidos `wall` (`1×1` tile, `48×48`) diretamente em cima de plataformas `metal` elevadas. Esses cubos bloqueiam tiros, entram em `visionBlockers` projetando cones gigantes de sombra e poluem a leitura visual da sala.
* **Solução:**
  1. Em `src/shared/procgen/roomTemplates.ts`, **não colocar blocos sólidos (`wall`, `halfCover` ou `cover`) apoiados sobre plataformas elevadas (`metal`)**.
  2. Garantir no validador/gerador (`src/shared/procgen/validation.ts` e `sectorBuilder.ts`) que nenhum sólido de cobertura fique flutuando sobre plataforma one-way (`metal`); coberturas sólidas (`cover` / `halfCover`) ficam exclusivamente apoiadas no piso sólido real da sala.
  3. Opcionalmente, caso se queira riqueza visual nas plataformas elevadas, permitir apenas props puramente decorativos de fundo (sem colisão física, sem bloqueio de projéteis e sem `visionBlocker`/sombra), respeitando clearance de containers e escadas.
  4. Auditar `src/game/scenes/raidLevelAssembly.ts` e `src/game/systems/LightingSystem.ts` / `FogOfWarSystem.ts` para garantir que nenhum prop decorativo de cenário entre em `solids`, `raycastSolids` ou `visionBlockers`.

### 2. Coleta do chão prioriza completar stacks existentes no Cinto (`beltGrid`)
* **Problema:** Em `InventorySystem.ts` (`planLootPickup`, ~L1142–1158), ao coletar um item empilhável do chão (`item_medkit`, munições `ammo_*`, etc.), o algoritmo tenta inserir tudo na `backpack` primeiro — criando um novo stack na mochila mesmo quando o jogador já tem um stack incompleto daquele mesmo item no **Cinto** (`beltGrid`).
* **Comportamento esperado:** Para qualquer item empilhável elegível ao cinto (`isBeltEligible && simulatedBelt && def.stackMax > 1`), a ordem de alocação ao coletar do chão (`addLoot` / `planLootPickup`) passa a ser:
  1. **Completar stacks existentes no Cinto** (`simulatedBelt`) do maior para o menor stack (somente merge em stacks existentes, sem abrir novo slot no cinto).
  2. **Completar stacks existentes na Mochila** (`simulatedBackpack`) do maior para o menor stack (somente merge).
  3. **Criar novos stacks na Mochila** (`simulatedBackpack`) se ainda houver excedente.
  4. **Fallback no Cinto** (`simulatedBelt`) criando novo slot apenas se a mochila estiver cheia ou ausente.
* **Resultado:** Se o jogador já carrega `1× item_medkit` (stackMax 2) ou munição `9mm`/`12g`/`5.56`/`7.62` no cinto, coletar do chão completa o stack do cinto automaticamente; se o cinto não tiver aquele item, ele continua indo para a mochila normalmente (sem ocupar slots vazios do cinto à toa).

### 3. Eliminar `prop_crate` decorativo em todos os biomas/temas e blindar contra overlap de props
* **Problema:**
  1. Na Onda P6.2, `src/shared/procgen/roomTheme.ts` recolocou `'prop_crate'` nos temas `control` (L82), `storage` (L94) e `security` (L130), fazendo caixas de madeira falsas voltarem a aparecer como cenário decorativo — confundindo o jogador com containers reais.
  2. Em `src/game/scenes/roomProps.ts`, `fitsFloor` valida distância apenas contra outros `floorProps`, permitindo sobreposição visual com containers, barris explosivos/hazards, terminais de extração, gatilhos silenciosos e blocos `cover`/`halfCover`.
* **Solução:**
  1. Remover `'prop_crate'` de **todos** os `ROOM_THEMES` em `src/shared/procgen/roomTheme.ts` e de `BIOME_FLOOR_PROPS` / `floorPropsForBiome` (`src/shared/procgen/biomes.ts` e `src/game/scenes/roomProps.ts`) em todos os 4 biomas (`industrial`, `mall`, `metro`, `labs`). Caixas de madeira existem **exclusivamente** como containers reais looteáveis.
  2. Blindar `fitsFloor` (e helpers de posicionamento em `src/game/scenes/roomProps.ts`) para rejeitar qualquer posição de prop decorativo que sobreponha (com margem horizontal mínima de clearance) containers, terminais de extração, gatilhos silenciosos, barris explosivos/poças/hazards de piso, portas e blocos sólidos internos (`cover`/`halfCover`).

---

## Critérios de Aceite
1. Nenhum template procedural gera blocos sólidos (`wall`/`cover`/`halfCover`) sobre plataformas elevadas `metal` (validado em todos os 4 biomas e múltiplas seeds).
2. Coletar do chão `item_medkit` ou qualquer munição (`ammo_*`) completa primeiro o stack compatível já existente no **Cinto** (do maior para o menor) antes de enviar excedente para a Mochila; se não houver stack igual no Cinto, vai para a Mochila normalmente.
3. `'prop_crate'` nunca é instanciado como prop decorativo em nenhum bioma ou `roomTheme`.
4. Props decorativos de piso em `roomProps.ts` não fazem overlap com containers, barris/hazards, extrações, gatilhos ou blocos de cobertura.
5. `npm run typecheck`, `npm run test:run` e `npm run build` 100% verdes.
