import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/shared/rng';
import type { SectorLayout, SectorRoom } from '../src/shared/sector';
import {
  TACTICAL_JUMP,
  TACTICAL_PROFILES,
  baseIdleStateFor,
  buildSectorNavigation,
  burstIsReloading,
  corporateTacticFor,
  detectDamageEvent,
  findCoverPoint,
  findRoomRoute,
  healAmountFor,
  isBehindTarget,
  navigablePlatformsFromLayout,
  nextRoomToward,
  pickChaseRoom,
  pickFleeRoom,
  pickRoamRoom,
  planDropThrough,
  planFlank,
  planJumpToPlatform,
  planReinforcementSpawn,
  profileForArchetype,
  resolveRadioAlert,
  roomIdAtPoint,
  roomTransitionPoint,
  sectorRoomById,
  selectRadioTargetRooms,
  stalkerAmbushPoint,
  stepTacticalAi,
  tacticalToLegacyState,
  type NavigablePlatform,
  type SectorNavigation,
  type TacticalAiInput,
} from '../src/game/systems/tacticalAiMath';

function makeRoom(
  id: string,
  kind: SectorRoom['kind'],
  x: number,
  y: number,
  width: number,
  height: number,
  adjacent: string[],
  extra: Partial<SectorRoom> = {},
): SectorRoom {
  return {
    id,
    kind,
    bounds: { x, y, width, height },
    solids: [],
    doorways: [],
    adjacentRoomIds: adjacent,
    ...extra,
  };
}

function makeLayout(): SectorLayout {
  const rooms: SectorRoom[] = [
    makeRoom('r1', 'corridor', 0, 0, 480, 240, ['r2'], {
      doorways: [{ x: 432, y: 144, width: 48, height: 48, side: 'right' }],
      features: [
        { kind: 'cover', x: 260, y: 176, width: 48, height: 48 },
      ],
      solids: [],
    }),
    makeRoom('r2', 'hall', 480, 0, 480, 240, ['r1', 'r3', 'vault'], {
      doorways: [
        { x: 480, y: 144, width: 48, height: 48, side: 'left' },
        { x: 912, y: 144, width: 48, height: 48, side: 'right' },
        { x: 696, y: 240, width: 48, height: 48, side: 'bottom' },
      ],
    }),
    makeRoom('r3', 'extraction', 960, 0, 480, 240, ['r2'], {
      doorways: [{ x: 960, y: 144, width: 48, height: 48, side: 'left' }],
    }),
    makeRoom('vault', 'vault', 672, 288, 288, 192, ['r2'], {
      doorways: [{ x: 792, y: 288, width: 48, height: 48, side: 'top' }],
    }),
  ];
  return {
    seed: 7,
    world: { width: 1440, height: 480 },
    spawn: { x: 120, y: 200 },
    rooms,
    solids: [
      { x: 0, y: 240, width: 480, height: 48, tile: 'floor' },
      { x: 100, y: 192, width: 120, height: 12, tile: 'metal' },
    ],
    extractionPoints: [
      {
        id: 'ex1',
        roomId: 'r3',
        x: 1200,
        y: 240,
        adjacentRoomIds: ['r2'],
        entryDirections: ['left'],
      },
    ],
    vaultRoomId: 'vault',
    enemySpawns: [],
    containers: [],
    connections: [
      {
        id: 'c12',
        edgeId: 'edge-12',
        fromRoomId: 'r1',
        toRoomId: 'r2',
        stitchRoomId: null,
        kind: 'floor',
        fromSide: 'right',
        toSide: 'left',
        fromLevelTiles: 0,
        toLevelTiles: 0,
        cycle: false,
      },
      {
        id: 'c23',
        edgeId: 'edge-23',
        fromRoomId: 'r2',
        toRoomId: 'r3',
        stitchRoomId: null,
        kind: 'floor',
        fromSide: 'right',
        toSide: 'left',
        fromLevelTiles: 0,
        toLevelTiles: 0,
        cycle: false,
      },
      {
        id: 'c2v',
        edgeId: 'edge-2v',
        fromRoomId: 'r2',
        toRoomId: 'vault',
        stitchRoomId: null,
        kind: 'vertical',
        fromSide: 'bottom',
        toSide: 'top',
        fromLevelTiles: 0,
        toLevelTiles: 0,
        cycle: false,
      },
    ],
  };
}

const layout = makeLayout();
const nav: SectorNavigation = buildSectorNavigation(layout);

function stateInput(overrides: Partial<TacticalAiInput> = {}): TacticalAiInput {
  return {
    state: 'patrol',
    alive: true,
    profile: TACTICAL_PROFILES.scavenger,
    hasVisibleTarget: false,
    heardNoise: false,
    sawLantern: false,
    alertRemainingMs: 0,
    alertDurationMs: 1000,
    deltaMs: 16,
    stateElapsedMs: 0,
    hp: 45,
    maxHp: 45,
    healUsed: false,
    healElapsedMs: 0,
    tookDamage: false,
    tookHeavyDamage: false,
    reloading: false,
    threatened: false,
    safeToHeal: false,
    canFlank: false,
    flankReadyAtMs: 0,
    nowMs: 0,
    navAvailable: true,
    roomId: 'r1',
    vaultRoomId: 'vault',
    ...overrides,
  };
}

