# Plano Conjunto — P5.2 e P5.3: Hotfixes Críticos, Movimento/Estamina, Slots de Armas, Economia Dura, Peso Tarkov e Pet Craftável

**Data:** 2026-12-16  
**Responsáveis:**
* **Planejador Master / Diretor de Arte (Antigravity):** diagnóstico cirúrgico, contratos de design/catálogo e geração dos **2 novos ícones UI** (`icon_backpack_pouch` e `icon_backpack_expedition`, em HD 3× vetorial provisório, a publicar após aprovação do usuário).
* **Engenharia e Orquestração (OpenCode):** execução em **2 ondas sequenciais** (**P5.2** e **P5.3**) exclusivamente via subagentes (`opencode-go/hy4-flash#high` ou `opencode-go/deepseek-v4.1-flash#high`), com validação de gates (`typecheck`, `test:run`, `build`) e `git push origin main` ao fim de cada onda.

---

# ONDA P5.2 — Hotfixes Críticos (#6, #7, #8), UI de Vida em Raid (#2), Slots por Arma (#4) e Movimento/Estamina/Pulo (#5, #9)

## 1. Diagnóstico e Especificação dos Hotfixes

### 1.1 BUG #8 — Mochila vazia ao voltar para a Base após extrair (PRIORIDADE MÁXIMA)
* **Causa raiz confirmada:**
  * `src/shared/procgen/sectorBuilder.ts:914` gera IDs fixos de containers sem seed (`container-${node.id}-${index}`), e `src/game/entities/Container.ts:332` cria `instanceId` como `${definition.id}-${seq}`.
  * Ao guardar na Stash um item saqueado na Run 1 e saquear outro container com mesmo índice na Run 2, `InventorySystem.swapBackpackGrid()` (`src/game/systems/InventorySystem.ts:3947-3969`) / `buildValidatedGrid()` (`4371-4387`) não verifica `this.usedIds` nem remapeia IDs colidentes.
  * O `parseSave` (`src/shared/persistence.ts:583-586`) rejeita o save extraído por `instanceId duplicado`; `SaveSystem.load()` (`src/game/systems/SaveSystem.ts:212-219`) faz rollback para o `backup` (que ainda tinha `raidWasActive: true`), e `BaseScene.ts:175-185` executa `applyAbandonedRun()`, esvaziando a mochila extraída!
* **Correção (defesa em profundidade):**
  1. Em `Container.ts` / `sectorBuilder.ts`: incluir identificador da run/seed no `instanceId` dos itens gerados em containers (determinístico por seed).
  2. Em `InventorySystem.ts` (`swapBackpackGrid` e `buildValidatedGrid`): antes de commitar, verificar todos os `instanceId`s (inclusive de mods aninhados) contra `this.usedIds` (excluindo os IDs que já pertenciam à própria mochila antes do swap) e **remapear automaticamente qualquer colisão** via `this.createInstanceId()`, registrando todos os novos IDs em `this.usedIds`.
  3. Em `RaidScene.ts:1042`: passar `{ slot: this.activeSlot }` ao chamar `this.scene.start(sceneForCommand('cmd:goToBase'), ...)`.

### 1.2 Item #7 — Caixa militar vazia dentro de sala trancada por Keycard
* **Causa raiz confirmada:** os guardas humanos (`corporate`/`scavenger`) que nascem dentro da sala do cofre (`vault`) desde `t = 0` usam o looting autônomo porque `RaidScene.getEnemyLootSources()` (`src/game/scenes/RaidScene.ts:2649-2663`) expõe todos os containers sem filtrar os da sala trancada (`!this.vaultDoorOpen`). Eles saqueiam a `military_crate` antes do jogador abrir a porta.
* **Correção:**
  1. Em `RaidScene.getEnemyLootSources()`: **excluir containers pertencentes à sala do cofre (`vault`)** do looting autônomo da IA (nunca permitir que inimigos saqueiem caixas dentro da sala trancada por keycard).
  2. Em `src/shared/loot.ts` / `sectorBuilder.ts`: garantir **piso mínimo de loot** em qualquer container gerado dentro de sala `vault` (se por algum motivo o roll resultar vazio, injetar no mínimo `1× loot_scrap + 1× loot_electronics` ou munição compatível).

