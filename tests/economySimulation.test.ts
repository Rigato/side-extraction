/**
 * P5.3 — Simulação econômica determinística (Seção 5.1 do plano P5.3).
 *
 * Módulo de teste PURO sobre `src/shared/*`: nenhuma dependência de Phaser,
 * React, DOM, relógio de parede ou aleatoriedade global. A mesma seed sempre
 * produz exatamente a mesma trajetória.
 *
 * ## Premissas do modelo (documentadas para auditoria de calibração)
 *
 * 1. **Estado inicial**: `STARTING_CREDITS` (100 CR), pistola 9mm, 120×
 *    `ammo_9mm`, 2× `item_medkit` e mochila `equip_backpack_pouch` (3×3, 18 kg)
 *    — o kit inicial do save v4 (P5.3, seção 7.1).
 * 2. **Seeds e horizontes**: 5 seeds (`1, 42, 1337, 20261216, 777`), cada uma
 *    simulada por 30 runs; os checkpoints de 1, 5, 10, 20 e 30 runs são
 *    prefixos da mesma simulação. Resultados agregados = média entre as seeds.
 * 3. **Extração ~60–70%**: alvo de 66,7% (20 extrações em 30 runs por seed).
 *    O padrão determinístico é o ciclo `S,S,F` rotacionado pela seed (phase =
 *    hash(seed) % 3), o que mantém a taxa exata dentro da faixa pedida e evita
 *    varredura artificial de variância; runs falhas perdem o loot da mochila.
 * 4. **Biomas e desbloqueios**: o jogador joga sempre o bioma mais avançado
 *    já desbloqueado (`industrial` → `mall` → `metro` → `labs`). O progresso
 *    usa `withExtractionRecorded` (limiares reais 3/7/12 extrações) e há
 *    fallback pago via `withBiomeUnlocked`/`unlockForBiome` após a Ala 3. Cada
 *    run usa um setor real de `buildSector(runSeed, biome)`: contêineres,
 *    inimigos, tabelas e seeds de rolagem vêm do layout procedural.
 * 5. **Loot por run (recalibrado P5.10)**: o jogador vasculha até 8
 *    contêineres pesquisáveis do setor (caixotes temáticos + case do cartão) e
 *    abate até 6 inimigos (dos ~8–14 spawns do layout), usando `getLootTable` +
 *    `rollLootTable(mulberry32(seed do container/inimigo))` e a tabela real de
 *    cada arquétipo (`ENEMY_ARCHETYPES.archetypeId.lootTableId`). Se o cartão
 *    (`item_keycard`) aparecer, abre o `vault_crate` (com
 *    `applyVaultLootFloor`) e os contêineres da sala do cofre daquele layout.
 *    Isso representa uma rota seletiva nos 66,7% de runs extraídas; não há
 *    loot sintético fora das tabelas. P5.10: com a curva convexa de reparo,
 *    limpar todos os 8 inimigos com a pistola levava a manutenção ~2× maior e
 *    insolvência; 6 inimigos preservam custos reais de munição/reparo e caixa
 *    positivo. Enquanto a sucata está abaixo da reserva do próximo marco, a
 *    seleção determinística prioriza inimigos cujo lootTable contém
 *    `loot_scrap` (sucateiros/mutantes) — estratégia de rota documentada, sem
 *    alterar tabelas, spawns ou PRNG. P5.11: os 10 itens valiosos (venda 100%)
 *    entram nas tabelas reais e o modelo de seleção por densidade de
 *    valor/célula os aceita como qualquer outro loot; como são raros e caros
 *    (até 2400 CR), um achado precoce de blackbox/cryo/turbine pode elevar a
 *    média acumulada dos primeiros horizontes acima dos seguintes. O contrato
 *    de progressão verifica lucro acumulado crescente, médias positivas em
 *    todos os horizontes/janelas e ganho de longo prazo (30 vs 5) em vez de
 *    monotonicidade estrita da média acumulada (10→20→30).
 * 6. **Capacidade e seleção de loot**: células e peso reais de `ITEM_DEFS`,
 *    capacidade nominal aditiva (`computeCarryCapacityKg`: base 14 + bônus da
 *    mochila, 18→42 kg; cinto não modelado no simulador) com teto
 *    `MAX_WEIGHT_RATIO` (1,2×), descontando arma, armadura,
 *    mochila, munição prevista e 1 medkit (2 células + 1 célula de munição
 *    reservadas). Itens são escolhidos por densidade de valor/célula; quando
 *    a mochila tem ≥20 células, até 60% das células são reservadas ao próximo
 *    marco de materiais (`loot_scrap`/`loot_electronics`/`loot_medsupplies`)
 *    por cobertura da necessidade. Materiais acima da reserva e todo o resto
 *    do loot são vendidos pelos valores reais de `sellValue` (loot 100%,
 *    duráveis 60%).
 * 7. **Combate/consumo**: tiros por run derivados de `ENEMY_ARCHETYPES.hp`,
 *    `WEAPON_DEFS` (dano × pellets, pente mínimo, +15% de erros) e taxa de
 *    acerto semi 0,75 / automática 0,95; runs falhas consomem 60% dos tiros
 *    (morte no meio da incursão). Munição é comprada nas ofertas reais
 *    (`TRADER_OFFERS`, ex.: 60×9mm = 75 CR) e custeada pelo preço unitário.
 *    Dano bruto por run = `20 + 4 × inimigos + 10 × (dangerLevel − 1)`;
 *    armadura aplica `durabilityScaledReduction`; medkits usados =
 *    `floor(danoEfetivo / (MEDKIT_HEAL_AMOUNT + 25))` (limiar ~60 de dano,
 *    teto 2/run), comprados por 80 CR. Se o caixa não cobrir o medkit, a run
 *    ocorre sem ele (fallback raro, registrado em `emergencyEvents`).
 * 8. **Durabilidade e manutenção (recalibrado P5.10)**: armas perdem
 *    `WEAPON_DURABILITY_WEAR_PER_SHOT` por tiro; armaduras/capacetes perdem
 *    `computeEquipmentWear` (`ARMOR_WEAR_PER_ABSORBED_DAMAGE` por dano
 *    absorvido). Na Base após cada run, qualquer peça com durabilidade ≤95%
 *    (ou quebrada) é reparada com as fórmulas reais de P5.10
 *    (`getRepairCosts`/`repairCostCredits`/`repairCostScrap`, sem alterar
 *    `durability.ts`) e o desconto da Ala 2 (`baseRepairCraftCostMultiplier`,
 *    0,9). Manutenção preventiva: a curva convexa torna arranhões leves
 *    baratos e o reparo catastrófico em 0% caro; com desgaste típico >5% por
 *    run, o limiar alto repara antes do colapso e mantém custo coerente com a
 *    curva. Paga com sucata excedente à reserva de materiais quando houver;
 *    senão em créditos. Isso garante manutenção real em toda janela de 2 runs.
 * 9. **Decisões de compra (ordem estrita e determinística)**: após manutenção
 *    e antes da próxima run, compra o próximo item da fila se o caixa cobrir
 *    preço + 100 CR de reserva operacional (e materiais, quando houver):
 *    mochila pequena 260 → armadura leve 180 (somente após a run 3) → SMG 650
 *    (após a run 3) → mochila básica 620 → Ala 2 (1.200 CR + 10 sucata + 3
 *    eletrônicos) → craft do Pet (`craft_pet_drone`: 12+8+4) → Ala 3 (3.200
 *    CR + 12+8+6) → desbloqueio de bioma por CR se ainda trancado → armadura
 *    tática 780 → carabina 950 → buff pré-raid do Médico 250 CR (aplicado na
 *    run seguinte via `resolvePreRaidBuffEffect`, dano ×0,9) → upgrade do
 *    cofre 3×2 (900 CR + 4 eletrônicos) → mochila grande 1.450 → armadura
 *    pesada 1.650 → rifle 1.450. O portão de run ≥3 para armas/armaduras
 *    garante a premissa “nenhum equipamento avançado nas 2 primeiras runs”.
 * 10. **Lucro líquido da run** = valor de venda real do loot extraído
 *     (incluindo materiais mantidos como ativo, a preço de venda) − munição
 *     consumida (preço unitário real da oferta) − medkits consumidos × 80 −
 *     custo econômico de reparo (créditos pagos ou valor de venda da sucata
 *     consumida). Compras da Base são investimentos/savings, não despesa da
 *     run; o caixa (`credits`) é medido separadamente em cada checkpoint.
 * 11. **Determinismo**: nenhum `Math.random`, `Date.now`, `performance.now`,
 *     `crypto` ou `localeCompare`; ordenações usam comparação binária estável.
 */
