/**
 * WP3.4 — Painel de Configurações (modal global acessível de qualquer cena).
 *
 * - Áudio: sliders SFX/Ambiência + mute emitem `cmd:audio:setBusVolume` /
 *   `cmd:audio:setMute` (mesmo contrato do `AudioControls`); o `AudioSystem`
 *   aplica, persiste em `audio:v1` e republica `audio:state`.
 * - Gamepad: deadzone/sensibilidade e modo de prompts persistem no
 *   `settingsStore` (`side-extraction:settings:v1`) em tempo real.
 * - WP4.2: brilho/penumbra ambiente (`ambientVisibility`, 0..100, padrão 40)
 *   na MESMA chave de settings, global e independente dos slots de save. O
 *   slider usa `icon_brightness` via `CatalogIcon`, com fallback SVG próprio
 *   quando o PNG não estiver publicado. O efeito é lido pelo LightingSystem e
 *   pelo FogOfWarSystem em runtime, sem recriar a cena.
 * - Indicador de mapeamento: controle conectado, layout detectado, botões
 *   ativos e resumo dos bindings.
 * - Hard Reset: reutiliza `HardResetAction` (confirmação armada em 2 cliques)
 *   e o comando existente `cmd:resetSave`.
 */
import { useEffect } from 'react';
import {
  formatSliderDb,
  type AudioBusId,
} from '../../shared/audio';
import {
  PROMPT_MODES,
  promptLabel,
  type PromptAction,
  type PromptMode,
} from '../../shared/gamepadMath';
import { gameBus } from '../../shared/gameBus';
import { settingsStore, SETTINGS_STORAGE_KEY } from '../../shared/settings';
import { emitUiClick } from '../audio/uiSfx';
import { CatalogIcon } from '../components/CraftIcons';
import { TerminalBadge, TerminalFrame } from '../components/TerminalFrame';
import { useFocusTrap } from '../hooks/useFocusTrap';
import {
  closeSettings,
  useAmbientVisibility,
  useAudioSettings,
  useInputState,
  useSettingsSnapshot,
} from '../hooks/useSettings';
import { HardResetAction } from '../inventory/HardResetAction';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const SECTION =
  'border border-line/70 bg-void/40 px-3 py-2.5';

const PROMPT_MODE_LABEL: Readonly<Record<PromptMode, string>> = {
  auto: 'Auto',
  keyboard: 'Teclado',
  gamepad: 'Gamepad',
};

/** Chave canônica do `asset_catalog.json` (WP4, `ui/icons`, 32×32 lógicos). */
export const BRIGHTNESS_ICON_KEY = 'icon_brightness';

/**
 * Fallback obrigatório: ícone técnico de lâmpada/raios no chassi Noir
 * Industrial. Nunca há string de caminho solta — `CatalogIcon` lê `path` e
 * dimensões do catálogo publicado no GameBus.
 */
export function BrightnessGlyph({ className }: { className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Brilho ambiente"
      viewBox="0 0 32 32"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      className={`text-amber/85 ${className ?? ''}`}
    >
      <circle cx="16" cy="16" r="6" />
      <path d="M16 2v5M16 25v5M2 16h5M25 16h5" />
      <path d="M6 6l3.5 3.5M22.5 22.5 26 26M26 6l-3.5 3.5M9.5 22.5 6 26" />
    </svg>
  );
}

const MAPPING_ROWS: ReadonlyArray<readonly [PromptAction, string]> = [
  ['jump', 'PULAR / SOLTAR HOOK'],
  ['interact', 'INTERAGIR / FECHAR'],
  ['fire', 'ATIRAR'],
  ['aim', 'MIRA 360°'],
  ['reload', 'RECARREGAR'],
  ['swap', 'TROCAR ARMA'],
  ['grapple', 'GRAPPLING HOOK'],
  ['quickUse', 'ITEM RÁPIDO'],
  ['inventory', 'INVENTÁRIO'],
  ['settings', 'CONFIGURAÇÕES'],
];

function SliderRow({
  id,
  label,
  valueText,
  min,
  max,
  step,
  value,
  ariaLabel,
  onChange,
  hint,
}: {
  readonly id: string;
  readonly label: string;
  readonly valueText: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly ariaLabel: string;
  readonly onChange: (value: number) => void;
  readonly hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <label
          htmlFor={id}
          className="text-[9px] tracking-[0.16em] text-ink"
        >
          {label}
        </label>
        <span className="tac-digits text-[9px] tabular-nums text-cyan">
          {valueText}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={ariaLabel}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        onPointerDown={() => emitUiClick(0.35)}
        className="h-1.5 w-full cursor-pointer accent-cyan"
      />
      {hint && (
        <p className="text-[8px] leading-relaxed tracking-[0.06em] text-muted/80">
          {hint}
        </p>
      )}
    </div>
  );
}

