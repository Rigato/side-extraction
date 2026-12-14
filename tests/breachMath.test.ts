/**
 * WP2.1 — matemática pura da Carga de Demolição (`src/shared/breachMath`).
 * Sem Phaser/React/RNG: seleção de alvo, posição colada à face, temporizador
 * e cadência determinística do LED.
 */
import { describe, expect, it } from 'vitest';
import {
  BREACH_BLINK_END_MS,
  BREACH_BLINK_START_MS,
  BREACH_CHARGE_EXPLOSION,
  BREACH_CHARGE_ITEM_ID,
  BREACH_CHARGE_REACH_PX,
  BREACH_CHARGE_TIMER_MS,
  breachBlinkIntervalMs,
  breachChargePlacement,
  breachProgress,
  isBreachLedLit,
  isValidBreachTarget,
  pointToRectDistance,
  selectBreachTarget,
  type BreachTarget,
} from '../src/shared/breachMath';
import { GRENADE_EXPLOSION } from '../src/shared/explosionMath';
import { ITEM_DEFS } from '../src/shared/items';

function target(
  id: string,
  x: number,
  y: number,
  width = 48,
  height = 96,
  kind: BreachTarget['kind'] = 'fragile',
): BreachTarget {
  return { id, kind, x, y, width, height };
}

describe('breachMath — seleção de alvo plantável', () => {
  it('aceita o frágil mais próximo dentro do alcance ao redor do jogador', () => {
    const near = target('fragile-near', 100, 0);
    const far = target('fragile-far', 190, 0);
    const selection = selectBreachTarget(
      { x: 90, y: 40 },
      1,
      [far, near],
    );

    expect(selection).not.toBeNull();
    expect(selection?.target.id).toBe('fragile-near');
    expect(selection?.distancePx).toBeCloseTo(10);
  });

  it('recusa alvo fora do alcance e lista vazia', () => {
    const far = target('fragile-far', 100 + BREACH_CHARGE_REACH_PX + 20, 0);

    expect(selectBreachTarget({ x: 90, y: 40 }, 1, [far])).toBeNull();
    expect(selectBreachTarget({ x: 90, y: 40 }, 1, [])).toBeNull();
  });

  it('aceita contato na borda do alcance', () => {
    const edge = target('edge', 100, 0);
    const player = { x: 100 - BREACH_CHARGE_REACH_PX, y: 48 };
    const selection = selectBreachTarget(player, 1, [edge]);

    expect(selection?.target.id).toBe('edge');
    expect(selection?.distancePx).toBeCloseTo(BREACH_CHARGE_REACH_PX);
  });

  it('prefere o alvo à frente no empate exato e desempata por id', () => {
    const left = target('a-left', 10, 0, 20, 20);
    const right = target('z-right', 90, 0, 20, 20);
    // Jogador entre os dois, mesma distância (10 px de cada borda).
    const facingRight = selectBreachTarget({ x: 60, y: 10 }, 1, [left, right]);
    const facingLeft = selectBreachTarget({ x: 60, y: 10 }, -1, [left, right]);

    expect(facingRight?.target.id).toBe('z-right');
    expect(facingLeft?.target.id).toBe('a-left');

    // Mesma geometria e mesmo front: desempata pelo menor id, seja qual for a ordem.
    const duplicateA = target('a', 100, 0);
    const duplicateB = target('b', 100, 0);
    const tie = selectBreachTarget({ x: 90, y: 40 }, 1, [duplicateB, duplicateA]);
    expect(tie?.target.id).toBe('a');
  });

  it('também seleciona a porta reforçada do cofre como alvo elegível', () => {
    const door = target('vault-door', 200, 100, 48, 96, 'vault_door');
    const selection = selectBreachTarget({ x: 190, y: 150 }, -1, [door]);

    expect(selection?.target.kind).toBe('vault_door');
    expect(selection?.placement.side).toBe('left');
  });

  it('ignora alvos inválidos (NaN, dimensão zero, tipo desconhecido)', () => {
    const invalid = [
      target('nan', Number.NaN, 0),
      target('zero', 100, 0, 0, 96),
      { id: '', kind: 'fragile', x: 100, y: 0, width: 48, height: 96 },
      { id: 'bad-kind', kind: 'wall', x: 100, y: 0, width: 48, height: 96 },
    ] as unknown as BreachTarget[];

    expect(selectBreachTarget({ x: 90, y: 40 }, 1, invalid)).toBeNull();
    expect(isValidBreachTarget(target('ok', 0, 0))).toBe(true);
    expect(isValidBreachTarget(target('bad', Number.POSITIVE_INFINITY, 0))).toBe(false);
    expect(pointToRectDistance({ x: 0, y: 0 }, target('r', 30, 40, 10, 10))).toBeCloseTo(50);
  });

  it('rejeita jogador/alcance inválidos sem lançar', () => {
    const near = target('near', 100, 0);
    expect(
      selectBreachTarget({ x: Number.NaN, y: 0 }, 1, [near]),
    ).toBeNull();
    expect(selectBreachTarget({ x: 90, y: 40 }, 1, [near], -1)).toBeNull();
  });
});

