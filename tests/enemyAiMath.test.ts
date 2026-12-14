import { describe, expect, it } from 'vitest';
import type { RectLike } from '../src/shared/combat';
import {
  ENEMY_SPAWNS,
  getEnemySpawn,
  seedFromId,
} from '../src/game/entities/enemies/enemyArchetypes';
import {
  advanceBurst,
  aggressionFactorForPhase,
  aimAngleDeg,
  burstIntervalMs,
  createBurstState,
  detectionRangeForPhase,
  pointInSolids,
  probePatrolTerrain,
  resolvePatrolDirection,
  selectTarget,
  stepAiState,
  tickAlertTimer,
  type AiObserver,
  type AiStateInput,
  type AiTargetCandidate,
} from '../src/game/systems/enemyAiMath';

function stateInput(overrides: Partial<AiStateInput> = {}): AiStateInput {
  return {
    state: 'patrol',
    alive: true,
    hasVisibleTarget: false,
    heardNoise: false,
    alertRemainingMs: 0,
    alertDurationMs: 1000,
    deltaMs: 16,
    ...overrides,
  };
}

function candidate(
  id: string,
  faction: AiTargetCandidate['faction'],
  x: number,
  y = 0,
  alive = true,
): AiTargetCandidate {
  return { id, faction, center: { x, y }, alive };
}

const observer: AiObserver = {
  id: 'scav_2',
  faction: 'scavenger',
  eye: { x: 0, y: 0 },
  facingDeg: 0,
  coneDeg: 140,
  range: 500,
  solids: [],
};

describe('spawns da sala de teste', () => {
  it('define os seis inimigos da seção 7.3 com seeds determinísticas', () => {
    expect(ENEMY_SPAWNS.map((spawn) => spawn.id)).toEqual([
      'scav_1',
      'scav_2',
      'scav_3',
      'corp_1',
      'corp_2',
      'corp_3',
    ]);

    expect(ENEMY_SPAWNS).toHaveLength(6);
    expect(getEnemySpawn('scav_2')).toMatchObject({
      archetypeId: 'scavenger',
      x: 2450,
      y: 1200,
      facing: -1,
      deathSeed: seedFromId('scav_2'),
    });
    expect(getEnemySpawn('corp_3')).toMatchObject({
      archetypeId: 'corporate',
      x: 2300,
      y: 1200,
      facing: 1,
    });
    expect(getEnemySpawn('missing')).toBeNull();
  });
});

describe('FSM da IA', () => {
  it('patrulha → combate ao ver um alvo hostil e reinicia o timer de alerta', () => {
    const result = stepAiState(
      stateInput({ hasVisibleTarget: true, alertRemainingMs: 120 }),
    );

    expect(result).toEqual({
      state: 'combat',
      alertRemainingMs: 1000,
      lostTarget: false,
    });
  });

  it('ruído leva a alerta mesmo sem alvo visível', () => {
    const result = stepAiState(stateInput({ heardNoise: true }));

    expect(result.state).toBe('alert');
    expect(result.alertRemainingMs).toBe(1000);
    expect(result.lostTarget).toBe(false);
  });

  it('combate que perde o alvo investiga o último ponto por tempo limitado', () => {
    const lost = stepAiState(
      stateInput({ state: 'combat', hasVisibleTarget: false }),
    );

    expect(lost).toEqual({
      state: 'alert',
      alertRemainingMs: 1000,
      lostTarget: true,
    });

    const stillInvestigating = stepAiState(
      stateInput({
        state: 'alert',
        alertRemainingMs: lost.alertRemainingMs,
        deltaMs: 999,
      }),
    );
    expect(stillInvestigating.state).toBe('alert');
    expect(stillInvestigating.alertRemainingMs).toBe(1);

    const expired = stepAiState(
      stateInput({
        state: 'alert',
        alertRemainingMs: stillInvestigating.alertRemainingMs,
        deltaMs: 1,
      }),
    );
    expect(expired.state).toBe('patrol');
    expect(expired.alertRemainingMs).toBe(0);
  });

  it('alerta volta a combate ao reencontrar o alvo', () => {
    const result = stepAiState(
      stateInput({
        state: 'alert',
        hasVisibleTarget: true,
        alertRemainingMs: 800,
      }),
    );

    expect(result.state).toBe('combat');
    expect(result.alertRemainingMs).toBe(1000);
  });

  it('novo ruído renova o timer de alerta', () => {
    const result = stepAiState(
      stateInput({
        state: 'alert',
        heardNoise: true,
        alertRemainingMs: 120,
        deltaMs: 50,
      }),
    );

    expect(result.state).toBe('alert');
    expect(result.alertRemainingMs).toBe(1000);
  });

  it('morte é terminal, mesmo com alvo visível', () => {
    expect(
      stepAiState(
        stateInput({ state: 'dead', alive: false, hasVisibleTarget: true }),
      ),
    ).toEqual({ state: 'dead', alertRemainingMs: 0, lostTarget: false });

    expect(
      stepAiState(
        stateInput({ state: 'combat', alive: false, hasVisibleTarget: true }),
      ),
    ).toEqual({ state: 'dead', alertRemainingMs: 0, lostTarget: false });
  });

  it('timer de alerta satura em zero', () => {
    expect(tickAlertTimer(100, 40)).toBe(60);
    expect(tickAlertTimer(100, 100)).toBe(0);
    expect(tickAlertTimer(100, 999)).toBe(0);
    expect(tickAlertTimer(Number.NaN, 10)).toBe(0);
  });
});