export interface SettingsOverlayProps {
  /** Fecha o painel (botão FECHAR / Esc / B). Default: `closeSettings`. */
  onClose?: () => void;
  className?: string;
}

export function SettingsOverlay({ onClose, className }: SettingsOverlayProps) {
  const dialogRef = useFocusTrap<HTMLElement>();
  const snapshot = useSettingsSnapshot();
  const ambientVisibility = useAmbientVisibility();
  const audio = useAudioSettings();
  const input = useInputState();
  const close = onClose ?? closeSettings;
  const preset = input.preset;
  const layoutLabel = preset === 'playstation' ? 'PLAYSTATION' : 'XBOX';
  const ambientValue = Math.round(ambientVisibility);

  // Mantém o espelho de áudio do SettingsStore alinhado ao mixer.
  useEffect(() => {
    settingsStore.applyAudioState(audio);
  }, [audio]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.altKey || event.ctrlKey || event.metaKey) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      emitUiClick(0.4);
      close();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [close]);

  const setBusVolume = (bus: AudioBusId, volume: number) => {
    gameBus.emit('cmd:audio:setBusVolume', { bus, volume });
  };

  const muted = audio.muted;

  return (
    <div
      className={`pointer-events-auto absolute inset-0 z-[60] flex items-center justify-center bg-void/90 p-2 md:p-3 ${
        className ?? ''
      }`}
    >
      <TerminalFrame
        frameRef={dialogRef}
        role="dialog"
        ariaModal
        ariaLabel="Configurações"
        accent="cyan"
        eyebrow="SIDE EXTRACTION // CONFIGURAÇÕES"
        title="CONFIGURAÇÕES // INPUT, ÁUDIO, ILUMINAÇÃO E SISTEMA"
        subtitle="PREFERÊNCIAS PERSISTIDAS · APLICAÇÃO EM TEMPO REAL"
        badges={
          <>
            <TerminalBadge tone={input.connected ? 'cyan' : 'ink'}>
              {input.connected ? `GAMEPAD ${layoutLabel}` : 'GAMEPAD OFF'}
            </TerminalBadge>
            <TerminalBadge tone="amber">
              INPUT {input.lastInputKind === 'gamepad' ? 'GAMEPAD' : 'TECLADO'}
            </TerminalBadge>
          </>
        }
        actions={
          <button
            type="button"
            onClick={() => {
              emitUiClick(0.6);
              close();
            }}
            className={`border border-line/70 px-2 py-1 text-[9px] tracking-[0.16em] text-muted transition-colors hover:border-cyan/60 hover:text-cyan ${FOCUS_RING}`}
          >
            FECHAR [ESC]
          </button>
        }
        className="h-auto max-h-[92dvh] w-full max-w-[min(96vw,64rem)]"
        bodyClassName="p-3"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[8px] leading-relaxed tracking-[0.1em] text-muted/85">
              {promptLabel('confirm', 'gamepad', { preset })} CONFIRMAR ·{' '}
              {promptLabel('cancel', 'gamepad', { preset })} FECHAR · D-PAD
              NAVEGA · LB/RB TROCAM ABAS · {promptLabel('settings', 'keyboard')}{' '}
              ABRE/FECHA ESTE PAINEL
            </p>
            <button
              type="button"
              onClick={() => {
                emitUiClick(0.6);
                close();
              }}
              className={`border border-cyan/50 px-3 py-1.5 text-[10px] tracking-[0.16em] text-cyan transition-colors hover:border-cyan hover:bg-cyan/10 ${FOCUS_RING}`}
            >
              APLICAR E FECHAR
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <section aria-label="Áudio" className={SECTION}>
            <header className="mb-2 flex items-center justify-between gap-2 border-b border-line/60 pb-1.5">
              <p className="text-[10px] tracking-[0.2em] text-cyan">ÁUDIO</p>
              <button
                type="button"
                aria-pressed={muted}
                aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
                onClick={() => {
                  gameBus.emit('cmd:audio:setMute', { muted: !muted });
                  if (!muted) {
                    emitUiClick(0.4);
                  }
                }}
                className={`border px-2 py-1 text-[9px] tracking-[0.14em] transition-colors ${FOCUS_RING} ${
                  muted
                    ? 'border-rust/60 bg-rust/10 text-rust'
                    : 'border-cyan/50 text-cyan hover:bg-cyan/10'
                }`}
              >
                {muted ? 'MUDO: SIM' : 'MUDO: NÃO'}
              </button>
            </header>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SliderRow
                id="settings-sfx-volume"
                label="VOLUME SFX"
                valueText={formatSliderDb(audio.sfx)}
                min={0}
                max={100}
                step={5}
                value={Math.round(audio.sfx * 100)}
                ariaLabel="Volume de efeitos (SFX)"
                onChange={(value) => setBusVolume('sfx', value / 100)}
              />
              <SliderRow
                id="settings-ambience-volume"
                label="VOLUME AMBIÊNCIA"
                valueText={formatSliderDb(audio.ambience)}
                min={0}
                max={100}
                step={5}
                value={Math.round(audio.ambience * 100)}
                ariaLabel="Volume de ambiência"
                onChange={(value) => setBusVolume('ambience', value / 100)}
              />
            </div>
            <p className="mt-2 text-[8px] leading-relaxed tracking-[0.06em] text-muted/80">
              O mixer persiste volumes e mute em{' '}
              <code>side-extraction:audio:v1</code>; o controle rápido do HUD
              espelha o mesmo estado.
            </p>
          </section>

          <section aria-label="Gamepad" className={SECTION}>
            <header className="mb-2 flex items-center justify-between gap-2 border-b border-line/60 pb-1.5">
              <p className="text-[10px] tracking-[0.2em] text-amber">GAMEPAD</p>
              <span
                className={`border px-1.5 py-0.5 text-[8px] tracking-[0.14em] ${
                  input.connected
                    ? 'border-cyan/50 bg-cyan/10 text-cyan'
                    : 'border-line/70 text-muted'
                }`}
              >
                {input.connected ? 'CONECTADO' : 'DESCONECTADO'}
              </span>
            </header>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SliderRow
                id="settings-deadzone"
                label="DEADZONE"
                valueText={snapshot.deadzone.toFixed(2)}
                min={5}
                max={40}
                step={1}
                value={Math.round(snapshot.deadzone * 100)}
                ariaLabel="Deadzone do gamepad"
                onChange={(value) => settingsStore.setDeadzone(value / 100)}
                hint="Faixa 0,05–0,40 · padrão 0,18"
              />
              <SliderRow
                id="settings-sensitivity"
                label="SENSIBILIDADE DA MIRA"
                valueText={`${snapshot.aimSensitivity.toFixed(2)}×`}
                min={30}
                max={200}
                step={5}
                value={Math.round(snapshot.aimSensitivity * 100)}
                ariaLabel="Sensibilidade da mira"
                onChange={(value) => settingsStore.setAimSensitivity(value / 100)}
                hint="Faixa 0,30×–2,00× · padrão 1,00×"
              />
            </div>
            <div
              role="group"
              aria-label="Modo de prompts"
              className="mt-3 border-t border-line/60 pt-2"
            >
              <p className="mb-1.5 text-[9px] tracking-[0.16em] text-ink">
                MODO DE PROMPTS
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PROMPT_MODES.map((mode) => {
                  const active = snapshot.promptMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={PROMPT_MODE_LABEL[mode]}
                      onClick={() => {
                        emitUiClick(0.5);
                        settingsStore.setPromptMode(mode);
                      }}
                      className={`border px-2.5 py-1 text-[9px] tracking-[0.14em] transition-colors ${FOCUS_RING} ${
                        active
                          ? 'border-amber/70 bg-amber/15 text-amber'
                          : 'border-line/70 text-muted hover:border-cyan/50 hover:text-cyan'
                      }`}
                    >
                      {PROMPT_MODE_LABEL[mode].toUpperCase()}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-[8px] leading-relaxed tracking-[0.06em] text-muted/80">
                AUTO alterna entre teclas e glyphs conforme o último input.
              </p>
            </div>
          </section>

          <section aria-label="Iluminação" className={SECTION}>
            <header className="mb-2 flex items-center justify-between gap-2 border-b border-line/60 pb-1.5">
              <div className="flex items-center gap-2">
                <CatalogIcon
                  iconKey={BRIGHTNESS_ICON_KEY}
                  alt="Brilho ambiente"
                  width={18}
                  height={18}
                  fallback={<BrightnessGlyph />}
                />
                <p className="text-[10px] tracking-[0.2em] text-amber">
                  BRILHO / PENUMBRA AMBIENTE
                </p>
              </div>
              <span className="border border-cyan/50 bg-cyan/10 px-1.5 py-0.5 text-[8px] tracking-[0.14em] text-cyan">
                GLOBAL
              </span>
            </header>
            <SliderRow
              id="settings-ambient-visibility"
              label="VISIBILIDADE AMBIENTE"
              valueText={`${ambientValue}%`}
              min={0}
              max={100}
              step={1}
              value={ambientValue}
              ariaLabel="Brilho/penumbra ambiente"
              onChange={(value) => settingsStore.setAmbientVisibility(value)}
              hint="0% = escuridão profunda · 40% = penumbra equilibrada (padrão) · 100% = mais legível em monitores escuros."
            />
            <p className="mt-2 text-[8px] leading-relaxed tracking-[0.06em] text-muted/80">
              Ajusta apenas o piso de escuridão/luz ambiente; lanterna, visores,
              feixes e FoW mantêm o contraste. Persiste em{' '}
              <code>{SETTINGS_STORAGE_KEY}</code>, independente dos 3 saves —
              vale para Menu, Base e raid.
            </p>
          </section>

          <section
            aria-label="Indicador de gamepad"
            className={`${SECTION} lg:col-span-2`}
          >
            <header className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-1.5">
              <p className="text-[10px] tracking-[0.2em] text-cyan">
                INDICADOR DE MAPEAMENTO
              </p>
              <span className="text-[8px] tracking-[0.12em] text-muted">
                {input.connected
                  ? `LAYOUT ${layoutLabel} · ${input.id ?? 'GAMEPAD'}`
                  : 'SEM CONTROLE — TECLADO/MOUSE OPERANDO NORMALMENTE'}
              </span>
            </header>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              <div>
                <p className="text-[8px] tracking-[0.16em] text-muted">
                  EIXOS (STICK ESQ. / DIR.)
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {[
                    `MOVE X ${input.moveX.toFixed(2)}`,
                    `MOVE Y ${input.moveY.toFixed(2)}`,
                    `AIM X ${input.aimX.toFixed(2)}`,
                    `AIM Y ${input.aimY.toFixed(2)}`,
                  ].map((label) => (
                    <span
                      key={label}
                      className="border border-line/70 px-1.5 py-0.5 text-[8px] tabular-nums tracking-[0.08em] text-ink/90"
                    >
                      {label}
                    </span>
                  ))}
                </div>
                <p className="mt-2 text-[8px] tracking-[0.16em] text-muted">
                  BOTÕES ATIVOS
                </p>
                <div className="mt-1 flex min-h-[1.6rem] flex-wrap gap-1">
                  {input.activeButtons.length === 0 ? (
                    <span className="text-[8px] tracking-[0.08em] text-muted/70">
                      NENHUM
                    </span>
                  ) : (
                    input.activeButtons.map((action) => (
                      <span
                        key={action}
                        data-active-button={action}
                        className="border border-amber/60 bg-amber/10 px-1.5 py-0.5 text-[8px] uppercase tracking-[0.1em] text-amber"
                      >
                        {action}
                      </span>
                    ))
                  )}
                </div>
              </div>
              <dl className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {MAPPING_ROWS.map(([action, description]) => (
                  <div
                    key={action}
                    className="flex items-baseline justify-between gap-2 border-b border-line/40 pb-0.5 text-[8px]"
                  >
                    <dt className="text-muted">{description}</dt>
                    <dd className="text-cyan">
                      {promptLabel(action, 'gamepad', { preset })}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <section
            aria-label="Hard Reset"
            className="border border-rust/45 bg-rust/[0.04] px-3 py-2.5 lg:col-span-2"
          >
            <header className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-rust/30 pb-1.5">
              <p className="text-[10px] tracking-[0.2em] text-rust">
                ZONA DE PERIGO // HARD RESET DO PERFIL
              </p>
              <span className="text-[8px] tracking-[0.12em] text-muted">
                CONFIRMAÇÃO ARMADA EM 2 CLIQUES · ÁUDIO PRESERVADO
              </span>
            </header>
            <p className="mb-2 text-[8px] leading-relaxed tracking-[0.06em] text-muted/85">
              Apaga todo o save do perfil (stash, loadout, progressão e base) e
              restaura o perfil padrão. Reutiliza o comando existente{' '}
              <code>cmd:resetSave</code>; preferências de áudio e de input não
              são apagadas.
            </p>
            <HardResetAction />
          </section>
        </div>
      </TerminalFrame>
    </div>
  );
}
