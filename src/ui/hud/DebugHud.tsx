import type { CatalogStatus } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import type { GameState, GrapplePhase } from '../../shared/state';
import { useCatalog } from '../hooks/useCatalog';
import { useGameState } from '../hooks/useGameState';
import { Meter, type MeterTone } from './Meter';
import { WeaponPanel } from './WeaponPanel';

const FALLBACK_MAX_HP = 100;
const FALLBACK_MAX_WEIGHT_KG = 40;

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
  const run = state?.run;
  const status = useCatalog().status;
  const anchored =
    player?.grapple === 'attached' || player?.grapple === 'reeling';

  return (
    <aside className="w-full border border-line bg-panel/95 p-3 shadow-[0_0_0_1px_rgba(8,10,9,0.6)]">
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
        <Row label="ALCANCE" value="768 px" tone="text-cyan" />
        <Row
          label="INIMIGOS"
          value={run ? formatNumber(run.enemiesAlive) : '—'}
          tone={run && run.enemiesAlive > 0 ? 'text-amber' : 'text-olive'}
        />
        <Row
          label="STATUS"
          value={run ? run.status.toUpperCase() : '—'}
          tone={run?.status === 'dead' ? 'text-rust' : 'text-cyan'}
        />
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

  const hp = run?.hp ?? FALLBACK_MAX_HP;
  const maxHp = run?.maxHp ?? FALLBACK_MAX_HP;
  const stamina = run?.stamina ?? FALLBACK_MAX_HP;
  const maxStamina = run?.maxStamina ?? FALLBACK_MAX_HP;
  const inventory = run?.inventory;
  const weightKg = inventory?.weightKg ?? 0;
  const maxWeightKg = inventory?.maxWeightKg ?? FALLBACK_MAX_WEIGHT_KG;
  const weightRatio = player?.weightRatio ?? 0;
  const band = weightBand(weightRatio);
  const usedSlots = inventory?.usedSlots ?? 0;
  const totalSlots = inventory?.totalSlots ?? 0;
  const itemCount = inventory?.itemCount ?? 0;
  const enemiesAlive = run?.enemiesAlive ?? 0;
  const weapon = run?.weapon ?? null;
  const hpLow = maxHp > 0 && hp / maxHp <= 0.25;

  return (
    <section className="absolute bottom-6 left-6 w-[23rem] border border-line bg-panel/95 p-4">
      <div className="flex items-center justify-between border-b border-line pb-2">
        <p className="text-[10px] tracking-[0.24em] text-muted">OPERATOR STATUS</p>
        <span className="border border-cyan/40 px-1.5 py-0.5 text-[9px] tracking-[0.18em] text-cyan">
          LIVE
        </span>
      </div>

      <div className="mt-3 space-y-3">
        <Meter
          label="HP"
          value={hp}
          max={maxHp}
          tone={hpLow ? 'rust' : 'olive'}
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
          valueText={`${weightKg.toFixed(1)} / ${maxWeightKg.toFixed(0)} KG · ${band.label}`}
          hint={`${usedSlots}/${totalSlots} SLOTS · ${itemCount} ITENS · 100% = ${maxWeightKg.toFixed(0)} KG`}
        />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-[9px] tracking-[0.1em]">
        <div>
          <p className="text-muted">INIMIGOS</p>
          <p className={`mt-0.5 text-lg leading-none ${enemiesAlive > 0 ? 'text-amber' : 'text-olive'}`}>
            {enemiesAlive}
          </p>
        </div>
        <div>
          <p className="text-muted">MOCHILA</p>
          <p className="mt-0.5 text-lg leading-none text-ink">{itemCount}</p>
        </div>
        <div>
          <p className="text-muted">SLOTS</p>
          <p className="mt-0.5 text-lg leading-none text-ink">
            {usedSlots}
            <span className="text-[10px] text-muted">/{totalSlots}</span>
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-end justify-between border-t border-line pt-3">
        <div className="min-w-0">
          <p className="text-[10px] tracking-[0.2em] text-muted">ARMA</p>
          <p className="mt-1 truncate text-sm leading-none tracking-[0.06em] text-ink">
            {weapon ? weapon.name : 'SEM ARMA'}
          </p>
        </div>
        <p className="text-right text-[10px] leading-relaxed text-muted">
          {weapon ? (
            <>
              <span className="text-ink">{weapon.ammoInMagazine}</span> / {weapon.magazineSize}
              <br />
              RESERVA <span className="text-cyan">{weapon.reserveAmmo}</span>
            </>
          ) : (
            'TAB → EQUIPAR'
          )}
        </p>
      </div>

      <div className="mt-3 border-t border-line pt-3">
        <p className="text-[10px] tracking-[0.2em] text-muted">CONTROLES</p>
        <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-[10px] leading-relaxed text-muted">
          <span>
            <span className="text-ink">A/D</span> correr / balanço
          </span>
          <span>
            <span className="text-ink">S</span> agachar
          </span>
          <span>
            <span className="text-ink">ESPAÇO</span> pular / soltar
          </span>
          <span>
            <span className="text-ink">RMB/E</span> grapple · segure recolhe
          </span>
          <span>
            <span className="text-ink">1/2</span> trocar arma
          </span>
          <span>
            <span className="text-ink">LMB</span> atirar
          </span>
          <span>
            <span className="text-ink">R</span> recarregar
          </span>
          <span>
            <span className="text-ink">E</span> interagir
          </span>
          <span>
            <span className="text-ink">TAB</span> inventário
          </span>
          <span>
            <span className="text-ink">MOUSE</span> mirar
          </span>
          <span>
            <span className="text-ink">SCROLL</span> corda
          </span>
          <span className="col-span-2">
            <span className="text-ink">BACKSPACE</span> reset rápido
          </span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => gameBus.emit('debug:resetRoom', undefined)}
          className="pointer-events-auto border border-amber/50 px-3 py-2 text-[10px] tracking-[0.18em] text-amber transition-colors hover:border-amber hover:bg-amber/10"
        >
          RESET ROOM
        </button>
        <button
          type="button"
          onClick={() => gameBus.emit('cmd:simulateDeath', undefined)}
          className="pointer-events-auto border border-rust/50 px-3 py-2 text-[10px] tracking-[0.18em] text-rust transition-colors hover:border-rust hover:bg-rust/10"
        >
          SIMULAR MORTE
        </button>
      </div>
    </section>
  );
}