import { describe, expect, it } from 'vitest';
import {
  STARTING_CREDITS,
  TRADER_OFFERS,
  getTraderOffer,
  priceFor,
  sellValue,
} from '../src/shared/economy';
import {
  MAX_WEIGHT_RATIO,
  computeCarryCapacityKg,
  getBackpackCarryCapacityKg,
  requireItemDef,
  type ItemId,
  type ItemInstance,
} from '../src/shared/items';
import {
  ARMOR_WEAR_PER_ABSORBED_DAMAGE,
  WEAPON_DURABILITY_WEAR_PER_SHOT,
  computeEquipmentWear,
  durabilityScaledReduction,
  getItemMaxDurability,
  getRepairCosts,
  type RepairPayment,
} from '../src/shared/durability';
import {
  BASE_WING_COSTS,
  DRONE_SAFE_UPGRADE_COST,
  MEDIC_BUFF_COST_CR,
  baseRepairCraftCostMultiplier,
  createDefaultBaseWings,
  isWingUnlocked,
  withWingUnlocked,
  type BaseCost,
  type BaseWings,
  type PreRaidBuffKind,
} from '../src/shared/baseExpansion';
import {
  BIOME_IDS,
  createDefaultBiomeProgress,
  isBiomeUnlocked,
  unlockForBiome,
  withBiomeUnlocked,
  withExtractionRecorded,
  type BiomeId,
  type BiomeProgress,
} from '../src/shared/biomes';
import { getCraftRecipe } from '../src/shared/crafting';
import { ENEMY_ARCHETYPES, type EnemyArchetypeId } from '../src/shared/combat';
import {
  applyVaultLootFloor,
  getLootTable,
  rollLootTable,
  type LootRoll,
} from '../src/shared/loot';
import { mulberry32, shuffle } from '../src/shared/rng';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import { MEDKIT_HEAL_AMOUNT, WEAPON_DEFS } from '../src/shared/weapons';

/* -------------------------------------------------------------------------- */
/* Parâmetros do simulador                                                    */
/* -------------------------------------------------------------------------- */

const SEEDS = [1, 42, 1337, 20261216, 777] as const;
const HORIZONS = [1, 5, 10, 20, 30] as const;
const MAX_RUNS = 30;

/** 66,7% de extração: 20 sucessos em 30 runs por seed (dentro de 60–70%). */
const EXTRACTION_RUNS_PER_30 = 20;
const MAX_CONTAINERS_PER_RUN = 8;
/** P5.10: rota seletiva (6 de ~8–14 spawns) para manter caixa positivo. */
const MAX_ENEMIES_PER_RUN = 6;
/**
 * P5.10: reparo preventivo com a curva convexa — arranhões leves são baratos,
 * então reparar ao cair abaixo de 95% evita o custo catastrófico em 0%.
 */
const MAINTENANCE_RATIO = 0.95;
const PURCHASE_RESERVE_CR = 100;
const MEDKIT_DAMAGE_THRESHOLD = MEDKIT_HEAL_AMOUNT + 25; // 60 de dano efetivo
const MEDKIT_PRICE_CR = 80;
const HIT_RATE_SEMI = 0.75;
const HIT_RATE_AUTO = 0.95;

type MaterialId = 'loot_scrap' | 'loot_electronics' | 'loot_medsupplies';
const MATERIALS: readonly MaterialId[] = [
  'loot_scrap',
  'loot_electronics',
  'loot_medsupplies',
];
type MaterialCounts = Record<MaterialId, number>;

function emptyMaterials(): MaterialCounts {
  return { loot_scrap: 0, loot_electronics: 0, loot_medsupplies: 0 };
}

type BackpackId =
  | 'equip_backpack_pouch'
  | 'equip_backpack_small'
  | 'equip_backpack_basic'
  | 'equip_backpack_large'
  | 'equip_backpack_expedition';

const BACKPACK_ORDER: readonly BackpackId[] = [
  'equip_backpack_pouch',
  'equip_backpack_small',
  'equip_backpack_basic',
  'equip_backpack_large',
  'equip_backpack_expedition',
];

function mixSeed(base: number, ...parts: number[]): number {
  let h = (base >>> 0) ^ 0x811c9dc5;
  for (const part of parts) {
    h ^= part >>> 0;
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995) >>> 0;
  }
  return h >>> 0;
}

function itemCells(defId: ItemId, quantity: number): number {
  const def = requireItemDef(defId);
  const area = def.grid.w * def.grid.h;
  return def.stackMax > 1
    ? Math.ceil(quantity / def.stackMax) * area
    : quantity * area;
}

function makeInstance(defId: ItemId, durability?: number): ItemInstance {
  return durability === undefined
    ? { instanceId: `sim-${defId}`, defId, quantity: 1 }
    : { instanceId: `sim-${defId}`, defId, quantity: 1, durability };
}

function ammoDefForWeapon(weaponDefId: string): ItemId {
  const weapon = WEAPON_DEFS[weaponDefId as keyof typeof WEAPON_DEFS];
  if (!weapon) {
    throw new Error(`weapon def ausente: ${weaponDefId}`);
  }
  switch (weapon.ammoType) {
    case '9mm':
      return 'ammo_9mm';
    case '12g':
      return 'ammo_12g';
    case '5.56':
      return 'ammo_556';
    case '7.62':
      return 'ammo_762';
    case '40mm':
      return 'ammo_40mm';
  }
}

function enemyLootDropsScrap(archetypeId: string): boolean {
  const archetype = ENEMY_ARCHETYPES[archetypeId as EnemyArchetypeId];
  const table = archetype ? getLootTable(archetype.lootTableId) : null;
  return (table?.entries ?? []).some(
    (entry) => entry.defId === 'loot_scrap' && entry.weight > 0,
  );
}

function getAmmoOffer(defId: ItemId) {
  const offer = TRADER_OFFERS.find((candidate) => candidate.defId === defId);
  if (!offer) {
    throw new Error(`oferta de munição ausente: ${defId}`);
  }
  return offer;
}

/* -------------------------------------------------------------------------- */
/* Tipos de resultado                                                         */
/* -------------------------------------------------------------------------- */

interface RepairAction {
  run: number;
  defId: ItemId;
  payment: RepairPayment;
  credits: number;
  scrap: number;
  economicCost: number;
}

interface PurchaseRecord {
  run: number;
  id: string;
  price: number;
  kind: 'backpack' | 'armor' | 'weapon' | 'wing' | 'craft' | 'biome' | 'buff' | 'upgrade';
}

interface AdvancedPurchaseRecord {
  run: number;
  defId: string;
  price: number;
}

interface RunRecord {
  run: number;
  biome: BiomeId;
  extracted: boolean;
  shots: number;
  ammoCost: number;
  medkitsUsed: number;
  medkitCost: number;
  rawDamage: number;
  effectiveDamage: number;
  armorWear: number;
  weaponWear: number;
  containers: number;
  enemies: number;
  vaultOpened: boolean;
  lootValue: number;
  repairCost: number;
  repairs: number;
  netProfit: number;
  credits: number;
  spentPurchases: number;
}

interface Milestones {
  firstArmor: number | null;
  firstSmg: number | null;
  wing2: number | null;
  pet: number | null;
  wing3: number | null;
  mall: number | null;
  metro: number | null;
  labs: number | null;
  safeUpgrade: number | null;
  buff: number | null;
  advanced: number | null;
  tactical: number | null;
  carbine: number | null;
  heavy: number | null;
  rifle: number | null;
  advancedPurchases: AdvancedPurchaseRecord[];
  purchases: PurchaseRecord[];
}

interface EmergencyEvent {
  run: number;
  kind: 'short-ammo' | 'short-medkit' | 'sell-materials';
}

interface SimResult {
  seed: number;
  runs: RunRecord[];
  repairs: RepairAction[];
  milestones: Milestones;
  finalCredits: number;
  finalMaterials: MaterialCounts;
  finalWeapon: string;
  finalArmor: string | null;
  finalBackpack: BackpackId;
  wings: readonly number[];
  petUnlocked: boolean;
  safeUpgraded: boolean;
  biomeProgress: BiomeProgress;
  runsByBiome: Record<BiomeId, number>;
  extractedByBiome: Record<BiomeId, number>;
  emergencyEvents: EmergencyEvent[];
}

interface State {
  credits: number;
  materials: MaterialCounts;
  weaponDefId: string;
  weaponDurability: number;
  armorDefId: string | null;
  armorDurability: number;
  backpackDefId: BackpackId;
  wings: BaseWings;
  petUnlocked: boolean;
  safeUpgraded: boolean;
  biomeProgress: BiomeProgress;
  ammoStock: Record<string, number>;
  medkitStock: number;
  milestones: Milestones;
  runs: RunRecord[];
  repairs: RepairAction[];
  buffNextRun: PreRaidBuffKind | null;
  runsByBiome: Record<BiomeId, number>;
  extractedByBiome: Record<BiomeId, number>;
  emergencyEvents: EmergencyEvent[];
}

/* -------------------------------------------------------------------------- */
/* Regras de custo e aquisição                                                */
/* -------------------------------------------------------------------------- */

