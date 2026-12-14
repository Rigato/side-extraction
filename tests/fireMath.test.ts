import { describe, expect, it } from 'vitest';
import { GRENADE_EXPLOSION } from '../src/shared/explosionMath';
import {
  BARREL_EXPLOSION,
  BARREL_HP,
  FIRE_DAMAGE_SPEC,
  FIRE_TUNING,
  barrelsInChainRange,
  chainDelayMs,
  fireAnimationFrame,
  fireDamageAt,
  fireDamageToPoint,
  fireLifecycleAlpha,
  fireLightPulse,
  fireSpreadRadiusForPool,
  fireTickCount,
  fireZoneDistance,
  flameDensity,
  hashSeed,
  oilBurnDurationMs,
  oilIgnitionDelayMs,
  withinRadius,
} from '../src/shared/fireMath';

const SEEDS = Array.from({ length: 200 }, (_value, index) => index * 7919 + 13);

describe('fireMath — dano radial do fogo', () => {
  it('cai linearmente do centro até zero no raio', () => {
    expect(fireDamageAt(0)).toBe(FIRE_DAMAGE_SPEC.tickDamage);
    expect(fireDamageAt(FIRE_DAMAGE_SPEC.radiusPx / 2)).toBeCloseTo(
      FIRE_DAMAGE_SPEC.tickDamage / 2,
      10,
    );
    expect(fireDamageAt(FIRE_DAMAGE_SPEC.radiusPx)).toBe(0);
    expect(fireDamageAt(FIRE_DAMAGE_SPEC.radiusPx + 50)).toBe(0);
    expect(fireDamageAt(-10)).toBe(FIRE_DAMAGE_SPEC.tickDamage);
  });

  it('é null-safe para NaN/infinito e spec inválida', () => {
    expect(fireDamageAt(Number.NaN)).toBe(0);
    expect(fireDamageAt(Number.POSITIVE_INFINITY)).toBe(0);
    expect(fireDamageAt(10, { tickDamage: 0, radiusPx: 10, verticalTolerancePx: 0 })).toBe(0);
    expect(fireDamageAt(10, { tickDamage: 5, radiusPx: 0, verticalTolerancePx: 0 })).toBe(0);
    expect(fireDamageAt(10, { tickDamage: Number.NaN, radiusPx: 10, verticalTolerancePx: 0 })).toBe(0);
  });

  it('respeita a banda vertical (plataforma acima não queima)', () => {
    const zone = { x: 200, y: 480, radiusPx: 84 };

    expect(fireZoneDistance(zone, { x: 200, y: 455 })).toBe(0);
    expect(fireZoneDistance(zone, { x: 240, y: 460 })).toBe(40);
    // Laje 48 px acima: centro do corpo fica 73 px acima do piso.
    expect(fireZoneDistance(zone, { x: 240, y: 407 })).toBeNull();
    expect(fireDamageToPoint(zone, { x: 240, y: 407 })).toBe(0);
    expect(fireDamageToPoint(zone, { x: 240, y: 460 })).toBeGreaterThan(0);
  });
});

describe('fireMath — ticks', () => {
  it('consome ticks inteiros e preserva o resto (frames longos)', () => {
    expect(fireTickCount(0)).toEqual({ ticks: 0, remainderMs: 0 });
    expect(fireTickCount(FIRE_TUNING.tickMs - 1)).toEqual({
      ticks: 0,
      remainderMs: FIRE_TUNING.tickMs - 1,
    });
    expect(fireTickCount(FIRE_TUNING.tickMs + 17)).toEqual({
      ticks: 1,
      remainderMs: 17,
    });
    expect(fireTickCount(FIRE_TUNING.tickMs * 3.5)).toEqual({
      ticks: 3,
      remainderMs: FIRE_TUNING.tickMs / 2,
    });
  });

  it('usa tick maior que a janela de invulnerabilidade do jogador', () => {
    // Player: PLAYER_COMBAT.invulnerabilityMs = 400.
    expect(FIRE_TUNING.tickMs).toBeGreaterThan(400);
  });

  it('é robusto a valores não finitos', () => {
    expect(fireTickCount(Number.NaN)).toEqual({ ticks: 0, remainderMs: 0 });
    expect(fireTickCount(1000, 0)).toEqual({ ticks: 0, remainderMs: 0 });
  });
});