/**
 * HUD de debug da sala de teste. Sem imports do Phaser: todo o estado chega
 * pelo snapshot de 10 Hz do GameBus. O painel de arma usa `run.weapon`.
 */
export function DebugHud() {
  const state = useGameState();
  const prompt = state?.run.interactPrompt ?? null;

  return (
    <div className="absolute inset-0">
      <header className="absolute left-6 top-6 flex items-center gap-4 border border-line bg-panel/95 px-4 py-3">
        <div>
          <p className="text-[10px] tracking-[0.28em] text-muted">SIDE EXTRACTION // TEST ROOM</p>
          <p className="mt-1 text-sm tracking-[0.14em] text-ink">OPERATOR // TEST RIG</p>
        </div>
        <span className="border border-cyan/40 px-2 py-0.5 text-[10px] tracking-[0.2em] text-cyan">
          LIVE
        </span>
      </header>

      <div className="absolute right-6 top-6 flex w-[19rem] flex-col gap-3">
        <Telemetry state={state} />
        <WeaponPanel />
      </div>

      <Vitals state={state} />

      {prompt && (
        <div className="absolute bottom-24 left-1/2 -translate-x-1/2 border border-amber/60 bg-panel/95 px-4 py-2 text-[11px] tracking-[0.16em] text-amber shadow-[0_8px_28px_rgba(0,0,0,0.45)]">
          {prompt}
        </div>
      )}

      <p className="absolute bottom-6 right-6 border border-line bg-panel/80 px-3 py-2 text-right text-[9px] leading-relaxed tracking-[0.12em] text-muted">
        SALA ASSIMÉTRICA // 3840×2160
        <br />
        SPAWN 480,1680 · TILE 48 · ETAPA 2
      </p>
    </div>
  );
}
