/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { gameBus } from '../src/shared/gameBus';
import { StatePublisher } from '../src/game/systems/StatePublisher';
import {
  canAffordNormalJump,
  FALL_GRAVITY_MULTIPLIER,
  INITIAL_STAMINA_STATE,
  isSprintBlockedByWeight,
  resolveFallGravityMultiplier,
  resolveStaminaRegenMultiplier,
  SPRINT_WEIGHT_BLOCK_RATIO,
  STAMINA,
  advanceStamina,
  type AdvanceStaminaInput,
  type StaminaState,
} from '../src/game/systems/locomotionMath';

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

function staminaState(
  value: number,
  exhausted = false,
  regenDelayMs = 0,
): StaminaState {
  return { value, exhausted, regenDelayMs };
}

function step(overrides: Partial<AdvanceStaminaInput> = {}): StaminaState {
  return advanceStamina({
    state: INITIAL_STAMINA_STATE,
    deltaMs: 16,
    weightRatio: 0.2,
    sprinting: false,
    ...overrides,
  });
}

/* -------------------------------------------------------------------------- */
/* Constantes e ganhos por faixa de peso                                       */
/* -------------------------------------------------------------------------- */

describe('STAMINA — constantes P5.2', () => {
  it('define max 100, dreno 26/s, delay 600 ms, regen 22/s, histerese 15 e custo 12', () => {
    expect(STAMINA).toEqual({
      max: 100,
      sprintDrainPerSecond: 26,
      regenDelayMs: 600,
      baseRegenPerSecond: 22,
      exhaustionRecoveryThreshold: 15,
      jumpCost: 12,
    });
    expect(SPRINT_WEIGHT_BLOCK_RATIO).toBe(0.95);
    expect(FALL_GRAVITY_MULTIPLIER).toBe(1.25);
    expect(INITIAL_STAMINA_STATE).toEqual({
      value: 100,
      exhausted: false,
      regenDelayMs: 0,
    });
  });

  it('resolveStaminaRegenMultiplier respeita todos os limites e vizinhanças', () => {
    // < 0.50 → 1.00× (22,0 /s)
    expect(resolveStaminaRegenMultiplier(0)).toBe(1);
    expect(resolveStaminaRegenMultiplier(0.2)).toBe(1);
    expect(resolveStaminaRegenMultiplier(0.4999)).toBe(1);
    // exatamente 0.50 → 0.70× (15,4 /s); faixa 0.50–<0.75
    expect(resolveStaminaRegenMultiplier(0.5)).toBe(0.7);
    expect(resolveStaminaRegenMultiplier(0.7499)).toBe(0.7);
    // exatamente 0.75 → 0.45× (9,9 /s); faixa 0.75–<0.90
    expect(resolveStaminaRegenMultiplier(0.75)).toBe(0.45);
    expect(resolveStaminaRegenMultiplier(0.8999)).toBe(0.45);
    // exatamente 0.90 → 0.25× (5,5 /s); faixa 0.90–<0.95
    expect(resolveStaminaRegenMultiplier(0.9)).toBe(0.25);
    expect(resolveStaminaRegenMultiplier(0.9499)).toBe(0.25);
    // exatamente 0.95 → 0.15× (3,3 /s), inclusive acima
    expect(resolveStaminaRegenMultiplier(0.95)).toBe(0.15);
    expect(resolveStaminaRegenMultiplier(1)).toBe(0.15);
    expect(resolveStaminaRegenMultiplier(1.2)).toBe(0.15);

    // Entrada inválida é tratada como peso leve (recuperação cheia).
    expect(resolveStaminaRegenMultiplier(Number.NaN)).toBe(1);
  });

  it('isSprintBlockedByWeight libera abaixo de 0.95 e bloqueia em 0.95+', () => {
    expect(isSprintBlockedByWeight(0)).toBe(false);
    expect(isSprintBlockedByWeight(0.5)).toBe(false);
    expect(isSprintBlockedByWeight(0.8)).toBe(false);
    expect(isSprintBlockedByWeight(0.949999)).toBe(false);
    expect(isSprintBlockedByWeight(0.95)).toBe(true);
    expect(isSprintBlockedByWeight(0.96)).toBe(true);
    expect(isSprintBlockedByWeight(1.2)).toBe(true);
    expect(isSprintBlockedByWeight(Number.NaN)).toBe(false);
  });

  it('resolveFallGravityMultiplier dá 1.25× caindo e 1× subindo/parado', () => {
    expect(resolveFallGravityMultiplier(0.0001)).toBe(1.25);
    expect(resolveFallGravityMultiplier(50)).toBe(1.25);
    expect(resolveFallGravityMultiplier(1400)).toBe(1.25);
    expect(resolveFallGravityMultiplier(0)).toBe(1);
    expect(resolveFallGravityMultiplier(-0.0001)).toBe(1);
    expect(resolveFallGravityMultiplier(-770)).toBe(1);
    expect(resolveFallGravityMultiplier(Number.NaN)).toBe(1);
    expect(resolveFallGravityMultiplier(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('canAffordNormalJump exige pelo menos 12 de estamina', () => {
    expect(canAffordNormalJump(0)).toBe(false);
    expect(canAffordNormalJump(11.9)).toBe(false);
    expect(canAffordNormalJump(Number.NaN)).toBe(false);
    expect(canAffordNormalJump(12)).toBe(true);
    expect(canAffordNormalJump(42)).toBe(true);
    expect(canAffordNormalJump(100)).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* avanço da estamina                                                          */
/* -------------------------------------------------------------------------- */

describe('advanceStamina — dreno, delay e regeneração', () => {
  it('drena 26/s quando sprinta no chão e reinicia o delay de 600 ms', () => {
    const result = step({ state: staminaState(100), deltaMs: 1000, sprinting: true });
    expect(result.value).toBeCloseTo(74, 6);
    expect(result.regenDelayMs).toBe(600);
    expect(result.exhausted).toBe(false);

    const halfSecond = step({
      state: staminaState(100),
      deltaMs: 500,
      sprinting: true,
    });
    expect(halfSecond.value).toBeCloseTo(87, 6);
  });

  it('não drena parado nem fora do chão (sprinting=false); consome o delay', () => {
    // O LocomotionSystem só passa `sprinting` quando há movimento no chão.
    const airborne = step({
      state: staminaState(50, false, 600),
      deltaMs: 300,
      sprinting: false,
    });
    expect(airborne.value).toBe(50);
    expect(airborne.regenDelayMs).toBe(300);

    const idle = step({ state: staminaState(50), deltaMs: 1000, sprinting: false });
    expect(idle.value).toBeGreaterThan(50); // regenera, nunca drena
    expect(idle.regenDelayMs).toBe(0);
  });

  it('espera os 600 ms completos antes de regenerar (sem regeneração antecipada)', () => {
    const afterSprint = step({
      state: staminaState(100),
      deltaMs: 1000,
      sprinting: true,
    });
    expect(afterSprint.regenDelayMs).toBe(600);

    const stillWaiting = advanceStamina({
      state: afterSprint,
      deltaMs: 500,
      weightRatio: 0.2,
      sprinting: false,
    });
    expect(stillWaiting.value).toBeCloseTo(74, 6);
    expect(stillWaiting.regenDelayMs).toBe(100);

    // O delay exato é consumido; o regen só vale para o tempo excedente.
    const justEnded = advanceStamina({
      state: stillWaiting,
      deltaMs: 100,
      weightRatio: 0.2,
      sprinting: false,
    });
    expect(justEnded.value).toBeCloseTo(74, 6);
    expect(justEnded.regenDelayMs).toBe(0);

    const regenerating = advanceStamina({
      state: justEnded,
      deltaMs: 1000,
      weightRatio: 0.2,
      sprinting: false,
    });
    expect(regenerating.value).toBeCloseTo(96, 6);
  });

  it('regenera 22/s × multiplicador de peso nas cinco faixas', () => {
    const cases = [
      { ratio: 0.2, rate: 22.0 }, // leve: 1.00×
      { ratio: 0.6, rate: 15.4 }, // 0.50–<0.75: 0.70×
      { ratio: 0.8, rate: 9.9 }, // 0.75–<0.90: 0.45×
      { ratio: 0.92, rate: 5.5 }, // 0.90–<0.95: 0.25×
      { ratio: 0.97, rate: 3.3 }, // >=0.95: 0.15×
    ];

    for (const { ratio, rate } of cases) {
      const result = advanceStamina({
        state: staminaState(50),
        deltaMs: 1000,
        weightRatio: ratio,
        sprinting: false,
      });
      expect(result.value).toBeCloseTo(50 + rate, 6);
      expect(result.regenDelayMs).toBe(0);
    }
  });

  it('mantém a estamina clampada em 0..100', () => {
    const capped = step({ state: staminaState(99), deltaMs: 1000 });
    expect(capped.value).toBe(100);

    const floored = step({ state: staminaState(5), deltaMs: 500, sprinting: true });
    expect(floored.value).toBe(0);
    expect(floored.exhausted).toBe(true);

    // Valores inválidos entram zerados (não quebram o contrato) e voltam a
    // regenerar no frame seguinte, evitando softlock de travessia.
    const invalid = step({ state: staminaState(Number.NaN), deltaMs: 0 });
    expect(invalid.value).toBe(0);
    expect(invalid.exhausted).toBe(true);

    const recovering = advanceStamina({
      state: invalid,
      deltaMs: 100,
      weightRatio: 0.2,
      sprinting: false,
    });
    expect(recovering.value).toBeGreaterThan(0);
    expect(recovering.value).toBeLessThanOrEqual(100);
  });
});

describe('advanceStamina — exaustão com histerese (15)', () => {
  it('marca exausto ao chegar em 0 e libera somente ao recuperar 15', () => {
    // 600 ms de regen leve = 13,2 → ainda exausto.
    const almost = advanceStamina({
      state: staminaState(0, true, 0),
      deltaMs: 600,
      weightRatio: 0.2,
      sprinting: false,
    });
    expect(almost.value).toBeCloseTo(13.2, 6);
    expect(almost.exhausted).toBe(true);

    // +100 ms = 15,4 → histerese libera.
    const recovered = advanceStamina({
      state: almost,
      deltaMs: 100,
      weightRatio: 0.2,
      sprinting: false,
    });
    expect(recovered.value).toBeCloseTo(15.4, 6);
    expect(recovered.exhausted).toBe(false);
  });

  it('em 14.9 continua exausto; em exatamente 15 libera', () => {
    const below = step({ state: staminaState(14.9, true), deltaMs: 0 });
    expect(below.value).toBe(14.9);
    expect(below.exhausted).toBe(true);

    const threshold = step({ state: staminaState(15, true), deltaMs: 0 });
    expect(threshold.value).toBe(15);
    expect(threshold.exhausted).toBe(false);
  });

  it('estamina 0 bloqueia sprint mesmo sem marcação prévia de exaustão', () => {
    const result = step({ state: staminaState(0, false), deltaMs: 0 });
    expect(result.value).toBe(0);
    expect(result.exhausted).toBe(true);
  });
});

describe('advanceStamina — custo de 12 por pulo normal', () => {
  it('desconta 12 e reinicia o delay de 600 ms', () => {
    const jumped = step({ state: staminaState(100), jump: true });
    expect(jumped.value).toBe(88);
    expect(jumped.regenDelayMs).toBe(600);
    expect(jumped.exhausted).toBe(false);

    const refused = step({ state: staminaState(11.9), jump: true });
    expect(refused.value).toBe(0);
    expect(refused.exhausted).toBe(true);
  });

  it('soma pulo e dreno de sprint no mesmo frame', () => {
    const both = advanceStamina({
      state: staminaState(100),
      deltaMs: 1000,
      weightRatio: 0.2,
      sprinting: true,
      jump: true,
    });
    expect(both.value).toBeCloseTo(62, 6); // 100 − 12 − 26
    expect(both.regenDelayMs).toBe(600);
  });

  it('pulo não regenera no frame em que é executado', () => {
    const jumped = step({ state: staminaState(50, false, 0), jump: true });
    expect(jumped.value).toBe(38);
    expect(jumped.regenDelayMs).toBe(600);
  });
});

/* -------------------------------------------------------------------------- */
/* Estado publicado (StatePublisher)                                           */
/* -------------------------------------------------------------------------- */

describe('StatePublisher — estamina real no snapshot', () => {
  afterEach(() => {
    gameBus.clear();
  });

  it('publica stamina/maxStamina e weightRatio fornecidos pelos providers', () => {
    type SceneArg = ConstructorParameters<typeof StatePublisher>[0];
    type PlayerArg = ConstructorParameters<typeof StatePublisher>[1];

    const scene = {
      game: { loop: { actualFps: 60 } },
    } as unknown as SceneArg;
    const player = {
      arcadeBody: { velocity: { x: 0, y: 0 } },
      x: 0,
      y: 0,
      grounded: true,
      crouching: false,
      facing: 1,
      aimAngle: 0,
      weightRatio: 0.8,
    } as unknown as PlayerArg;

    const publisher = new StatePublisher(scene, player, () => 'idle', {
      stamina: () => 42,
      maxStamina: () => 100,
      status: () => 'active',
    });
    publisher.publish();

    const snapshot = gameBus.getSnapshot();
    expect(snapshot).not.toBeNull();
    expect(snapshot?.run.stamina).toBe(42);
    expect(snapshot?.run.maxStamina).toBe(100);
    expect(snapshot?.player.weightRatio).toBe(0.8);
    expect(snapshot?.run.status).toBe('active');
  });

  it('mantém o fallback 100/100 quando os providers não existem', () => {
    type SceneArg = ConstructorParameters<typeof StatePublisher>[0];
    type PlayerArg = ConstructorParameters<typeof StatePublisher>[1];

    const scene = {
      game: { loop: { actualFps: 60 } },
    } as unknown as SceneArg;
    const player = {
      arcadeBody: { velocity: { x: 0, y: 0 } },
      x: 0,
      y: 0,
      grounded: true,
      crouching: false,
      facing: 1,
      aimAngle: 0,
      weightRatio: 0.2,
    } as unknown as PlayerArg;

    new StatePublisher(scene, player, () => 'idle').publish();
    expect(gameBus.getSnapshot()?.run.stamina).toBe(100);
    expect(gameBus.getSnapshot()?.run.maxStamina).toBe(100);
  });
});

/* -------------------------------------------------------------------------- */
/* Constantes de LocomotionSystem (o módulo depende de Phaser/DOM em runtime)  */
/* -------------------------------------------------------------------------- */

describe('LOCOMOTION — constantes e wiring de sprint/queda', () => {
  // Importar LocomotionSystem em Node/jsdom exige canvas de Phaser; verificamos
  // os literais no fonte para travar o contrato de movimento da P5.2.
  const source = readFileSync(
    new URL('../src/game/systems/LocomotionSystem.ts', import.meta.url),
    'utf8',
  );

  it('usa walk 270, sprint 414, alias run 270 e pulo -770', () => {
    expect(source).toMatch(/walkSpeed:\s*270\b/);
    expect(source).toMatch(/sprintSpeed:\s*414\b/);
    expect(source).toMatch(/runSpeed:\s*270\b/);
    expect(source).toMatch(/jumpVelocity:\s*-770\b/);
    expect(source).toMatch(/crouchSpeedMultiplier:\s*0\.5\b/);
  });

  it('deriva as constantes de estamina/gravidade de locomotionMath', () => {
    expect(source).toMatch(/fallGravityMultiplier:\s*FALL_GRAVITY_MULTIPLIER\b/);
    expect(source).toMatch(/staminaDrainPerSecond:\s*STAMINA\.sprintDrainPerSecond\b/);
    expect(source).toMatch(/staminaRegenDelayMs:\s*STAMINA\.regenDelayMs\b/);
    expect(source).toMatch(/staminaRegenPerSecond:\s*STAMINA\.baseRegenPerSecond\b/);
    expect(source).toMatch(/jumpStaminaCost:\s*STAMINA\.jumpCost\b/);
  });

  it('liga SHIFT/L3 ao sprint e aplica a gravidade extra apenas na queda', () => {
    expect(source).toMatch(/sprint:\s*Phaser\.Input\.Keyboard\.KeyCodes\.SHIFT\b/);
    expect(source).toContain('pad?.sprint');
    expect(source).toContain('sprinting && grounded');
    expect(source).toContain('this.worldGravityY * (multiplier - 1)');
    expect(source).toContain('body.setGravityY(extra)');
    expect(source).toContain('getStamina()');
    expect(source).toContain('getMaxStamina()');
    expect(source).toContain('isSprintBlocked()');
  });
});
