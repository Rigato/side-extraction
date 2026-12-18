import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import type { CatalogStatus } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import { ITEM_DEFS, NO_BACKPACK_CARRY_CAPACITY_KG } from '../../shared/items';
import { resolveMode, type GameMode } from '../../shared/routes';
import type { GameState, GrapplePhase } from '../../shared/state';
import { ItemIcon } from '../components/ItemIcon';
import { SegmentedBar } from '../components/SegmentedBar';
import { formatSeed } from '../raid/resultViewMath';
import { useCatalog } from '../hooks/useCatalog';
import { useGameState } from '../hooks/useGameState';
import { useInventory } from '../hooks/useInventory';
import {
  beltStorageGrid,
  resolveEquipment,
  resolveItemDef,
} from '../inventory/inventoryViewMath';
import { emitUiClick } from '../audio/uiSfx';
import { toggleSettings, usePromptPresentation } from '../hooks/useSettings';
import { RaidStatus } from './RaidStatus';
import { WeaponPanel } from './WeaponPanel';

const subscribeAudio = (onStoreChange: () => void) =>
  gameBus.on('audio:state', onStoreChange);
const getAudioSnapshot = () => gameBus.getAudio();

const FALLBACK_MAX_HP = 100;
const FALLBACK_MAX_STAMINA = 100;
/** P5.5: base do operador sem cinto/mochila = 14 kg. */
const FALLBACK_MAX_WEIGHT_KG = NO_BACKPACK_CARRY_CAPACITY_KG;
const SPRINT_WEIGHT_BLOCK_RATIO = 0.95;
const BELT_SLOTS = 3;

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

function weightBand(ratio: number): {
  label: string;
  tone: 'olive' | 'cyan' | 'amber' | 'rust';
} {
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

function ShieldGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="square"
      className={className}
    >
      <path d="M8 1.5 2.5 3.5v4.2c0 3.2 2.4 5.6 5.5 6.8 3.1-1.2 5.5-3.6 5.5-6.8V3.5z" />
      <path d="M8 4.5v4M6 6.5h4" />
    </svg>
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
      <dd className={`truncate text-right tabular-nums ${tone}`}>{value}</dd>
    </div>
  );
}

/**
 * Cluster compacto de vitais (inferior esquerdo).
 *
 * HP com badge de colete, stamina, peso e o cinto rápido 3×1 com a arte real
 * dos itens. Lê `run` e `inventory:state` do barramento; sem polling extra.
 */
