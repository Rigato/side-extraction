/**
 * Matemática pura de explosão (v0.4, Onda 1) — usada pela Onda 2C no sistema
 * de granada/explosão. Sem Phaser/React, sem RNG e sem efeitos colaterais:
 * as funções só leem os dados recebidos e devolvem novos arrays.
 *
 * O contrato numérico vem de `GRENADE_DEF` (`weapons.ts`): dano 60, raio
 * 160 px e fusível 1600 ms. Nenhum número de balanceamento é repetido aqui.
 */
import type { ItemId } from './items';
import type { SectorTileKind } from './sector';
import type { Vec2 } from './state';
import { GRENADE_DEF } from './weapons';
import type { Rect } from './visibilityMath';

/** Dano máximo no centro e raio de queda, em px. */
export interface ExplosionSpec {
  readonly damage: number;
  readonly radiusPx: number;
}

/** Especificação canônica da granada (reutiliza `GRENADE_DEF`). */
export const GRENADE_EXPLOSION: ExplosionSpec = {
  damage: GRENADE_DEF.damage,
  radiusPx: GRENADE_DEF.radiusPx,
};

/** Só paredes frágeis são destrutíveis — e só por explosão (D4). */
export function isDestructibleTile(tile: SectorTileKind): boolean {
  return tile === 'fragile';
}

/**
 * Dano com queda radial linear: `damage` no centro (distância 0), 0 no raio
 * e 0 além dele. Distâncias negativas são tratadas como centro; valores
 * não finitos devolvem 0 para não propagar NaN para o combate.
 */
export function radialDamage(
  distancePx: number,
  spec: ExplosionSpec = GRENADE_EXPLOSION,
): number {
  if (!Number.isFinite(distancePx)) {
    return 0;
  }
  if (distancePx <= 0) {
    return spec.damage;
  }
  if (distancePx >= spec.radiusPx) {
    return 0;
  }
  return spec.damage * (1 - distancePx / spec.radiusPx);
}

/** Dano recebido por um ponto (centro de uma entidade) dado o centro da bomba. */
export function explosionDamageAt(
  center: Vec2,
  target: Vec2,
  spec: ExplosionSpec = GRENADE_EXPLOSION,
): number {
  return radialDamage(Math.hypot(target.x - center.x, target.y - center.y), spec);
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * Interseção círculo × retângulo: usa o ponto do retângulo mais próximo do
 * centro. Inclui contato na borda (`<=`) e cobre círculo inteiramente dentro
 * do retângulo e retângulo inteiramente dentro do círculo.
 */
export function circleIntersectsRect(
  center: Vec2,
  radiusPx: number,
  rect: Rect,
): boolean {
  if (!Number.isFinite(radiusPx) || radiusPx < 0) {
    return false;
  }
  const nearestX = clamp(center.x, rect.x, rect.x + rect.width);
  const nearestY = clamp(center.y, rect.y, rect.y + rect.height);
  const dx = center.x - nearestX;
  const dy = center.y - nearestY;
  return dx * dx + dy * dy <= radiusPx * radiusPx;
}

/** Sólido com tipo efetivo, no mesmo formato usado por `visibilityMath`. */
export interface ExplosionSolid extends Rect {
  readonly tile: SectorTileKind;
  readonly id?: string;
}

/**
 * Sólidos `fragile` tocados pela explosão, na ordem em que foram recebidos.
 * Chamadores atualizam `solids`/`aiSolids`/render com esta mesma lista — a
 * destruição não altera nenhum array aqui.
 */
export function destructibleSolidsInExplosion(
  center: Vec2,
  solids: readonly ExplosionSolid[],
  spec: ExplosionSpec = GRENADE_EXPLOSION,
): readonly ExplosionSolid[] {
  return solids.filter(
    (solid) =>
      isDestructibleTile(solid.tile) &&
      circleIntersectsRect(center, spec.radiusPx, solid),
  );
}

/** Alvo de dano: ponto com identificador estável. */
export interface ExplosionTarget extends Vec2 {
  readonly id: string;
}

/** Dano por alvo, omitindo quem recebe 0 (fora do raio). Ordem estável. */
export interface ExplosionHit {
  readonly id: string;
  readonly damage: number;
}

/** Aplica a queda radial a cada alvo, preservando a ordem de entrada. */
export function entitiesHitByExplosion(
  center: Vec2,
  targets: readonly ExplosionTarget[],
  spec: ExplosionSpec = GRENADE_EXPLOSION,
): readonly ExplosionHit[] {
  const hits: ExplosionHit[] = [];
  for (const target of targets) {
    const damage = explosionDamageAt(center, target, spec);
    if (damage > 0) {
      hits.push({ id: target.id, damage });
    }
  }
  return hits;
}

/** Identificador do item consumido por cada arremesso (contrato D3). */
export const GRENADE_ITEM_ID: ItemId = GRENADE_DEF.id;
