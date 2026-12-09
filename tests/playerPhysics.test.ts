import { describe, expect, it } from 'vitest';
import { PLAYER_PHYSICS } from '../src/game/entities/playerPhysics';

/** Lado do tile do projeto (px). */
const TILE_PX = 48;
/** Vão livre acima de um degrau de 1 bloco sob teto de 2 blocos (px). */
const GAP_ABOVE_STEP_PX = TILE_PX;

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
    expect(PLAYER_PHYSICS.crouchHeight + TILE_PX).toBeLessThan(2 * TILE_PX);
    expect(PLAYER_PHYSICS.crouchHeight).toBeLessThan(GAP_ABOVE_STEP_PX);
  });

  it('mantém faixa de travessia de pelo menos 4 px sobre o degrau', () => {
    // A faixa de pés que atravessa sem encostar no teto nem no degrau é
    // [teto + crouchHeight, topo do degrau]; em altura, a largura é
    // `gap - crouchHeight`. Os 4 px são a margem de projeto contra posições
    // fracionárias — validada em navegador com um degrau sintético.
    const traversalBand = GAP_ABOVE_STEP_PX - PLAYER_PHYSICS.crouchHeight;

    expect(traversalBand).toBeGreaterThanOrEqual(4);
    expect(PLAYER_PHYSICS.crouchHeight).toBe(44);
  });

  it('mantém folga confortável nos túneis de 96 px', () => {
    const tunnelClearance = 2 * TILE_PX - PLAYER_PHYSICS.crouchHeight;

    expect(tunnelClearance).toBeGreaterThanOrEqual(TILE_PX);
  });
});
