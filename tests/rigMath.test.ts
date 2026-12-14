import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCatalog } from '../src/game/assets/catalogValidator';
import type { AssetEntry, Point } from '../src/shared/assets';
import {
  AIM_EXTREME,
  CHIBI_POSE,
  CHIBI_PROPORTIONS,
  advanceRunPhase,
  aimBodyTiltDegrees,
  airStretch,
  backpackSway,
  bodyBobY,
  chibiLeanDegrees,
  clampChibiLean,
  footOrbitPose,
  idleBreath,
  isAimFlipped,
  landSquash,
  resolveArmPose,
  rotatePoint,
  runSpeedFactor,
  weaponOrbitOffset,
  worldAimToLocal,
} from '../src/game/entities/rig/rigMath';

const catalogJson: unknown = JSON.parse(
  readFileSync(
    new URL('../public/assets/asset_catalog.json', import.meta.url),
    'utf8',
  ),
);
const catalog = validateCatalog(catalogJson);

function requireEntry(key: string): AssetEntry {
  const entry = catalog.assets[key];
  if (!entry) {
    throw new Error(`Entrada "${key}" ausente no catálogo de teste.`);
  }
  return entry;
}

function requireSocket(entry: AssetEntry, name: string): Point {
  const socket = entry.sockets[name];
  if (!socket) {
    throw new Error(`Socket "${name}" ausente em "${entry.key}".`);
  }
  return socket;
}

describe('worldAimToLocal', () => {
  it('normaliza o ângulo para o intervalo (-180, 180]', () => {
    expect(worldAimToLocal(0, 1)).toBe(0);
    expect(worldAimToLocal(180, 1)).toBe(180);
    expect(worldAimToLocal(-180, 1)).toBe(180);
    expect(worldAimToLocal(190, 1)).toBe(-170);
    expect(worldAimToLocal(540, 1)).toBe(180);
    expect(worldAimToLocal(-190, 1)).toBe(170);
    expect(worldAimToLocal(360, 1)).toBe(0);
  });

  it('espelha corretamente com facing -1', () => {
    expect(worldAimToLocal(0, -1)).toBe(180);
    expect(worldAimToLocal(180, -1)).toBe(0);
    expect(worldAimToLocal(90, -1)).toBe(90);
    expect(worldAimToLocal(-90, -1)).toBe(-90);
    expect(worldAimToLocal(170, -1)).toBe(10);
    expect(worldAimToLocal(-170, -1)).toBe(-10);
    expect(worldAimToLocal(45, -1)).toBe(135);
    expect(worldAimToLocal(-45, -1)).toBe(-135);
  });
});

describe('isAimFlipped', () => {
  it('não flipa em ±90° e flipa acima disso', () => {
    expect(isAimFlipped(0)).toBe(false);
    expect(isAimFlipped(90)).toBe(false);
    expect(isAimFlipped(-90)).toBe(false);
    expect(isAimFlipped(90.01)).toBe(true);
    expect(isAimFlipped(-90.01)).toBe(true);
    expect(isAimFlipped(180)).toBe(true);
    expect(isAimFlipped(-180)).toBe(true);
  });
});

describe('resolveArmPose', () => {
  it('mantém a rotação local sem flip no semicírculo da frente', () => {
    expect(resolveArmPose(0)).toEqual({ flipped: false, rotationDegrees: 0 });
    expect(resolveArmPose(45)).toEqual({ flipped: false, rotationDegrees: 45 });
    expect(resolveArmPose(-90)).toEqual({ flipped: false, rotationDegrees: -90 });
    expect(resolveArmPose(90)).toEqual({ flipped: false, rotationDegrees: 90 });
  });

  it('flipa e subtrai 180° com o sinal do ângulo quando aponta para trás', () => {
    expect(resolveArmPose(100)).toEqual({ flipped: true, rotationDegrees: -80 });
    expect(resolveArmPose(-100)).toEqual({ flipped: true, rotationDegrees: 80 });
    expect(resolveArmPose(180)).toEqual({ flipped: true, rotationDegrees: 0 });
    expect(resolveArmPose(135)).toEqual({ flipped: true, rotationDegrees: -45 });
  });

  it('normaliza antes de resolver (mesma pose para ângulos equivalentes)', () => {
    expect(resolveArmPose(460)).toEqual(resolveArmPose(100));
    expect(resolveArmPose(-260)).toEqual(resolveArmPose(100));
  });
});