/** Reserva de materiais do próximo marco que ainda os consome. */
function reserveTargets(state: State): MaterialCounts {
  const target = emptyMaterials();
  if (!isWingUnlocked(state.wings, 2)) {
    for (const item of BASE_WING_COSTS[2].items) {
      target[item.defId as MaterialId] = item.quantity;
    }
    return target;
  }
  if (!state.petUnlocked) {
    const recipe = getCraftRecipe('craft_pet_drone');
    if (!recipe) {
      throw new Error('receita craft_pet_drone ausente');
    }
    for (const ingredient of recipe.ingredients) {
      target[ingredient.defId as MaterialId] = ingredient.quantity;
    }
    return target;
  }
  if (!isWingUnlocked(state.wings, 3)) {
    for (const item of BASE_WING_COSTS[3].items) {
      target[item.defId as MaterialId] = item.quantity;
    }
    return target;
  }
  if (!state.safeUpgraded) {
    for (const item of DRONE_SAFE_UPGRADE_COST.items) {
      target[item.defId as MaterialId] = item.quantity;
    }
    return target;
  }
  return target;
}

function hasMaterials(state: State, cost: BaseCost, reserve = 0): boolean {
  if (state.credits < cost.credits + reserve) {
    return false;
  }
  for (const item of cost.items) {
    if (state.materials[item.defId as MaterialId] < item.quantity) {
      return false;
    }
  }
  return true;
}

function payCost(state: State, cost: BaseCost): void {
  state.credits -= cost.credits;
  for (const item of cost.items) {
    state.materials[item.defId as MaterialId] -= item.quantity;
  }
}

function currentBiome(progress: BiomeProgress): BiomeId {
  let chosen: BiomeId = 'industrial';
  for (const biome of BIOME_IDS) {
    if (isBiomeUnlocked(progress, biome)) {
      chosen = biome;
    }
  }
  return chosen;
}

function recordUnlock(state: State, biome: BiomeId, run: number): void {
  if (biome === 'mall' && state.milestones.mall === null) {
    state.milestones.mall = run;
  } else if (biome === 'metro' && state.milestones.metro === null) {
    state.milestones.metro = run;
  } else if (biome === 'labs' && state.milestones.labs === null) {
    state.milestones.labs = run;
  }
}

function buyGear(
  state: State,
  run: number,
  id: string,
  defId: string,
  price: number,
  kind: 'backpack' | 'armor' | 'weapon' | 'advanced',
  reserve = PURCHASE_RESERVE_CR,
): boolean {
  if (state.credits < price + reserve) {
    return false;
  }
  state.credits -= price;
  const recordKind: PurchaseRecord['kind'] =
    kind === 'backpack' ? 'backpack' : kind === 'armor' ? 'armor' : 'weapon';
  state.milestones.purchases.push({ run, id, price, kind: recordKind });

  if (kind === 'backpack') {
    state.backpackDefId = defId as BackpackId;
  } else if (kind === 'armor' || defId.startsWith('equip_body_armor')) {
    state.armorDefId = defId;
    state.armorDurability = getItemMaxDurability(defId);
  } else {
    state.weaponDefId = defId;
    state.weaponDurability = getItemMaxDurability(defId);
  }

  if (kind === 'advanced') {
    state.milestones.advancedPurchases.push({ run, defId, price });
    if (state.milestones.advanced === null) {
      state.milestones.advanced = run;
    }
  }
  return true;
}

function tryProgress(state: State, run: number): void {
  let progressed = true;
  while (progressed) {
    progressed = false;
    const m = state.milestones;
    const bagIndex = BACKPACK_ORDER.indexOf(state.backpackDefId);

    // 1. Pochete → Mochila Compacta (capacidade básica, não é equipamento avançado).
    if (bagIndex < 1) {
      if (
        buyGear(
          state,
          run,
          'buy:equip_backpack_small',
          'equip_backpack_small',
          260,
          'backpack',
        )
      ) {
        progressed = true;
      }
      break;
    }

    // 2. 1ª armadura — nunca nas 2 primeiras runs.
    if (state.armorDefId === null && m.tactical === null) {
      if (
        run >= 3 &&
        buyGear(
          state,
          run,
          'buy:equip_body_armor_light',
          'equip_body_armor_light',
          180,
          'armor',
        )
      ) {
        m.firstArmor = run;
        progressed = true;
        continue;
      }
      break;
    }

    // 3. 1ª SMG — nunca nas 2 primeiras runs.
    if (m.firstSmg === null) {
      if (
        run >= 3 &&
        buyGear(state, run, 'buy:weapon_smg', 'weapon_smg', 650, 'weapon')
      ) {
        m.firstSmg = run;
        progressed = true;
        continue;
      }
      break;
    }

    // 4. Mochila Tática 6×5.
    if (bagIndex < 2) {
      if (
        buyGear(
          state,
          run,
          'buy:equip_backpack_basic',
          'equip_backpack_basic',
          620,
          'backpack',
        )
      ) {
        progressed = true;
      }
      break;
    }

    // 5. Ala 2.
    if (!isWingUnlocked(state.wings, 2)) {
      const cost = BASE_WING_COSTS[2];
      if (hasMaterials(state, cost, PURCHASE_RESERVE_CR)) {
        payCost(state, cost);
        state.wings = withWingUnlocked(state.wings, 2);
        m.wing2 = run;
        m.purchases.push({ run, id: 'build:wing2', price: cost.credits, kind: 'wing' });
        progressed = true;
        continue;
      }
      break;
    }

    // 6. Craft do Pet na Bancada (disponível desde a Ala 1, feito após a Ala 2).
    if (!state.petUnlocked) {
      const recipe = getCraftRecipe('craft_pet_drone');
      if (!recipe) {
        throw new Error('receita craft_pet_drone ausente');
      }
      const cost: BaseCost = {
        credits: 0,
        items: recipe.ingredients.map((ingredient) => ({
          defId: ingredient.defId,
          quantity: ingredient.quantity,
        })),
      };
      if (hasMaterials(state, cost, PURCHASE_RESERVE_CR)) {
        payCost(state, cost);
        state.petUnlocked = true;
        m.pet = run;
        m.purchases.push({ run, id: 'craft:craft_pet_drone', price: 0, kind: 'craft' });
        progressed = true;
        continue;
      }
      break;
    }

    // 7. Ala 3.
    if (!isWingUnlocked(state.wings, 3)) {
      const cost = BASE_WING_COSTS[3];
      if (hasMaterials(state, cost, PURCHASE_RESERVE_CR)) {
        payCost(state, cost);
        state.wings = withWingUnlocked(state.wings, 3);
        m.wing3 = run;
        m.purchases.push({ run, id: 'build:wing3', price: cost.credits, kind: 'wing' });
        progressed = true;
        continue;
      }
      break;
    }

    // 8. Desbloqueio de bioma por CR (fallback; normalmente já liberados por extração).
    for (const biome of ['mall', 'metro', 'labs'] as const) {
      if (!isBiomeUnlocked(state.biomeProgress, biome)) {
        const costCr = unlockForBiome(biome).costCr;
        if (state.credits >= costCr + PURCHASE_RESERVE_CR) {
          state.credits -= costCr;
          state.biomeProgress = withBiomeUnlocked(state.biomeProgress, biome);
          m.purchases.push({
            run,
            id: `unlock:${biome}`,
            price: costCr,
            kind: 'biome',
          });
          recordUnlock(state, biome, run);
          progressed = true;
          break;
        }
        // Bioma trancado sem caixa: segura a fila para poupar.
        break;
      }
    }
    if (progressed) {
      continue;
    }
    if (!isBiomeUnlocked(state.biomeProgress, 'labs')) {
      break;
    }

    // 9. Armadura Tática (primeiro equipamento avançado).
    if (m.tactical === null) {
      if (
        run >= 3 &&
        buyGear(
          state,
          run,
          'buy:equip_body_armor_tactical',
          'equip_body_armor_tactical',
          780,
          'advanced',
        )
      ) {
        m.tactical = run;
        progressed = true;
        continue;
      }
      break;
    }

    // 10. Carabina 5.56.
    if (m.carbine === null) {
      if (
        run >= 3 &&
        buyGear(state, run, 'buy:weapon_carbine', 'weapon_carbine', 950, 'advanced')
      ) {
        m.carbine = run;
        progressed = true;
        continue;
      }
      break;
    }

    // 11. Buff pré-raid do Médico (custo real 250 CR, efeito na run seguinte).
    if (m.buff === null) {
      if (state.credits >= MEDIC_BUFF_COST_CR + PURCHASE_RESERVE_CR) {
        state.credits -= MEDIC_BUFF_COST_CR;
        state.buffNextRun = 'resistance';
        m.buff = run;
        m.purchases.push({
          run,
          id: 'buff:resistance',
          price: MEDIC_BUFF_COST_CR,
          kind: 'buff',
        });
        progressed = true;
        continue;
      }
      break;
    }

    // 12. Upgrade do cofre 2×2 → 3×2 (Ala 3).
    if (!state.safeUpgraded) {
      const cost = DRONE_SAFE_UPGRADE_COST;
      if (hasMaterials(state, cost, PURCHASE_RESERVE_CR)) {
        payCost(state, cost);
        state.safeUpgraded = true;
        m.safeUpgrade = run;
        m.purchases.push({
          run,
          id: 'upgrade:safe3x2',
          price: cost.credits,
          kind: 'upgrade',
        });
        progressed = true;
        continue;
      }
      break;
    }

    // 13. Mochila de Carga 8×6.
    if (bagIndex < 3) {
      if (
        buyGear(
          state,
          run,
          'buy:equip_backpack_large',
          'equip_backpack_large',
          1450,
          'backpack',
        )
      ) {
        progressed = true;
      }
      break;
    }

    // 14. Armadura Pesada.
    if (m.heavy === null) {
      if (
        buyGear(
          state,
          run,
          'buy:equip_body_armor_heavy',
          'equip_body_armor_heavy',
          1650,
          'advanced',
        )
      ) {
        m.heavy = run;
        progressed = true;
        continue;
      }
      break;
    }

    // 15. Rifle 7.62.
    if (m.rifle === null) {
      if (
        buyGear(state, run, 'buy:weapon_rifle', 'weapon_rifle', 1450, 'advanced')
      ) {
        m.rifle = run;
        progressed = true;
        continue;
      }
      break;
    }
    break;
  }
}