describe('breachMath — posição visual colada à face do alvo', () => {
  it('cola na face esquerda/direita projetando a altura do jogador com clamp', () => {
    const wall = target('wall', 100, 0, 48, 96);

    expect(breachChargePlacement({ x: 80, y: 40 }, wall)).toEqual({
      side: 'left',
      x: 98,
      y: 40,
    });
    expect(breachChargePlacement({ x: 170, y: 50 }, wall)).toEqual({
      side: 'right',
      x: 150,
      y: 50,
    });
    // Fora do intervalo vertical: limita aos 12 px internos da AABB.
    expect(breachChargePlacement({ x: 80, y: -100 }, wall)).toMatchObject({
      side: 'left',
      x: 98,
      y: 12,
    });
    expect(breachChargePlacement({ x: 80, y: 500 }, wall)).toMatchObject({
      side: 'left',
      x: 98,
      y: 84,
    });
  });

  it('cola nas faces superior/inferior com a mesma margem', () => {
    const beam = target('beam', 100, 100, 120, 24);

    expect(breachChargePlacement({ x: 150, y: 80 }, beam)).toEqual({
      side: 'top',
      x: 150,
      y: 98,
    });
    expect(breachChargePlacement({ x: 150, y: 150 }, beam)).toEqual({
      side: 'bottom',
      x: 150,
      y: 126,
    });
  });

  it('a seleção devolve a posição já colada à face do alvo escolhido', () => {
    const wall = target('wall', 100, 0, 48, 96);
    const selection = selectBreachTarget({ x: 88, y: 44 }, 1, [wall]);

    expect(selection?.placement).toEqual({ side: 'left', x: 98, y: 44 });
  });
});

describe('breachMath — temporizador, explosão e LED/beep', () => {
  it('define timer na janela 3,5–4,5 s e spec distinto da granada', () => {
    expect(BREACH_CHARGE_TIMER_MS).toBeGreaterThanOrEqual(3500);
    expect(BREACH_CHARGE_TIMER_MS).toBeLessThanOrEqual(4500);
    expect(BREACH_CHARGE_EXPLOSION).not.toEqual(GRENADE_EXPLOSION);
    expect(BREACH_CHARGE_EXPLOSION.damage).toBeGreaterThan(0);
    expect(BREACH_CHARGE_EXPLOSION.damage).toBeLessThan(GRENADE_EXPLOSION.damage);
    expect(BREACH_CHARGE_EXPLOSION.radiusPx).toBeGreaterThan(0);
    expect(BREACH_CHARGE_EXPLOSION.radiusPx).toBeLessThan(GRENADE_EXPLOSION.radiusPx);
  });

  it('item_breach_charge existe no ITEM_DEFS como explosivo 1×1', () => {
    const def = ITEM_DEFS[BREACH_CHARGE_ITEM_ID];
    expect(def).toBeDefined();
    expect(def?.category).toBe('explosive');
    expect(def?.grid).toEqual({ w: 1, h: 1 });
  });

  it('progresso e cadência do LED aceleram conforme o tempo esvazia', () => {
    const total = BREACH_CHARGE_TIMER_MS;
    expect(breachProgress(total, total)).toBe(0);
    expect(breachProgress(total / 2, total)).toBe(0.5);
    expect(breachProgress(0, total)).toBe(1);
    expect(breachProgress(-10, total)).toBe(1);
    expect(breachProgress(100, 0)).toBe(0);

    const start = breachBlinkIntervalMs(total, total);
    const half = breachBlinkIntervalMs(total / 2, total);
    const end = breachBlinkIntervalMs(0, total);
    expect(start).toBe(BREACH_BLINK_START_MS);
    expect(end).toBe(BREACH_BLINK_END_MS);
    expect(half).toBeLessThan(start);
    expect(end).toBeLessThan(half);
  });

  it('LED piscante é determinístico (sem RNG) e acende no início do ciclo', () => {
    const total = BREACH_CHARGE_TIMER_MS;
    const interval = breachBlinkIntervalMs(total, total);

    expect(isBreachLedLit(0, total, total)).toBe(true);
    expect(isBreachLedLit(interval / 2 + 1, total, total)).toBe(false);
    expect(isBreachLedLit(interval - 1, total, total)).toBe(false);
    expect(isBreachLedLit(interval, total, total)).toBe(true);
    expect(isBreachLedLit(1234, total, total)).toBe(
      isBreachLedLit(1234, total, total),
    );
  });
});