describe('rotatePoint', () => {
  it('gira em torno da origem na convenção Y para baixo', () => {
    const rotated = rotatePoint({ x: 10, y: 0 }, 90);
    expect(rotated.x).toBeCloseTo(0, 6);
    expect(rotated.y).toBeCloseTo(10, 6);
  });
});

describe('Chibi 1.6H — geometria e animação', () => {
  it('fecha 52 px com body de 44 e botas de 10', () => {
    expect(CHIBI_PROPORTIONS.totalHeight).toBe(52);
    expect(CHIBI_PROPORTIONS.headVisualHeight).toBe(32);
    expect(CHIBI_PROPORTIONS.bodyBaseY).toBe(-8);
    expect(CHIBI_PROPORTIONS.eyeHeight).toBe(34);
    expect(CHIBI_PROPORTIONS.crouchEyeHeight).toBe(24);

    const bodyTop = CHIBI_PROPORTIONS.bodyBaseY - 44;
    expect(bodyTop).toBe(-52);
    expect(ENEMY_TOTAL_HEIGHT_SANITY()).toBe(-52);
  });

  it('a órbita dos pés nunca afunda abaixo de y = 0 e alterna a passada', () => {
    const back = footOrbitPose(0, -5, 1);
    expect(back.x).toBeCloseTo(-5 + CHIBI_POSE.walkStrideX, 6);
    expect(back.y).toBe(0);

    const lifted = footOrbitPose(Math.PI / 2, 5, 1);
    expect(lifted.y).toBeCloseTo(-CHIBI_POSE.walkLiftY, 6);
    expect(lifted.x).toBeCloseTo(5, 6);

    const forward = footOrbitPose(Math.PI, 5, 1);
    expect(forward.x).toBeCloseTo(5 - CHIBI_POSE.walkStrideX, 6);
    expect(forward.y).toBe(0);

    for (const phase of [0, 0.5, 1, 1.5, 2, 3, 4, 5, 6]) {
      const pose = footOrbitPose(phase, 0, 1);
      expect(pose.y).toBeLessThanOrEqual(0);
    }
  });

  it('bobbing, mochila e inclinação ficam dentro dos limites do plano', () => {
    expect(bodyBobY(0, 1)).toBe(0);
    expect(bodyBobY(Math.PI / 2, 1)).toBeCloseTo(-CHIBI_POSE.walkBodyBobY, 6);

    const sway = backpackSway(Math.PI / 2, 1);
    expect(Math.abs(sway.y)).toBeLessThanOrEqual(CHIBI_POSE.walkBackpackBobY + 1e-9);
    expect(Math.abs(sway.rotationDegrees)).toBeLessThanOrEqual(3 + 1e-9);

    expect(chibiLeanDegrees(360, 1, 0)).toBe(CHIBI_POSE.maxRunLeanDegrees);
    expect(chibiLeanDegrees(-360, 1, 0)).toBe(-CHIBI_POSE.maxRunLeanDegrees);
    expect(clampChibiLean(999)).toBe(
      CHIBI_POSE.maxRunLeanDegrees +
        CHIBI_POSE.maxWeightLeanDegrees +
        CHIBI_POSE.maxAimBodyTiltDegrees,
    );
    expect(aimBodyTiltDegrees(90)).toBeCloseTo(CHIBI_POSE.maxAimBodyTiltDegrees, 6);
    expect(aimBodyTiltDegrees(-90)).toBeCloseTo(-CHIBI_POSE.maxAimBodyTiltDegrees, 6);
  });

  it('squash & stretch do pulo, queda e pouso', () => {
    expect(airStretch(-200)).toEqual({
      scaleX: CHIBI_POSE.jumpStretchScaleX,
      scaleY: CHIBI_POSE.jumpStretchScaleY,
    });
    expect(airStretch(200)).toEqual({
      scaleX: CHIBI_POSE.fallStretchScaleX,
      scaleY: CHIBI_POSE.fallStretchScaleY,
    });
    expect(airStretch(0)).toEqual({ scaleX: 1, scaleY: 1 });

    expect(landSquash(0)).toEqual({
      scaleX: CHIBI_POSE.landSquashScaleX,
      scaleY: CHIBI_POSE.landSquashScaleY,
    });
    expect(landSquash(CHIBI_POSE.landRecoverMs)).toEqual({ scaleX: 1, scaleY: 1 });
    expect(landSquash(-1)).toEqual({ scaleX: 1, scaleY: 1 });
  });

  it('idle respira em valores pequenos e simétricos', () => {
    const breath = idleBreath(0);
    expect(breath.bobY).toBeCloseTo(0, 6);

    for (const t of [0, 250, 500, 750, 1000]) {
      const sample = idleBreath(t);
      expect(Math.abs(sample.bobY)).toBeLessThanOrEqual(0.8 + 1e-9);
      expect(sample.scaleX).toBeGreaterThan(0.95);
      expect(sample.scaleY).toBeLessThan(1.05);
    }
  });

  it('fase, fator de corrida e órbita da arma', () => {
    expect(advanceRunPhase(0, 0, 1)).toBe(0);
    expect(advanceRunPhase(0, 360, 1)).toBeCloseTo(Math.PI * 6, 6);
    expect(runSpeedFactor(0)).toBe(0);
    expect(runSpeedFactor(180)).toBeCloseTo(0.5, 6);
    expect(runSpeedFactor(9999)).toBe(1);

    const right = weaponOrbitOffset(0, 4);
    expect(right.x).toBeCloseTo(4, 6);
    expect(right.y).toBeCloseTo(0, 6);
    const down = weaponOrbitOffset(45, 4);
    expect(down.x).toBeCloseTo(4 * Math.SQRT1_2, 6);
    expect(down.y).toBeCloseTo(4 * Math.SQRT1_2, 6);
  });
});