describe('estados táticos e perfis por arquétipo', () => {
  it('mapeia os estados táticos para o vocabulário legado do visual', () => {
    expect(tacticalToLegacyState('roam')).toBe('patrol');
    expect(tacticalToLegacyState('patrol')).toBe('patrol');
    expect(tacticalToLegacyState('investigate')).toBe('alert');
    expect(tacticalToLegacyState('engage')).toBe('combat');
    expect(tacticalToLegacyState('reposition_flank')).toBe('combat');
    expect(tacticalToLegacyState('retreat_cover')).toBe('combat');
    expect(tacticalToLegacyState('heal')).toBe('combat');
    expect(tacticalToLegacyState('dead')).toBe('dead');
  });

  it('define personalidades distintas com tuning próprio', () => {
    const scav = profileForArchetype('scavenger');
    const corp = profileForArchetype('corporate');
    const heavy = profileForArchetype('heavy');
    const researcher = profileForArchetype('researcher');
    const stalker = profileForArchetype('mutant_stalker');
    const brute = profileForArchetype('mutant_brute');
    const boss = profileForArchetype('boss_warden');

    expect(scav.personality).toBe('scavenger');
    expect(scav.retreatOnDamage).toBe(true);
    expect(scav.flanks).toBe(true);
    expect(scav.canHeal).toBe(true);
    expect(scav.criticalHpRatio).toBeGreaterThan(heavy.criticalHpRatio);
    expect(scav.retreatCooldownMs).toBe(4500);

    expect(corp.radioEnabled).toBe(true);
    expect(corp.prefersCover).toBe(true);
    expect(corp.retreatOnReload).toBe(true);
    expect(corp.flanks).toBe(true);
    expect(corp.retreatCooldownMs).toBe(3500);

    expect(heavy.retreatOnDamage).toBe(false);
    expect(heavy.prefersCover).toBe(false);
    expect(heavy.flanks).toBe(false);
    expect(heavy.roam).toBe(false);
    expect(heavy.guardVault).toBe(true);
    expect(heavy.threatenDistancePx).toBeGreaterThan(scav.threatenDistancePx);

    expect(researcher.fleeToAllies).toBe(true);
    expect(researcher.retreatHpRatio).toBeGreaterThan(scav.retreatHpRatio);

    expect(stalker.stealthAmbush).toBe(true);
    expect(stalker.canHeal).toBe(false);
    expect(brute.canHeal).toBe(false);
    expect(brute.chaseAcrossRooms).toBe(true);
    expect(brute.retreatOnDamage).toBe(false);
    expect(boss.canHeal).toBe(false);
    expect(boss.radioEnabled).toBe(false);
    expect(boss.roam).toBe(false);
  });

  it('base idle: heavy/boss guardam; corporativo guarda o cofre; sem layout patrulha', () => {
    const heavy = TACTICAL_PROFILES.heavy;
    const scav = TACTICAL_PROFILES.scavenger;
    const corp = TACTICAL_PROFILES.corporate;

    expect(baseIdleStateFor(scav, true, 'r1', 'vault')).toBe('roam');
    expect(baseIdleStateFor(heavy, true, 'r1', 'vault')).toBe('patrol');
    expect(baseIdleStateFor(corp, true, 'vault', 'vault')).toBe('patrol');
    expect(baseIdleStateFor(corp, true, 'r1', 'vault')).toBe('roam');
    expect(baseIdleStateFor(scav, false, 'r1', 'vault')).toBe('patrol');
  });
});

