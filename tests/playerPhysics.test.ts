import { describe, expect, it } from 'vitest';
import { PLAYER_PHYSICS } from '../src/game/entities/playerPhysics';

/** Lado do tile do projeto (px). */
const TILE_PX = 48;

describe('PLAYER_PHYSICS', () => {
  it('mantém o collider em pé do operador em 20×78', () => {
    expect(PLAYER_PHYSICS.width).toBe(20);
    expect(PLAYER_PHYSICS.height).toBe(78);
  });

  it('agachado ocupa no máximo 1 bloco de altura', () => {
    expect(PLAYER_PHYSICS.crouchHeight).toBeLessThanOrEqual(TILE_PX);
    expect(PLAYER_PHYSICS.crouchHeight).toBeLessThan(PLAYER_PHYSICS.height);
  });

  it('cabe no vão de 1 bloco acima de um degrau de 1 bloco sob teto de 2 blocos', () => {
    // Piso em 0, degrau de 48 e teto a 96: sobram 48 px livres sobre o degrau.
    const freeSpaceAboveStep = 2 * TILE_PX - TILE_PX;
    expect(PLAYER_PHYSICS.crouchHeight + TILE_PX).toBeLessThan(2 * TILE_PX);
    expect(PLAYER_PHYSICS.crouchHeight).toBeLessThan(freeSpaceAboveStep);
  });

  it('guarda 1 px de folga deliberada para não encaixar exato no Arcade', () => {
    // 48 exatos encostariam cabeça/teto no mesmo frame em que os pés alcançam
    // o degrau; 47 mantém 1 px de clearance sem deixar de ocupar 1 bloco.
    expect(PLAYER_PHYSICS.crouchHeight).toBe(47);
    expect(2 * TILE_PX - TILE_PX - PLAYER_PHYSICS.crouchHeight).toBe(1);
  });
});