function VitalsCluster({ state }: { state: GameState | null }) {
  const inventory = useInventory();
  const run = state?.run;
  const player = state?.player;
  const equipment = resolveEquipment(inventory?.loadout);
  const beltGrid = beltStorageGrid(inventory ?? null);
  const armorDef = equipment.armor
    ? resolveItemDef(ITEM_DEFS, equipment.armor.defId)
    : null;
  const armorReduction = armorDef?.equipment?.damageReduction ?? null;
  const beltSlots = beltGrid?.width ?? BELT_SLOTS;
  const beltItems = Array.from({ length: beltSlots }, (_, index) =>
    beltGrid?.items.find((entry) => entry.x === index && entry.y === 0) ?? null,
  );

  const hp = run?.hp ?? FALLBACK_MAX_HP;
  const maxHp = run?.maxHp ?? FALLBACK_MAX_HP;
  const stamina = run?.stamina ?? FALLBACK_MAX_STAMINA;
  const maxStamina = run?.maxStamina ?? FALLBACK_MAX_STAMINA;
  const weightKg = run?.inventory.weightKg ?? 0;
  const maxWeightKg = run?.inventory.maxWeightKg ?? FALLBACK_MAX_WEIGHT_KG;
  const ratio =
    player?.weightRatio ??
    (maxWeightKg > 0 ? Math.min(1.2, weightKg / maxWeightKg) : 0);
  const sprintBlockedByWeight = ratio >= SPRINT_WEIGHT_BLOCK_RATIO;
  const band = weightBand(ratio);
  const hpLow = maxHp > 0 && hp / maxHp <= 0.25;

  return (
    <section
      aria-label="Vitais do operador"
      className="tac-hud pointer-events-auto absolute bottom-5 left-5 w-[18.5rem] px-2.5 py-2"
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-olive/55" />

      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="text-[9px] tracking-[0.22em] text-muted">HP</span>
          <span
            className={`tac-digits text-lg font-bold leading-none ${
              hpLow ? 'text-rust animate-rust-pulse' : 'text-ink'
            }`}
          >
            {formatNumber(hp)}
            <span className="ml-0.5 text-[10px] font-normal text-muted">
              /{formatNumber(maxHp)}
            </span>
          </span>
        </div>

        <span
          className={`flex shrink-0 items-center gap-1 border px-1.5 py-0.5 text-[8px] tracking-[0.12em] ${
            armorReduction !== null
              ? 'border-ink/45 text-ink'
              : 'border-line/70 text-muted/60'
          }`}
          title={
            armorReduction !== null
              ? `Colete equipado: reduz ${(armorReduction * 100).toFixed(0)}% do dano`
              : 'Sem colete equipado'
          }
        >
          <ShieldGlyph className={armorReduction !== null ? 'text-olive' : 'text-muted/50'} />
          {armorReduction !== null ? `${(armorReduction * 100).toFixed(0)}%` : '—'}
        </span>
      </div>

      <SegmentedBar
        className="mt-1"
        bare
        size="lg"
        segments={16}
        tone={hpLow ? 'rust' : 'olive'}
        value={hp}
        max={maxHp}
        ariaLabel="Pontos de vida"
        pulse={hpLow}
      />

      <div className="mt-1.5 flex items-baseline justify-between gap-2 text-[9px] tracking-[0.16em]">
        <span className="text-muted">STAMINA</span>
        <span className="tabular-nums text-cyan">
          {formatNumber(stamina)}
          <span className="text-muted">/{formatNumber(maxStamina)}</span>
        </span>
      </div>
      <SegmentedBar
        className="mt-0.5"
        bare
        size="sm"
        segments={20}
        tone={sprintBlockedByWeight ? 'rust' : 'cyan'}
        value={stamina}
        max={maxStamina}
        ariaLabel="Stamina"
      />
      {sprintBlockedByWeight && (
        <p
          role="status"
          className="mt-1 border border-rust/60 bg-rust/10 px-1.5 py-0.5 text-[8px] tracking-[0.12em] text-rust"
        >
          SPRINT BLOQUEADO (PESO ≥95%)
        </p>
      )}

      <div className="mt-1.5 flex items-baseline justify-between gap-2 text-[9px] tracking-[0.12em]">
        <span className="text-muted">
          PESO{' '}
          <span className="tabular-nums text-ink">
            {weightKg.toFixed(1)}
            <span className="text-muted"> / {maxWeightKg.toFixed(0)} KG</span>
          </span>
        </span>
        {(band.label === 'PESADO' ||
          band.label === 'CRÍTICO' ||
          sprintBlockedByWeight) && (
          <span
            className={
              band.tone === 'amber' ? 'text-amber' : 'text-rust'
            }
          >
            {band.label}
          </span>
        )}
      </div>
      <SegmentedBar
        className="mt-0.5"
        bare
        size="sm"
        segments={14}
        tone={band.tone}
        value={weightKg}
        max={maxWeightKg}
        ariaLabel="Peso carregado"
      />

      <div className="mt-1.5 flex items-center gap-1">
        <span className="mr-1 text-[8px] tracking-[0.18em] text-muted">CINTO</span>
        {beltItems.map((entry, index) => {
          const def = entry
            ? resolveItemDef(ITEM_DEFS, entry.instance.defId)
            : null;
          return (
            <span
              key={index}
              title={
                def
                  ? `${def.name} · cinto`
                  : 'Cinto rápido vazio — equipe um cinto e itens 1×1'
              }
              className={`relative flex h-7 w-9 items-center justify-center border ${
                def
                  ? 'border-olive/45 bg-void/45'
                  : 'border-dashed border-line/60 bg-void/20'
              }`}
            >
              {def ? (
                <>
                  <ItemIcon defId={entry?.instance.defId} className="h-5 w-5" />
                  {entry?.instance.defId === 'item_grenade' && (
                    <span className="absolute -right-1 -top-1 border border-amber/60 bg-void px-0.5 text-[7px] leading-tight text-amber">
                      G
                    </span>
                  )}
                  {entry && entry.instance.quantity > 1 && (
                    <span className="absolute bottom-0 right-0 bg-void/90 px-0.5 text-[7px] leading-tight tabular-nums text-cyan">
                      {entry.instance.quantity}
                    </span>
                  )}
                </>
              ) : (
                <span aria-hidden className="h-0.5 w-1.5 bg-line/70" />
              )}
            </span>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Único ponto de controle do HUD de raid: `CONFIG [F10]` + mute discreto.
 *
 * A mixagem por barramento vive em CONFIG; não há sliders permanentes nem um
 * segundo botão CFG (o antigo ícone do `AudioControls` e o CFG do RaidStatus).
 */
function RaidTopControls() {
  const audio = useSyncExternalStore(
    subscribeAudio,
    getAudioSnapshot,
    getAudioSnapshot,
  );
  const presentation = usePromptPresentation();
  const muted = audio.muted;

  return (
    <div
      role="group"
      aria-label="Controles do HUD"
      className="tac-hud pointer-events-auto absolute left-4 top-4 flex items-center gap-1 px-1.5 py-1 max-md:left-2 max-md:top-24"
    >
      <button
        type="button"
        aria-label="Abrir configurações"
        title={`Configurações (${presentation.label('settings')}) — áudio, gamepad e prompts`}
        onClick={() => {
          emitUiClick(0.4);
          toggleSettings();
        }}
        className="border border-line/80 px-1.5 py-0.5 text-[8px] tracking-[0.12em] text-muted transition-colors hover:border-cyan/60 hover:text-cyan focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
      >
        CONFIG {presentation.label('settings')}
      </button>
      <button
        type="button"
        aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
        aria-pressed={muted}
        title={
          muted
            ? 'Áudio mudo — clique para reativar'
            : 'Silenciar todo o áudio'
        }
        onClick={() => {
          gameBus.emit('cmd:audio:setMute', { muted: !muted });
          if (!muted) {
            emitUiClick(0.4);
          }
        }}
        className={`flex items-center justify-center border px-1 py-0.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
          muted
            ? 'border-rust/60 text-rust hover:bg-rust/10'
            : 'border-line/80 text-muted hover:border-cyan/60 hover:text-cyan'
        }`}
      >
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          width="13"
          height="13"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="square"
        >
          <path d="M2.5 6h2l3-2.5v9l-3-2.5h-2z" />
          {muted ? (
            <path d="M10 5.5 14 10.5M14 5.5 10 10.5" />
          ) : (
            <path d="M10 5.5c1.2 1.4 1.2 3.6 0 5M12 3.8c2 2.3 2 6.1 0 8.4" />
          )}
        </svg>
      </button>
    </div>
  );
}

function DebugDrawer({
  state,
  mode,
  onClose,
}: {
  state: GameState | null;
  mode: GameMode;
  onClose: () => void;
}) {
  const bodyId = useId();
  const player = state?.player;
  const run = state?.run;
  const status = useCatalog().status;
  const tactical = gameBus.getTacticalHud();
  const presentation = usePromptPresentation();
  const [resetArmed, setResetArmed] = useState(false);
  const anchored =
    player?.grapple === 'attached' || player?.grapple === 'reeling';

  useEffect(() => {
    if (!resetArmed) {
      return;
    }
    const timer = window.setTimeout(() => setResetArmed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [resetArmed]);

  return (
    <aside
      id={bodyId}
      aria-label="Console de debug"
      className="tac-chassis pointer-events-auto absolute right-4 top-14 z-20 w-[19rem] max-w-[calc(100vw-2rem)] px-3 py-2"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line/70 pb-1.5">
        <p className="text-[9px] tracking-[0.22em] text-muted">TELEMETRIA</p>
        <div className="flex items-center gap-1.5">
          <span className="border border-line px-1 py-0.5 text-[8px] tracking-[0.14em] text-cyan">
            10 HZ
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel de debug"
            className="border border-line/70 px-1.5 text-[10px] leading-tight text-muted transition-colors hover:border-ink/50 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
          >
            ×
          </button>
        </div>
      </div>

      <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[9px] leading-tight tracking-[0.04em]">
        <Row label="FPS" value={state ? formatNumber(state.fps) : '—'} />
        <Row
          label="INIMIGOS"
          value={run ? formatNumber(run.enemiesAlive) : '—'}
          tone={run && run.enemiesAlive > 0 ? 'text-amber' : 'text-olive'}
        />
        <Row
          label="POS"
          value={player ? formatVector(player.position.x, player.position.y) : '—'}
        />
        <Row
          label="VEL"
          value={player ? formatVector(player.velocity.x, player.velocity.y) : '—'}
        />
        <Row
          label="MIRA"
          value={player ? `${formatNumber(player.aimAngle, 1)}°` : '—'}
          tone="text-cyan"
        />
        <Row
          label="CROUCH"
          value={player ? glyph(player.crouching, 'SIM', 'NÃO') : '—'}
          tone={player?.crouching ? 'text-amber' : 'text-muted'}
        />
        <Row
          label="GRANADAS"
          value={tactical ? tactical.grenadeCount.toString().padStart(2, '0') : '—'}
          tone={tactical && tactical.grenadeCount > 0 ? 'text-amber' : 'text-muted'}
        />
        <Row
          label="GRAPPLE"
          value={player ? player.grapple.toUpperCase() : '—'}
          tone={grappleTone(player?.grapple)}
        />
        <Row
          label="PULO"
          value={player ? (anchored ? 'DETACH' : '—') : '—'}
          tone={anchored ? 'text-cyan' : 'text-muted'}
        />
        <Row
          label="STATUS"
          value={run ? run.status.toUpperCase() : '—'}
          tone={run?.status === 'dead' ? 'text-rust' : 'text-cyan'}
        />
        <div className="col-span-2">
          <Row
            label="CATÁLOGO"
            value={catalogLabel(status)}
            tone={status?.state === 'error' ? 'text-rust' : 'text-cyan'}
          />
        </div>
        <div className="col-span-2">
          <Row
            label="SEED"
            value={
              run?.raidSeed === null || run?.raidSeed === undefined
                ? '—'
                : formatSeed(run.raidSeed)
            }
          />
        </div>
      </dl>

      <div className="mt-1.5 border-t border-line/70 pt-1.5">
        <p className="text-[8px] tracking-[0.2em] text-muted">CONTROLES</p>
        <p className="mt-1 text-[9px] leading-snug tracking-[0.02em] text-muted">
          {presentation.kind === 'gamepad' ? (
            <>
              <span className="text-ink">STICK ESQ.</span> mover/agachar ·{' '}
              <span className="text-ink">L3</span> correr ·{' '}
              <span className="text-ink">STICK DIR.</span> mira 360° ·{' '}
              <span className="text-ink">{presentation.label('jump')}</span>{' '}
              pular/soltar ·{' '}
              <span className="text-ink">{presentation.label('grapple')}</span>{' '}
              grapple ·{' '}
              <span className="text-ink">{presentation.label('reload')}</span>{' '}
              recarregar ·{' '}
              <span className="text-ink">{presentation.label('swap')}</span>{' '}
              armas ·{' '}
              <span className="text-ink">{presentation.label('interact')}</span>{' '}
              interagir ·{' '}
              <span className="text-ink">{presentation.label('quickUse')}</span>{' '}
              item rápido ·{' '}
              <span className="text-ink">{presentation.label('inventory')}</span>{' '}
              inventário
            </>
          ) : (
            <>
              <span className="text-ink">A/D</span> mover ·{' '}
              <span className="text-ink">SHIFT</span> correr ·{' '}
              <span className="text-ink">S</span> agachar ·{' '}
              <span className="text-ink">ESPAÇO</span> pular/soltar ·{' '}
              <span className="text-ink">RMB/E</span> grapple ·{' '}
              <span className="text-ink">R</span> recarregar ·{' '}
              <span className="text-ink">1/2</span> armas ·{' '}
              <span className="text-ink">E</span> interagir ·{' '}
              {mode === 'raid' ? (
                <>
                  <span className="text-ink">G</span> granada ·{' '}
                </>
              ) : (
                <>
                  <span className="text-ink">BACKSPACE</span> reset ·{' '}
                </>
              )}
              <span className="text-ink">TAB</span> inventário
            </>
          )}
        </p>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-line/70 pt-1.5">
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
          className={`border px-2 py-1 text-[9px] tracking-[0.14em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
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
          className="border border-rust/50 px-2 py-1 text-[9px] tracking-[0.14em] text-rust transition-colors hover:border-rust hover:bg-rust/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
        >
          SIMULAR MORTE
        </button>
      </div>
    </aside>
  );
}

/**
 * HUD dos modos de jogo (`test` e `raid`) — Noir Industrial.
 *
 * A tela de gameplay fica livre: vitais no canto inferior esquerdo, dock de
 * arma no inferior direito, relógio no topo central e um único ponto limpo
 * `CONFIG [F10]` + mute no topo esquerdo. O botão `[F3] DBG` só aparece em
 * `?test=1`/`?debug=1` — na raid normal a tecla F3 continua abrindo o drawer.
 * Telemetria, controles, RESET GERAL e SIMULAR MORTE vivem dentro do drawer
 * (fechado por padrão), sem `z-50`: qualquer modal abre por cima do debug.
 * Sem imports do Phaser — tudo vem do snapshot de 10 Hz.
 */
export function DebugHud() {
  const [mode] = useState<GameMode>(() => resolveMode(window.location.search));
  // F3 sempre abre o drawer; o botão visível é só auxílio de QA/depuração.
  const showDebugButton =
    mode !== 'raid' ||
    new URLSearchParams(window.location.search).get('debug') === '1';
  const [debugOpen, setDebugOpen] = useState(false);
  const state = useGameState();
  const presentation = usePromptPresentation();
  const rawPrompt = state?.run.interactPrompt ?? null;
  const prompt =
    rawPrompt === null ? null : presentation.format(rawPrompt);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'F3' || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      event.preventDefault();
      setDebugOpen((value) => !value);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="absolute inset-0">
      <RaidStatus />

      <RaidTopControls />

      {showDebugButton && (
        <button
          type="button"
          onClick={() => setDebugOpen((value) => !value)}
          aria-expanded={debugOpen}
          aria-label={
            debugOpen ? 'Fechar console de debug' : 'Abrir console de debug'
          }
          title="Telemetria e controles (F3)"
          className={`tac-hud pointer-events-auto absolute right-4 top-4 px-2 py-1 text-[9px] tracking-[0.18em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus ${
            debugOpen
              ? 'border-cyan/60 text-cyan'
              : 'border-line/80 text-muted/80 hover:border-line-hi hover:text-ink'
          }`}
        >
          [F3] DBG
        </button>
      )}

      {debugOpen && (
        <DebugDrawer
          state={state}
          mode={mode}
          onClose={() => setDebugOpen(false)}
        />
      )}

      <VitalsCluster state={state} />

      <div className="pointer-events-none absolute bottom-5 right-5">
        <WeaponPanel />
      </div>

      {prompt && (
        <div className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2">
          <p className="tac-chamfer border border-amber/80 bg-surface-0/92 px-4 py-1.5 text-[11px] tracking-[0.18em] text-amber shadow-[0_8px_28px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(226,168,59,0.25)]">
            {prompt}
          </p>
        </div>
      )}
    </div>
  );
}
