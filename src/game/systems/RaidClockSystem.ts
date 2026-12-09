/**
 * Relógio da raid: countdown por acumulação de `delta`.
 *
 * A matemática vive em `src/shared/raid.ts` (`tickClock` e `shouldWarn`, WP2);
 * este sistema só mantém o estado mutável por run, o histórico de avisos e o
 * latch de expiração. Não usa `scene.time` (bug do Clock do Phaser 3.90) e não
 * conhece a cena: o chamador — a `RaidScene` — é quem garante que `update` só
 * roda em `uiMode === 'game'` com a run ativa (modos de UI pausam o relógio).
 */
import {
  RAID_CONFIG,
  shouldWarn,
  tickClock,
  type RaidClockState,
} from '../../shared/raid';

export interface RaidClockSystemOptions {
  /** Porta de fim de run por tempo esgotado; dispara uma única vez. */
  readonly onExpire: () => void;
  /** Aviso de marco cruzado (3:00 e 0:30), na ordem decrescente. */
  readonly onWarn?: (markMs: number) => void;
}

export class RaidClockSystem {
  private readonly onExpire: () => void;
  private readonly onWarn: ((markMs: number) => void) | null;

  private clock: RaidClockState;
  private readonly warned: number[] = [];
  private expired = false;

  constructor(options: RaidClockSystemOptions) {
    this.onExpire = options.onExpire;
    this.onWarn = options.onWarn ?? null;
    this.clock = { remainingMs: RAID_CONFIG.clockDefaultMs };
  }

  /** Tempo restante em ms (0 depois da expiração). */
  getRemainingMs(): number {
    return this.clock.remainingMs;
  }

  /** `true` depois que `onExpire` disparou, até o próximo `reset()`. */
  isExpired(): boolean {
    return this.expired;
  }

  /**
   * Avança o relógio. Passe o `delta` cru do frame: `tickClock` já limita a
   * `MAX_TICK_DELTA_MS` (250) para um frame lento não drenar o relógio.
   *
   * Depois de expirado, o estado congela em 0 e `onExpire` não se repete.
   */
  update(deltaMs: number): void {
    if (this.expired) {
      return;
    }

    this.clock = tickClock(this.clock, deltaMs);

    // `shouldWarn` devolve um marco por chamada (o maior cruzado ainda não
    // avisado); o loop esgota os pendentes, cobrindo deltas que cruzem dois.
    let mark = shouldWarn(this.clock.remainingMs, this.warned);
    while (mark !== null) {
      this.warned.push(mark);
      this.onWarn?.(mark);
      mark = shouldWarn(this.clock.remainingMs, this.warned);
    }

    if (this.clock.remainingMs === 0) {
      this.expired = true;
      this.onExpire();
    }
  }

  /**
   * Começa uma nova contagem cheia (`RAID_CONFIG.clockDefaultMs`), limpa os
   * avisos e o latch. `overrideMs` é só para debug/QA (ex.: 10 s): finito e
   * positivo vale; qualquer outro valor cai no default.
   */
  reset(overrideMs?: number): void {
    const remainingMs =
      overrideMs !== undefined &&
      Number.isFinite(overrideMs) &&
      overrideMs > 0
        ? overrideMs
        : RAID_CONFIG.clockDefaultMs;

    this.clock = { remainingMs };
    this.warned.length = 0;
    this.expired = false;
  }
}
