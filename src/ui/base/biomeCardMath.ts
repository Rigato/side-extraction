/**
 * Helpers puros dos cards do seletor de destino (WP2.3).
 *
 * Não importa React nem Phaser: só formata os metadados canônicos de
 * `src/shared/biomes.ts` e o progresso persistido para o Abrigo.
 */
import {
  biomeUnlockView,
  getBiomeDefinition,
  type BiomeHazardId,
  type BiomeId,
  type BiomeProgress,
  type BiomeUnlockView,
} from '../../shared/biomes';
import { formatCredits } from '../../shared/economy';

/** Rótulos noir-industriais dos hazards, na ordem em que aparecem no card. */
export const BIOME_HAZARD_LABELS: Readonly<Record<BiomeHazardId, string>> = {
  fire: 'INCÊNDIO',
  oil: 'ÓLEO INFLAMÁVEL',
  explosive_barrel: 'BARRIS EXPLOSIVOS',
  broken_glass: 'VIDROS QUEBRADOS',
  electrified_water: 'ÁGUA ELETRIFICADA',
  electric_anomaly: 'ANOMALIA ELÉTRICA',
  toxic_gas: 'GÁS TÓXICO',
};

export interface BiomeCardModel {
  readonly biome: BiomeId;
  readonly name: string;
  readonly subtitle: string;
  readonly dangerLabel: string;
  readonly dangerLevel: number;
  readonly hazards: readonly string[];
  readonly lootSummary: string;
  readonly lootRarity: string;
  readonly view: BiomeUnlockView;
  /** Texto curto da condição exibida no card. */
  readonly condition: string;
  /** `true` quando o card pode ser selecionado. */
  readonly selectable: boolean;
  /** `true` quando o botão pago deve aparecer. */
  readonly canPay: boolean;
  /** `true` quando há saldo para o botão pago. */
  readonly canAfford: boolean;
}

/**
 * Monta o modelo completo de um card. `bypass` (`?test=1`/`?biome=`) libera a
 * seleção na UI sem alterar o progresso persistido nem debitar CR.
 */
export function buildBiomeCard(
  biome: BiomeId,
  progress: BiomeProgress,
  credits: number,
  bypass: boolean,
): BiomeCardModel {
  const definition = getBiomeDefinition(biome);
  const view = biomeUnlockView(progress, biome);
  const selectable = bypass || view.unlocked;
  const canPay = !selectable && view.mode === 'either' && view.costCr > 0;

  let condition: string;
  if (bypass) {
    condition = 'MODO TESTE · LIVRE';
  } else if (view.unlocked) {
    condition = view.mode === 'free' ? 'LIVRE DESDE O INÍCIO' : 'DESBLOQUEADO';
  } else {
    const extractionPart = view.remaining > 0 ? `Extraia ${view.remaining}×` : '';
    const creditPart = view.costCr > 0 ? formatCredits(view.costCr) : '';
    condition = [extractionPart, creditPart].filter(Boolean).join(' · ou ');
  }

  return {
    biome,
    name: definition.name,
    subtitle: definition.subtitle,
    dangerLabel: definition.dangerLabel,
    dangerLevel: definition.dangerLevel,
    hazards: definition.hazards.map((hazard) => BIOME_HAZARD_LABELS[hazard] ?? hazard),
    lootSummary: definition.lootSummary,
    lootRarity: definition.population.loot.rarity.toUpperCase(),
    view,
    condition,
    selectable,
    canPay,
    canAfford: canPay && credits >= view.costCr,
  };
}