describe('fireMath — ciclo de vida e chamas', () => {
  it('fade de vida sobe no nascimento, fica cheio e cai no fim', () => {
    expect(fireLifecycleAlpha(10_000, 10_000)).toBe(0);
    expect(fireLifecycleAlpha(9_700, 10_000)).toBeCloseTo(0.5, 10);
    expect(fireLifecycleAlpha(5_000, 10_000)).toBe(1);
    expect(fireLifecycleAlpha(300, 10_000)).toBeCloseTo(0.5, 10);
    expect(fireLifecycleAlpha(0, 10_000)).toBe(0);
    expect(fireLifecycleAlpha(-1, 10_000)).toBe(0);
    expect(fireLifecycleAlpha(Number.NaN, 10_000)).toBe(0);
  });

  it('o pulso de luz fica em [1 - oscilação, 1] e é determinístico', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      for (let ms = 0; ms < 3000; ms += 97) {
        const pulse = fireLightPulse(seed, ms);
        expect(pulse).toBeGreaterThanOrEqual(1 - FIRE_TUNING.lightOscillation - 1e-9);
        expect(pulse).toBeLessThanOrEqual(1);
        expect(fireLightPulse(seed, ms)).toBe(pulse);
      }
    }

    const a = fireLightPulse(7, 100);
    const b = fireLightPulse(7, 400);
    expect(a).not.toBe(b);
  });

  it('anima fx_fire_1..3 em loop determinístico', () => {
    const frames = new Set<number>();
    for (let ms = 0; ms < 1000; ms += FIRE_TUNING.fireFrameMs) {
      const frame = fireAnimationFrame(42, ms, 3);
      expect(frame).toBeGreaterThanOrEqual(0);
      expect(frame).toBeLessThan(3);
      frames.add(frame);
      expect(fireAnimationFrame(42, ms, 3)).toBe(frame);
    }
    expect(frames.size).toBe(3);
    expect(fireAnimationFrame(42, 123, 1)).toBe(0);
  });

  it('densidade de partículas cresce com o raio e satura', () => {
    expect(flameDensity(0)).toBe(1);
    expect(flameDensity(24)).toBe(1);
    expect(flameDensity(84)).toBeGreaterThan(flameDensity(48));
    expect(flameDensity(10_000)).toBe(8);
    expect(flameDensity(Number.NaN)).toBe(1);
  });
});

describe('fireMath — óleo, cadeia e raios', () => {
  it('duração da poça fica em 6–8 s e é estável pela seed', () => {
    for (const seed of SEEDS) {
      const duration = oilBurnDurationMs(seed);
      expect(duration).toBeGreaterThanOrEqual(6000);
      expect(duration).toBeLessThanOrEqual(8000);
      expect(oilBurnDurationMs(seed)).toBe(duration);
    }
  });

  it('atraso de ignição fica em 80–160 ms', () => {
    for (const seed of SEEDS) {
      const delay = oilIgnitionDelayMs(seed);
      expect(delay).toBeGreaterThanOrEqual(80);
      expect(delay).toBeLessThanOrEqual(160);
    }
  });

  it('cadeia entre barris atrasa 180–250 ms, determinística por seed/índice', () => {
    for (const seed of SEEDS) {
      for (let index = 0; index < 4; index += 1) {
        const delay = chainDelayMs(seed, index);
        expect(delay).toBeGreaterThanOrEqual(FIRE_TUNING.chainMinDelayMs);
        expect(delay).toBeLessThanOrEqual(FIRE_TUNING.chainMaxDelayMs);
        expect(chainDelayMs(seed, index)).toBe(delay);
      }
    }

    const variants = new Set<number>();
    for (const seed of SEEDS) {
      variants.add(chainDelayMs(seed, 0));
    }
    expect(variants.size).toBeGreaterThan(1);
  });

  it('raio de fogo da poça acompanha a largura e satura em 96 px', () => {
    expect(fireSpreadRadiusForPool(64)).toBe(40);
    expect(fireSpreadRadiusForPool(10)).toBe(36);
    expect(fireSpreadRadiusForPool(500)).toBe(96);
    expect(fireSpreadRadiusForPool(Number.NaN)).toBe(36);
  });

  it('barrelsInChainRange devolve apenas os vizinhos dentro do raio', () => {
    const barrels = [
      { id: 'a', center: { x: 0, y: 0 } },
      { id: 'b', center: { x: 100, y: 0 } },
      { id: 'c', center: { x: 400, y: 0 } },
    ];

    expect(barrelsInChainRange({ x: 0, y: 0 }, barrels)).toEqual(['a', 'b']);
    expect(barrelsInChainRange({ x: 0, y: 0 }, barrels, 50)).toEqual(['a']);
    expect(withinRadius({ x: 0, y: 0 }, { x: 3, y: 4 }, 5)).toBe(true);
    expect(withinRadius({ x: 0, y: 0 }, { x: 3, y: 4 }, 4.9)).toBe(false);
  });

  it('hashSeed é estável e sensível à seed', () => {
    expect(hashSeed(42)).toBe(hashSeed(42));
    expect(hashSeed(42)).not.toBe(hashSeed(43));
    expect(Number.isInteger(hashSeed(42))).toBe(true);
    expect(hashSeed(Number.NaN)).toBe(hashSeed(0));
  });
});

describe('fireMath — balanceamento do barril', () => {
  it('a explosão do barril é MENOR que a granada', () => {
    expect(BARREL_EXPLOSION.damage).toBeGreaterThan(0);
    expect(BARREL_EXPLOSION.damage).toBeLessThan(GRENADE_EXPLOSION.damage);
    expect(BARREL_EXPLOSION.radiusPx).toBeLessThan(GRENADE_EXPLOSION.radiusPx);
  });

  it('HP do barril cai em 2 tiros de pistola (16) e 1 explosão próxima', () => {
    expect(BARREL_HP).toBeGreaterThanOrEqual(16);
    expect(BARREL_HP).toBeLessThanOrEqual(48);
    expect(BARREL_HP - 16 * 2).toBeLessThanOrEqual(0);
    expect(BARREL_EXPLOSION.damage).toBeGreaterThanOrEqual(BARREL_HP);
  });
});
