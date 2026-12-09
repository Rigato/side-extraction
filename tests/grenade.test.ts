/**
 * Onda 2C — física da granada (D3). Tudo roda em Vitest/node: a entidade
 * não importa Phaser e o visual é injetado como interface.
 */
import { describe, expect, it } from 'vitest';
import {
  grenadeCollision,
  grenadeLaunchAngleDeg,
  Grenade,
  GRENADE_BODY_RADIUS_PX,
  type GrenadeVisual,
} from '../src/game/entities/Grenade';
import { GRENADE_DEF, GRENADE_THROW } from '../src/shared/weapons';

describe('grenadeLaunchAngleDeg', () => {
  it('usa a elevação entre os limites do contrato', () => {
    expect(grenadeLaunchAngleDeg({ x: 0, y: 0 }, { x: 100, y: -100 })).toBeCloseTo(-45);
    expect(grenadeLaunchAngleDeg({ x: 0, y: 0 }, { x: 100, y: 0 })).toBeCloseTo(0);
  });

  it('limita a elevação aos ângulos de GRENADE_THROW', () => {
    expect(grenadeLaunchAngleDeg({ x: 0, y: 0 }, { x: 1, y: -1000 })).toBeCloseTo(
      GRENADE_THROW.minAngleDeg,
    );
    expect(grenadeLaunchAngleDeg({ x: 0, y: 0 }, { x: 100, y: 1000 })).toBeCloseTo(
      GRENADE_THROW.maxAngleDeg,
    );
  });

  it('espelha a elevação ao mirar para a esquerda', () => {
    expect(grenadeLaunchAngleDeg({ x: 0, y: 0 }, { x: -100, y: -100 })).toBeCloseTo(225);
    expect(grenadeLaunchAngleDeg({ x: 0, y: 0 }, { x: -100, y: 0 })).toBeCloseTo(180);
  });

  it('nunca produz NaN com alvo na mesma coluna ou valores não finitos', () => {
    expect(Number.isFinite(grenadeLaunchAngleDeg({ x: 0, y: 0 }, { x: 0, y: -100 }))).toBe(
      true,
    );
    expect(
      Number.isFinite(
        grenadeLaunchAngleDeg({ x: 0, y: 0 }, { x: Number.NaN, y: Number.NaN }),
      ),
    ).toBe(true);
  });
});

describe('grenadeCollision', () => {
  const solid = { x: 10, y: 20, width: 40, height: 40 };

  it('não colide quando separado', () => {
    expect(grenadeCollision({ x: 0, y: 0 }, GRENADE_BODY_RADIUS_PX, solid)).toBeNull();
  });

  it('resolve pelo eixo de menor sobreposição (topo e lateral)', () => {
    expect(grenadeCollision({ x: 30, y: 15 }, GRENADE_BODY_RADIUS_PX, solid)).toEqual({
      normal: { x: 0, y: -1 },
      depth: 2,
    });
    expect(grenadeCollision({ x: 4, y: 40 }, GRENADE_BODY_RADIUS_PX, solid)).toEqual({
      normal: { x: -1, y: 0 },
      depth: 1,
    });
  });

  it('aceita raio zero e trata raio não finito como zero', () => {
    const inside = { normal: { x: 0, y: -1 }, depth: 0 };
    expect(grenadeCollision({ x: 30, y: 25 }, 0, solid)).toEqual(inside);
    expect(grenadeCollision({ x: 30, y: 25 }, Number.NaN, solid)).toEqual(inside);
  });
});

class RecordingVisual implements GrenadeVisual {
  visible = false;
  destroyed = false;
  positions: { x: number; y: number }[] = [];

  setPosition(x: number, y: number): void {
    this.positions.push({ x, y });
  }
  setRotation(): void {}
  setVisible(visible: boolean): void {
    this.visible = visible;
  }
  setActive(): void {}
  destroy(): void {
    this.destroyed = true;
  }
}

describe('Grenade — voo, quiciamento e fusível', () => {
  it('arremessa com velocidade de GRENADE_THROW e fusível de GRENADE_DEF', () => {
    const grenade = new Grenade(7);
    grenade.throwGrenade({ x: 12, y: 34, aimX: 512, aimY: 34 });

    expect(grenade.id).toBe(7);
    expect(grenade.active).toBe(true);
    expect(grenade.x).toBe(12);
    expect(grenade.y).toBe(34);
    expect(grenade.velocityX).toBeCloseTo(GRENADE_THROW.speedPxPerSec);
    expect(grenade.velocityY).toBeCloseTo(0);
    expect(grenade.remainingFuseMs).toBe(GRENADE_DEF.fuseMs);
  });

  it('detona exatamente quando o fusível zera, sem depender de Math.random', () => {
    const grenade = new Grenade();
    grenade.throwGrenade({ x: 0, y: 0, aimX: 100, aimY: 0, fuseMs: 100 });

    const early = grenade.advance(99, []);
    expect(early.detonated).toBe(false);
    const final = grenade.advance(1, []);
    expect(final.detonated).toBe(true);
    expect(grenade.active).toBe(false);
    expect(grenade.remainingFuseMs).toBe(0);
  });

  it('quica no piso e não tuneliza com passos grandes', () => {
    const grenade = new Grenade();
    grenade.throwGrenade({ x: 0, y: 0, aimX: 300, aimY: 0, fuseMs: 5000 });
    const floor = { x: -1000, y: 100, width: 2000, height: 50 };

    let bounces = 0;
    for (let index = 0; index < 120; index += 1) {
      const step = grenade.advance(16, [floor]);
      if (step.bounced) {
        bounces += 1;
      }
      expect(grenade.y).toBeLessThanOrEqual(100);
    }

    expect(bounces).toBeGreaterThan(0);
    expect(grenade.x).toBeGreaterThan(0);
    expect(grenade.active).toBe(true);
  });

  it('é determinístico para a mesma sequência de passos', () => {
    const run = (): { x: number; y: number }[] => {
      const grenade = new Grenade();
      grenade.throwGrenade({ x: 0, y: 0, aimX: 200, aimY: -150, fuseMs: 2000 });
      const solids = [{ x: 120, y: 60, width: 20, height: 20 }];
      const trace: { x: number; y: number }[] = [];
      for (let index = 0; index < 80; index += 1) {
        grenade.advance(13, solids);
        trace.push({ x: grenade.x, y: grenade.y });
      }
      return trace;
    };

    expect(run()).toEqual(run());
  });

  it('sincroniza e libera o visual injetado', () => {
    const visual = new RecordingVisual();
    const grenade = new Grenade();
    grenade.throwGrenade({ x: 3, y: 4, aimX: 50, aimY: 50, fuseMs: 10, visual });

    expect(visual.visible).toBe(true);
    expect(visual.positions[0]).toEqual({ x: 3, y: 4 });

    grenade.advance(10, []);
    expect(visual.visible).toBe(false);
    grenade.disposeVisual();
    expect(visual.destroyed).toBe(true);
  });
});