describe('FSM tática — transições e personalidades', () => {
  it('patrulha vira roam com layout para quem vagueia e mantém patrol para âncora', () => {
    expect(
      stepTacticalAi(stateInput({ profile: TACTICAL_PROFILES.scavenger })).state,
    ).toBe('roam');
    expect(
      stepTacticalAi(stateInput({ profile: TACTICAL_PROFILES.heavy })).state,
    ).toBe('patrol');
    expect(
      stepTacticalAi(
        stateInput({ profile: TACTICAL_PROFILES.corporate, roomId: 'vault' }),
      ).state,
    ).toBe('patrol');
    expect(
      stepTacticalAi(stateInput({ navAvailable: false })).state,
    ).toBe('patrol');
    expect(
      stepTacticalAi(
        stateInput({ state: 'roam', navAvailable: false }),
      ).state,
    ).toBe('patrol');
  });

  it('alvo visível leva a engage; ruído/lanterna levam a investigate', () => {
    const engaged = stepTacticalAi(
      stateInput({ hasVisibleTarget: true, canFlank: false }),
    );
    expect(engaged.state).toBe('engage');
    expect(engaged.alertRemainingMs).toBe(1000);

    const noise = stepTacticalAi(stateInput({ heardNoise: true }));
    expect(noise.state).toBe('investigate');
    expect(noise.alertRemainingMs).toBe(1000);

    const lantern = stepTacticalAi(stateInput({ sawLantern: true }));
    expect(lantern.state).toBe('investigate');

    const still = stepTacticalAi(
      stateInput({ state: 'investigate', alertRemainingMs: 500, deltaMs: 200 }),
    );
    expect(still.state).toBe('investigate');
    expect(still.alertRemainingMs).toBe(300);

    const expired = stepTacticalAi(
      stateInput({ state: 'investigate', alertRemainingMs: 100, deltaMs: 100 }),
    );
    expect(expired.state).toBe('roam');
    expect(expired.alertRemainingMs).toBe(0);
  });

  it('perda de alvo em engage vira investigate com lostTarget e depois idle', () => {
    const lost = stepTacticalAi(
      stateInput({ state: 'engage', hasVisibleTarget: false }),
    );
    expect(lost).toMatchObject({
      state: 'investigate',
      alertRemainingMs: 1000,
      lostTarget: true,
    });

    const heavyLost = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: false,
        profile: TACTICAL_PROFILES.heavy,
      }),
    );
    expect(heavyLost.state).toBe('investigate');
    expect(heavyLost.lostTarget).toBe(true);
  });

  it('scavenger recua quando atingido, flanqueia quando possível e não recua se pressionado no cooldown', () => {
    const hit = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        tookDamage: true,
        tookHeavyDamage: true,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(hit.state).toBe('retreat_cover');

    const flank = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        canFlank: true,
        flankReadyAtMs: 1000,
        nowMs: 2000,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(flank.state).toBe('reposition_flank');

    const flankCooldown = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        canFlank: true,
        flankReadyAtMs: 5000,
        nowMs: 2000,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(flankCooldown.state).toBe('engage');

    const flankReached = stepTacticalAi(
      stateInput({
        state: 'reposition_flank',
        hasVisibleTarget: true,
        canFlank: true,
        stateElapsedMs: 200,
        flankReached: true,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(flankReached.state).toBe('engage');
  });

  it('scavenger: dano leve não recua; dano pesado recua respeitando retreatCooldownUntilMs e destrava após a duração', () => {
    const lightHit = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        tookDamage: true,
        tookHeavyDamage: false,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(lightHit.state).toBe('engage');

    const blockedByCooldown = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        tookDamage: true,
        tookHeavyDamage: true,
        retreatCooldownUntilMs: 5000,
        nowMs: 2000,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(blockedByCooldown.state).toBe('engage');

    const heavyHit = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        tookDamage: true,
        tookHeavyDamage: true,
        retreatCooldownUntilMs: 0,
        nowMs: 2000,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(heavyHit.state).toBe('retreat_cover');

    // Fora da duração de recuo (900 ms) com HP crítico e cooldown ativo:
    // engaja de novo em vez de ficar preso em retreat_cover.
    const stillRetreating = stepTacticalAi(
      stateInput({
        state: 'retreat_cover',
        hasVisibleTarget: true,
        tookDamage: true,
        tookHeavyDamage: true,
        hp: 10,
        maxHp: 60,
        stateElapsedMs: 899,
        retreatCooldownUntilMs: 9999,
        nowMs: 2999,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(stillRetreating.state).toBe('retreat_cover');

    const freed = stepTacticalAi(
      stateInput({
        state: 'retreat_cover',
        hasVisibleTarget: true,
        hp: 10,
        maxHp: 60,
        stateElapsedMs: 900,
        retreatCooldownUntilMs: 9999,
        nowMs: 3000,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(freed.state).toBe('engage');

    // Crítico durante o cooldown não inicia novo recuo; após expirar, sim.
    const criticalDuringCooldown = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        hp: 10,
        maxHp: 60,
        tookDamage: false,
        retreatCooldownUntilMs: 9999,
        nowMs: 5000,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(criticalDuringCooldown.state).toBe('engage');

    const criticalAfterCooldown = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        hp: 10,
        maxHp: 60,
        tookDamage: false,
        retreatCooldownUntilMs: 9999,
        nowMs: 9999,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(criticalAfterCooldown.state).toBe('retreat_cover');
  });

  it('corporate recua para recarregar e busca cobertura; heavy não recua fácil', () => {
    const corpReload = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        reloading: true,
        profile: TACTICAL_PROFILES.corporate,
      }),
    );
    expect(corpReload.state).toBe('retreat_cover');

    const corpStillReload = stepTacticalAi(
      stateInput({
        state: 'retreat_cover',
        hasVisibleTarget: true,
        reloading: true,
        stateElapsedMs: 5000,
        profile: TACTICAL_PROFILES.corporate,
      }),
    );
    expect(corpStillReload.state).toBe('retreat_cover');

    const heavyReload = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        reloading: true,
        tookDamage: true,
        tookHeavyDamage: true,
        profile: TACTICAL_PROFILES.heavy,
      }),
    );
    expect(heavyReload.state).toBe('engage');

    const corpCover = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        tookDamage: true,
        tookHeavyDamage: true,
        profile: TACTICAL_PROFILES.corporate,
      }),
    );
    expect(corpCover.state).toBe('retreat_cover');
  });

  it('researcher foge para salas conectadas ao se sentir pressionado', () => {
    const flee = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        threatened: true,
        profile: TACTICAL_PROFILES.researcher,
      }),
    );
    expect(flee.state).toBe('retreat_cover');

    const stillFlee = stepTacticalAi(
      stateInput({
        state: 'retreat_cover',
        hasVisibleTarget: true,
        threatened: true,
        stateElapsedMs: 4000,
        profile: TACTICAL_PROFILES.researcher,
      }),
    );
    expect(stillFlee.state).toBe('retreat_cover');
  });

  it('stalker embosca por trás e brute persegue sem recuar', () => {
    const stalkerFlank = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        threatened: true,
        behindTarget: true,
        canFlank: true,
        profile: TACTICAL_PROFILES.stalker,
      }),
    );
    expect(stalkerFlank.state).toBe('reposition_flank');

    const bruteHit = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: true,
        tookDamage: true,
        tookHeavyDamage: true,
        profile: TACTICAL_PROFILES.brute,
      }),
    );
    expect(bruteHit.state).toBe('engage');
  });

  it('ordem de assalto mantém engage/reposition sem alvo até o timer expirar', () => {
    const keep = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: false,
        assaultOrder: true,
        assaultRemainingMs: 5000,
        alertRemainingMs: 100,
        deltaMs: 100,
      }),
    );
    expect(keep.state).toBe('engage');
    expect(keep.alertRemainingMs).toBe(4900);
    expect(keep.lostTarget).toBe(false);

    const expired = stepTacticalAi(
      stateInput({
        state: 'engage',
        hasVisibleTarget: false,
        assaultOrder: true,
        assaultRemainingMs: 50,
        alertRemainingMs: 100,
        deltaMs: 100,
      }),
    );
    expect(expired.state).toBe('investigate');

    const flankKeep = stepTacticalAi(
      stateInput({
        state: 'reposition_flank',
        hasVisibleTarget: false,
        assaultOrder: true,
        assaultRemainingMs: 4000,
        alertRemainingMs: 100,
        deltaMs: 100,
        flankReached: false,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(flankKeep.state).toBe('reposition_flank');
  });

  it('morte é terminal na FSM tática', () => {
    const dead = stepTacticalAi(
      stateInput({ state: 'engage', alive: false, hasVisibleTarget: true }),
    );
    expect(dead.state).toBe('dead');
    expect(dead.alertRemainingMs).toBe(0);
    expect(dead.lostTarget).toBe(false);
  });
});

