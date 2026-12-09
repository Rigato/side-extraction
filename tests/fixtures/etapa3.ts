/**
 * Fixtures determinísticas da v0.3 (Onda 0).
 *
 * Cobrem os contratos novos de `sector.ts`, `raid.ts` e `persistence.ts` sem
 * depender de procgen (WP1) nem das regras de raid (WP2).
 */
import type { SaveV3 } from '../../src/shared/persistence';
import type { BasicKitGrant, RunStats } from '../../src/shared/raid';
import type {
  SectorLayout,
  SectorRoom,
  SectorSolid,
} from '../../src/shared/sector';

/* -------------------------------------------------------------------------- */
/* Setor mínimo                                                               */
/* -------------------------------------------------------------------------- */

const SPAWN_ROOM: SectorRoom = {
  id: 'room-spawn',
  kind: 'spawn',
  bounds: { x: 0, y: 960, width: 480, height: 288 },
  solids: [
    { x: 0, y: 1200, width: 480, height: 48, tile: 'floor' },
    { x: 0, y: 960, width: 480, height: 48, tile: 'wall' },
    { x: 0, y: 960, width: 48, height: 288, tile: 'wall' },
  ],
  doorways: [{ x: 432, y: 1104, width: 48, height: 96 }],
};

const HALL_ROOM: SectorRoom = {
  id: 'room-hall',
  kind: 'hall',
  bounds: { x: 480, y: 912, width: 480, height: 336 },
  solids: [
    { x: 480, y: 1200, width: 480, height: 48, tile: 'floor' },
    { x: 480, y: 912, width: 480, height: 48, tile: 'wall' },
    { x: 576, y: 1056, width: 192, height: 48, tile: 'metal' },
  ],
  doorways: [
    { x: 480, y: 1104, width: 48, height: 96 },
    { x: 912, y: 1104, width: 48, height: 96 },
  ],
};

const EXTRACTION_EAST_ROOM: SectorRoom = {
  id: 'room-extraction-east',
  kind: 'extraction',
  bounds: { x: 960, y: 912, width: 384, height: 288 },
  solids: [
    { x: 960, y: 1200, width: 384, height: 48, tile: 'floor' },
    { x: 960, y: 912, width: 384, height: 48, tile: 'wall' },
  ],
  doorways: [{ x: 960, y: 1104, width: 48, height: 96 }],
};

const VAULT_ROOM: SectorRoom = {
  id: 'room-vault',
  kind: 'vault',
  bounds: { x: 480, y: 480, width: 384, height: 288 },
  solids: [
    { x: 480, y: 768, width: 384, height: 48, tile: 'floor' },
    { x: 480, y: 480, width: 384, height: 48, tile: 'wall' },
    { x: 576, y: 624, width: 192, height: 48, tile: 'metal' },
  ],
  doorways: [{ x: 816, y: 624, width: 48, height: 96 }],
};

const EXTRACTION_NORTH_ROOM: SectorRoom = {
  id: 'room-extraction-north',
  kind: 'extraction',
  bounds: { x: 960, y: 480, width: 384, height: 288 },
  solids: [
    { x: 960, y: 768, width: 384, height: 48, tile: 'floor' },
    { x: 960, y: 480, width: 384, height: 48, tile: 'wall' },
  ],
  doorways: [{ x: 960, y: 624, width: 48, height: 96 }],
};

const SECTOR_ROOMS: SectorRoom[] = [
  SPAWN_ROOM,
  HALL_ROOM,
  EXTRACTION_EAST_ROOM,
  VAULT_ROOM,
  EXTRACTION_NORTH_ROOM,
];

const SECTOR_SOLIDS: SectorSolid[] = SECTOR_ROOMS.flatMap((room) => room.solids);

/**
 * Layout mínimo e determinístico: spawn, salão, cofre e duas extrações em
 * salas distintas. Posições e tamanhos são múltiplos do tile (48 px).
 */
