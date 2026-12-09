import { useEffect, useId, useState } from 'react';
import type { CatalogStatus } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import { resolveMode, type GameMode } from '../../shared/routes';
import type { GameState, GrapplePhase } from '../../shared/state';
import { useCatalog } from '../hooks/useCatalog';
import { useGameState } from '../hooks/useGameState';
import { Meter, type MeterTone } from './Meter';
import { RaidStatus } from './RaidStatus';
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

function CollapseGlyph({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center border border-line text-[11px] leading-none text-cyan"
    >
      {open ? '−' : '+'}
    </span>
  );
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
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const player = state?.player;
  const run = state?.run;
  const status = useCatalog().status;
  const anchored =
    player?.grapple === 'attached' || player?.grapple === 'reeling';

  return (
    <aside className="w-full border border-line bg-panel/95 shadow-[0_0_0_1px_rgba(8,10,9,0.6)]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={bodyId}
        aria-label={open ? 'Recolher telemetria' : 'Expandir telemetria'}
        className="pointer-events-auto flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[10px] tracking-[0.24em] transition-colors hover:bg-panel-2/60"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-muted">TELEMETRIA</span>
          <span className="shrink-0 border border-line px-1 py-0.5 text-[9px] tracking-[0.14em] text-cyan">
            10 HZ
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {!open && (
            <span className="text-[10px] tracking-[0.12em] text-muted">
              FPS <span className="text-ink">{state ? formatNumber(state.fps) : '—'}</span>
            </span>
          )}
          <CollapseGlyph open={open} />
        </span>
      </button>

      <div id={bodyId} hidden={!open} className="px-3 pb-3">
        <dl className="space-y-1 border-t border-line pt-2 text-[11px] tracking-[0.04em]">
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
      </div>
    </aside>
  );
}

