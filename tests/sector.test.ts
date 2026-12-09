import { describe, expect, it } from 'vitest';
import { getLootTable } from '../src/shared/loot';
import { KEYCARD_ITEM_ID } from '../src/shared/items';
import {
  solidTileKind,
  type SectorLayout,
  type SectorRoom,
  type SectorSolid,
  type SectorVaultDoor,
} from '../src/shared/sector';
import { SECTOR_FIXTURE } from './fixtures/etapa3';

const TILE = 48;

function isTileAligned(value: number): boolean {
  return Number.isInteger(value) && value % TILE === 0;
}

function roomById(layout: SectorLayout, id: string): SectorRoom | undefined {
  return layout.rooms.find((room) => room.id === id);
}

describe('fixture de setor (contrato do WP0)', () => {
  it('satisfaz o tipo SectorLayout e carrega a seed de fixture', () => {
    const layout: SectorLayout = SECTOR_FIXTURE;
    expect(layout.seed).toBe(4242);
    expect(layout.world.width).toBeGreaterThan(0);
    expect(layout.world.height).toBeGreaterThan(0);
  });

  it('tem ao menos duas extrações em salas distintas', () => {
    expect(SECTOR_FIXTURE.extractionPoints.length).toBeGreaterThanOrEqual(2);

    const roomIds = SECTOR_FIXTURE.extractionPoints.map((point) => point.roomId);
    expect(new Set(roomIds).size).toBe(roomIds.length);

    for (const point of SECTOR_FIXTURE.extractionPoints) {
      const room = roomById(SECTOR_FIXTURE, point.roomId);
      expect(room, `sala da extração ${point.id}`).toBeDefined();
      expect(room?.kind).toBe('extraction');
    }
  });

  it('mantém arrays estruturais não vazios', () => {
    expect(SECTOR_FIXTURE.rooms.length).toBeGreaterThanOrEqual(2);
    expect(SECTOR_FIXTURE.solids.length).toBeGreaterThan(0);
    expect(SECTOR_FIXTURE.enemySpawns.length).toBeGreaterThan(0);
    expect(SECTOR_FIXTURE.containers.length).toBeGreaterThan(0);

    for (const room of SECTOR_FIXTURE.rooms) {
      expect(room.solids.length, room.id).toBeGreaterThan(0);
    }
  });

  it('usa ids únicos entre salas, extrações e containers', () => {
    const ids = [
      ...SECTOR_FIXTURE.rooms.map((room) => room.id),
      ...SECTOR_FIXTURE.extractionPoints.map((point) => point.id),
      ...SECTOR_FIXTURE.containers.map((container) => container.id),
    ];

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('referencia apenas salas existentes', () => {
    const roomIds = new Set(SECTOR_FIXTURE.rooms.map((room) => room.id));

    expect(roomIds.has(SECTOR_FIXTURE.vaultRoomId)).toBe(true);
    expect(roomById(SECTOR_FIXTURE, SECTOR_FIXTURE.vaultRoomId)?.kind).toBe('vault');

    for (const point of SECTOR_FIXTURE.extractionPoints) {
      expect(roomIds.has(point.roomId)).toBe(true);
    }
    for (const spawn of SECTOR_FIXTURE.enemySpawns) {
      expect(roomIds.has(spawn.roomId)).toBe(true);
    }
    for (const container of SECTOR_FIXTURE.containers) {
      expect(roomIds.has(container.roomId)).toBe(true);
    }
  });

  it('mantém bounds/posições alinhados ao tile e dentro do mundo', () => {
    const { width, height } = SECTOR_FIXTURE.world;

    for (const room of SECTOR_FIXTURE.rooms) {
      const { x, y, width: roomWidth, height: roomHeight } = room.bounds;
      expect(isTileAligned(x), room.id).toBe(true);
      expect(isTileAligned(y), room.id).toBe(true);
      expect(isTileAligned(roomWidth), room.id).toBe(true);
      expect(isTileAligned(roomHeight), room.id).toBe(true);
      expect(x >= 0 && y >= 0, room.id).toBe(true);
      expect(x + roomWidth <= width, room.id).toBe(true);
      expect(y + roomHeight <= height, room.id).toBe(true);
    }

    expect(isTileAligned(SECTOR_FIXTURE.spawn.x)).toBe(true);
    expect(isTileAligned(SECTOR_FIXTURE.spawn.y)).toBe(true);

    for (const point of SECTOR_FIXTURE.extractionPoints) {
      expect(isTileAligned(point.x), point.id).toBe(true);
      expect(isTileAligned(point.y), point.id).toBe(true);
    }

    for (const container of SECTOR_FIXTURE.containers) {
      expect(isTileAligned(container.x), container.id).toBe(true);
      expect(isTileAligned(container.y), container.id).toBe(true);
    }
  });

  it('mantém patrulhas contidas no sólido da sala', () => {
    for (const spawn of SECTOR_FIXTURE.enemySpawns) {
      const room = roomById(SECTOR_FIXTURE, spawn.roomId);
      expect(room, spawn.roomId).toBeDefined();
      if (!room) {
        continue;
      }

      expect(spawn.patrolMinX).toBeLessThanOrEqual(spawn.patrolMaxX);
      expect(spawn.x).toBeGreaterThanOrEqual(spawn.patrolMinX);
      expect(spawn.x).toBeLessThanOrEqual(spawn.patrolMaxX);
      expect(spawn.patrolMinX).toBeGreaterThanOrEqual(room.bounds.x);
      expect(spawn.patrolMaxX).toBeLessThanOrEqual(room.bounds.x + room.bounds.width);
      expect(spawn.facing === 1 || spawn.facing === -1).toBe(true);
    }
  });

  it('usa tabelas de loot registradas e o cofre com guaranteed', () => {
    for (const container of SECTOR_FIXTURE.containers) {
      expect(getLootTable(container.tableId), container.id).not.toBeNull();
    }

    const vaultCrate = SECTOR_FIXTURE.containers.find(
      (container) => container.roomId === SECTOR_FIXTURE.vaultRoomId,
    );
    expect(vaultCrate).toBeDefined();
    expect(vaultCrate?.tableId).toBe('vault_crate');
    expect(vaultCrate?.guaranteed).toBe('loot_electronics');
  });
});

describe('contrato v0.4 — blocos, frágeis e porta do cofre', () => {
  it('mantém `metal` como tile base e resolve o tipo estendido do sólido', () => {
    const platform: SectorSolid = { x: 0, y: 96, width: 48, height: 48, tile: 'metal' };
    const fragile: SectorSolid = {
      x: 48,
      y: 96,
      width: 48,
      height: 96,
      tile: 'wall',
      kind: 'fragile',
    };

    expect(solidTileKind(platform)).toBe('metal');
    expect(platform.kind).toBeUndefined();
    expect(solidTileKind(fragile)).toBe('fragile');
    expect(fragile.tile).toBe('wall');
  });

  it('representa a porta do cofre como campo dedicado e opcional no layout', () => {
    const door: SectorVaultDoor = {
      id: 'vault-door-1',
      roomId: SECTOR_FIXTURE.vaultRoomId,
      x: 240,
      y: 480,
      width: 48,
      height: 96,
    };
    const withDoor: SectorLayout = { ...SECTOR_FIXTURE, vaultDoor: door };

    expect(SECTOR_FIXTURE.vaultDoor).toBeUndefined();
    expect(withDoor.vaultDoor).toBe(door);
    expect(withDoor.vaultDoor?.roomId).toBe(withDoor.vaultRoomId);
    for (const value of [door.x, door.y, door.width, door.height]) {
      expect(isTileAligned(value)).toBe(true);
    }
  });

  it('aceita o keycard como guaranteed de container sem caso especial', () => {
    const container: SectorLayout['containers'][number] = {
      id: 'keycard-cache',
      roomId: SECTOR_FIXTURE.rooms[0]?.id ?? '',
      title: 'Caixa de Acesso',
      x: 96,
      y: 96,
      seed: 42,
      tableId: 'common_crate',
      guaranteed: KEYCARD_ITEM_ID,
    };

    expect(container.guaranteed).toBe('item_keycard');
    expect(getLootTable(container.tableId)).not.toBeNull();
  });
});