export const SECTOR_FIXTURE: SectorLayout = {
  seed: 4242,
  world: { width: 2400, height: 1440 },
  spawn: { x: 240, y: 1104 },
  rooms: SECTOR_ROOMS,
  solids: SECTOR_SOLIDS,
  extractionPoints: [
    { id: 'extraction-east', roomId: 'room-extraction-east', x: 1104, y: 1152 },
    { id: 'extraction-north', roomId: 'room-extraction-north', x: 1104, y: 720 },
  ],
  vaultRoomId: 'room-vault',
  enemySpawns: [
    {
      roomId: 'room-hall',
      archetypeId: 'scavenger',
      x: 720,
      y: 1152,
      facing: 1,
      patrolMinX: 576,
      patrolMaxX: 864,
      deathSeed: 1001,
    },
    {
      roomId: 'room-vault',
      archetypeId: 'corporate',
      x: 672,
      y: 720,
      facing: -1,
      patrolMinX: 528,
      patrolMaxX: 768,
      deathSeed: 1002,
    },
  ],
  containers: [
    {
      id: 'container-hall',
      roomId: 'room-hall',
      title: 'Caixa do salão',
      x: 576,
      y: 1152,
      seed: 2001,
      tableId: 'common_crate',
    },
    {
      id: 'container-vault',
      roomId: 'room-vault',
      title: 'Cofre protegido',
      x: 624,
      y: 720,
      seed: 2002,
      tableId: 'vault_crate',
      guaranteed: 'loot_electronics',
    },
  ],
};

/* -------------------------------------------------------------------------- */
/* RunStats                                                                   */
/* -------------------------------------------------------------------------- */

export const RUN_STATS_EXTRACTED: RunStats = {
  outcome: 'extracted',
  cause: 'extraction',
  seed: 4242,
  elapsedMs: 312_000,
  kills: 3,
  carried: { itemCount: 5, weightKg: 12.4, value: 640 },
  lost: null,
};

export const RUN_STATS_DEAD: RunStats = {
  outcome: 'dead',
  cause: 'killed',
  seed: 99,
  elapsedMs: 120_000,
  kills: 1,
  carried: null,
  lost: [{ defId: 'loot_scrap', name: 'Sucata', quantity: 2 }],
};

/* -------------------------------------------------------------------------- */
/* Save v3                                                                    */
/* -------------------------------------------------------------------------- */

/** Save v3 válido e determinístico (grades sem sobreposição, ids únicos). */
export const SAVE_V3_FIXTURE: SaveV3 = {
  version: 3,
  savedAt: '2026-12-09T12:00:00.000Z',
  stash: {
    width: 12,
    height: 8,
    items: [
      {
        instance: { instanceId: 'fixture-stash-scrap', defId: 'loot_scrap', quantity: 1 },
        x: 0,
        y: 0,
      },
      {
        instance: { instanceId: 'fixture-stash-ammo', defId: 'ammo_9mm', quantity: 45 },
        x: 1,
        y: 0,
      },
    ],
  },
  backpack: {
    width: 8,
    height: 6,
    items: [
      {
        instance: { instanceId: 'fixture-bag-medkit', defId: 'item_medkit', quantity: 1 },
        x: 0,
        y: 0,
      },
      {
        instance: { instanceId: 'fixture-bag-ammo', defId: 'ammo_9mm', quantity: 30 },
        x: 1,
        y: 0,
      },
      {
        instance: { instanceId: 'fixture-bag-scrap', defId: 'loot_scrap', quantity: 1 },
        x: 2,
        y: 0,
      },
    ],
  },
  loadout: {
    weapons: [
      { instanceId: 'fixture-weapon-smg', defId: 'weapon_smg', quantity: 1 },
      null,
    ],
    activeIndex: 0,
  },
  raidWasActive: false,
};

/* -------------------------------------------------------------------------- */
/* Kit básico                                                                 */
/* -------------------------------------------------------------------------- */

/** Jogador desarmado: pistola + munição 9mm + medkit (D17). */
export const BASIC_KIT_GRANT_FULL: BasicKitGrant = {
  equipPistol: true,
  ammo9mm: 45,
  ammo12g: 0,
  medkits: 1,
};

/** Armado com shotgun e sem munição 12g: só munição do tipo da arma (D17). */
export const BASIC_KIT_GRANT_SHOTGUN_AMMO: BasicKitGrant = {
  equipPistol: false,
  ammo9mm: 0,
  ammo12g: 16,
  medkits: 0,
};

/** Nada a conceder: jogador armado e com munição. */
export const BASIC_KIT_GRANT_EMPTY: BasicKitGrant = {
  equipPistol: false,
  ammo9mm: 0,
  ammo12g: 0,
  medkits: 0,
};
