import { describe, expect, it, vi } from 'vitest';
import {
  ambientDarknessAlpha,
  ambientFogRangeScale,
} from '../src/shared/ambientLightingMath';
import type { SectorSolid } from '../src/shared/sector';
import {
  EMISSIVE_COLORS,
  FOG_TUNING,
  LIGHTING_TUNING,
  V04_LANTERN_CONE_HALF_ANGLE_DEG,
  V04_LANTERN_CONE_RANGE_PX,
} from '../src/game/systems/lightingTuning';
import {
  FogOfWarSystem,
  raycastDistance,
  visionBlockersFromSector,
  type FogBlocker,
  type FogTarget,
} from '../src/game/systems/FogOfWarSystem';

const wall: FogBlocker = { x: 100, y: -100, width: 20, height: 200, tile: 'wall' };
const platform: FogBlocker = { x: 0, y: 50, width: 400, height: 8, tile: 'metal' };
const vaultDoor: FogBlocker = {
  x: 200,
  y: -100,
  width: 20,
  height: 200,
  tile: 'vault_door',
};

function target(
  id: string,
  x: number,
  y = 0,
  overrides: Partial<FogTarget> = {},
): FogTarget {
  return { id, x, y, ...overrides };
}

describe('tuning da v0.4/D2', () => {
  it('mantém o cone da lanterna coerente com o contrato de visibilityMath', () => {
    expect(V04_LANTERN_CONE_HALF_ANGLE_DEG).toBe(32);
    expect(V04_LANTERN_CONE_RANGE_PX).toBe(640);
    expect(LIGHTING_TUNING.coneHalfAngleDeg).toBe(V04_LANTERN_CONE_HALF_ANGLE_DEG);
    expect(LIGHTING_TUNING.coneRangePx).toBe(V04_LANTERN_CONE_RANGE_PX);
    expect(FOG_TUNING.halfAngleDeg).toBe(V04_LANTERN_CONE_HALF_ANGLE_DEG);
    expect(FOG_TUNING.rangePx).toBe(V04_LANTERN_CONE_RANGE_PX);
    expect(LIGHTING_TUNING.darknessAlpha).toBeGreaterThan(0.8);
    expect(LIGHTING_TUNING.darknessAlpha).toBeLessThan(1);
    expect(LIGHTING_TUNING.rtScale).toBe(0.5);
    expect(LIGHTING_TUNING.wallPenetrationPx).toBe(6);
    expect(LIGHTING_TUNING.beamAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.fixtureLightRadiusPx).toBeGreaterThan(0);
    expect(EMISSIVE_COLORS.cyan).toBe(0x22d3ee);
    expect(EMISSIVE_COLORS.amber).not.toBe(EMISSIVE_COLORS.red);
    expect(EMISSIVE_COLORS.visorAmber).not.toBe(EMISSIVE_COLORS.visorRed);
  });

  it('orçamento do FoW v2 é mais responsivo e tem percepção próxima', () => {
    expect(FOG_TUNING.recomputeIntervalMs).toBe(50);
    expect(FOG_TUNING.moveEpsilonPx).toBe(8);
    expect(FOG_TUNING.aimEpsilonDeg).toBe(1.5);
    expect(FOG_TUNING.nearRadiusPx).toBe(115);
  });
});

describe('raycastDistance', () => {
  it('devolve a distância até o primeiro opaco, não até o último', () => {
    expect(raycastDistance({ x: 0, y: 0 }, 0, 500, [wall])).toBe(100);
    expect(raycastDistance({ x: 0, y: 0 }, 0, 500, [vaultDoor, wall])).toBe(100);
    expect(raycastDistance({ x: 150, y: 0 }, 180, 500, [wall])).toBe(30);
  });

  it('plataforma metal não bloqueia; porta do cofre bloqueia', () => {
    expect(raycastDistance({ x: 0, y: 70 }, 0, 500, [platform])).toBe(500);
    expect(raycastDistance({ x: 0, y: 0 }, 0, 500, [vaultDoor])).toBe(200);
    expect(raycastDistance({ x: 0, y: 0 }, 0, 500, [platform, vaultDoor])).toBe(
      200,
    );
  });

  it('satura no alcance e trata origem dentro do opaco como distância zero', () => {
    expect(raycastDistance({ x: 0, y: 0 }, 0, 80, [wall])).toBe(80);
    expect(raycastDistance({ x: 110, y: 0 }, 0, 500, [wall])).toBe(0);
    expect(raycastDistance({ x: 0, y: 0 }, 0, 500, [])).toBe(500);
    expect(raycastDistance({ x: 0, y: 0 }, 0, 0, [wall])).toBe(0);
  });
});

