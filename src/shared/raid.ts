/**
 * Regras puras da raid: relógio, canal de extração, stats e kit básico.
 *
 * WP0 congela os tipos, constantes e assinaturas. As implementações puras são
 * do WP2; por enquanto as funções abaixo são stubs que lançam. Este módulo não
 * importa Phaser nem React.
 */
import type { GridItem, ItemInstance } from './items';

export type RunOutcome = 'extracted' | 'dead';

export type RunEndCause = 'killed' | 'timeout' | 'extraction';

export interface RaidClockState {
  remainingMs: number;
}

export interface ExtractionChannelState {
  extractionId: string | null;
  heldMs: number;
}

export interface RaidConfig {
  clockDefaultMs: number;
  /** Avisos em ordem decrescente: 3:00 e 0:30. */
  clockWarnMs: [number, number];
  extractionRadiusPx: number;
  extractionChannelMs: number;
  minRooms: number;
  maxRooms: number;
}

export const RAID_CONFIG: RaidConfig = {
  clockDefaultMs: 900_000,
  clockWarnMs: [180_000, 30_000],
  extractionRadiusPx: 64,
  extractionChannelMs: 3_000,
  minRooms: 8,
  maxRooms: 12,
};

export interface BasicKitConfig {
  pistolDefId: 'weapon_pistol';
  ammo9mm: 45;
  ammo12g: 16;
  medkits: 1;
}

export const BASIC_KIT: BasicKitConfig = {
  pistolDefId: 'weapon_pistol',
  ammo9mm: 45,
  ammo12g: 16,
  medkits: 1,
};

export interface RunStats {
  outcome: RunOutcome;
  cause: RunEndCause;
  seed: number;
  elapsedMs: number;
  kills: number;
  /** Extração: o que está indo no personagem. */
  carried: { itemCount: number; weightKg: number; value: number } | null;
  /** Morte: o que foi perdido (capturado antes de limpar a mochila). */
  lost: { defId: string; name: string; quantity: number }[] | null;
}

export interface BasicKitGrant {
  equipPistol: boolean;
  ammo9mm: number;
  ammo12g: number;
  medkits: number;
}

/* -------------------------------------------------------------------------- */
/* Stubs do WP2 — assinaturas congeladas                                      */
/* -------------------------------------------------------------------------- */

export function tickClock(state: RaidClockState, deltaMs: number): RaidClockState {
  void state;
  void deltaMs;
  throw new Error('not implemented');
}

export function shouldWarn(
  remainingMs: number,
  warned: ReadonlyArray<number>,
): number | null {
  void remainingMs;
  void warned;
  throw new Error('not implemented');
}

export function tickChannel(
  state: ExtractionChannelState,
  deltaMs: number,
  inRange: boolean,
  damaged: boolean,
  extractionId: string | null,
): ExtractionChannelState {
  void state;
  void deltaMs;
  void inRange;
  void damaged;
  void extractionId;
  throw new Error('not implemented');
}

export function buildBasicKitGrant(
  weapons: ReadonlyArray<ItemInstance | null>,
  activeAmmoByType: Readonly<Record<string, number>>,
): BasicKitGrant {
  void weapons;
  void activeAmmoByType;
  throw new Error('not implemented');
}

export function computeCarried(
  items: ReadonlyArray<GridItem>,
): { itemCount: number; weightKg: number; value: number } {
  void items;
  throw new Error('not implemented');
}

export function computeLost(
  items: ReadonlyArray<GridItem>,
): { defId: string; name: string; quantity: number }[] {
  void items;
  throw new Error('not implemented');
}