describe('mira extrema ±90° — compensação do WeaponMount', () => {
  it('em +90° ergue a empunhadura e mantém o cano acima da linha dos pés', () => {
    const down = weaponOrbitOffset(90, 4);
    expect(down.x).toBeCloseTo(AIM_EXTREME.downForwardPx, 6);
    expect(down.y).toBeCloseTo(AIM_EXTREME.downVerticalPx, 6);
    expect(down.y).toBeLessThan(0);

    // Ponto do ombro/âncora do rig em coordenadas locais (Y crescente abaixo).
    const body = requireEntry('char_operator_body');
    const anchor = requireSocket(body, 'weapon_anchor');
    const anchorLocal = {
      x: anchor.x - body.pivot.x,
      y: CHIBI_PROPORTIONS.bodyBaseY + anchor.y - body.pivot.y,
    };
    const grip = {
      x: anchorLocal.x + down.x,
      y: anchorLocal.y + down.y,
    };
    const smg = requireEntry('weapon_smg');
    const muzzleLocal = {
      x: smg.sockets.muzzle!.x - smg.sockets.grip!.x,
      y: smg.sockets.muzzle!.y - smg.sockets.grip!.y,
    };
    const muzzle = {
      x: grip.x + rotatePoint(muzzleLocal, 90).x,
      y: grip.y + rotatePoint(muzzleLocal, 90).y,
    };

    expect(muzzle.y).toBeLessThan(0);
  });

  it('em -90° empurra a arma à frente sem erguer a empunhadura', () => {
    const up = weaponOrbitOffset(-90, 4);
    expect(up.x).toBeCloseTo(AIM_EXTREME.upForwardPx, 6);
    expect(up.y).toBeCloseTo(AIM_EXTREME.upVerticalPx, 6);
    expect(up.y).toBeGreaterThanOrEqual(0);
    expect(up.x).toBeGreaterThan(0);
  });

  it('faz a transição de forma contínua e monotônica até a extremidade', () => {
    const down = [70, 80, 90].map((angle) => weaponOrbitOffset(angle, 4));
    expect(down[0]!.y).toBeGreaterThan(down[1]!.y);
    expect(down[1]!.y).toBeGreaterThan(down[2]!.y);
    expect(down[2]!.y).toBeCloseTo(AIM_EXTREME.downVerticalPx, 6);

    const up = [-70, -80, -90].map((angle) => weaponOrbitOffset(angle, 4));
    expect(up[0]!.y).toBeLessThan(up[1]!.y);
    expect(up[1]!.y).toBeLessThan(up[2]!.y);
  });
});