describe('seleção de alvo', () => {
  it('escolhe o hostil vivo mais próximo e ignora a própria facção', () => {
    const targets = [
      candidate('scav_friend', 'scavenger', 10),
      candidate('corp_dead', 'corporate', 20, 0, false),
      candidate('player', 'player', 100),
      candidate('corp_far', 'corporate', 200),
    ];

    const selected = selectTarget(observer, targets);
    expect(selected?.id).toBe('player');
  });

  it('respeita cone, alcance e linha de visão', () => {
    expect(selectTarget(observer, [candidate('player', 'player', -100)])).toBeNull();

    expect(
      selectTarget(
        observer,
        [candidate('player', 'player', -100)],
        { ignoreCone: true },
      )?.id,
    ).toBe('player');

    expect(
      selectTarget(observer, [candidate('player', 'player', 600)]),
    ).toBeNull();

    const wall: RectLike = { x: 90, y: -50, width: 20, height: 100 };
    const blockedObserver: AiObserver = { ...observer, solids: [wall] };
    expect(
      selectTarget(blockedObserver, [candidate('player', 'player', 200)]),
    ).toBeNull();

    // Fora do retângulo da parede, o LOS volta a passar.
    expect(
      selectTarget(blockedObserver, [candidate('player', 'player', 100, 100)])
        ?.id,
    ).toBe('player');
  });

  it('ignora alvos mortos e devolve null sem candidatos hostis', () => {
    const targets = [
      candidate('player', 'player', 50, 0, false),
      candidate('scav_friend', 'scavenger', 30),
    ];

    expect(selectTarget(observer, targets)).toBeNull();
  });

  it('empate de distância é resolvido por id, de forma determinística', () => {
    const targets = [
      candidate('corp_z', 'corporate', 100),
      candidate('corp_a', 'corporate', -100),
    ];

    expect(selectTarget(observer, targets, { ignoreCone: true })?.id).toBe(
      'corp_a',
    );
    expect(
      selectTarget(observer, [...targets].reverse(), { ignoreCone: true })?.id,
    ).toBe('corp_a');
  });

  it('aceita um predicado de hostilidade externo', () => {
    const onlyPlayer = (source: string, target: string): boolean =>
      source !== target && target === 'player';

    const targets = [
      candidate('corp', 'corporate', 20),
      candidate('player', 'player', 100),
    ];

    expect(selectTarget(observer, targets, { isHostile: onlyPlayer })?.id).toBe(
      'player',
    );
  });
});

describe('patrulha e terreno', () => {
  const platform: RectLike = { x: 0, y: 500, width: 200, height: 48 };

  it('detecta borda quando o ponto à frente não tem chão', () => {
    const safe = probePatrolTerrain({ x: 100, y: 500 }, 1, [platform]);
    expect(safe).toEqual({ wallAhead: false, groundAhead: true });

    const edge = probePatrolTerrain({ x: 196, y: 500 }, 1, [platform]);
    expect(edge.groundAhead).toBe(false);
  });

  it('detecta parede à altura do tronco', () => {
    const wall: RectLike = { x: 130, y: 420, width: 20, height: 90 };
    const probe = probePatrolTerrain({ x: 110, y: 500 }, 1, [platform, wall]);

    expect(probe.wallAhead).toBe(true);
  });

  it('inverte em parede, borda ou fim do vaivém', () => {
    expect(
      resolvePatrolDirection(1, 100, { minX: 0, maxX: 200 }, {
        wallAhead: false,
        groundAhead: true,
      }),
    ).toBe(1);

    expect(
      resolvePatrolDirection(1, 200, { minX: 0, maxX: 200 }, {
        wallAhead: false,
        groundAhead: true,
      }),
    ).toBe(-1);

    expect(
      resolvePatrolDirection(-1, 0, { minX: 0, maxX: 200 }, {
        wallAhead: false,
        groundAhead: true,
      }),
    ).toBe(1);

    expect(
      resolvePatrolDirection(1, 100, null, {
        wallAhead: true,
        groundAhead: true,
      }),
    ).toBe(-1);

    expect(
      resolvePatrolDirection(-1, 100, null, {
        wallAhead: false,
        groundAhead: false,
      }),
    ).toBe(1);
  });

  it('pointInSolids inclui as bordas do retângulo', () => {
    expect(pointInSolids({ x: 0, y: 500 }, [platform])).toBe(true);
    expect(pointInSolids({ x: 200, y: 548 }, [platform])).toBe(true);
    expect(pointInSolids({ x: 201, y: 500 }, [platform])).toBe(false);
  });

  it('trata pés não finitos como terreno inválido', () => {
    expect(probePatrolTerrain({ x: Number.NaN, y: 500 }, 1, [platform])).toEqual({
      wallAhead: true,
      groundAhead: false,
    });
  });
});

