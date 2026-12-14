import {
  ARENA_BURN,
  ARENA_RARE_REWARD_EVERY_WAVES,
} from '../../shared/arenaMath';

/** Constantes de apresentação do HUD/overlay da Arena. */
export const ARENA_REWARD_INFO = {
  rareEveryWaves: ARENA_RARE_REWARD_EVERY_WAVES,
  burnDamage: ARENA_BURN.damagePerTick,
  burnTicks: ARENA_BURN.ticks,
  burnIntervalMs: ARENA_BURN.intervalMs,
} as const;

export function formatArenaElapsed(ms: number): string {
  const safe = Number.isFinite(ms) && ms > 0 ? Math.floor(ms) : 0;
  const totalSeconds = Math.floor(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')}`;
}
