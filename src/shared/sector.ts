/**
 * Contrato do setor procedural da v0.3.
 *
 * Apenas tipos: o WP1 implementa `buildSector`/`procgen`. Nenhuma dependência
 * de Phaser ou React; posições em px, múltiplos de 48 (tile).
 */
import type { ItemId } from './items';
import type { LootTableId } from './loot';

export type SectorTile = 'floor' | 'wall' | 'metal';

export interface SectorSolid {
  x: number;
  y: number;
  width: number;
  height: number;
  tile: SectorTile;
}

export type RoomKind =
  | 'spawn'
  | 'corridor'
  | 'hall'
  | 'shaft'
  | 'walkway'
  | 'extraction'
  | 'vault';

export interface SectorRoom {
  id: string;
  kind: RoomKind;
  /** Caixa da sala em px, alinhada ao tile. */
  bounds: { x: number; y: number; width: number; height: number };
  solids: SectorSolid[];
  doorways: { x: number; y: number; width: number; height: number }[];
}

export interface SectorExtractionPoint {
  id: string;
  roomId: string;
  x: number;
  y: number;
}

export interface SectorEnemySpawn {
  roomId: string;
  archetypeId: 'scavenger' | 'corporate';
  x: number;
  y: number;
  facing: 1 | -1;
  patrolMinX: number;
  patrolMaxX: number;
  deathSeed: number;
}

export interface SectorContainer {
  id: string;
  roomId: string;
  title: string;
  x: number;
  y: number;
  seed: number;
  tableId: LootTableId | 'vault_crate';
  guaranteed?: ItemId;
}

export interface SectorLayout {
  seed: number;
  world: { width: number; height: number };
  spawn: { x: number; y: number };
  rooms: SectorRoom[];
  solids: SectorSolid[];
  /** ≥ 2, em ramos distintos. */
  extractionPoints: SectorExtractionPoint[];
  vaultRoomId: string;
  enemySpawns: SectorEnemySpawn[];
  containers: SectorContainer[];
}