describe('rajadas', () => {
  const config = { intervalMs: 100, burstSize: 3, recoveryMs: 500 };

  it('dispara respeitando intervalo, tamanho da rajada e recuperação', () => {
    let state = createBurstState(0, 3);

    let tick = advanceBurst(state, 0, config);
    expect(tick.fired).toBe(true);
    expect(tick.state.shotsRemaining).toBe(2);
    expect(tick.state.nextShotAtMs).toBe(100);
    state = tick.state;

    tick = advanceBurst(state, 0, config);
    expect(tick.fired).toBe(false);
    expect(tick.reloading).toBe(false);

    tick = advanceBurst(state, 99, config);
    expect(tick.fired).toBe(false);

    tick = advanceBurst(state, 100, config);
    expect(tick.fired).toBe(true);
    expect(tick.state.shotsRemaining).toBe(1);
    state = tick.state;

    tick = advanceBurst(state, 200, config);
    expect(tick.fired).toBe(true);
    expect(tick.state.shotsRemaining).toBe(0);
    expect(tick.state.recoveryUntilMs).toBe(700);
    expect(tick.reloading).toBe(false);
    state = tick.state;

    tick = advanceBurst(state, 699, config);
    expect(tick.fired).toBe(false);
    expect(tick.reloading).toBe(true);

    tick = advanceBurst(state, 700, config);
    expect(tick.fired).toBe(true);
    expect(tick.state.shotsRemaining).toBe(2);
    expect(tick.state.recoveryUntilMs).toBe(0);
  });

  it('nunca dispara dois tiros no mesmo timestamp', () => {
    const first = advanceBurst(createBurstState(0, 1), 0, {
      intervalMs: 0,
      burstSize: 1,
      recoveryMs: 100,
    });
    expect(first.fired).toBe(true);

    const second = advanceBurst(first.state, 0, {
      intervalMs: 0,
      burstSize: 1,
      recoveryMs: 100,
    });
    expect(second.fired).toBe(false);
    expect(second.reloading).toBe(true);
  });

  it('converte rpm em intervalo e cai em fallback para rpm inválido', () => {
    expect(burstIntervalMs(500)).toBe(120);
    expect(burstIntervalMs(120)).toBe(500);
    expect(burstIntervalMs(0)).toBe(60000);
    expect(burstIntervalMs(Number.NaN)).toBe(60000);
  });
});

describe('aimAngleDeg', () => {
  it('aponta nos quatro quadrantes com normalização', () => {
    expect(aimAngleDeg({ x: 0, y: 0 }, { x: 10, y: 0 })).toBe(0);
    expect(aimAngleDeg({ x: 0, y: 0 }, { x: 0, y: 10 })).toBe(90);
    expect(aimAngleDeg({ x: 0, y: 0 }, { x: -10, y: 0 })).toBe(180);
    expect(aimAngleDeg({ x: 0, y: 0 }, { x: 0, y: -10 })).toBe(-90);
  });
});

describe('WP1.2 — detecção e agressão por fase de perigo', () => {
  it('multiplica o raio de detecção pela fase (fase 1 = base)', () => {
    expect(detectionRangeForPhase(500, 1)).toBe(500);
    expect(detectionRangeForPhase(500, 2)).toBeCloseTo(560, 6);
    expect(detectionRangeForPhase(500, 3)).toBeCloseTo(625, 6);
  });

  it('fase inválida cai na base e entradas ruins não explodem', () => {
    expect(detectionRangeForPhase(500, 0)).toBe(500);
    expect(detectionRangeForPhase(500, undefined)).toBe(500);
    expect(detectionRangeForPhase(Number.NaN, 3)).toBe(0);
    expect(detectionRangeForPhase(-20, 3)).toBe(0);
  });

  it('aumenta a agressão de patrulha/investigação/aproximação', () => {
    expect(aggressionFactorForPhase(1)).toBe(1);
    expect(aggressionFactorForPhase(2)).toBeCloseTo(1.08, 6);
    expect(aggressionFactorForPhase(3)).toBeCloseTo(1.2, 6);
    expect(aggressionFactorForPhase('3')).toBe(1);
  });

  it('permite que um alvo antes fora de alcance seja detectado na fase 3', () => {
    const narrow: AiObserver = { ...observer, range: detectionRangeForPhase(400, 1) };
    const wide: AiObserver = {
      ...observer,
      range: detectionRangeForPhase(400, 3),
    };
    const target = candidate('player', 'player', 450);

    expect(selectTarget(narrow, [target])).toBeNull();
    expect(selectTarget(wide, [target])?.id).toBe('player');
  });
});