### 1.3 BUG #6 — Drop de inimigo (1× `ammo_12g`) negado com toast falso `"Sem espaço na mochila"`
* **Causa raiz confirmada:** `InventorySystem.addLoot()` (`src/game/systems/InventorySystem.ts:746-769`) retorna `false` silenciosamente tanto por falta de espaço na grade quanto por `exceedsWeightLimit`, e `LootSystem.collect()` (`src/game/systems/LootSystem.ts:148-155`) sempre exibe `"Sem espaço na mochila"`. Além disso, `addLoot` ignora `this.beltGrid` para itens `1×1`.
* **Correção:**
  1. Em `InventorySystem.ts`: fazer `addLoot()` (ou novo método `tryAddLoot()` retornando `{ ok: true } | { ok: false; reason: 'no_space' | 'overweight' | 'no_backpack' }`, mantendo compatibilidade booleana em `addLoot` se necessário) tentar encaixar primeiro na mochila e, se for item `1×1` elegível e não couber na mochila, tentar **fallback no `beltGrid`** (respeitando `exceedsWeightLimit`).
  2. Em `LootSystem.collect()`: distinguir o toast exibido conforme o motivo (`overweight` → `"Peso máximo atingido — não é possível carregar ${name}."`; `no_space` → `"Sem espaço na mochila para ${name} ×${qty}."`).

---

## 2. UI de Vida no Inventário em Raid (#2)
* **Arquivos:** `src/ui/inventory/InventoryOverlay.tsx`, `src/ui/inventory/InventoryWorkspace.tsx`.
* **Especificação:**
  * `InventoryOverlay` passa a consumir `useGameState()` (`src/ui/hooks/useGameState.ts`) para ler `snapshot?.run.hp`, `snapshot?.run.maxHp`, `snapshot?.run.stamina`, `snapshot?.run.maxStamina`.
  * Quando em incursão (`!stashAvailable` ou `snapshot?.run.status === 'active'`), renderizar um bloco compacto e de alto contraste **VITAIS DO OPERADOR (HP + ESTAMINA)** na coluna esquerda do `InventoryWorkspace` (logo abaixo de `<OperatorPreview />` e acima de `<EquipmentStrip />`), atualizando em tempo real ao clicar em `USAR` no Medkit — permitindo ao jogador ver exatamente quanto de vida possui antes e depois de se curar.

---

## 3. Slots de Mods Compatíveis por Arma (#4)
* **Arquivos:** `src/shared/weapons.ts`, `src/game/systems/InventorySystem.ts`, `src/ui/inventory/inventoryViewMath.ts`, `src/ui/inventory/weaponBench.ts`, `src/ui/inventory/InventoryWorkspace.tsx`.
* **Especificação (`allowedModSlots: readonly EquipSlot[]` em cada `WeaponDef`):**

| Arma (`defId`) | `muzzle` | `optic` | `underbarrel` | `magazine` | `stock` | Justificativa |
|---|:---:|:---:|:---:|:---:|:---:|---|
| `weapon_pistol` | Sim | Sim | **Não** | Sim | **Não** | Pistola compacta (sem coronha nem empunhadura frontal) |
| `weapon_smg` | Sim | Sim | Sim | Sim | Sim | Plataforma modular completa |
| `weapon_shotgun` | Sim | Sim | Sim | **Não** | Sim | Escopeta pump tubular (sem carregador destacável) |
| `weapon_carbine` | Sim | Sim | Sim | Sim | Sim | Plataforma tática completa |
| `weapon_rifle` | Sim | Sim | Sim | Sim | Sim | Plataforma de assalto completa |
| `weapon_sniper` | Sim | Sim | **Não** | Sim | Sim | Rifle de precisão (sem foregrip de CQB) |
| `weapon_grenade_launcher` | **Não** | Sim | **Não** | **Não** | Sim | Monotiro 40mm (sem supressor/compensador, carregador ou foregrip) |

* **Backend (`InventorySystem.attachMod`):** validar `weaponDef.allowedModSlots.includes(slot)`; recusar com toast claro (`"Este mod não é compatível com ${weaponName}."`).
* **UI (`weaponBench` / `inventoryViewMath`):** exibir e aceitar apenas os slots suportados pela arma selecionada (ou marcar slots incompatíveis como indisponíveis / `N/A`), sem permitir acoplamento inválido.
* **Persistência (`parseSave`):** na leitura de saves antigos que eventualmente tenham um mod hoje incompatível acoplado, preservar tolerância aditiva (não corromper o save; opcionalmente aceitar no parse ou desacoplar de forma segura).

---