describe('visionBlockersFromSector', () => {
  it('respeita kind efetivo e acrescenta a porta do cofre sem mutar o layout', () => {
    const solids: SectorSolid[] = [
      { x: 0, y: 0, width: 48, height: 48, tile: 'wall' },
      { x: 48, y: 0, width: 48, height: 48, tile: 'wall', kind: 'fragile' },
      { x: 96, y: 0, width: 48, height: 8, tile: 'metal' },
    ];

    const blockers = visionBlockersFromSector(solids, {
      id: 'vault',
      roomId: 'vault_1',
      x: 200,
      y: 0,
      width: 24,
      height: 96,
    });

    expect(blockers.map((blocker) => blocker.tile)).toEqual([
      'wall',
      'fragile',
      'metal',
      'vault_door',
    ]);
    expect(solids).toHaveLength(3);
    expect(solids[1]?.kind).toBe('fragile');
    expect(visionBlockersFromSector(solids)).toHaveLength(3);
  });
});

describe('FogOfWarSystem', () => {
  it('oculta alvos atrás de paredes e fora do cone, com callback só na transição', () => {
    const fog = new FogOfWarSystem({ recomputeIntervalMs: 100 });
    const frontVisible = vi.fn();
    const hiddenVisible = vi.fn();

    fog.setBlockers([wall]);
    fog.setTargets([
      target('front', 90, 0, { setVisible: frontVisible }),
      target('behind', 200, 0, { setVisible: hiddenVisible }),
    ]);

    fog.update(16, { x: 0, y: 0 }, 0);

    expect(fog.isVisible('front')).toBe(true);
    expect(fog.isVisible('behind')).toBe(false);
    expect(frontVisible).toHaveBeenCalledTimes(1);
    expect(frontVisible).toHaveBeenCalledWith(true);
    expect(hiddenVisible).not.toHaveBeenCalled();

    // Mesmo estado: nenhum callback redundante (sem alocação por frame).
    fog.update(16, { x: 0, y: 0 }, 0);
    expect(frontVisible).toHaveBeenCalledTimes(1);
  });

  it('plataforma metal deixa o alvo visível, porta do cofre esconde', () => {
    const fog = new FogOfWarSystem();
    fog.setBlockers([platform]);
    fog.setTargets([target('over', 200, 70)]);
    fog.update(16, { x: 0, y: 70 }, 0);
    expect(fog.isVisible('over')).toBe(true);

    fog.setBlockers([vaultDoor]);
    fog.update(16, { x: 0, y: 0 }, 0);
    expect(fog.isVisible('over')).toBe(false);
  });

  it('orçamenta o recompute: mudança pequena espera o intervalo', () => {
    const fog = new FogOfWarSystem({
      recomputeIntervalMs: 100,
      aimEpsilonDeg: 4,
    });
    const spy = vi.fn();
    fog.setTargets([target('edge', 300, 0, { setVisible: spy })]);
    fog.update(16, { x: 0, y: 0 }, 0);
    expect(fog.isVisible('edge')).toBe(true);

    // 1° de mudança está dentro do limiar: o cache ainda vale.
    fog.update(16, { x: 0, y: 0 }, 1);
    expect(fog.isVisible('edge')).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);

    // O intervalo estoura: 170° tira o alvo do cone.
    fog.update(100, { x: 0, y: 0 }, 170);
    expect(fog.isVisible('edge')).toBe(false);
    expect(spy).toHaveBeenCalledWith(false);
  });

  it('reage de imediato a movimento/rotação acima do limiar', () => {
    const fog = new FogOfWarSystem({ recomputeIntervalMs: 1000 });
    fog.setTargets([target('ahead', 300, 0)]);
    fog.update(16, { x: 0, y: 0 }, 0);
    expect(fog.isVisible('ahead')).toBe(true);

    fog.update(16, { x: 0, y: 0 }, 180);
    expect(fog.isVisible('ahead')).toBe(false);
  });

  it('percepção próxima 360° vê alvo colado atrás sem atravessar parede', () => {
    const fog = new FogOfWarSystem({ nearRadiusPx: 115 });
    fog.setTargets([
      target('behind', -40, 0),
      target('behindWall', -80, 0),
      target('far', 300, 0),
    ]);
    fog.setBlockers([{ x: -60, y: -20, width: 10, height: 40, tile: 'wall' }]);
    fog.update(16, { x: 0, y: 0 }, 0);

    expect(fog.isVisible('behind')).toBe(true);
    expect(fog.isVisible('behindWall')).toBe(false);
    expect(fog.isVisible('far')).toBe(true);
  });

  it('nearRadiusPx = 0 desliga a percepção próxima', () => {
    const fog = new FogOfWarSystem({ nearRadiusPx: 0 });
    fog.setTargets([target('behind', -40, 0)]);
    fog.update(16, { x: 0, y: 0 }, 0);
    expect(fog.isVisible('behind')).toBe(false);
  });

  it('inativos ficam ocultos e shutdown é idempotente', () => {
    const fog = new FogOfWarSystem();
    let alive = true;
    const spy = vi.fn();
    const targets = [
      target('enemy', 100, 0, {
        isActive: () => alive,
        setVisible: spy,
      }),
    ];
    fog.setTargets(targets);

    fog.update(16, { x: 0, y: 0 }, 0);
    expect(fog.isVisible('enemy')).toBe(true);
    alive = false;
    fog.setTargets(targets); // força recompute com a mesma lista
    fog.update(16, { x: 0, y: 0 }, 0);
    expect(fog.isVisible('enemy')).toBe(false);
    expect(spy).toHaveBeenLastCalledWith(false);

    fog.shutdown();
    fog.shutdown();
    fog.update(16, { x: 0, y: 0 }, 0);
    expect(fog.isVisible('enemy')).toBe(false);
    expect(fog.getVisibleIds()).toEqual([]);
  });
});

