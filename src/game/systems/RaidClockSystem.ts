/**
 * Relógio da raid: countdown por acumulação de `delta`.
 *
 * A matemática vive em `src/shared/raid.ts` (`tickClock` e `shouldWarn`, WP2) e
 * a escalada de perigo em `src/shared/dangerPhase.ts` (WP1.2); este sistema só
 * mantém o estado mutável por run, o histórico de avisos, o latch de expiração
 * e a fase corrente. Não usa `scene.time` (bug do Clock do Phaser 3.90) e não
 * conhece a cena: o chamador — a `RaidScene` — é quem garante que `update` só
 * roda em `uiMode === 'game'` com a run ativa (modos de UI pausam o relógio).
 */
import {
  RAID_CONFIG,
  shouldWarn,
  tickClock,
  type RaidClockState,
} from '../../shared/raid';
import {
  resolveDangerPhase,
  type DangerPhase,
} from '../../shared/dangerPhase';

export interface RaidClockSystemOptions {
  /** Porta de fim de run por tempo esgotado; dispara uma única vez. */
  readonly onExpire: () => void;
  /** Aviso de marco cruzado (3:00 e 0:30), na ordem decrescente. */
  readonly onWarn?: (markMs: number) => void;
  /**
   * WP1.2: fase de perigo cruzada (1 → 2 → 3). Só dispara na TROCA, com a fase
   * nova e a anterior. O sistema não conhece cena/iluminação: a `RaidScene`
   * usa este callback para iluminação, áudio, IA e patrulhas extras.
   */
  readonly onDangerPhaseChange?: (
    phase: DangerPhase,
    previous: DangerPhase,
  ) => void;
}

export class RaidClockSystem {
  private readonly onExpire: () => void;
  private readonly onWarn: ((markMs: number) => void) | null;
  private readonly onDangerPhaseChange:
    | ((phase: DangerPhase, previous: DangerPhase) => void)
    | null;

  private clock: RaidClockState;
  /** Duração total da contagem corrente (base das faixas de perigo). */
  private totalMs: number;
  private dangerPhase: DangerPhase;
  private readonly warned: number[] = [];
  private expired = false;

  constructor(options: RaidClockSystemOptions) {
    this.onExpire = options.onExpire;
    this.onWarn = options.onWarn ?? null;
    this.onDangerPhaseChange = options.onDangerPhaseChange ?? null;
    this.clock = { remainingMs: RAID_CONFIG.clockDefaultMs };
    this.totalMs = RAID_CONFIG.clockDefaultMs;
    this.dangerPhase = resolveDangerPhase(
      this.clock.remainingMs,
      this.totalMs,
    );
  }

  /** Tempo restante em ms (0 depois da expiração). */
  getRemainingMs(): number {
    return this.clock.remainingMs;
  }

  /** Duração total da contagem corrente (para o HUD e para as faixas). */
  getTotalMs(): number {
    return this.totalMs;
  }

  /** Fase de perigo atual, derivada do restante e do total (WP1.2). */
  getDangerPhase(): DangerPhase {
    return this.dangerPhase;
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

    // WP1.2: a fase é derivada do restante/total; o callback só dispara na
    // troca para a cena não reagir todo frame. Roda antes dos avisos para o
    // HUD já estar na fase nova quando o toast de 3:00/0:30 sair.
    const phase = resolveDangerPhase(this.clock.remainingMs, this.totalMs);
    if (phase !== this.dangerPhase) {
      const previous = this.dangerPhase;
      this.dangerPhase = phase;
      this.onDangerPhaseChange?.(phase, previous);
    }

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
   *
   * WP1.2: `overrideMs` também vira o TOTAL das faixas de perigo, então um
   * relógio de QA de 10 s percorre as três fases em segundos. A fase é
   * recalculada em silêncio (sem `onDangerPhaseChange`): no `reset` os sistemas
   * ainda não foram religados; a cena lê `getDangerPhase()` ao iniciar.
   */
  reset(overrideMs?: number): void {
    const remainingMs =
      overrideMs !== undefined &&
      Number.isFinite(overrideMs) &&
      overrideMs > 0
        ? overrideMs
        : RAID_CONFIG.clockDefaultMs;

    this.clock = { remainingMs };
    this.totalMs = remainingMs;
    this.dangerPhase = resolveDangerPhase(remainingMs, this.totalMs);
    this.warned.length = 0;
    this.expired = false;
  }
}