## 4. Movimento, Sprint, Estamina Real e Pulo Opção B (#5 e #9)
* **Arquivos:** `src/game/systems/LocomotionSystem.ts`, `src/game/systems/locomotionMath.ts`, `src/game/systems/WeightSystem.ts`, `src/shared/gamepadMath.ts`, `src/game/scenes/RaidScene.ts`, `src/game/systems/StatePublisher.ts`, `src/ui/hud/DebugHud.tsx`.
* **Velocidades de Movimento (#9):**
  * **Andar base (`walkSpeed`):** **`270 px/s`** (`-25%` sobre os `360 px/s` atuais).
  * **Correr (`sprintSpeed`):** **`414 px/s`** (`+15%` sobre os `360 px/s` antigos; `≈ 1.533×` sobre o novo walk).
  * **Agachado:** mantém `0.5×` sobre o walk (`135 px/s`); agachar cancela sprint.
  * **Controles:** segurar **`SHIFT` esquerdo** (`KeyCodes.SHIFT`) no teclado ou **`L3` (`stickLeft`, índice `10`)** no gamepad (registrar `sprint` em `GamepadButtonAction` e `readGamepadSnapshot`).
* **Sistema de Estamina Real (`0..100`, conectado a `RunState.stamina` / `maxStamina`):**
  * **Dreno ao sprintar (em movimento no chão):** `26 /s` (~3.8s de sprint contínuo).
  * **Delay antes de iniciar regeneração:** `600 ms` após parar de sprintar ou pular.
  * **Taxa base de regeneração (`weightRatio < 0.50`):** `22 /s`.
  * **Penalidades progressivas por peso carregado (`weightRatio = currentKg / nominalKg`):**
    * `< 0.50`: recuperação `1.00×` (`22.0 /s`), sprint liberado.
    * `0.50 – < 0.75`: recuperação `0.70×` (`15.4 /s`, `-30%`), sprint liberado.
    * `0.75 – < 0.90`: recuperação `0.45×` (`9.9 /s`, `-55%`), sprint liberado.
    * `0.90 – < 0.95`: recuperação `0.25×` (`5.5 /s`, `-75%`), sprint liberado.
    * **`≥ 0.95`**: **SPRINT BLOQUEADO** (`sprintEnabled = false`), recuperação `0.15×` (`3.3 /s`).
  * **Exaustão:** ao chegar em `0`, bloqueia novo sprint até recuperar pelo menos `15` de estamina (histerese anti-flicker).
  * **HUD:** conectar `StatePublisher` ao valor real de estamina do `LocomotionSystem` (fim do stub `100/100`), exibindo a barra viva no `DebugHud` (com aviso visual quando sprint bloqueado por peso `≥ 95%`).
* **Pulo — Opção B (#5):**
  * Reduzir `jumpVelocity` de `-1050 px/s` para **`-770 px/s`** (~`135 px` = **2.81 tiles** em peso leve; ~`2.3–2.0 tiles` em peso médio/pesado). Plataformas de 3 tiles (`144 px`) passam a exigir `ledge climb` no limite quando leve ou **Grappling Hook**.
  * **Gravidade assimétrica na queda:** `fallGravityMultiplier = 1.25×` quando `vy > 0` (pulo menos flutuante e mais tático).
  * **Custo de estamina por pulo:** **`12` de estamina** por pulo normal (se `stamina < 12`, impede o pulo normal até regenerar — regeneração em `< 1s` quando leve evita qualquer softlock de travessia, enquanto elimina spam infinito de pulo).

---

# ONDA P5.3 — Auditoria de Economia, Durabilidade Agressiva (#1), 5 Tiers de Mochilas + Peso Tarkov (#10, #11) e Pet Craftável (#3)

## 5. Economia Dura, Durabilidade Agressiva e Simulação de Balanceamento (#1)

### 5.1 Bateria de Simulação Econômica (Subagente Dedicado)
* Antes de congelar os ajustes finais de números da P5.3, um subagente de análise/testes no OpenCode deve implementar um **teste/simulador determinístico de economia** (`tests/economySimulation.test.ts` ou script Vitest puro sobre `src/shared/*`) que simula a progressão do jogador em **1, 5, 10, 20 e 30 runs** nos 4 biomas (taxas de extração ~60%–70%), medindo:
  * Lucro líquido por run (loot extraído − munição gasta − medkits gastos − desgaste/reparo de armas e armaduras);
  * Quantas runs leva para comprar 1ª SMG/Armadura, construir Ala 2, fabricar o Pet, construir Ala 3 e liberar cada bioma;
  * Confirmar que o jogador **não** compra equipamento avançado nas 2 primeiras runs e que o desgaste de durabilidade exige manutenção real a cada 1–2 runs.

### 5.2 Parâmetros Alvo de Economia (Ponto de Partida para Validação na Simulação)
* **Créditos iniciais (`STARTING_CREDITS` em `src/shared/economy.ts`):** reduzir de `500` para **`100 CR`** (dá no máximo para 1 medkit ou munição básica).
* **Comerciante (`TRADER_OFFERS` / `def.value` ou multiplicador por tier em `economy.ts`):**
  * Encarecer bastante itens intermediários e avançados (aplicar `TRADER_PRICE_MULTIPLIER` ou tabela de preços de compra dedicada em `economy.ts`, mantendo os valores de venda controlados para não inflacionar a venda de loot!):
    * Consumíveis/munição básica: aumento moderado (~`1.2×–1.4×`: ex. `item_medkit` `80 CR`, `ammo_9mm` ×60 `75 CR`, `item_multitool` `220 CR`).
    * Armas: Pistola `240 CR`, SMG `650 CR`, Carabina `950 CR`, Shotgun `1.100 CR`, Rifle `1.450 CR`, Sniper `2.200 CR`, Lança-Granadas `2.800 CR`.
    * Armaduras e Capacetes: Leve `180 CR`, Básica `320 CR`, Tática `780 CR`, Pesada `1.650 CR`, Capacete Tático `420 CR`, Máscara de Gás `480 CR`.
    * Mods: `140 CR` a `320 CR` (era `45–90 CR`).
    * Cintos: Básico `90 CR`, T2 `280 CR`, T3 `650 CR`.
    * Mochilas: ver Seção 7 (`equip_backpack_expedition` **NÃO** é vendida no Comerciante).
* **Alas da Base (`src/shared/baseExpansion.ts`):**
  * **Ala 2 (Oficina & Arsenal):** `1.200 CR + 10× loot_scrap + 3× loot_electronics` (era `400 CR + 4 scrap`).
  * **Ala 3 (Ala Médica, Doca do Drone & Arena):** `3.200 CR + 12× loot_scrap + 8× loot_electronics + 6× loot_medsupplies` (era `900 CR + 2 elec + 2 med`).
  * **Upgrade Cofre Pet `2×2 → 3×2` (Ala 3):** `900 CR + 4× loot_electronics` (era `150 CR + 1 elec`).
  * **Buff Pré-Raid do Médico:** `250 CR` (era `120 CR`).
* **Desbloqueio de Biomas (`src/shared/biomes.ts`):**
  * `mall` (Shopping): `3` extrações OU `1.800 CR` (era `1` / `500 CR`).
  * `metro` (Metrô): `7` extrações OU `4.200 CR` (era `2` / `1.200 CR`).
  * `labs` (Laboratórios): `12` extrações OU `8.500 CR` (era `3` / `2.500 CR`).
* **Reparos no Mecânico (`src/shared/durability.ts`):** **MANTER os custos atuais de reparo** (não encarecer reparo nesta onda; o sink virá da frequência maior de reparos pela durabilidade mais curta).

### 5.3 Desgaste de Durabilidade Mais Agudo (`src/shared/items.ts`, `src/shared/durability.ts`)
* Reduzir `maxDurability` e/ou aumentar taxa de desgaste para que armas e coletes realmente degradem em 1–3 runs intensas:
  * **Armas (`maxDurability` reduzida ~45%–50%, `WEAPON_DURABILITY_WEAR_PER_SHOT = 1` ou `1.5`):**
    * `weapon_pistol`: `110` (era `200`) · `weapon_smg`: `160` (era `300`) · `weapon_shotgun`: `100` (era `220`) · `weapon_carbine`: `130` (era `260`) · `weapon_rifle`: `140` (era `280`) · `weapon_sniper`: `60` (era `120`) · `weapon_grenade_launcher`: `35` (era `80`).
  * **Armaduras e Capacetes (`maxDurability` reduzida ~40% + `ARMOR_WEAR_PER_ABSORBED_DAMAGE = 1.6`):**
    * `equip_body_armor_light`: `85` (era `150`) · `basic`: `105` (era `180`) · `tactical`: `135` (era `220`) · `heavy`: `180` (era `300`).
    * `equip_helmet_tactical`: `70` (era `120`) · `equip_gas_mask`: `60` (era `100`).
  * **Feedback claro de desgaste:** manter penalidade de precisão `< 25%` (`LOW_DURABILITY_SPREAD_MULTIPLIER = 1.5`) e travamento em `0`, e garantir que o reparo continue acessível nos custos atuais.

---

## 6. Cofre Pet / Mini-Drone Bloqueado no Início e Craftável na Bancada (#3)
* **Persistência (`src/shared/persistence.ts`):**
  * Novo campo aditivo na v4: `petUnlocked: boolean`.
  * `createDefaultSave()`: inicia com **`petUnlocked: false`** e `safeGrid` vazio.
  * **Migração retrocompatível (`parseSave`):** se `petUnlocked` estiver ausente em save antigo, inferir `true` caso o save já tenha itens no `safeGrid` ou `safeGrid` em `3×2` (para não trancar itens de jogadores antigos), ou `false` caso contrário.
* **Fabricação na Bancada (`src/shared/crafting.ts`, `InventorySystem.ts`):**
  * Nova receita especial disponível **desde a Ala 1** (sem exigir Ala 2): **`craft_pet_drone`** ("Mini-Drone 'Mula-01' — Cofre Seguro 2×2").
  * **Custo alto em materiais:** `12× loot_scrap + 8× loot_electronics + 4× loot_medsupplies` (não repetível após `petUnlocked === true`).
  * Ao fabricar: define `petUnlocked = true`, libera `safeGrid 2×2` imediatamente e emite toast de celebração.
* **Runtime & UI (`InventorySystem.ts`, `RaidScene.ts`, `PetSafePanel.tsx`, `InventoryOverlay.tsx`, `BaseOverlay.tsx`, `ExpansionPanel.tsx`):**
  * Enquanto `!petUnlocked`: bloquear movimentação de itens para `safeGrid`, ocultar `PetFollower` na `RaidScene`, exibir estado bloqueado em `PetSafePanel` com instrução para fabricar na Bancada, e bloquear o upgrade `3×2` na Ala 3 até o Pet ser fabricado.

---

## 7. Mochilas 1×1 (5 Tiers Tarkov-Style) e Peso Equipado (#10 e #11)

### 7.1 Mochilas Ocupando `1×1` Quando Guardadas + 5 Tiers Progressivos
Todas as mochilas passam a ter **`grid: { w: 1, h: 1 }`** quando guardadas na Stash ou dentro de outra mochila, e passam a definir **`carryCapacityKg`** (capacidade nominal de peso do operador):

| Tier | `defId` | Nome | Grid Interno | Capacidade Nominal | Peso Próprio | Preço Comerciante | Obtenção |
|---:|---|---|---:|---:|---:|---:|---|
| 1 | `equip_backpack_pouch` *(novo)* | Pochete Improvisada | **`3×3`** (9 cél.) | **`12 kg`** | `0.4 kg` | `60 CR` | **Save inicial** + loot comum |
| 2 | `equip_backpack_small` | Mochila Compacta | **`5×4`** (20 cél.) | **`18 kg`** | `0.7 kg` | `260 CR` | Comerciante + loot comum/scavenger |
| 3 | `equip_backpack_basic` | Mochila Tática | **`6×5`** (30 cél.) | **`25 kg`** | `1.1 kg` | `620 CR` | Comerciante + caixa militar/corporativo |
| 4 | `equip_backpack_large` | Mochila de Carga | **`8×6`** (48 cél.) | **`33 kg`** | `1.6 kg` | `1.450 CR` | Comerciante + cofre/vault + craft |
| 5 | `equip_backpack_expedition` *(novo)* | Mochila de Expedição | **`10×7`** (70 cél.) | **`42 kg`** | `2.2 kg` | **Não vendida** | **Drop ultra-raro (cofre/boss) ou Craft caro** (`14× scrap + 10× electronics + 6× medsupplies`) |

* **Sem mochila equipada:** capacidade nominal mínima de **`8 kg`**.
* **Talento `logistics_capacity`:** soma `+6 kg` sobre a `carryCapacityKg` da mochila equipada.
* **Teto absoluto (`MAX_WEIGHT_RATIO`):** mantido em `1.2×` da capacidade nominal efetiva (ex.: `14.4 kg` na Pochete `12 kg`; `50.4 kg` na Expedição `42 kg`).
* **Save Inicial (`createDefaultSave`):** inicia equipado com **`equip_backpack_pouch` (`3×3`, `12 kg`)**, `weapon_pistol`, `2× item_medkit` (4 cél.) + `120× ammo_9mm` (1 cél.) = 5 de 9 células ocupadas (**restam apenas 4 células livres** para o 1º loot!).
* **Migração legada (`parseSave`):** preservar grades de saves antigos sem quebrar validação (se save legado tinha `equip_backpack_basic` em `8×6`, aceitar migração segura mantendo compatibilidade).

### 7.2 Peso Estilo Tarkov (Equipamento Vestido Conta + Recalibração de Itens e Munições)
* **`carriedWeight` (`src/shared/inventoryMath.ts`, `InventorySystem.ts`):** passa a somar **Mochila + Cinto + Armas equipadas (incluindo mods acoplados) + Armadura + Capacete + Cinto equipado + Mochila equipada**. Apenas o `safeGrid` do Pet fica isento de peso.
* **Recalibração de Pesos (`src/shared/items.ts`):**
  * **Munições:** `ammo_9mm` `0.015 kg/un` (120× = `1.8 kg`) · `ammo_556` `0.025 kg/un` (90× = `2.25 kg`) · `ammo_762` `0.035 kg/un` (60× = `2.1 kg`) · `ammo_12g` `0.06 kg/un` (40× = `2.4 kg`) · `ammo_40mm` `0.35 kg/un` (10× = `3.5 kg`).
  * **Loot:** `loot_scrap` `1.2 kg` (era `0.5`) · `loot_electronics` `1.4 kg` (era `0.8`) · `loot_medsupplies` `0.8 kg` (era `0.4`).
  * **Verificação de curva inicial (Pochete `12 kg`):** Pistola (`1.2`) + Pochete (`0.4`) + 2× Medkit (`1.8`) + 120× 9mm (`1.8`) = **`5.2 kg / 12 kg` (`43%`)** → começa leve; ao coletar 2× sucata + 1× eletrônico sobe para **`9.0 kg / 12 kg` (`75%`)**, ativando penalidade de estamina `-55%` e forçando escolhas reais de loot!

### 7.3 Contrato de Novos Assets (Território do Antigravity)
O código em `./src/ui/inventory/itemAssetMap.ts` deve referenciar as duas novas chaves abaixo (com fallback geométrico obrigatório se o PNG ainda não existir):
* `icon_backpack_pouch` → `assets/ui/icons/icon_backpack_pouch.png` (`32×32` lógico, `pixelDensity: 3`)
* `icon_backpack_expedition` → `assets/ui/icons/icon_backpack_expedition.png` (`32×32` lógico, `pixelDensity: 3`)

---

## 8. Critérios de Aceite Gerais (P5.2 e P5.3)

1. **Zero perda de loot em extração (BUG #8):** extrair itens de containers na Run 1, guardar na Stash, extrair novos itens de containers equivalentes na Run 2 e voltar à Base preserva 100% da mochila sem rollback/corrupção.
2. **Sala trancada por keycard intacta (#7):** inimigos dentro do cofre nunca saqueiam os containers da sala; todas as caixas dentro da sala têm loot garantido.
3. **Feedback honesto de pickup (#6):** `addLoot` distingue falta de espaço vs limite de peso e usa `beltGrid` como fallback para itens `1×1`.
4. **Inventário em raid (#2):** barra de HP e Estamina claramente visíveis e reativas ao usar Medkit.
5. **Slots por arma (#4):** pistola bloqueia `stock` e `underbarrel`, shotgun bloqueia `magazine`, sniper bloqueia `underbarrel`, lança-granadas aceita apenas `optic` e `stock`.
6. **Movimento/Sprint/Estamina/Pulo (#5, #9):** walk `270 px/s`, sprint `414 px/s` (`SHIFT` / `L3`), estamina real com penalidades `50%/75%/90%/≥95%` (sem sprint em `≥95%`), pulo `-770 px/s` + `fallGravity 1.25×` + custo `12` de estamina.
7. **Economia/Durabilidade/Pet/Mochilas (#1, #3, #10, #11):** `100 CR` iniciais, simulação econômica verde, durabilidade degradando rápido, Pet bloqueado até fabricar na Bancada, 5 tiers de mochilas `1×1` guardadas (`3×3 / 12 kg` até `10×7 / 42 kg`) e equipamento vestido somando no peso.
8. **Gates obrigatórios ao fim de cada onda:** `npm run typecheck`, `npm run test:run` e `npm run build` com 0 falhas e 0 `skip`, `git status` limpo, commit descritivo e `git push origin main`.