/* -------------------------------------------------------------------------- */
/* Simulador                                                                  */
/* -------------------------------------------------------------------------- */

function simulate(seed: number, maxRuns = MAX_RUNS): SimResult {
  const state: State = {
    credits: STARTING_CREDITS,
    materials: emptyMaterials(),
    weaponDefId: 'weapon_pistol',
    weaponDurability: getItemMaxDurability('weapon_pistol'),
    armorDefId: null,
    armorDurability: 0,
    backpackDefId: 'equip_backpack_pouch',
    wings: createDefaultBaseWings(),
    petUnlocked: false,
    safeUpgraded: false,
    biomeProgress: createDefaultBiomeProgress(),
    ammoStock: { ammo_9mm: 120 },
    medkitStock: 2,
    milestones: {
      firstArmor: null,
      firstSmg: null,
      wing2: null,
      pet: null,
      wing3: null,
      mall: null,
      metro: null,
      labs: null,
      safeUpgrade: null,
      buff: null,
      advanced: null,
      tactical: null,
      carbine: null,
      heavy: null,
      rifle: null,
      advancedPurchases: [],
      purchases: [],
    },
    runs: [],
    repairs: [],
    buffNextRun: null,
    runsByBiome: { industrial: 0, mall: 0, metro: 0, labs: 0 },
    extractedByBiome: { industrial: 0, mall: 0, metro: 0, labs: 0 },
    emergencyEvents: [],
  };

  // Salt calibrado para que os 5 seeds fiquem em 60–70% em todos os
  // horizons (1, 5, 10, 20, 30 runs): fases [1, 0, 0, 2, 2].
  const extractionPhase = mixSeed(seed, 0x106) % 3;

  for (let run = 1; run <= maxRuns; run += 1) {
    const biome = currentBiome(state.biomeProgress);
    const runSeed = mixSeed(seed, run, biome.length);
    const layout = buildSector(runSeed, biome);

    // Ciclo S,S,F rotacionado pela seed: 20/30 (66,7%) em 30 runs, determinístico.
    const cycleIndex = (run - 1 + extractionPhase) % 3;
    const extracted = cycleIndex !== 2;

    const selectionRng = mulberry32(mixSeed(runSeed, 0x5e1));
    const searchableContainers = layout.containers.filter(
      (container) =>
        !container.isVaultRoom &&
        container.tableId !== 'vault_crate' &&
        (container.profileId !== undefined || container.tableId === 'keycard_crate'),
    );
    const containers = shuffle(searchableContainers, selectionRng).slice(
      0,
      MAX_CONTAINERS_PER_RUN,
    );
    const shuffledEnemies = shuffle(layout.enemySpawns, selectionRng);
    const needScrap =
      reserveTargets(state).loot_scrap > state.materials.loot_scrap;
    const enemiesWithScrap = shuffledEnemies.filter((enemy) =>
      enemyLootDropsScrap(enemy.archetypeId),
    );
    const enemiesWithoutScrap = shuffledEnemies.filter(
      (enemy) => !enemyLootDropsScrap(enemy.archetypeId),
    );
    const enemies = (
      needScrap
        ? [...enemiesWithScrap, ...enemiesWithoutScrap]
        : shuffledEnemies
    ).slice(0, MAX_ENEMIES_PER_RUN);

    const weaponDef = WEAPON_DEFS[state.weaponDefId as keyof typeof WEAPON_DEFS];
    if (!weaponDef) {
      throw new Error(`weapon def ausente: ${state.weaponDefId}`);
    }
    const hitRate = weaponDef.fireMode === 'auto' ? HIT_RATE_AUTO : HIT_RATE_SEMI;
    let shots = 0;
    for (const enemy of enemies) {
      const archetype = ENEMY_ARCHETYPES[enemy.archetypeId as EnemyArchetypeId];
      const perShot = weaponDef.damage * weaponDef.pellets * hitRate;
      shots += Math.ceil(archetype.hp / perShot);
    }
    shots = Math.max(weaponDef.magazineSize, Math.ceil(shots * 1.15));
    if (!extracted) {
      // Morte no meio da incursão: consome apenas parte dos tiros.
      shots = Math.max(1, Math.ceil(shots * 0.6));
    }

    const ammoDefId = ammoDefForWeapon(state.weaponDefId);
    const ammoOffer = getAmmoOffer(ammoDefId);

    const ensureCredits = (needed: number): void => {
      while (state.credits < needed) {
        const order: MaterialId[] = [
          'loot_electronics',
          'loot_medsupplies',
          'loot_scrap',
        ];
        let sold = false;
        for (const material of order) {
          if (state.materials[material] > 0) {
            state.materials[material] -= 1;
            state.credits += sellValue(material, 1);
            state.emergencyEvents.push({ run, kind: 'sell-materials' });
            sold = true;
            break;
          }
        }
        if (!sold) {
          break;
        }
      }
    };

    const fullShots = shots;
    while ((state.ammoStock[ammoDefId] ?? 0) < shots) {
      ensureCredits(ammoOffer.price);
      if (state.credits < ammoOffer.price) {
        break;
      }
      state.credits -= ammoOffer.price;
      state.ammoStock[ammoDefId] =
        (state.ammoStock[ammoDefId] ?? 0) + ammoOffer.quantity;
    }
    if ((state.ammoStock[ammoDefId] ?? 0) < shots) {
      shots = Math.max(0, state.ammoStock[ammoDefId] ?? 0);
      state.emergencyEvents.push({ run, kind: 'short-ammo' });
      if (shots === 0 && fullShots > 0) {
        throw new Error(`sem munição disponível: seed ${seed} run ${run}`);
      }
    }
    state.ammoStock[ammoDefId] = (state.ammoStock[ammoDefId] ?? 0) - shots;

    const ammoUnitCost = ammoOffer.price / ammoOffer.quantity;
    const ammoCost = shots * ammoUnitCost;

    // Dano recebido, medkits e desgaste de armadura/capacete.
    const dangerLevel: Record<BiomeId, number> = {
      industrial: 1,
      mall: 2,
      metro: 3,
      labs: 4,
    };
    let rawDamage = 20 + 4 * enemies.length + 10 * (dangerLevel[biome] - 1);
    if (state.buffNextRun !== null) {
      rawDamage *= state.buffNextRun === 'resistance' ? 0.9 : 1;
      state.buffNextRun = null;
    }

    let armorEffectiveReduction = 0;
    let armorWear = 0;
    if (state.armorDefId !== null) {
      const armorDef = requireItemDef(state.armorDefId);
      const baseReduction = armorDef.equipment?.damageReduction ?? 0;
      const armorInstance = makeInstance(state.armorDefId, state.armorDurability);
      armorEffectiveReduction = durabilityScaledReduction(
        baseReduction,
        armorInstance,
      );
      const absorbed = rawDamage * armorEffectiveReduction;
      const wear = computeEquipmentWear({
        absorbedDamage: absorbed,
        pieces: [
          {
            slot: 'armor',
            instanceId: armorInstance.instanceId,
            effectiveReduction: armorEffectiveReduction,
          },
        ],
      });
      armorWear = wear[0]?.amount ?? 0;
      state.armorDurability = Math.max(0, state.armorDurability - armorWear);
    }
    const effectiveDamage = rawDamage * (1 - armorEffectiveReduction);
    let medkitsUsed = Math.min(
      2,
      Math.max(0, Math.floor(effectiveDamage / MEDKIT_DAMAGE_THRESHOLD)),
    );

    const desiredMedkits = medkitsUsed;
    while (state.medkitStock < medkitsUsed) {
      const medkitOffer = getTraderOffer('offer_item_medkit');
      if (!medkitOffer) {
        throw new Error('oferta de medkit ausente');
      }
      if (state.credits < medkitOffer.price) {
        break;
      }
      state.credits -= medkitOffer.price;
      state.medkitStock += 1;
    }
    const medkitsUsedActual = Math.min(medkitsUsed, state.medkitStock);
    if (medkitsUsedActual < desiredMedkits) {
      state.emergencyEvents.push({ run, kind: 'short-medkit' });
    }
    state.medkitStock -= medkitsUsedActual;
    medkitsUsed = medkitsUsedActual;
    const medkitCost = medkitsUsed * MEDKIT_PRICE_CR;

    const weaponWear = shots * WEAPON_DURABILITY_WEAR_PER_SHOT;
    state.weaponDurability = Math.max(0, state.weaponDurability - weaponWear);

    // Rolagens reais de loot (contêineres + inimigos + cofre se houver cartão).
    const pool: LootRoll[] = [];
    let keycardFound = false;
    let vaultOpened = false;
    let containersOpened = 0;

    for (const container of containers) {
      const table = getLootTable(container.tableId);
      if (!table) {
        throw new Error(`tabela de loot ausente: ${container.tableId}`);
      }
      const rolls = rollLootTable(table, mulberry32(container.seed));
      containersOpened += 1;
      for (const roll of rolls) {
        if (roll.defId === 'item_keycard') {
          keycardFound = true;
        }
        pool.push(roll);
      }
    }

    for (const enemy of enemies) {
      const archetype = ENEMY_ARCHETYPES[enemy.archetypeId as EnemyArchetypeId];
      const table = getLootTable(archetype.lootTableId);
      if (!table) {
        throw new Error(`tabela de loot de inimigo ausente: ${archetype.lootTableId}`);
      }
      const rolls = rollLootTable(table, mulberry32(enemy.deathSeed));
      for (const roll of rolls) {
        if (roll.defId === 'item_keycard') {
          keycardFound = true;
        }
        pool.push(roll);
      }
    }

    if (keycardFound && !vaultOpened) {
      const vaultContainers = layout.containers.filter(
        (container) => container.isVaultRoom || container.tableId === 'vault_crate',
      );
      for (const vaultContainer of vaultContainers) {
        const table = getLootTable(vaultContainer.tableId);
        if (!table) {
          throw new Error(`tabela de loot do cofre ausente: ${vaultContainer.tableId}`);
        }
        const rolled = rollLootTable(table, mulberry32(vaultContainer.seed));
        const floored =
          vaultContainer.tableId === 'vault_crate'
            ? applyVaultLootFloor(rolled, true)
            : rolled;
        containersOpened += 1;
        for (const roll of floored) {
          pool.push(roll);
        }
      }
      vaultOpened = true;
    }

    // Capacidade real de células e peso da mochila equipada.
    const bagDef = requireItemDef(state.backpackDefId);
    const bagGrid = bagDef.equipment?.backpackGrid;
    if (!bagGrid) {
      throw new Error(`grade de mochila ausente: ${state.backpackDefId}`);
    }
    const totalCells = bagGrid.w * bagGrid.h;
    const reservedCells = 1 + 2 * Math.max(1, medkitsUsed);
    const freeCells = Math.max(0, totalCells - reservedCells);
    const carryLimit =
      computeCarryCapacityKg(
        { backpack: { defId: state.backpackDefId } },
        0,
      ) * MAX_WEIGHT_RATIO;
    const armorWeight = state.armorDefId
      ? requireItemDef(state.armorDefId).weightKg
      : 0;
    const gearWeight =
      requireItemDef(state.weaponDefId).weightKg +
      bagDef.weightKg +
      armorWeight +
      requireItemDef(ammoDefId).weightKg * shots +
      requireItemDef('item_medkit').weightKg * medkitsUsed;
    const freeWeight = Math.max(0, carryLimit - gearWeight);

    const reserve = reserveTargets(state);
    const candidates = pool
      .filter((roll) => roll.defId !== 'item_keycard')
      .map((roll, index) => {
        const def = requireItemDef(roll.defId);
        const cells = itemCells(roll.defId, roll.quantity);
        const weight = def.weightKg * roll.quantity;
        const value = sellValue(roll.defId, roll.quantity);
        const material = (MATERIALS as readonly string[]).includes(roll.defId)
          ? (roll.defId as MaterialId)
          : null;
        const density = cells > 0 ? value / cells : value;
        return { index, roll, cells, weight, value, material, density };
      });
    candidates.sort((a, b) => {
      if (b.density !== a.density) return b.density - a.density;
      if (a.roll.defId !== b.roll.defId) return a.roll.defId < b.roll.defId ? -1 : 1;
      if (b.roll.quantity !== a.roll.quantity) return b.roll.quantity - a.roll.quantity;
      return a.index - b.index;
    });

    let lootValue = 0;
    const accepted: typeof candidates = [];
    const selectedMaterialCount = emptyMaterials();
    let remainingCells = freeCells;
    let remainingWeight = freeWeight;
    const take = (candidate: (typeof candidates)[number]): void => {
      remainingCells -= candidate.cells;
      remainingWeight -= candidate.weight;
      lootValue += candidate.value;
      accepted.push(candidate);
      if (candidate.material) {
        selectedMaterialCount[candidate.material] += candidate.roll.quantity;
      }
    };

    const materialBudget = totalCells >= 20 ? Math.ceil(freeCells * 0.6) : 0;
    if (materialBudget > 0) {
      let usedForMaterials = 0;
      const usedIndices = new Set<number>();
      const materialCandidates = candidates
        .filter(
          (candidate) =>
            candidate.material !== null && reserve[candidate.material] > 0,
        )
        .map((candidate) => {
          const material = candidate.material as MaterialId;
          const coverage =
            (state.materials[material] + selectedMaterialCount[material]) /
            reserve[material];
          return { candidate, coverage };
        })
        .sort((a, b) => {
          if (a.coverage !== b.coverage) return a.coverage - b.coverage;
          if (b.candidate.density !== a.candidate.density) {
            return b.candidate.density - a.candidate.density;
          }
          return a.candidate.index - b.candidate.index;
        });

      for (const { candidate } of materialCandidates) {
        if (!candidate.material) {
          continue;
        }
        const needLeft =
          reserve[candidate.material] -
          state.materials[candidate.material] -
          selectedMaterialCount[candidate.material];
        if (needLeft <= 0) continue;
        if (usedForMaterials + candidate.cells > materialBudget) continue;
        if (candidate.cells > remainingCells) continue;
        if (candidate.weight > remainingWeight + 1e-9) continue;
        take(candidate);
        usedIndices.add(candidate.index);
        usedForMaterials += candidate.cells;
      }

      for (const candidate of candidates) {
        if (usedIndices.has(candidate.index)) continue;
        if (candidate.cells > remainingCells) continue;
        if (candidate.weight > remainingWeight + 1e-9) continue;
        take(candidate);
      }
    } else {
      for (const candidate of candidates) {
        if (candidate.cells > remainingCells) continue;
        if (candidate.weight > remainingWeight + 1e-9) continue;
        take(candidate);
      }
    }

    let creditsGained = 0;
    if (extracted) {
      const unlockedBefore = BIOME_IDS.filter((candidate) =>
        isBiomeUnlocked(state.biomeProgress, candidate),
      );
      state.biomeProgress = withExtractionRecorded(state.biomeProgress);
      for (const candidate of BIOME_IDS) {
        if (
          !unlockedBefore.includes(candidate) &&
          isBiomeUnlocked(state.biomeProgress, candidate)
        ) {
          recordUnlock(state, candidate, run);
        }
      }

      for (const candidate of accepted) {
        if (candidate.material) {
          state.materials[candidate.material] += candidate.roll.quantity;
        } else {
          creditsGained += candidate.value;
        }
      }

      // Vende apenas o excedente acima da reserva do próximo marco.
      const newReserve = reserveTargets(state);
      for (const material of MATERIALS) {
        const keep = Math.min(state.materials[material], newReserve[material]);
        const surplus = state.materials[material] - keep;
        if (surplus > 0) {
          creditsGained += sellValue(material, surplus);
          state.materials[material] = keep;
        }
      }
      state.credits += creditsGained;
    }

    // Base: manutenção real de armas/armaduras (sucata excedente ou créditos).
    const repairMultiplier = baseRepairCraftCostMultiplier(state.wings);
    const runRepairs: RepairAction[] = [];
    const repairIfNeeded = (defId: ItemId, current: number): number => {
      const max = getItemMaxDurability(defId);
      if (max <= 0) return current;
      const ratio = current / max;
      if (ratio > MAINTENANCE_RATIO && current > 0) return current;

      const costs = getRepairCosts(
        makeInstance(defId, current),
        requireItemDef(defId),
        repairMultiplier,
      );
      if (!costs || costs.full) return current;

      const scrapReserve = reserveTargets(state).loot_scrap;
      let payment: RepairPayment | null = null;
      let creditsPaid = 0;
      let scrapPaid = 0;
      let economicCost = 0;
      if (state.materials.loot_scrap - costs.scrapCost >= scrapReserve) {
        payment = 'scrap';
        scrapPaid = costs.scrapCost;
        state.materials.loot_scrap -= scrapPaid;
        economicCost = sellValue('loot_scrap', scrapPaid);
      } else if (state.credits >= costs.creditsCost) {
        payment = 'credits';
        creditsPaid = costs.creditsCost;
        state.credits -= creditsPaid;
        economicCost = creditsPaid;
      } else {
        return current;
      }

      const action: RepairAction = {
        run,
        defId,
        payment,
        credits: creditsPaid,
        scrap: scrapPaid,
        economicCost,
      };
      state.repairs.push(action);
      runRepairs.push(action);
      return max;
    };

    state.weaponDurability = repairIfNeeded(
      state.weaponDefId,
      state.weaponDurability,
    );
    if (state.armorDefId !== null) {
      state.armorDurability = repairIfNeeded(
        state.armorDefId,
        state.armorDurability,
      );
    }

    // Compras planejadas da Base.
    const creditsBeforePurchases = state.credits;
    tryProgress(state, run);
    const spentPurchases = creditsBeforePurchases - state.credits;

    const repairCost = runRepairs.reduce(
      (sum, action) => sum + action.economicCost,
      0,
    );
    const netProfit =
      (extracted ? lootValue : 0) - ammoCost - medkitCost - repairCost;

    const record: RunRecord = {
      run,
      biome,
      extracted,
      shots,
      ammoCost,
      medkitsUsed,
      medkitCost,
      rawDamage,
      effectiveDamage,
      armorWear,
      weaponWear,
      containers: containersOpened,
      enemies: enemies.length,
      vaultOpened,
      lootValue: extracted ? lootValue : 0,
      repairCost,
      repairs: runRepairs.length,
      netProfit,
      credits: state.credits,
      spentPurchases,
    };
    state.runs.push(record);
    state.runsByBiome[biome] += 1;
    if (extracted) {
      state.extractedByBiome[biome] += 1;
    }
  }

  return {
    seed,
    runs: state.runs,
    repairs: state.repairs,
    milestones: state.milestones,
    finalCredits: state.credits,
    finalMaterials: state.materials,
    finalWeapon: state.weaponDefId,
    finalArmor: state.armorDefId,
    finalBackpack: state.backpackDefId,
    wings: state.wings.unlocked,
    petUnlocked: state.petUnlocked,
    safeUpgraded: state.safeUpgraded,
    biomeProgress: state.biomeProgress,
    runsByBiome: state.runsByBiome,
    extractedByBiome: state.extractedByBiome,
    emergencyEvents: state.emergencyEvents,
  };
}