function Vitals({ state, mode }: { state: GameState | null; mode: GameMode }) {
  // Em viewports baixos (< 800 px) o painel começa recolhido e, se expandido,
  // limita a altura com scroll para não sobrepor o header. O limite desconta o
  // rodapé fixo de ações de debug (sempre visível fora do corpo rolável).
  const shortViewport = window.innerHeight < 800;
  const [open, setOpen] = useState(() => !shortViewport);
  // Reset geral exige confirmação: 1º clique arma, 2º executa (janela de 3 s).
  const [resetArmed, setResetArmed] = useState(false);
  useEffect(() => {
    if (!resetArmed) {
      return;
    }
    const timer = window.setTimeout(() => setResetArmed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [resetArmed]);
  const bodyId = useId();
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
  const hpLow = maxHp > 0 && hp / maxHp <= 0.25;

  return (
    <section className="absolute bottom-6 left-6 w-[21rem] border border-line bg-panel/95">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={bodyId}
        aria-label={open ? 'Recolher painel operator status' : 'Expandir painel operator status'}
        className="pointer-events-auto flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-panel-2/60"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[10px] tracking-[0.22em] text-muted">
            OPERATOR STATUS
          </span>
          <span className="shrink-0 border border-cyan/40 px-1 py-0.5 text-[8px] tracking-[0.16em] text-cyan">
            LIVE
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {!open && (
            <span className={`text-[10px] tracking-[0.08em] ${hpLow ? 'text-rust' : 'text-olive'}`}>
              HP {formatNumber(hp)}/{formatNumber(maxHp)}
            </span>
          )}
          <CollapseGlyph open={open} />
        </span>
      </button>

      <div
        id={bodyId}
        hidden={!open}
        className={`border-t border-line px-3 pb-3 pt-2 ${
          shortViewport ? 'max-h-36 overflow-y-auto' : ''
        }`}
      >
        <div className="grid grid-cols-2 gap-2">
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
        </div>
        <Meter
          className="mt-2"
          label="PESO // BACKPACK"
          value={weightKg}
          max={maxWeightKg}
          tone={band.tone}
          valueText={`${weightKg.toFixed(1)} / ${maxWeightKg.toFixed(0)} KG · ${band.label}`}
          hint={`${usedSlots}/${totalSlots} SLOTS · ${itemCount} ITENS · ${enemiesAlive} INIMIGOS`}
        />

        <div className="mt-2 border-t border-line pt-2">
          <p className="text-[9px] leading-none tracking-[0.2em] text-muted">CONTROLES</p>
          <p className="mt-1 text-[9px] leading-snug tracking-[0.04em] text-muted">
            <span className="block">
              <span className="text-ink">A/D</span> mover ·{' '}
              <span className="text-ink">S</span> agachar ·{' '}
              <span className="text-ink">ESPAÇO</span> pular/soltar
            </span>
            <span className="block">
              <span className="text-ink">RMB/E</span> grapple (segure recolhe) ·{' '}
              <span className="text-ink">SCROLL</span> corda
            </span>
            <span className="block">
              <span className="text-ink">MOUSE</span> mirar ·{' '}
              <span className="text-ink">LMB</span> atirar ·{' '}
              <span className="text-ink">R</span> recarregar
            </span>
            <span className="block">
              <span className="text-ink">1/2</span> armas ·{' '}
              <span className="text-ink">E</span> interagir ·{' '}
              {mode === 'raid' && (
                <>
                  <span className="text-ink">G</span> granada ·{' '}
                </>
              )}
              <span className="text-ink">TAB inv.</span>
              {mode !== 'raid' && (
                <>
                  {' · '}
                  <span className="text-ink">BACKSPACE</span> reset
                </>
              )}
            </span>
          </p>
        </div>

      </div>

      {/*
       * Ações de debug ficam fora do corpo colapsável/rolável: no viewport
       * baixo o painel começa recolhido e o corpo limita a altura com scroll,
       * então os botões sumiam ou ficavam abaixo do corte (clique ia para o
       * canvas). O z-50 mantém o rodapé clicável sobre os overlays modais.
       */}
      <div className="relative z-50 grid grid-cols-2 gap-2 border-t border-line bg-panel/95 px-3 pb-3 pt-2">
        <button
          type="button"
          onClick={() => {
            if (!resetArmed) {
              setResetArmed(true);
              return;
            }
            setResetArmed(false);
            gameBus.emit('cmd:resetSave', undefined);
            gameBus.emit('debug:resetRoom', undefined);
          }}
          title="Reseta a sala, a stash, o loadout e a mochila"
          className={`pointer-events-auto border px-2 py-1.5 text-[9px] tracking-[0.16em] transition-colors ${
            resetArmed
              ? 'border-rust bg-rust/15 text-rust hover:bg-rust/25'
              : 'border-amber/50 text-amber hover:border-amber hover:bg-amber/10'
          }`}
        >
          {resetArmed ? 'CONFIRMAR?' : 'RESET GERAL'}
        </button>
        <button
          type="button"
          onClick={() => gameBus.emit('cmd:simulateDeath', undefined)}
          className="pointer-events-auto border border-rust/50 px-2 py-1.5 text-[9px] tracking-[0.16em] text-rust transition-colors hover:border-rust hover:bg-rust/10"
        >
          SIMULAR MORTE
        </button>
      </div>
    </section>
  );
}

/**
 * HUD de debug dos modos de jogo (`test` e `raid`). Sem imports do Phaser:
 * todo o estado chega pelo snapshot de 10 Hz do GameBus. O painel de arma usa
 * `run.weapon`. Telemetria e Vitals são colapsáveis via estado local.
 *
 * O modo é resolvido uma única vez da URL (mesma fonte do `App`) para
 * condicionar rótulos/hints: a sala de teste mantém os textos históricos;
 * a raid mostra o setor procedural (sem dimensões fixas — o mundo varia por
 * seed e o RaidStatus já exibe seed/relógio).
 */
export function DebugHud() {
  const [mode] = useState<GameMode>(() => resolveMode(window.location.search));
  const state = useGameState();
  const prompt = state?.run.interactPrompt ?? null;

  return (
    <div className="absolute inset-0">
      <div className="absolute left-6 top-6 flex w-[19rem] flex-col gap-2">
        <WeaponPanel />
        <header className="border border-line bg-panel/95 px-3 py-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[9px] leading-none tracking-[0.22em] text-muted">
              {mode === 'raid'
                ? 'SIDE EXTRACTION // RAID SECTOR'
                : 'SIDE EXTRACTION // TEST ROOM'}
            </p>
            <span className="shrink-0 border border-cyan/40 px-1.5 py-0.5 text-[9px] leading-none tracking-[0.16em] text-cyan">
              LIVE
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-none tracking-[0.12em] text-ink">
            {mode === 'raid' ? 'OPERATOR // OPERADOR' : 'OPERATOR // TEST RIG'}
          </p>
        </header>
      </div>

      <div className="absolute right-6 top-6 flex w-[19rem] flex-col gap-2">
        <RaidStatus />
        <Telemetry state={state} />
      </div>

      <Vitals state={state} mode={mode} />

      {prompt && (
        <div className="absolute bottom-24 left-1/2 -translate-x-1/2 border border-amber/60 bg-panel/95 px-4 py-2 text-[11px] tracking-[0.16em] text-amber shadow-[0_8px_28px_rgba(0,0,0,0.45)]">
          {prompt}
        </div>
      )}

      <p className="absolute bottom-6 right-6 border border-line bg-panel/80 px-3 py-2 text-right text-[9px] leading-relaxed tracking-[0.12em] text-muted">
        {mode === 'raid' ? (
          <>
            SETOR PROCEDURAL · SEED NA TELEMETRIA
            <br />
            RELÓGIO E EXTRAÇÃO NA TELEMETRIA DA RAID
          </>
        ) : (
          <>
            SALA ASSIMÉTRICA // 3840×2160
            <br />
            SPAWN 480,1680 · TILE 48 · ETAPA 2
          </>
        )}
      </p>
    </div>
  );
}