/** Sanidade independente do ENEMY_RIG para não acoplar o teste à implementação. */
function ENEMY_TOTAL_HEIGHT_SANITY(): number {
  return CHIBI_PROPORTIONS.bodyBaseY - 44;
}

describe('catálogo Chibi — 4 peças por facção', () => {
  const body = requireEntry('char_operator_body');
  const foot = requireEntry('char_operator_foot');
  const hand = requireEntry('char_operator_hand');
  const backpack = requireEntry('char_operator_backpack');

  it('grid aponta 48 px de tile e 52 px de personagem', () => {
    expect(catalog.grid.tileSize).toBe(48);
    expect(catalog.grid.characterHeight).toBe(52);
  });

  it('body 36×44 HD 3× com pivô na base e sockets canônicos', () => {
    expect(body.width).toBe(36);
    expect(body.height).toBe(44);
    expect(body.pixelDensity).toBe(3);
    expect(body.pivot).toEqual({ x: 18, y: 44 });
    expect(requireSocket(body, 'back')).toEqual({ x: 7.5, y: 31 });
    expect(requireSocket(body, 'weapon_anchor')).toEqual({ x: 25, y: 34 });
    expect(requireSocket(body, 'eye')).toEqual({ x: 24, y: 14.5 });
    expect(requireSocket(body, 'feet_origin')).toEqual({ x: 18, y: 44 });
  });

  it('foot e hand em HD 3× com sockets de sola/grip', () => {
    expect(foot.width).toBe(14);
    expect(foot.height).toBe(10);
    expect(foot.pixelDensity).toBe(3);
    expect(foot.pivot).toEqual({ x: 7, y: 10 });
    expect(requireSocket(foot, 'sole')).toEqual({ x: 7, y: 10 });
    expect(requireSocket(foot, 'ankle')).toEqual({ x: 7, y: 2 });

    expect(hand.width).toBe(10);
    expect(hand.height).toBe(10);
    expect(hand.pixelDensity).toBe(3);
    expect(hand.pivot).toEqual({ x: 5, y: 5 });
    expect(requireSocket(hand, 'grip')).toEqual({ x: 5, y: 5 });
  });

  it('mochila do operador continua ancorada no body', () => {
    expect(backpack.width).toBe(20);
    expect(backpack.height).toBe(24);
    expect(requireSocket(backpack, 'back')).toBeDefined();
  });

  it('publica as 10 chaves Chibi com PNG HD 3× real', () => {
    const chibiKeys = [
      'char_operator_body',
      'char_operator_body_b',
      'char_operator_foot',
      'char_operator_hand',
      'char_scavenger_body',
      'char_scavenger_foot',
      'char_scavenger_hand',
      'char_corporate_body',
      'char_corporate_foot',
      'char_corporate_hand',
    ] as const;

    for (const key of chibiKeys) {
      const entry = requireEntry(key);
      expect(entry.pixelDensity, `${key}.pixelDensity`).toBe(3);
      expect(entry.available, `${key}.available`).toBe(true);
    }
  });
});