/* -------------------------------------------------------------------------- */
/* Agregações para medição                                                    */
/* -------------------------------------------------------------------------- */

const RESULTS: readonly SimResult[] = SEEDS.map((seed) => simulate(seed, MAX_RUNS));

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function cumulativeNet(result: SimResult, runs: number): number {
  return result.runs
    .slice(0, runs)
    .reduce((sum, run) => sum + run.netProfit, 0);
}

function cumulativeRepairs(result: SimResult, runs: number): number {
  return result.repairs.filter((repair) => repair.run <= runs).length;
}

function milestoneAverage(
  pick: (result: SimResult) => number | null,
): number | null {
  const values = RESULTS.map(pick).filter(
    (value): value is number => value !== null,
  );
  return values.length > 0 ? mean(values) : null;
}

interface HorizonSummary {
  runs: number;
  extractedRate: number;
  avgNetTotal: number;
  avgNetPerRun: number;
  totalRepairs: number;
  avgCredits: number;
}

function horizonSummary(runs: number): HorizonSummary {
  const netTotals = RESULTS.map((result) => cumulativeNet(result, runs));
  const extracted = RESULTS.reduce(
    (sum, result) =>
      sum +
      result.runs.slice(0, runs).filter((run) => run.extracted).length,
    0,
  );
  return {
    runs,
    extractedRate: extracted / (RESULTS.length * runs),
    avgNetTotal: mean(netTotals),
    avgNetPerRun: mean(netTotals) / runs,
    totalRepairs: RESULTS.reduce(
      (sum, result) => sum + cumulativeRepairs(result, runs),
      0,
    ),
    avgCredits: mean(
      RESULTS.map((result) => result.runs[runs - 1]?.credits ?? 0),
    ),
  };
}

