import type { CatalogStatus } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import type { GameState, GrapplePhase } from '../../shared/state';
import { useCatalog } from '../hooks/useCatalog';
import { useGameState } from '../hooks/useGameState';
import { Meter, type MeterTone } from './Meter';

const MOCK_RUN = {
  hp: 100,
  maxHp: 100,
  stamina: 100,
  maxStamina: 100,
  ammo: 30,
  reserveAmmo: 120,
  maxWeightKg: 40,
} as const;

function formatNumber(value: number | undefined, digits = 0): string {
  if (value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return value.toFixed(digits);
}

function formatVector(x: number | undefined, y: number | undefined, digits = 0): string {
  if (x === undefined || y === undefined) {
    return '—';
  }
  return `${formatNumber(x, digits)} , ${formatNumber(y, digits)}`;
}

function weightBand(ratio: number): { label: string; tone: MeterTone } {
  if (ratio < 0.5) {
    return { label: 'LEVE', tone: 'olive' };
  }
  if (ratio < 0.85) {
    return { label: 'NOMINAL', tone: 'cyan' };
  }
  if (ratio <= 1) {
    return { label: 'PESADO', tone: 'amber' };
  }
  return { label: 'CRÍTICO', tone: 'rust' };
}

function catalogLabel(status: CatalogStatus | null): string {
  if (!status) {
    return 'AGUARDANDO';
  }

  switch (status.state) {
    case 'idle':
      return 'IDLE';
    case 'loading':
      return 'CARREGANDO…';
    case 'ready':
      if (status.loaded === 0) {
        return `${status.fallback}/${status.total} FALLBACK`;
      }
      return `${status.loaded} LOADED · ${status.fallback} FALLBACK`;
    case 'error':
      return `ERRO: ${status.error ?? 'DESCONHECIDO'}`;
  }
}

function grappleTone(phase: GrapplePhase | undefined): string {
  switch (phase) {
    case 'attached':
    case 'reeling':
      return 'text-cyan';
    case 'cooldown':
      return 'text-amber';
    default:
      return 'text-ink';
  }
}

function glyph(active: boolean, on: string, off: string): string {
  return active ? on : off;
}

function Row({
  label,
  value,
  tone = 'text-ink',
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className={`text-right ${tone}`}>{value}</dd>
    </div>
  );
}

function Telemetry({ state }: { state: GameState | null }) {
  const player = state?.player;
  const status = useCatalog().status;
  const anchored =
    player?.grapple === 'attached' || player?.grapple === 'reeling';

  return (
    <aside className="absolute right-6 top-6 w-[19rem] border border-line bg-panel/95 p-3 shadow-[0_0_0_1px_rgba(8,10,9,0.6)]">
      <div className="flex items-center justify-between border-b border-line pb-2 text-[10px] tracking-[0.24em]">
        <span className="text-muted">TELEMETRIA</span>
        <span className="text-cyan">10 HZ</span>
      </div>

      <dl className="mt-2 space-y-1 text-[11px] tracking-[0.04em]">
        <Row label="FPS" value={state ? formatNumber(state.fps) : '—'} />
        <Row
          label="POS"
          value={player ? formatVector(player.position.x, player.position.y) : '—'}
        />
        <Row
          label="VEL"
          value={player ? formatVector(player.velocity.x, player.velocity.y) : '—'}
        />
        <Row
          label="GROUNDED"
          value={player ? glyph(player.grounded, 'SIM', 'NÃO') : '—'}
          tone={player?.grounded ? 'text-olive' : 'text-muted'}
        />
        <Row
          label="CROUCH"
          value={player ? glyph(player.crouching, 'SIM', 'NÃO') : '—'}
          tone={player?.crouching ? 'text-amber' : 'text-muted'}
        />
        <Row
          label="MIRA"
          value={player ? `${formatNumber(player.aimAngle, 1)}°` : '—'}
          tone="text-cyan"
        />
        <Row
          label="GRAPPLE"
          value={player ? player.grapple.toUpperCase() : '—'}
          tone={grappleTone(player?.grapple)}
        />
        <Row
          label="JUMP"
          value={player ? (anchored ? 'DETACH' : '—') : '—'}
          tone={anchored ? 'text-cyan' : 'text-muted'}
        />
        <Row label="ALCANCE" value="1280 px" tone="text-cyan" />
        <Row
          label="CATÁLOGO"
          value={catalogLabel(status)}
          tone={status?.state === 'error' ? 'text-rust' : 'text-cyan'}
        />
      </dl>
    </aside>
  );
}

function Vitals({ state }: { state: GameState | null }) {
  const run = state?.run;
  const player = state?.player;

  const hp = run?.hp ?? MOCK_RUN.hp;
  const maxHp = run?.maxHp ?? MOCK_RUN.maxHp;
  const stamina = run?.stamina ?? MOCK_RUN.stamina;
  const maxStamina = run?.maxStamina ?? MOCK_RUN.maxStamina;
  const ammo = run?.ammo ?? MOCK_RUN.ammo;
  const reserveAmmo = run?.reserveAmmo ?? MOCK_RUN.reserveAmmo;
  const weightRatio = player?.weightRatio ?? 0.5;
  const maxWeightKg = run?.maxBackpackWeightKg ?? MOCK_RUN.maxWeightKg;
  const weightKg = run?.backpackWeightKg ?? weightRatio * MOCK_RUN.maxWeightKg;
  const band = weightBand(weightRatio);

  return (
    <section className="absolute bottom-6 left-6 w-[23rem] border border-line bg-panel/95 p-4">
      <div className="flex items-center justify-between border-b border-line pb-2">
        <p className="text-[10px] tracking-[0.24em] text-muted">OPERATOR STATUS</p>
        <span className="border border-line px-1.5 py-0.5 text-[9px] tracking-[0.18em] text-muted">
          MOCK
        </span>
      </div>

      <div className="mt-3 space-y-3">
        <Meter
          label="HP"
          value={hp}
          max={maxHp}
          tone="olive"
          valueText={`${formatNumber(hp)} / ${formatNumber(maxHp)}`}
        />
        <Meter
          label="STAMINA"
          value={stamina}
          max={maxStamina}
          tone="cyan"
          valueText={`${formatNumber(stamina)} / ${formatNumber(maxStamina)}`}
        />
        <Meter
          label="PESO // BACKPACK"
          value={weightKg}
          max={maxWeightKg}
          tone={band.tone}
          valueText={`${weightRatio.toFixed(2)} · ${band.label} · ${weightKg.toFixed(1)} KG`}
          hint={`FAIXA ${band.label} · 100% = ${maxWeightKg} KG`}
        />
      </div>

      <div className="mt-4 flex items-end justify-between border-t border-line pt-3">
        <div>
          <p className="text-[10px] tracking-[0.2em] text-muted">MUNIÇÃO</p>
          <p className="mt-1 text-2xl leading-none tracking-[0.08em] text-ink">
            {formatNumber(ammo)}
            <span className="ml-1 text-sm text-muted">/ {formatNumber(reserveAmmo)}</span>
          </p>
        </div>
        <p className="text-right text-[9px] leading-relaxed text-muted">
          ARMA VISUAL
          <br />
          SEM TIRO NA ETAPA 1
        </p>
      </div>

      <div className="mt-4 border-t border-line pt-3">
        <p className="text-[10px] tracking-[0.2em] text-muted">CONTROLES</p>
        <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-[10px] leading-relaxed text-muted">
          <span>
            <span className="text-ink">A/D</span> correr / balanço
          </span>
          <span>
            <span className="text-ink">S</span> agachar
          </span>
          <span className="col-span-2">
            <span className="text-ink">ESPAÇO</span> pular / soltar corda
          </span>
          <span>
            <span className="text-ink">RMB/E</span> grapple / soltar
          </span>
          <span>
            <span className="text-ink">SCROLL</span> corda
          </span>
          <span>
            <span className="text-ink">MOUSE</span> mirar
          </span>
          <span>
            <span className="text-ink">BACKSPACE</span> reset
          </span>
          <span className="col-span-2">
            <span className="text-ink">ALCANCE</span> 1280 px
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={() => gameBus.emit('debug:resetRoom', undefined)}
        className="pointer-events-auto mt-4 w-full border border-amber/50 px-3 py-2 text-[10px] tracking-[0.24em] text-amber transition-colors hover:border-amber hover:bg-amber/10"
      >
        RESET ROOM
      </button>
    </section>
  );
}

/**
 * HUD de debug da sala de teste. Sem imports do Phaser: todo o estado chega
 * pelo snapshot de 10 Hz do GameBus.
 */
export function DebugHud() {
  const state = useGameState();

  return (
    <div className="absolute inset-0">
      <header className="absolute left-6 top-6 flex items-center gap-4 border border-line bg-panel/95 px-4 py-3">
        <div>
          <p className="text-[10px] tracking-[0.28em] text-muted">SIDE EXTRACTION // TEST ROOM</p>
          <p className="mt-1 text-sm tracking-[0.14em] text-ink">OPERATOR // TEST RIG</p>
        </div>
        <span className="border border-amber/50 px-2 py-0.5 text-[10px] tracking-[0.2em] text-amber">
          MOCK
        </span>
      </header>

      <Telemetry state={state} />
      <Vitals state={state} />

      <p className="absolute bottom-6 right-6 border border-line bg-panel/80 px-3 py-2 text-right text-[9px] leading-relaxed tracking-[0.12em] text-muted">
        SALA ASSIMÉTRICA // 3840×2160
        <br />
        SPAWN 480,1680 · TILE 48 · WP3
      </p>
    </div>
  );
}
