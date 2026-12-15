import { describe, expect, it } from 'vitest';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import {
  buildRoomGraph,
  checkDoorwayAlignment,
  collectDoorRefs,
  isStitchRoom,
  checkNavigability,
  checkOpenings,
  checkOverlap,
  checkPatrolsContained,
  checkShafts,
  checkSpawnSafe,
  formatViolations,
  validateLayout,
  type ValidationCode,
  type ValidationViolation,
} from '../src/shared/procgen/validation';
import { TILE_SIZE } from '../src/shared/procgen/roomTemplates';
import { solidTileKind, type SectorLayout, type SectorRoom } from '../src/shared/sector';
import { SECTOR_FIXTURE } from './fixtures/etapa3';

const TILE = TILE_SIZE;

/** Base válida; a fixture do WP0 não é um setor jogável (ver teste dedicado). */
const BASE: SectorLayout = buildSector(7);

function clone(layout: SectorLayout): SectorLayout {
  return JSON.parse(JSON.stringify(layout)) as SectorLayout;
}

function roomOf(layout: SectorLayout, id: string): SectorRoom {
  const room = layout.rooms.find((candidate) => candidate.id === id);
  if (!room) {
    throw new Error(`sala ${id} ausente`);
  }
  return room;
}

function codesOf(layout: SectorLayout): Set<ValidationCode> {
  return new Set(validateLayout(layout).violations.map((violation) => violation.code));
}

function hasMention(violations: readonly ValidationViolation[], id: string): boolean {
  return violations.some((violation) => violation.message.includes(id));
}