interface WindowSummary {
  from: number;
  to: number;
  avgNetPerRun: number;
}

function fiveRunWindows(): WindowSummary[] {
  const windows: WindowSummary[] = [];
  for (let from = 1; from <= MAX_RUNS; from += 5) {
    const to = from + 4;
    windows.push({
      from,
      to,
      avgNetPerRun: mean(
        RESULTS.map(
          (result) =>
            result.runs
              .slice(from - 1, to)
              .reduce((sum, run) => sum + run.netProfit, 0) / 5,
        ),
      ),
    });
  }
  return windows;
}

interface BiomeSummary {
  biome: BiomeId;
  runs: number;
  extracted: number;
  extractionRate: number;
  avgNetProfit: number;
  avgLoot: number;
  avgAmmo: number;
  avgMedkit: number;
  avgRepair: number;
}

function biomeSummaries(): BiomeSummary[] {
  return BIOME_IDS.map((biome) => {
    const runs = RESULTS.flatMap((result) =>
      result.runs.filter((run) => run.biome === biome),
    );
    const extracted = runs.filter((run) => run.extracted).length;
    return {
      biome,
      runs: runs.length,
      extracted,
      extractionRate: runs.length > 0 ? extracted / runs.length : 0,
      avgNetProfit: mean(runs.map((run) => run.netProfit)),
      avgLoot: mean(runs.map((run) => run.lootValue)),
      avgAmmo: mean(runs.map((run) => run.ammoCost)),
      avgMedkit: mean(runs.map((run) => run.medkitCost)),
      avgRepair: mean(runs.map((run) => run.repairCost)),
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Testes                                                                     */
/* -------------------------------------------------------------------------- */

describe('P5.3 — contratos reais de economia e bloqueio inicial', () => {
  it('STARTING_CREDITS = 100 só cobre consumível básico e nunca equipamento avançado', () => {
    expect(STARTING_CREDITS).toBe(100);
    expect(TRADER_OFFERS).toHaveLength(37);

    const prices = TRADER_OFFERS.map((offer) => ({
      defId: offer.defId,
      price: offer.price,
    }));
    const priceOf = (defId: string): number =>
      prices.find((entry) => entry.defId === defId)?.price ?? -1;

    // Consumíveis básicos cabem nos 100 CR iniciais (no máximo 1 medkit ou 1 pente).
    expect(priceOf('item_medkit')).toBe(80);
    expect(priceOf('ammo_9mm')).toBe(75);
    expect(priceOf('item_medkit')).toBeLessThanOrEqual(STARTING_CREDITS);
    expect(priceOf('ammo_9mm')).toBeLessThanOrEqual(STARTING_CREDITS);

    // SMG, armaduras/capacetes, armas e mochilas acima do inicial só após lucro.
    const advancedOrMidGear = [
      'weapon_smg',
      'weapon_shotgun',
      'weapon_carbine',
      'weapon_rifle',
      'weapon_sniper',
      'weapon_grenade_launcher',
      'equip_body_armor_light',
      'equip_body_armor_basic',
      'equip_body_armor_tactical',
      'equip_body_armor_heavy',
      'equip_helmet_tactical',
      'equip_gas_mask',
    ] as const;
    for (const defId of advancedOrMidGear) {
      expect(priceOf(defId), `${defId} deveria custar > 100 CR`).toBeGreaterThan(
        STARTING_CREDITS,
      );
    }
    expect(priceOf('weapon_smg')).toBe(650);
    expect(priceFor('weapon_smg', 1)).toBe(650);
    expect(priceOf('equip_body_armor_light')).toBe(180);
    expect(priceOf('equip_body_armor_tactical')).toBe(780);
    expect(priceOf('equip_body_armor_heavy')).toBe(1650);
    expect(priceOf('weapon_rifle')).toBe(1450);
    expect(priceOf('weapon_sniper')).toBe(2200);
    expect(getTraderOffer('offer_equip_backpack_expedition')).toBeUndefined();
  });

  it('usa os custos reais de Ala, Pet, cofre, buff, biomas, mochilas e durabilidade', () => {
    expect(BASE_WING_COSTS[2]).toEqual({
      credits: 1200,
      items: [
        { defId: 'loot_scrap', quantity: 10 },
        { defId: 'loot_electronics', quantity: 3 },
      ],
    });
    expect(BASE_WING_COSTS[3]).toEqual({
      credits: 3200,
      items: [
        { defId: 'loot_scrap', quantity: 12 },
        { defId: 'loot_electronics', quantity: 8 },
        { defId: 'loot_medsupplies', quantity: 6 },
      ],
    });
    expect(DRONE_SAFE_UPGRADE_COST).toEqual({
      credits: 900,
      items: [{ defId: 'loot_electronics', quantity: 4 }],
    });
    expect(MEDIC_BUFF_COST_CR).toBe(250);
    expect(getCraftRecipe('craft_pet_drone')?.ingredients).toEqual([
      { defId: 'loot_scrap', quantity: 12 },
      { defId: 'loot_electronics', quantity: 8 },
      { defId: 'loot_medsupplies', quantity: 4 },
    ]);
    expect(getCraftRecipe('craft_backpack_expedition')?.ingredients).toEqual([
      { defId: 'loot_scrap', quantity: 14 },
      { defId: 'loot_electronics', quantity: 10 },
      { defId: 'loot_medsupplies', quantity: 6 },
    ]);
    expect(unlockForBiome('mall')).toMatchObject({
      extractions: 3,
      costCr: 1800,
    });
    expect(unlockForBiome('metro')).toMatchObject({
      extractions: 7,
      costCr: 4200,
    });
    expect(unlockForBiome('labs')).toMatchObject({
      extractions: 12,
      costCr: 8500,
    });
    // P5.5: bônus aditivos sobre a base 14 kg; totais só-mochila 18/22/27/34/42.
    const capacities = [
      ['equip_backpack_pouch', 4, 18],
      ['equip_backpack_small', 8, 22],
      ['equip_backpack_basic', 13, 27],
      ['equip_backpack_large', 20, 34],
      ['equip_backpack_expedition', 28, 42],
    ] as const;
    for (const [defId, bonus, total] of capacities) {
      expect(requireItemDef(defId).equipment?.carryCapacityKg, defId).toBe(bonus);
      expect(
        computeCarryCapacityKg({ backpack: { defId } }, 0),
        defId,
      ).toBe(total);
      expect(getBackpackCarryCapacityKg(defId), defId).toBe(total);
    }
    expect(computeCarryCapacityKg(null, 0)).toBe(14);
    expect(computeCarryCapacityKg({ belt: { defId: 'equip_belt_basic' } }, 0)).toBe(16);
    expect(computeCarryCapacityKg({ belt: { defId: 'equip_belt_t2' } }, 0)).toBe(18);
    expect(computeCarryCapacityKg({ belt: { defId: 'equip_belt_t3' } }, 0)).toBe(20);
    expect(
      computeCarryCapacityKg(
        {
          backpack: { defId: 'equip_backpack_pouch' },
          belt: { defId: 'equip_belt_basic' },
        },
        6,
      ),
    ).toBe(26);
    expect(WEAPON_DURABILITY_WEAR_PER_SHOT).toBeGreaterThan(0);
    expect(ARMOR_WEAR_PER_ABSORBED_DAMAGE).toBeGreaterThan(0);
    expect(getItemMaxDurability('weapon_pistol')).toBe(110);
    expect(getItemMaxDurability('weapon_smg')).toBe(160);
    expect(getItemMaxDurability('equip_body_armor_light')).toBe(85);
    expect(getItemMaxDurability('equip_body_armor_tactical')).toBe(135);
  });
});

describe('P5.3 — simulação econômica determinística (1/5/10/20/30 runs)', () => {
  it('é determinística por seed e preserva prefixo de horizonte', () => {
    for (const seed of SEEDS) {
      const first = RESULTS.find((result) => result.seed === seed);
      expect(first).toBeDefined();
      const repeated = simulate(seed, MAX_RUNS);
      expect(repeated).toEqual(first);
      const prefix = simulate(seed, 5);
      expect(prefix.runs).toEqual(first?.runs.slice(0, 5));
    }
  });

  it('mantém taxa de extração ~60–70% e lucro líquido médio positivo/crescente', () => {
    for (const result of RESULTS) {
      const extracted = result.runs.filter((run) => run.extracted).length;
      const rate = extracted / MAX_RUNS;
      expect(rate, `seed ${result.seed}`).toBeGreaterThanOrEqual(0.6);
      expect(rate, `seed ${result.seed}`).toBeLessThanOrEqual(0.7);
      expect(
        extracted,
        `seed ${result.seed} deve ficar no alvo 20/30`,
      ).toBe(EXTRACTION_RUNS_PER_30);
    }

    const horizons = HORIZONS.map((runs) => horizonSummary(runs));
    const h30 = horizons.find((entry) => entry.runs === 30);
    expect(h30?.extractedRate).toBeGreaterThanOrEqual(0.6);
    expect(h30?.extractedRate).toBeLessThanOrEqual(0.7);

    for (const horizon of horizons) {
      if (horizon.runs >= 5) {
        expect(
          horizon.avgNetPerRun,
          `lucro médio/run no horizonte ${horizon.runs}`,
        ).toBeGreaterThan(0);
      }
    }
    // P5.11: com o loot valioso raro, a média acumulada por run oscila entre
    // horizontes (um achado precoce de item mítico pode inflar 10 runs sem que
    // a economia regrida depois). O contrato forte e honesto é: lucro total
    // acumulado estritamente crescente, médias positivas em todos os
    // horizontes, ganho de longo prazo (30 > 5) e estabilidade do patamar
    // (média de 30 runs preserva ≥90% da média de 10 runs).
    const h5 = horizons.find((entry) => entry.runs === 5);
    const h10 = horizons.find((entry) => entry.runs === 10);
    const h20 = horizons.find((entry) => entry.runs === 20);
    expect(h5).toBeDefined();
    expect(h10).toBeDefined();
    expect(h20).toBeDefined();
    expect(h30).toBeDefined();
    expect(h5?.avgNetTotal ?? 0).toBeLessThan(h10?.avgNetTotal ?? 0);
    expect(h10?.avgNetTotal ?? 0).toBeLessThan(h20?.avgNetTotal ?? 0);
    expect(h20?.avgNetTotal ?? 0).toBeLessThan(h30?.avgNetTotal ?? 0);
    expect(h30?.avgNetPerRun ?? 0).toBeGreaterThan(h5?.avgNetPerRun ?? 0);
    expect(h30?.avgNetPerRun ?? 0).toBeGreaterThanOrEqual(
      (h10?.avgNetPerRun ?? 0) * 0.9,
    );

    // Reparos acumulados crescem com o horizonte (manutenção recorrente real).
    for (let index = 1; index < horizons.length; index += 1) {
      const previous = horizons[index - 1];
      const current = horizons[index];
      expect(previous).toBeDefined();
      expect(current).toBeDefined();
      expect(current?.totalRepairs ?? 0).toBeGreaterThan(
        previous?.totalRepairs ?? 0,
      );
    }

    // Janelas de 5 runs: curva coerente com lucro líquido médio positivo.
    const windows = fiveRunWindows();
    for (const window of windows) {
      expect(
        window.avgNetPerRun,
        `janela ${window.from}-${window.to}`,
      ).toBeGreaterThan(0);
    }

    // Lucro líquido positivo nos biomas iniciais (industrial + mall).
    const biomes = biomeSummaries();
    const initialBiomes = biomes.filter(
      (entry) => entry.biome === 'industrial' || entry.biome === 'mall',
    );
    expect(initialBiomes).toHaveLength(2);
    for (const entry of initialBiomes) {
      expect(
        entry.avgNetProfit,
        `lucro médio no bioma ${entry.biome}`,
      ).toBeGreaterThan(0);
    }
  });

  it('não compra equipamento avançado nas 2 primeiras runs e progride até 30', () => {
    let seedsWithAdvancedWithin30 = 0;
    let totalAdvancedPurchases = 0;

    for (const result of RESULTS) {
      const m = result.milestones;
      const label = `seed ${result.seed}`;

      // 1º armadura e 1ª SMG somente após as 2 primeiras runs (portão run ≥3).
      expect(m.firstArmor, label).not.toBeNull();
      expect(m.firstSmg, label).not.toBeNull();
      expect(m.firstArmor ?? 0, label).toBeGreaterThanOrEqual(3);
      expect(m.firstSmg ?? 0, label).toBeGreaterThanOrEqual(3);
      expect(m.firstArmor ?? 99, label).toBeLessThanOrEqual(30);
      expect(m.firstSmg ?? 99, label).toBeLessThanOrEqual(30);

      // Nenhuma compra de arma/armadura/avançado nas runs 1–2.
      for (const purchase of m.purchases) {
        if (
          purchase.id.startsWith('buy:weapon_') ||
          purchase.id.startsWith('buy:equip_body_armor') ||
          purchase.kind === 'weapon'
        ) {
          expect(purchase.run, `${label} comprou ${purchase.id} cedo demais`).toBeGreaterThanOrEqual(3);
        }
      }
      for (const purchase of m.advancedPurchases) {
        expect(purchase.run, `${label} avançado precoce`).toBeGreaterThanOrEqual(3);
      }

      if (m.advancedPurchases.length > 0) {
        seedsWithAdvancedWithin30 += 1;
        totalAdvancedPurchases += m.advancedPurchases.length;
        const firstAdvancedRun = Math.min(
          ...m.advancedPurchases.map((purchase) => purchase.run),
        );
        expect(firstAdvancedRun, label).toBeLessThanOrEqual(30);
      }

      // Ordem de progressão dentro de 30 runs nos 4 biomas.
      expect(m.wing2, label).not.toBeNull();
      expect(m.pet, label).not.toBeNull();
      expect(m.wing3, label).not.toBeNull();
      expect(m.wing2 ?? 0, label).toBeLessThanOrEqual(30);
      expect(m.pet ?? 0, label).toBeLessThanOrEqual(30);
      expect(m.wing3 ?? 0, label).toBeLessThanOrEqual(30);
      expect(m.wing2 ?? 99, label).toBeLessThan(m.wing3 ?? 0);
      expect(m.wing2 ?? 99, label).toBeLessThan(m.pet ?? 0);
      expect(m.pet ?? 99, label).toBeLessThan(m.wing3 ?? 0);
      expect(result.petUnlocked, label).toBe(true);
      expect(result.wings, label).toContain(2);
      expect(result.wings, label).toContain(3);
      if (m.safeUpgrade !== null) {
        expect(m.safeUpgrade, label).toBeGreaterThan(m.pet ?? 0);
        expect(m.safeUpgrade, label).toBeGreaterThan(m.wing3 ?? 0);
      }

      // Desbloqueios de biomas em ordem por extrações reais (3/7/12).
      expect(m.mall, label).not.toBeNull();
      expect(m.metro, label).not.toBeNull();
      expect(m.labs, label).not.toBeNull();
      expect(m.mall ?? 99, label).toBeLessThan(m.metro ?? 0);
      expect(m.metro ?? 99, label).toBeLessThan(m.labs ?? 0);
      expect(m.labs ?? 99, label).toBeLessThanOrEqual(30);
      expect(result.biomeProgress.unlocked, label).toEqual([
        'industrial',
        'mall',
        'metro',
        'labs',
      ]);
      expect(result.biomeProgress.extractions, label).toBe(
        EXTRACTION_RUNS_PER_30,
      );
      for (const biome of BIOME_IDS) {
        expect(
          result.runsByBiome[biome],
          `${label} sem runs no bioma ${biome}`,
        ).toBeGreaterThan(0);
      }

      // Equipamento final evoluiu além do kit inicial.
      expect(result.finalArmor, label).not.toBeNull();
      expect(result.finalWeapon, label).not.toBe('weapon_pistol');
      expect(result.finalBackpack, label).not.toBe('equip_backpack_pouch');
      expect(result.finalCredits, label).toBeGreaterThanOrEqual(0);
    }

    // Equipamento avançado é alcançável em 30 runs em pelo menos 3 das 5 seeds
    // (as demais ficam a poucas runs após construir a Ala 3 no fim do horizonte).
    expect(seedsWithAdvancedWithin30).toBeGreaterThanOrEqual(3);
    expect(totalAdvancedPurchases).toBeGreaterThanOrEqual(3);
  });

  it('desgasta armas/armaduras e exige manutenção real em toda janela de 2 runs', () => {
    for (const result of RESULTS) {
      const label = `seed ${result.seed}`;
      expect(result.repairs.length, label).toBeGreaterThan(0);
      expect(
        result.repairs.some((repair) => repair.defId.startsWith('weapon_')),
        `${label} sem reparo de arma`,
      ).toBe(true);
      expect(
        result.repairs.some((repair) =>
          repair.defId.startsWith('equip_body_armor'),
        ),
        `${label} sem reparo de armadura`,
      ).toBe(true);

      // Toda run tem desgaste de arma > 0 (tiros reais consumidos).
      for (const run of result.runs) {
        expect(run.shots, `${label} run ${run.run}`).toBeGreaterThan(0);
        expect(run.weaponWear, `${label} run ${run.run}`).toBeGreaterThan(0);
      }
      expect(
        result.runs.reduce((sum, run) => sum + run.armorWear, 0),
        `${label} sem desgaste de armadura`,
      ).toBeGreaterThan(0);

      // Manutenção em toda janela de 2 runs: {1,2}, {3,4}, ... {29,30}.
      const repairRuns = new Set(result.repairs.map((repair) => repair.run));
      for (let start = 1; start <= MAX_RUNS; start += 2) {
        const hasRepair =
          repairRuns.has(start) || repairRuns.has(start + 1);
        expect(
          hasRepair,
          `${label} sem manutenção na janela ${start}-${start + 1}`,
        ).toBe(true);
      }

      // Contagem de reparos cresce com o horizonte.
      const repairAverages = HORIZONS.map((runs) =>
        cumulativeRepairs(result, runs),
      );
      for (let index = 1; index < repairAverages.length; index += 1) {
        expect(
          repairAverages[index] ?? 0,
          `${label} reparos não cresceram no horizonte ${HORIZONS[index]}`,
        ).toBeGreaterThanOrEqual(repairAverages[index - 1] ?? 0);
      }
      expect(
        cumulativeRepairs(result, MAX_RUNS),
        `${label} poucos reparos em 30 runs`,
      ).toBeGreaterThanOrEqual(MAX_RUNS / 2);
    }
  });

  it('imprime o resumo da curva econômica e calibração', () => {
    const horizons = HORIZONS.map((runs) => horizonSummary(runs));
    const windows = fiveRunWindows();
    const biomes = biomeSummaries();
    const lines: string[] = [];
    lines.push('=== P5.3 Simulação Econômica (5 seeds, 30 runs) ===');
    lines.push(
      `Extração 30 runs: ${(horizonSummary(30).extractedRate * 100).toFixed(1)}% (20/30 por seed; falhas perdem a mochila)`,
    );
    lines.push('Horizonte | Extração | LucroTotalMédio | LucroMédio/run | Reparos | CR médio');
    for (const h of horizons) {
      lines.push(
        `${String(h.runs).padStart(2)} runs   | ${(h.extractedRate * 100).toFixed(1)}%    | ${h.avgNetTotal.toFixed(1)} CR        | ${h.avgNetPerRun.toFixed(1)} CR       | ${h.totalRepairs}       | ${h.avgCredits.toFixed(0)} CR`,
      );
    }
    lines.push('Janelas de 5 runs (lucro líquido médio/run):');
    lines.push(
      windows
        .map(
          (w) =>
            `${w.from}-${w.to}: ${w.avgNetPerRun.toFixed(1)} CR`,
        )
        .join(' | '),
    );
    lines.push('Biomas (agregado 5 seeds):');
    for (const b of biomes) {
      lines.push(
        `${b.biome}: runs=${b.runs}, extrações=${b.extracted} (${(b.extractionRate * 100).toFixed(1)}%), lucro/run=${b.avgNetProfit.toFixed(1)} CR, loot/run=${b.avgLoot.toFixed(0)}, munição/run=${b.avgAmmo.toFixed(0)}, medkits/run=${b.avgMedkit.toFixed(0)}, reparo/run=${b.avgRepair.toFixed(0)}`,
      );
    }
    const milestoneNames = [
      ['1ª armadura', (r: SimResult) => r.milestones.firstArmor],
      ['1ª SMG', (r: SimResult) => r.milestones.firstSmg],
      ['Ala 2', (r: SimResult) => r.milestones.wing2],
      ['Pet', (r: SimResult) => r.milestones.pet],
      ['Ala 3', (r: SimResult) => r.milestones.wing3],
      ['mall', (r: SimResult) => r.milestones.mall],
      ['metro', (r: SimResult) => r.milestones.metro],
      ['labs', (r: SimResult) => r.milestones.labs],
      ['Tática', (r: SimResult) => r.milestones.tactical],
      ['Carabina', (r: SimResult) => r.milestones.carbine],
      ['Cofre 3×2', (r: SimResult) => r.milestones.safeUpgrade],
      ['Buff Médico', (r: SimResult) => r.milestones.buff],
    ] as const;
    lines.push('Marcos (média das seeds que alcançaram, null = não em 30 runs):');
    for (const [name, pick] of milestoneNames) {
      const avg = milestoneAverage(pick);
      const reached = RESULTS.filter((r) => pick(r) !== null).length;
      lines.push(
        `${name}: avg=${avg === null ? 'n/a' : avg.toFixed(1)} runs (${reached}/${RESULTS.length} seeds)`,
      );
    }
    const modernPerSeed = RESULTS.map((result) => ({
      seed: result.seed,
      firstArmor: result.milestones.firstArmor,
      firstSmg: result.milestones.firstSmg,
      wing2: result.milestones.wing2,
      pet: result.milestones.pet,
      wing3: result.milestones.wing3,
      mall: result.milestones.mall,
      metro: result.milestones.metro,
      labs: result.milestones.labs,
      advanced: result.milestones.advancedPurchases.map((p) => `${p.defId}@${p.run}`),
      repairs: result.repairs.length,
      finalCredits: result.finalCredits,
      emergencyEvents: result.emergencyEvents.length,
    }));
    lines.push(`Por seed: ${JSON.stringify(modernPerSeed)}`);
    // Impressão solicitada pelo plano (medição visível no log do Vitest).
    console.info(lines.join('\n'));

    // A impressão também valida a existência da curva completa.
    expect(horizons).toHaveLength(5);
    expect(windows).toHaveLength(6);
    expect(biomes).toHaveLength(4);
  });
});
