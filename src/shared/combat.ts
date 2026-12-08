/**
 * Contratos de combate, facções e arquétipos de inimigo.
 * WP0 congela os tipos; relações e matemática são do WP3.
 */
import type { Vec2 } from './state';

export type FactionId = 'player' | 'scavenger' | 'corporate';

export type Relation = 'friendly' | 'hostile' | 'neutral';

export interface RectLike {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface EnemyArchetype {
  readonly id: string;
  readonly name: string;
  readonly faction: FactionId;
  readonly hp: number;
  readonly speed: number;
  readonly sightRange: number;
  readonly sightConeDeg: number;
  readonly fireRange: number;
  readonly damage: number;
  readonly rpm: number;
  readonly burst: number;
  readonly spreadDeg: number;
  readonly projectileSpeed: number;
  readonly lootTableId: string;
}

export interface PerceptionInput {
  readonly eye: Vec2;
  readonly facingDeg: number;
  readonly coneDeg: number;
  readonly range: number;
  readonly target: Vec2;
  readonly solids: readonly RectLike[];
}