describe('validateLayout — base válida', () => {
  it('aceita o layout gerado sem violações', () => {
    const result = validateLayout(BASE);
    expect(result.valid, formatViolations(result)).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it('aceita o clone profundo do layout gerado', () => {
    const copy = clone(BASE);
    expect(validateLayout(copy).valid).toBe(true);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(BASE));
  });
});

describe('validateLayout — sobreposição', () => {
  it('rejeita salas sobrepostas', () => {
    const layout = clone(BASE);
    const [first, second] = layout.rooms;
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (!first || !second) {
      return;
    }

    second.bounds.x = first.bounds.x + 2 * TILE;
    second.bounds.y = first.bounds.y + 2 * TILE;

    expect(codesOf(layout)).toContain('overlap');
    expect(hasMention(checkOverlap(layout), first.id)).toBe(true);
  });

  it('rejeita sólidos de salas diferentes sobrepostos', () => {
    const layout = clone(BASE);
    const [first, second] = layout.rooms;
    const solid = first?.solids[0];
    if (!second || !solid) {
      return;
    }

    second.solids.push({ ...solid });
    expect(codesOf(layout)).toContain('solid-overlap');
  });

  it('tolera salas encostadas (folga de 1 tile)', () => {
    const layout = clone(BASE);
    const [first, second] = layout.rooms;
    if (!first || !second) {
      return;
    }

    // Este teste é sobre BOUNDS de salas: as barricadas frágeis v0.4 ficam
    // exatamente na AABB das portas e, ao encostar as salas, seus sólidos se
    // cruzam. Remove-as só aqui para isolar a tolerância de bounds.
    for (const room of [first, second]) {
      room.solids = room.solids.filter((solid) => solidTileKind(solid) !== 'fragile');
    }
    layout.solids = layout.rooms.flatMap((room) => room.solids);
    second.bounds.x = first.bounds.x + first.bounds.width;
    second.bounds.y = first.bounds.y;

    // O setor v0.4 pode ter outras salas ao lado; o que este teste afirma é
    // que ESTE par de bounds (encostando) não conta como sobreposição.
    const pairOverlap = checkOverlap(layout).some(
      (violation) =>
        violation.roomIds?.includes(first.id) === true &&
        violation.roomIds?.includes(second.id) === true,
    );
    expect(pairOverlap).toBe(false);
  });
});

describe('validateLayout — portas', () => {
  it('rejeita porta desalinhada', () => {
    const layout = clone(BASE);
    const room = layout.rooms.find((candidate) => candidate.doorways.length > 0);
    expect(room).toBeDefined();
    if (!room) {
      return;
    }

    const doorway = room.doorways[0];
    if (!doorway) {
      return;
    }

    doorway.y += TILE;
    const violations = checkDoorwayAlignment(layout);
    expect(violations.length).toBeGreaterThan(0);
    expect(hasMention(violations, room.id)).toBe(true);
    expect(codesOf(layout)).toContain('doorway-alignment');
  });

  it('rejeita abertura menor que 96 px', () => {
    const layout = clone(BASE);
    const room = layout.rooms.find((candidate) => candidate.doorways.length > 0);
    const doorway = room?.doorways[0];
    if (!doorway) {
      return;
    }

    doorway.height = TILE;
    doorway.width = TILE;

    expect(codesOf(layout)).toContain('doorway-opening');
    expect(checkOpenings(layout).length).toBeGreaterThan(0);
  });

  it('rejeita porta que não está em nenhuma parede', () => {
    const layout = clone(BASE);
    const room = layout.rooms.find((candidate) => candidate.doorways.length > 0);
    const doorway = room?.doorways[0];
    if (!doorway || !room) {
      return;
    }

    doorway.x = room.bounds.x + TILE;
    const violations = checkDoorwayAlignment(layout);
    expect(violations.some((violation) => violation.message.includes('nenhuma parede'))).toBe(true);
  });
});

describe('validateLayout — patrulhas e spawn', () => {
  it('rejeita patrulha que sai do sólido', () => {
    const layout = clone(BASE);
    const enemy = layout.enemySpawns[0];
    if (!enemy) {
      return;
    }

    enemy.patrolMaxX = enemy.patrolMaxX + 10 * TILE;
    const violations = checkPatrolsContained(layout);
    expect(violations.length).toBeGreaterThan(0);
    expect(hasMention(violations, enemy.roomId)).toBe(true);
    expect(codesOf(layout)).toContain('patrol-containment');
  });

  it('rejeita patrulha invertida (min > max)', () => {
    const layout = clone(BASE);
    const enemy = layout.enemySpawns[0];
    if (!enemy) {
      return;
    }

    const min = enemy.patrolMinX;
    enemy.patrolMinX = enemy.patrolMaxX;
    enemy.patrolMaxX = min;
    expect(codesOf(layout)).toContain('patrol-containment');
  });

  it('rejeita inimigo a menos de 480 px do spawn', () => {
    const layout = clone(BASE);
    const enemy = layout.enemySpawns[0];
    if (!enemy) {
      return;
    }

    enemy.x = layout.spawn.x + TILE;
    enemy.y = layout.spawn.y;
    enemy.patrolMinX = layout.spawn.x;
    enemy.patrolMaxX = layout.spawn.x + 2 * TILE;

    const violations = checkSpawnSafe(layout);
    expect(violations.length).toBeGreaterThan(0);
    expect(codesOf(layout)).toContain('spawn-safe');
  });

  it('rejeita spawn sem sólido de apoio', () => {
    const layout = clone(BASE);
    layout.spawn.x = layout.world.width / 2;
    layout.spawn.y = TILE; // alto no vazio

    const violations = checkSpawnSafe(layout);
    expect(violations.some((violation) => violation.message.includes('sólido de apoio'))).toBe(true);
  });
});

describe('validateLayout — extrações e cofre', () => {
  it('rejeita apenas 1 ponto de extração', () => {
    const layout = clone(BASE);
    layout.extractionPoints.pop();

    expect(codesOf(layout)).toContain('extraction-branches');
  });

  it('rejeita extração em sala que não é câmara de extração', () => {
    const layout = clone(BASE);
    const point = layout.extractionPoints[0];
    const other = layout.rooms.find((room) => room.kind === 'hall' || room.kind === 'walkway');
    if (!point || !other) {
      return;
    }

    point.roomId = other.id;
    expect(codesOf(layout)).toContain('extraction-branches');
  });

  it('rejeita cofre no caminho obrigatório', () => {
    const layout = clone(BASE);
    const graph = buildRoomGraph(layout);
    const extraction = layout.rooms.find((room) => room.kind === 'extraction');
    expect(extraction).toBeDefined();
    if (!extraction) {
      return;
    }

    const refs = collectDoorRefs(layout);
    const pair = graph.pairs.find(
      (candidate) => candidate.a.room.id === extraction.id || candidate.b.room.id === extraction.id,
    );
    expect(pair).toBeDefined();
    if (!pair) {
      return;
    }

    // Caminha da extração até a sala principal vizinha (atravessando costura).
    let other = pair.a.room.id === extraction.id ? pair.b.room : pair.a.room;
    if (isStitchRoom(other)) {
      const stitch = other;
      const nextPair = graph.pairs.find(
        (candidate) =>
          candidate !== pair &&
          (candidate.a.room.id === stitch.id || candidate.b.room.id === stitch.id),
      );
      expect(nextPair).toBeDefined();
      if (!nextPair) {
        return;
      }
      other = nextPair.a.room.id === stitch.id ? nextPair.b.room : nextPair.a.room;
    }

    expect(other.kind).not.toBe('vault');
    const extractionDoor = pair.a.room.id === extraction.id ? pair.a.rect : pair.b.rect;
    // Deixa a extração com um único caminho até o novo cofre.
    extraction.doorways = [{ ...extractionDoor }];
    const previousKind = other.kind;
    const oldVault = roomOf(layout, layout.vaultRoomId);
    oldVault.kind = previousKind;
    other.kind = 'vault';
    layout.vaultRoomId = other.id;
    for (const container of layout.containers) {
      if (container.tableId === 'vault_crate') {
        container.roomId = other.id;
      }
    }

    const violations = validateLayout(layout).violations;
    expect(violations.map((violation) => violation.code)).toContain('vault-optional');
    expect(
      violations.some(
        (violation) =>
          violation.code === 'vault-optional' && violation.message.includes(extraction.id),
      ),
    ).toBe(true);
    void refs;
  });

  it('rejeita cofre inexistente', () => {
    const layout = clone(BASE);
    layout.vaultRoomId = 'main-inexistente';
    expect(codesOf(layout)).toContain('vault-optional');
  });
});

describe('validateLayout — poços e aberturas', () => {
  it('rejeita poço com menos de 288 px', () => {
    const layout = clone(BASE);
    const shaft = layout.rooms.find((room) => room.kind === 'shaft');
    if (shaft) {
      shaft.bounds.height = 5 * TILE;
      expect(codesOf(layout)).toContain('shaft-depth');
      expect(checkShafts(layout).length).toBeGreaterThan(0);
      return;
    }

    // Nenhum poço nesta seed: converte uma sala em poço raso.
    const candidate = layout.rooms[1];
    if (!candidate) {
      return;
    }
    candidate.kind = 'shaft';
    candidate.bounds.height = 5 * TILE;
    expect(codesOf(layout)).toContain('shaft-depth');
  });
});

describe('validateLayout — alcance e população', () => {
  it('rejeita sala isolada (porta de costura removida)', () => {
    const layout = clone(BASE);
    const bridgeConnection = layout.connections?.find((connection) => !connection.cycle);
    const stitch = bridgeConnection?.stitchRoomId
      ? roomOf(layout, bridgeConnection.stitchRoomId)
      : layout.rooms.find((room) => room.id.startsWith('stitch-'));
    if (!stitch) {
      return;
    }

    stitch.doorways = [];
    expect(codesOf(layout)).toContain('reachability');
  });

  it('rejeita população fora de 8–14 inimigos', () => {
    const layout = clone(BASE);
    layout.enemySpawns.length = 0;
    expect(codesOf(layout)).toContain('population');
  });

  it('rejeita containers fora de 5–9', () => {
    const layout = clone(BASE);
    layout.containers.length = 0;
    expect(codesOf(layout)).toContain('container-content');
  });

  it('rejeita vault_crate fora do cofre', () => {
    const layout = clone(BASE);
    const vaultCrate = layout.containers.find(
      (container) => container.tableId === 'vault_crate',
    );
    const otherRoom = layout.rooms.find(
      (room) => room.id !== layout.vaultRoomId && room.kind !== 'spawn',
    );
    if (!vaultCrate || !otherRoom) {
      return;
    }

    vaultCrate.roomId = otherRoom.id;
    expect(codesOf(layout)).toContain('container-content');
  });

  it('rejeita metadados temáticos incoerentes (título/textura/perfil)', () => {
    const layout = clone(BASE);
    const themed = layout.containers.find(
      (container) =>
        container.tableId !== 'vault_crate' &&
        container.tableId !== 'keycard_crate',
    );
    if (!themed) {
      return;
    }

    themed.title = 'Caixa Genérica';
    expect(codesOf(layout)).toContain('container-content');

    const wrongTexture = clone(BASE);
    const themedTexture = wrongTexture.containers.find(
      (container) =>
        container.tableId !== 'vault_crate' &&
        container.tableId !== 'keycard_crate',
    );
    if (!themedTexture) {
      return;
    }
    themedTexture.textureKey = 'prop_crate';
    expect(codesOf(wrongTexture)).toContain('container-content');

    const legacyRare = clone(BASE);
    const rare = legacyRare.containers.find(
      (container) =>
        container.tableId !== 'vault_crate' &&
        container.tableId !== 'keycard_crate',
    );
    if (!rare) {
      return;
    }
    rare.tableId = 'rare_crate';
    delete rare.profileId;
    expect(codesOf(legacyRare)).toContain('container-content');
  });

  it('rejeita container sem apoio real ou em superfície inalcançável', () => {
    const layout = clone(BASE);
    const container = layout.containers.find(
      (entry) => entry.tableId !== 'vault_crate',
    );
    if (!container) {
      return;
    }

    container.y -= TILE;
    expect(codesOf(layout)).toContain('container-content');
  });

  it('rejeita keycard com título fora do contrato', () => {
    const layout = clone(BASE);
    const keycard = layout.containers.find(
      (container) => container.tableId === 'keycard_crate',
    );
    if (!keycard) {
      return;
    }

    keycard.title = 'Caixa Comum';
    expect(codesOf(layout)).toContain('container-content');
  });

  it('rejeita container apontando para sala inexistente', () => {
    const layout = clone(BASE);
    const container = layout.containers[0];
    if (!container) {
      return;
    }

    container.roomId = 'sala-fantasma';
    expect(codesOf(layout)).toContain('membership');
  });

  it('rejeita mundo acima do teto', () => {
    const layout = clone(BASE);
    layout.world.width = 9999 * TILE;
    expect(codesOf(layout)).toContain('world-size');
  });
});

describe('validateLayout — navegabilidade sem grapple', () => {
  it('rejeita porta elevada sem patamar alcançável', () => {
    const layout = clone(BASE);
    // Cria uma porta de piso "elevada" (nível 4) numa sala qualquer: como as
    // salas geradas só têm portas de piso, a porta elevada fica sem plataforma.
    const room = layout.rooms.find((candidate) => candidate.kind === 'hall' || candidate.kind === 'walkway');
    if (!room) {
      return;
    }

    const doorway = room.doorways[0];
    if (!doorway) {
      return;
    }

    doorway.y -= 4 * TILE;
    expect(codesOf(layout)).toContain('navigability');
    expect(checkNavigability(layout).length).toBeGreaterThan(0);
  });

  it('aceita todas as portas de piso do layout gerado', () => {
    expect(checkNavigability(BASE)).toEqual([]);
  });
});

describe('fixture do WP0 (amostra de contrato)', () => {
  it('não é um setor jogável: falha contagem, alcance, ramos e população', () => {
    const result = validateLayout(SECTOR_FIXTURE);
    const codes = new Set(result.violations.map((violation) => violation.code));

    expect(result.valid).toBe(false);
    expect(codes.has('room-count')).toBe(true);
    expect(codes.has('reachability')).toBe(true);
    expect(codes.has('extraction-branches')).toBe(true);
    expect(codes.has('vault-optional')).toBe(true);
    expect(codes.has('population')).toBe(true);
    expect(codes.has('container-content')).toBe(true);
  });

  it('ainda passa nas checagens geométricas que a fixture se propõe', () => {
    expect(checkOverlap(SECTOR_FIXTURE)).toEqual([]);
    expect(checkOpenings(SECTOR_FIXTURE)).toEqual([]);
    expect(checkShafts(SECTOR_FIXTURE)).toEqual([]);
    expect(checkSpawnSafe(SECTOR_FIXTURE)).toEqual([]);
    expect(checkPatrolsContained(SECTOR_FIXTURE)).toEqual([]);
    expect(checkDoorwayAlignment(SECTOR_FIXTURE)).toEqual([]);
    expect(checkNavigability(SECTOR_FIXTURE)).toEqual([]);
  });
});