describe('FSM tática — cura 1× por vida', () => {
  it('inicia em HP crítico seguro, progride, conclui e não repete', () => {
    const start = stepTacticalAi(
      stateInput({
        hp: 10,
        maxHp: 45,
        safeToHeal: true,
        profile: TACTICAL_PROFILES.scavenger,
        nowMs: 1000,
      }),
    );
    expect(start.state).toBe('heal');
    expect(start.startHeal).toBe(true);

    const progress = stepTacticalAi(
      stateInput({
        state: 'heal',
        hp: 10,
        maxHp: 45,
        safeToHeal: true,
        healElapsedMs: 500,
        deltaMs: 300,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(progress.state).toBe('heal');
    expect(progress.finishHeal).toBe(false);

    const done = stepTacticalAi(
      stateInput({
        state: 'heal',
        hp: 10,
        maxHp: 45,
        safeToHeal: true,
        healElapsedMs: 1000,
        deltaMs: 300,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(done.finishHeal).toBe(true);
    expect(done.state).not.toBe('heal');
    expect(healAmountFor(45, TACTICAL_PROFILES.scavenger)).toBe(16);

    const used = stepTacticalAi(
      stateInput({
        hp: 10,
        maxHp: 45,
        safeToHeal: true,
        healUsed: true,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(used.state).not.toBe('heal');
    expect(used.startHeal).toBe(false);
  });

  it('não inicia sob pressão/dano, cancela ao levar dano e não cura mutantes/chefe', () => {
    const threatened = stepTacticalAi(
      stateInput({
        hp: 10,
        maxHp: 45,
        safeToHeal: true,
        threatened: true,
        hasVisibleTarget: true,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(threatened.state).not.toBe('heal');
    expect(threatened.startHeal).toBe(false);

    const unsafe = stepTacticalAi(
      stateInput({
        hp: 10,
        maxHp: 45,
        safeToHeal: false,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(unsafe.state).not.toBe('heal');

    const cancelled = stepTacticalAi(
      stateInput({
        state: 'heal',
        hp: 8,
        maxHp: 45,
        safeToHeal: true,
        tookDamage: true,
        profile: TACTICAL_PROFILES.scavenger,
      }),
    );
    expect(cancelled.cancelHeal).toBe(true);
    expect(cancelled.finishHeal).toBe(false);
    expect(cancelled.state).toBe('retreat_cover');

    for (const profile of [
      TACTICAL_PROFILES.stalker,
      TACTICAL_PROFILES.brute,
      TACTICAL_PROFILES.boss,
    ]) {
      const mutant = stepTacticalAi(
        stateInput({
          hp: 1,
          maxHp: 100,
          safeToHeal: true,
          profile,
        }),
      );
      expect(mutant.state, profile.personality).not.toBe('heal');
      expect(mutant.startHeal).toBe(false);
    }

    // Heavy só cura em HP mais baixo que scavenger.
    const heavyMid = stepTacticalAi(
      stateInput({
        hp: 50,
        maxHp: 190,
        safeToHeal: true,
        profile: TACTICAL_PROFILES.heavy,
      }),
    );
    expect(heavyMid.startHeal).toBe(false);
    const heavyLow = stepTacticalAi(
      stateInput({
        hp: 30,
        maxHp: 190,
        safeToHeal: true,
        profile: TACTICAL_PROFILES.heavy,
      }),
    );
    expect(heavyLow.state).toBe('heal');
    expect(heavyLow.startHeal).toBe(true);
  });
});

describe('grafo de salas, roaming e fuga', () => {
  it('indexa adjacências por adjacentRoomIds + connections e localiza salas por ponto', () => {
    expect(nav.vaultRoomId).toBe('vault');
    expect(nav.roomById.get('r2')?.neighbors).toEqual(['r1', 'r3', 'vault']);
    expect(nav.roomById.get('r1')?.neighbors).toEqual(['r2']);
    expect(roomIdAtPoint(nav, { x: 100, y: 100 })).toBe('r1');
    expect(roomIdAtPoint(nav, { x: 600, y: 100 })).toBe('r2');
    expect(roomIdAtPoint(nav, { x: 800, y: 320 })).toBe('vault');
    expect(roomIdAtPoint(nav, { x: -10, y: 100 })).toBeNull();
    expect(roomIdAtPoint(null, { x: 1, y: 1 })).toBeNull();
  });

  it('roaming escolhe vizinha, evita vai-e-vem curto e nunca entra no cofre', () => {
    const first = pickRoamRoom(nav, 'r2', mulberry32(11), {
      recentRoomIds: ['r1'],
    });
    expect(first).toBe('r3');

    expect(
      pickRoamRoom(nav, 'r2', mulberry32(11), { recentRoomIds: ['r1'] }),
    ).toBe(first);

    const avoidingVault = pickRoamRoom(nav, 'r2', mulberry32(1), {
      recentRoomIds: ['r1', 'r3'],
    });
    expect(avoidingVault).not.toBe('vault');
    expect(
      pickRoamRoom(nav, 'r2', mulberry32(1), {
        avoidRoomIds: ['r1', 'r3'],
      }),
    ).toBeNull();
    const vaultOnlyNav = buildSectorNavigation({
      ...layout,
      rooms: [
        makeRoom('solo', 'corridor', 0, 0, 200, 200, ['vault']),
        makeRoom('vault', 'vault', 200, 0, 200, 200, ['solo']),
      ],
    });
    expect(pickRoamRoom(vaultOnlyNav, 'solo', mulberry32(1))).toBeNull();

    const onlyNeighbor = pickRoamRoom(nav, 'r1', mulberry32(2), {
      recentRoomIds: ['r2'],
    });
    expect(onlyNeighbor).toBe('r2');

    expect(pickRoamRoom(null, 'r1', mulberry32(1))).toBeNull();
    expect(pickRoamRoom(nav, 'missing', mulberry32(1))).toBeNull();
  });

  it('encontra rota mínima entre salas e ponto de porta', () => {
    expect(findRoomRoute(nav, 'r1', 'r3')).toEqual(['r1', 'r2', 'r3']);
    expect(findRoomRoute(nav, 'r1', 'r1')).toEqual(['r1']);
    expect(findRoomRoute(nav, 'r1', 'missing')).toEqual([]);
    expect(nextRoomToward(nav, 'r1', 'r3')).toBe('r2');
    expect(nextRoomToward(nav, 'r1', 'r1')).toBeNull();

    const point = roomTransitionPoint(nav, 'r1', 'r2', { x: 100, y: 200 });
    expect(point).toEqual({ x: 528, y: 192 });
    const fallback = roomTransitionPoint(null, 'r1', 'r2', { x: 0, y: 0 });
    expect(fallback).toBeNull();
  });

  it('projeta a transição 48 px para dentro da sala destino conforme o lado da porta', () => {
    // right (r1→r2): x = toRoom.bounds.x + 48; y = piso da porta (144 + 48).
    expect(roomTransitionPoint(nav, 'r1', 'r2', { x: 400, y: 200 })).toEqual({
      x: 528,
      y: 192,
    });
    // left (r2→r1): x = toRoom.right - 48.
    expect(roomTransitionPoint(nav, 'r2', 'r1', { x: 500, y: 200 })).toEqual({
      x: 432,
      y: 192,
    });
    // right (r2→r3): toRoom r3 começa em x=960 → 1008.
    expect(roomTransitionPoint(nav, 'r2', 'r3', { x: 900, y: 200 })).toEqual({
      x: 1008,
      y: 192,
    });
    // bottom (r2→vault): y = toRoom.bounds.y + 48, x = centro da porta.
    expect(roomTransitionPoint(nav, 'r2', 'vault', { x: 720, y: 220 })).toEqual({
      x: 720,
      y: 336,
    });
    // top (vault→r2): y = toRoom.bottom - 48.
    expect(roomTransitionPoint(nav, 'vault', 'r2', { x: 810, y: 300 })).toEqual({
      x: 816,
      y: 192,
    });
  });

  it('limita a transição aos bounds da sala destino e cai no centro sem porta/conexão', () => {
    const tinyLayout: SectorLayout = {
      ...layout,
      rooms: [
        makeRoom('from', 'corridor', 0, 0, 480, 240, ['tiny'], {
          doorways: [{ x: 432, y: 144, width: 48, height: 48, side: 'right' }],
        }),
        makeRoom('tiny', 'corridor', 500, 0, 32, 80, ['from'], {
          doorways: [{ x: 500, y: 0, width: 32, height: 32, side: 'left' }],
        }),
      ],
      connections: [
        {
          id: 'c-ft',
          edgeId: 'edge-ft',
          fromRoomId: 'from',
          toRoomId: 'tiny',
          stitchRoomId: null,
          kind: 'floor',
          fromSide: 'right',
          toSide: 'left',
          fromLevelTiles: 0,
          toLevelTiles: 0,
          cycle: false,
        },
      ],
    };
    const tinyNav = buildSectorNavigation(tinyLayout);
    // 500 + 48 = 548 > 532 e piso 192 > 80: ambos clampados aos bounds de tiny.
    expect(
      roomTransitionPoint(tinyNav, 'from', 'tiny', { x: 100, y: 200 }),
    ).toEqual({ x: 532, y: 80 });

    // Sem conexão direta r1→vault: cai no centro da sala destino.
    expect(roomTransitionPoint(nav, 'r1', 'vault', { x: 100, y: 200 })).toEqual({
      x: 816,
      y: 384,
    });
    // fromRoom desconhecida também cai no centro; toRoom desconhecida → null.
    expect(roomTransitionPoint(nav, 'missing', 'r2', { x: 0, y: 0 })).toEqual({
      x: 720,
      y: 120,
    });
    expect(roomTransitionPoint(nav, 'r1', 'missing', { x: 0, y: 0 })).toBeNull();
  });

  it('perseguição escolhe sala vizinha mais perto do alvo; fuga prefere escolta e distância', () => {
    expect(pickChaseRoom(nav, 'r2', { x: 1200, y: 100 })).toBe('r3');
    expect(pickChaseRoom(nav, 'r2', { x: 100, y: 100 })).toBe('r1');
    expect(
      pickChaseRoom(nav, 'r2', { x: 1200, y: 100 }, { recentRoomIds: ['r3', 'vault'] }),
    ).toBe('r1');

    // Ameaça em r3 (direita) e escolta corporativa em r1 (esquerda).
    const prefer = new Set(['r1']);
    expect(
      pickFleeRoom(nav, 'r2', { x: 1200, y: 100 }, { preferRoomIds: prefer }),
    ).toBe('r1');
    expect(pickFleeRoom(nav, 'r2', { x: 1200, y: 100 })).toBe('r1');
    expect(pickFleeRoom(null, 'r2', { x: 0, y: 0 })).toBeNull();
  });

  it('sala de cofre é resolvida pelo layout', () => {
    expect(sectorRoomById(nav, 'vault')?.kind).toBe('vault');
    expect(sectorRoomById(nav, 'missing')).toBeNull();
  });

  it('roomTransitionPoint reconhece corredores stitch-* (entra/sai no piso da sala, não no centro no ar)', () => {
    const stitchLayout: SectorLayout = {
      seed: 11,
      world: { width: 1200, height: 320 },
      spawn: { x: 60, y: 240 },
      rooms: [
        makeRoom('low', 'corridor', 0, 0, 480, 288, ['high'], {
          doorways: [
            { x: 432, y: 192, width: 48, height: 48, side: 'right', levelTiles: 0 },
          ],
          solids: [{ x: 0, y: 240, width: 480, height: 48, tile: 'floor' }],
        }),
        makeRoom('stitch-ab', 'corridor', 480, 0, 192, 288, ['low', 'high'], {
          doorways: [
            { x: 480, y: 192, width: 48, height: 48, side: 'left', levelTiles: 0 },
            { x: 624, y: 48, width: 48, height: 48, side: 'right', levelTiles: 3 },
          ],
          solids: [
            { x: 480, y: 240, width: 192, height: 48, tile: 'floor' },
            { x: 528, y: 96, width: 144, height: 48, tile: 'metal' },
          ],
        }),
        makeRoom('high', 'extraction', 672, 0, 480, 144, ['low'], {
          doorways: [
            { x: 672, y: 48, width: 48, height: 48, side: 'left', levelTiles: 0 },
          ],
          solids: [{ x: 672, y: 96, width: 480, height: 48, tile: 'floor' }],
        }),
      ],
      solids: [],
      extractionPoints: [],
      vaultRoomId: 'missing',
      enemySpawns: [],
      containers: [],
      connections: [
        {
          id: 'conn-ab',
          edgeId: 'edge-ab',
          fromRoomId: 'low',
          toRoomId: 'high',
          stitchRoomId: 'stitch-ab',
          kind: 'floor',
          fromSide: 'right',
          toSide: 'left',
          fromLevelTiles: 0,
          toLevelTiles: 0,
          cycle: false,
        },
      ],
    };
    const stitchNav = buildSectorNavigation(stitchLayout);

    // low (piso 240) → stitch-ab: entra 48 px para dentro no piso da costura.
    expect(
      roomTransitionPoint(stitchNav, 'low', 'stitch-ab', { x: 400, y: 240 }),
    ).toEqual({ x: 528, y: 240 });
    // stitch-ab → high (piso 144 px acima, y=96): sai na altura do piso destino.
    expect(
      roomTransitionPoint(stitchNav, 'stitch-ab', 'high', { x: 500, y: 240 }),
    ).toEqual({ x: 720, y: 96 });
    // stitch-ab → low (descida): projeta para dentro da sala baixa no piso 240.
    expect(
      roomTransitionPoint(stitchNav, 'stitch-ab', 'low', { x: 500, y: 240 }),
    ).toEqual({ x: 432, y: 240 });

    // Costura sem conexão reconhecida ainda usa o piso destino (nunca o centro no ar).
    const unknownStitchNav = buildSectorNavigation({
      ...stitchLayout,
      rooms: [
        ...stitchLayout.rooms,
        makeRoom('stitch-orphan', 'corridor', 100, 0, 192, 288, ['high'], {
          doorways: [
            { x: 244, y: 48, width: 48, height: 48, side: 'right', levelTiles: 3 },
          ],
          solids: [{ x: 100, y: 240, width: 192, height: 48, tile: 'floor' }],
        }),
      ],
    });
    const highRoom = unknownStitchNav.roomById.get('high');
    expect(highRoom).toBeDefined();
    expect(
      roomTransitionPoint(unknownStitchNav, 'stitch-orphan', 'high', {
        x: 200,
        y: 240,
      }),
    ).toEqual({ x: 912, y: 96 });
  });
});

describe('navegação vertical — pulo, drop-through e flanco', () => {
  const platforms: NavigablePlatform[] = [
    { left: 80, right: 180, top: 120, bottom: 132, oneWay: true },
    { left: 40, right: 260, top: 200, bottom: 248, oneWay: true },
    { left: 300, right: 420, top: 320, bottom: 368, oneWay: true },
  ];

  it('pula para plataforma one-way alcançável acima quando o alvo está acima', () => {
    const plan = planJumpToPlatform({
      feet: { x: 120, y: 200 },
      grounded: true,
      bodyHalfWidth: 12,
      target: { x: 120, y: 120 },
      direction: 1,
      wallAhead: false,
      platforms,
    });
    expect(plan.shouldJump).toBe(true);
    expect(plan.platformIndex).toBe(0);
    expect(plan.landingY).toBe(120);
    expect(plan.velocityY).toBeLessThan(-400);
    expect(Math.abs(plan.landingX - 120)).toBeLessThanOrEqual(1);
  });

  it('TACTICAL_JUMP cobre plataformas/degraus de 144 px (3 tiles) com margem', () => {
    expect(TACTICAL_JUMP.velocityY).toBe(-860);
    expect(TACTICAL_JUMP.gravityPxPerSecSq).toBe(2200);
    expect(TACTICAL_JUMP.maxHeightPx).toBeGreaterThanOrEqual(168);
    const apexPx =
      (TACTICAL_JUMP.velocityY * TACTICAL_JUMP.velocityY) /
      (2 * TACTICAL_JUMP.gravityPxPerSecSq);
    expect(apexPx).toBeGreaterThan(144);

    const plan144 = planJumpToPlatform({
      feet: { x: 120, y: 240 },
      grounded: true,
      bodyHalfWidth: 12,
      target: { x: 120, y: 96 },
      direction: 1,
      wallAhead: false,
      platforms: [
        { left: 80, right: 180, top: 96, bottom: 144, oneWay: true },
      ],
    });
    expect(plan144.shouldJump).toBe(true);
    expect(plan144.landingY).toBe(96);
    expect(plan144.velocityY).toBeLessThanOrEqual(-800);
  });

  it('não pula sem chão, sem motivo vertical/parede ou acima do alcance', () => {
    const base = {
      feet: { x: 120, y: 200 },
      bodyHalfWidth: 12,
      target: { x: 120, y: 120 },
      direction: 1 as const,
      wallAhead: false,
      platforms,
    };
    expect(
      planJumpToPlatform({ ...base, grounded: false }).shouldJump,
    ).toBe(false);
    expect(
      planJumpToPlatform({
        ...base,
        grounded: true,
        target: { x: 120, y: 190 },
      }).shouldJump,
    ).toBe(false);
    expect(
      planJumpToPlatform({
        ...base,
        grounded: true,
        wallAhead: false,
        target: null,
      }).shouldJump,
    ).toBe(false);
    expect(
      planJumpToPlatform({
        ...base,
        grounded: true,
        target: { x: 120, y: -100 },
        maxHeightPx: 40,
      }).shouldJump,
    ).toBe(false);
  });

  it('desce por drop-through só em plataforma one-way sob os pés e com alvo abaixo', () => {
    const drop = planDropThrough({
      feet: { x: 120, y: 200 },
      bodyHalfWidth: 12,
      grounded: true,
      target: { x: 160, y: 320 },
      platforms,
    });
    expect(drop.shouldDrop).toBe(true);
    expect(drop.platformIndex).toBe(1);
    expect(drop.velocityY).toBeGreaterThan(0);

    expect(
      planDropThrough({
        feet: { x: 120, y: 200 },
        bodyHalfWidth: 12,
        grounded: true,
        target: { x: 160, y: 210 },
        platforms,
      }).shouldDrop,
    ).toBe(false);

    expect(
      planDropThrough({
        feet: { x: 120, y: 200 },
        bodyHalfWidth: 12,
        grounded: false,
        target: { x: 160, y: 400 },
        platforms,
      }).shouldDrop,
    ).toBe(false);

    const solidOnly: NavigablePlatform[] = [
      { left: 40, right: 260, top: 200, bottom: 248, oneWay: false },
    ];
    expect(
      planDropThrough({
        feet: { x: 120, y: 200 },
        bodyHalfWidth: 12,
        grounded: true,
        target: { x: 160, y: 320 },
        platforms: solidOnly,
      }).shouldDrop,
    ).toBe(false);
  });

  it('deriva plataformas navegáveis do layout', () => {
    const derived = navigablePlatformsFromLayout(layout);
    const metal = derived.find((platform) => platform.oneWay);
    expect(metal).toEqual({
      left: 100,
      right: 220,
      top: 192,
      bottom: 204,
      oneWay: true,
    });
  });

  it('flanqueia por plataforma one-way em outro andar antes de cair no lado oposto', () => {
    const plan = planFlank({
      self: { x: 120, y: 200 },
      target: { x: 150, y: 200 },
      facing: 1,
      nav,
      currentRoomId: 'r1',
      platforms,
      bodyHalfWidth: 12,
    });
    expect(plan).not.toBeNull();
    expect(plan?.kind).toBe('platform');
    expect(plan?.requiresJump).toBe(true);
    expect(plan?.targetPoint.y).toBe(120);

    const lower = planFlank({
      self: { x: 120, y: 200 },
      target: { x: 120, y: 200 },
      facing: 1,
      nav,
      currentRoomId: 'r1',
      platforms: [
        { left: 80, right: 220, top: 320, bottom: 368, oneWay: true },
      ],
      bodyHalfWidth: 12,
    });
    expect(lower?.kind).toBe('platform');
    expect(lower?.requiresDrop).toBe(true);

    const roomPlan = planFlank({
      self: { x: 120, y: 200 },
      target: { x: 120, y: 200 },
      facing: 1,
      nav,
      currentRoomId: 'r1',
      platforms: [],
      bodyHalfWidth: 12,
      rng: () => 0,
    });
    expect(roomPlan?.kind).toBe('room');
    expect(roomPlan?.roomId).toBe('r2');
    // O plano de flanco usa a mesma projeção de porta (48 px dentro de r2).
    expect(roomPlan?.targetPoint).toEqual(
      roomTransitionPoint(nav, 'r1', 'r2', { x: 120, y: 200 }),
    );
    expect(roomPlan?.targetPoint).toEqual({ x: 528, y: 192 });
    expect(roomPlan?.requiresDrop).toBe(false);

    const side = planFlank({
      self: { x: 120, y: 200 },
      target: { x: 300, y: 200 },
      facing: 1,
      nav: null,
      currentRoomId: null,
      platforms: [],
      bodyHalfWidth: 12,
    });
    expect(side?.kind).toBe('side');
    expect(side?.targetPoint.x).toBe(396);
    expect(TACTICAL_JUMP.horizontalReachPx).toBeGreaterThan(100);
  });

  it('stalker calcula ponto atrás do alvo e detecta emboscada pelas costas', () => {
    const behind = stalkerAmbushPoint({ x: 100, y: 100 }, 0, 80);
    expect(behind.x).toBeCloseTo(20, 6);
    expect(behind.y).toBeCloseTo(100, 6);

    expect(isBehindTarget({ x: 20, y: 100 }, { x: 100, y: 100 }, 0)).toBe(true);
    expect(isBehindTarget({ x: 180, y: 100 }, { x: 100, y: 100 }, 0)).toBe(false);
    expect(isBehindTarget({ x: 100, y: 100 }, { x: 100, y: 100 }, 0)).toBe(false);
  });
});

describe('cobertura, dano, recarga, rádio e reforços', () => {
  it('cobertura prefere feature cover do lado oposto à ameaça', () => {
    const room = nav.layout.rooms.find((candidate) => candidate.id === 'r1');
    expect(room).toBeDefined();
    const cover = findCoverPoint({
      self: { x: 120, y: 200 },
      threat: { x: 420, y: 200 },
      room: room ?? null,
      bodyHalfWidth: 12,
      bodyHeight: 50,
    });
    expect(cover).not.toBeNull();
    expect(cover?.kind).toBe('feature');
    expect(cover?.x).toBeLessThan(260);
    expect(cover?.x).toBeGreaterThan(100);

    const wallFallback = findCoverPoint({
      self: { x: 120, y: 200 },
      threat: { x: 420, y: 200 },
      room: makeRoom('bare', 'corridor', 0, 0, 480, 240, []),
      bodyHalfWidth: 12,
    });
    expect(wallFallback?.kind).toBe('wall');
    expect(wallFallback?.x).toBeLessThan(120);

    expect(
      findCoverPoint({
        self: { x: 120, y: 200 },
        threat: null,
        room: room ?? null,
        bodyHalfWidth: 12,
      }),
    ).toBeNull();
    expect(
      findCoverPoint({
        self: { x: 120, y: 200 },
        threat: { x: 1, y: 1 },
        room: null,
        bodyHalfWidth: 12,
      }),
    ).toBeNull();
  });

  it('detecta dano pesado/leve e recarga de rajada', () => {
    const scav = TACTICAL_PROFILES.scavenger;
    expect(detectDamageEvent(45, 45, 45, scav)).toEqual({
      damaged: false,
      amount: 0,
      heavy: false,
    });
    expect(detectDamageEvent(45, 38, 45, scav)).toEqual({
      damaged: true,
      amount: 7,
      heavy: true,
    });
    const heavy = TACTICAL_PROFILES.heavy;
    expect(detectDamageEvent(190, 175, 190, heavy).heavy).toBe(false);
    expect(detectDamageEvent(190, 90, 190, heavy).heavy).toBe(true);
    expect(detectDamageEvent(10, Number.NaN, 45, scav).damaged).toBe(false);

    const burst = { shotsRemaining: 0, nextShotAtMs: 500, recoveryUntilMs: 500 };
    expect(burstIsReloading(burst, 400)).toBe(true);
    expect(burstIsReloading(burst, 500)).toBe(false);
    expect(
      burstIsReloading({ shotsRemaining: 2, nextShotAtMs: 500, recoveryUntilMs: 500 }, 100),
    ).toBe(false);
  });

  it('corporativo alterna supressão e avanço e força avanço longe demais', () => {
    expect(
      corporateTacticFor({ nowMs: 0, distancePx: 200, fireRangePx: 480, reloading: false }),
    ).toBe('suppress');
    expect(
      corporateTacticFor({ nowMs: 2600, distancePx: 200, fireRangePx: 480, reloading: false }),
    ).toBe('advance');
    expect(
      corporateTacticFor({ nowMs: 0, distancePx: 450, fireRangePx: 480, reloading: false }),
    ).toBe('advance');
    expect(
      corporateTacticFor({ nowMs: 0, distancePx: 100, fireRangePx: 480, reloading: true }),
    ).toBe('suppress');
  });

  it('rádio corporativo alerta apenas salas vizinhas com cooldown e fonte', () => {
    expect(selectRadioTargetRooms(nav, 'r2')).toEqual(['r1', 'r3', 'vault']);
    expect(selectRadioTargetRooms(nav, 'r1')).toEqual(['r2']);
    expect(selectRadioTargetRooms(nav, null)).toEqual([]);
    expect(selectRadioTargetRooms(null, 'r2')).toEqual([]);

    const decision = resolveRadioAlert({
      enemyId: 'corp_1',
      faction: 'corporate',
      profile: TACTICAL_PROFILES.corporate,
      state: 'engage',
      roomId: 'r1',
      x: 100,
      y: 200,
      sourcePoint: { x: 220, y: 180 },
      nav,
      nowMs: 1000,
      cooldownUntilMs: 0,
      alertDurationMs: 4500,
    });
    expect(decision).not.toBeNull();
    expect(decision?.event).toEqual({
      enemyId: 'corp_1',
      roomId: 'r1',
      targetRoomIds: ['r2'],
      x: 100,
      y: 200,
      sourceX: 220,
      sourceY: 180,
    });
    expect(decision?.cooldownUntilMs).toBe(6000);
    expect(decision?.alertDurationMs).toBe(4500);

    // Cooldown/throttle: antes do fim não emite de novo.
    expect(
      resolveRadioAlert({
        enemyId: 'corp_1',
        faction: 'corporate',
        profile: TACTICAL_PROFILES.corporate,
        state: 'engage',
        roomId: 'r1',
        x: 100,
        y: 200,
        sourcePoint: { x: 220, y: 180 },
        nav,
        nowMs: 2000,
        cooldownUntilMs: decision?.cooldownUntilMs ?? 0,
        alertDurationMs: 4500,
      }),
    ).toBeNull();

    // Investigar também chama (radioOnInvestigate).
    const investigateDecision = resolveRadioAlert({
      enemyId: 'corp_1',
      faction: 'corporate',
      profile: TACTICAL_PROFILES.corporate,
      state: 'investigate',
      roomId: 'r2',
      x: 600,
      y: 200,
      sourcePoint: null,
      nav,
      nowMs: 1000,
      cooldownUntilMs: 0,
      alertDurationMs: 4500,
    });
    expect(investigateDecision?.event.targetRoomIds).toEqual(['r1', 'r3', 'vault']);
    expect(investigateDecision?.event.sourceX).toBe(600);

    // Facção errada, perfil sem rádio, estado idle ou sem layout não emitem.
    expect(
      resolveRadioAlert({
        enemyId: 'corp_1',
        faction: 'scavenger',
        profile: TACTICAL_PROFILES.corporate,
        state: 'engage',
        roomId: 'r1',
        x: 100,
        y: 200,
        sourcePoint: null,
        nav,
        nowMs: 1000,
        cooldownUntilMs: 0,
        alertDurationMs: 4500,
      }),
    ).toBeNull();
    expect(
      resolveRadioAlert({
        enemyId: 'heavy_1',
        faction: 'corporate',
        profile: TACTICAL_PROFILES.heavy,
        state: 'engage',
        roomId: 'r1',
        x: 100,
        y: 200,
        sourcePoint: null,
        nav,
        nowMs: 1000,
        cooldownUntilMs: 0,
        alertDurationMs: 4500,
      }),
    ).toBeNull();
    expect(
      resolveRadioAlert({
        enemyId: 'corp_1',
        faction: 'corporate',
        profile: TACTICAL_PROFILES.corporate,
        state: 'roam',
        roomId: 'r1',
        x: 100,
        y: 200,
        sourcePoint: null,
        nav,
        nowMs: 1000,
        cooldownUntilMs: 0,
        alertDurationMs: 4500,
      }),
    ).toBeNull();
    expect(
      resolveRadioAlert({
        enemyId: 'corp_1',
        faction: 'corporate',
        profile: TACTICAL_PROFILES.corporate,
        state: 'engage',
        roomId: 'r1',
        x: 100,
        y: 200,
        sourcePoint: null,
        nav: null,
        nowMs: 1000,
        cooldownUntilMs: 0,
        alertDurationMs: 4500,
      }),
    ).toBeNull();
  });

  it('plano de reforço distribui direções, aponta para a zona e calcula flanco', () => {
    expect(
      planReinforcementSpawn({
        spawn: { x: 100, y: 200, facing: 1 },
        index: 0,
      }),
    ).toBeNull();

    const engage = planReinforcementSpawn({
      spawn: { x: 100, y: 200, facing: -1 },
      index: 0,
      initialMode: 'engage',
      targetPoint: { x: 800, y: 200 },
      entryDirections: ['left', 'right'],
    });
    expect(engage).toMatchObject({
      state: 'engage',
      targetPoint: { x: 800, y: 200 },
      entrySide: 'left',
      facing: 1,
      flankPoint: null,
    });

    const flankLeft = planReinforcementSpawn({
      spawn: { x: 100, y: 200, facing: 1 },
      index: 0,
      initialMode: 'reposition_flank',
      targetPoint: { x: 800, y: 200 },
      entryDirections: ['left', 'right'],
    });
    const flankRight = planReinforcementSpawn({
      spawn: { x: 900, y: 200, facing: -1 },
      index: 1,
      initialMode: 'reposition_flank',
      targetPoint: { x: 800, y: 200 },
      entryDirections: ['left', 'right'],
    });
    expect(flankLeft?.entrySide).toBe('left');
    expect(flankLeft?.flankPoint).toEqual({ x: 940, y: 200 });
    expect(flankLeft?.facing).toBe(1);
    expect(flankRight?.entrySide).toBe('right');
    expect(flankRight?.flankPoint).toEqual({ x: 660, y: 200 });
    expect(flankRight?.facing).toBe(-1);
  });
});