/**
 * WP4.2 — decisão de design do FoW documentada aqui:
 *
 * O brilho ambiente é aplicado SOMENTE ao raio da percepção próxima 360°
 * (`nearRadiusPx * 0.95..1.05`, neutro em 40%). Não mexemos no cone da
 * lanterna (mesmo `halfAngleDeg`/`rangePx` do LightingSystem), nos raycasts de
 * blockers nem na regra de transição de `setVisible`. Assim o que o jogo
 * "vê" continua exatamente igual ao que a renderização ilumina; ajustar a
 * geometria do cone aqui faria a poça de luz e a visibilidade divergirem.
 */
describe('WP4.2 — FoW acompanha a visibilidade ambiente de forma sutil', () => {
  it('curva contínua e monotonicamente crescente nos pontos 0 / 40 / 100', () => {
    expect(ambientFogRangeScale(0)).toBe(0.95);
    expect(ambientFogRangeScale(40)).toBe(1);
    expect(ambientFogRangeScale(100)).toBe(1.05);
    expect(ambientFogRangeScale(Number.NaN)).toBe(1);

    let previous = Number.NEGATIVE_INFINITY;
    for (let visibility = 0; visibility <= 100; visibility += 0.5) {
      const scale = ambientFogRangeScale(visibility);
      expect(scale).toBeGreaterThanOrEqual(previous - 1e-12);
      expect(scale).toBeGreaterThanOrEqual(0.95 - 1e-12);
      expect(scale).toBeLessThanOrEqual(1.05 + 1e-12);
      previous = scale;
    }

    // Mesma direção suave do piso de escuridão (mais visibilidade ⇒ menos
    // escuridão e um pouco mais de percepção), sem compartilhar a geometria.
    expect(ambientDarknessAlpha(100)).toBeLessThan(ambientDarknessAlpha(0));
  });

  it('modula só a percepção próxima; cone/blockers/isPointLit intactos', () => {
    function fogAt(visibility: number): FogOfWarSystem {
      const fog = new FogOfWarSystem({
        getAmbientVisibility: () => visibility,
      });
      fog.setTargets([
        target('nearEdge', -112, 0),
        target('farEdge', -118, 0),
      ]);
      fog.update(16, { x: 0, y: 0 }, 0);
      return fog;
    }

    const dark = fogAt(0);
    expect(dark.getEffectiveNearRadius()).toBeCloseTo(109.25, 6);
    expect(dark.isVisible('nearEdge')).toBe(false);
    expect(dark.isVisible('farEdge')).toBe(false);

    const normal = fogAt(40);
    expect(normal.getEffectiveNearRadius()).toBe(115);
    expect(normal.isVisible('nearEdge')).toBe(true);
    expect(normal.isVisible('farEdge')).toBe(false);

    const bright = fogAt(100);
    expect(bright.getEffectiveNearRadius()).toBeCloseTo(120.75, 6);
    expect(bright.isVisible('nearEdge')).toBe(true);
    expect(bright.isVisible('farEdge')).toBe(true);

    // O cone é o mesmo em qualquer ajuste: alvo à frente continua visível e
    // um blocker opaco continua escondendo o que está atrás dele.
    for (const fog of [dark, normal, bright]) {
      expect(fog.isPointLit({ x: 100, y: 0 }, { x: 0, y: 0 }, 0)).toBe(true);
      fog.setBlockers([wall]);
      expect(fog.isPointLit({ x: 200, y: 0 }, { x: 0, y: 0 }, 0)).toBe(false);
    }
  });

  it('reage ao slider em runtime sem recriar o sistema', () => {
    let visibility = 40;
    const fog = new FogOfWarSystem({
      recomputeIntervalMs: 1000,
      getAmbientVisibility: () => visibility,
    });
    fog.setTargets([target('behind', -118, 0)]);
    fog.update(16, { x: 0, y: 0 }, 0);
    expect(fog.isVisible('behind')).toBe(false);

    visibility = 100;
    // Mesmo dentro do orçamento de 1 s, a mudança do global marca dirty.
    fog.update(0, { x: 0, y: 0 }, 0);
    expect(fog.getEffectiveNearRadius()).toBeCloseTo(120.75, 6);
    expect(fog.isVisible('behind')).toBe(true);

    visibility = 0;
    fog.update(0, { x: 0, y: 0 }, 0);
    expect(fog.isVisible('behind')).toBe(false);
  });
});
