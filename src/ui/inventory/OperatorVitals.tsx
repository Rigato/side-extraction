import { SegmentedBar, type SegmentedTone } from '../components/SegmentedBar';

/**
 * Valores de vitais lidos do snapshot de gameplay (`state:snapshot`).
 *
 * O overlay obtém estes números via `useGameState()`; o componente é puro e
 * nunca guarda estado local, então cada novo snapshot publicado (10 Hz) é
 * refletido imediatamente — inclusive depois de `USAR` um Medkit.
 */
export interface OperatorVitalsData {
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly maxStamina: number;
}

export interface OperatorVitalsProps {
  vitals: OperatorVitalsData;
  className?: string;
}

const DEFAULT_MAX = 100;

/** Normaliza números ausentes/degenerados sem dividir por zero. */
function normalize(vitals: OperatorVitalsData) {
  const maxHp =
    Number.isFinite(vitals.maxHp) && vitals.maxHp > 0 ? vitals.maxHp : DEFAULT_MAX;
  const maxStamina =
    Number.isFinite(vitals.maxStamina) && vitals.maxStamina > 0
      ? vitals.maxStamina
      : DEFAULT_MAX;

  const clamp = (value: number, max: number) =>
    Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : 0;

  return {
    hp: clamp(vitals.hp, maxHp),
    maxHp,
    stamina: clamp(vitals.stamina, maxStamina),
    maxStamina,
  };
}

function VitalRow({
  label,
  value,
  max,
  tone,
  textTone,
  ariaLabel,
  pulse,
}: {
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly tone: SegmentedTone;
  readonly textTone: string;
  readonly ariaLabel: string;
  readonly pulse?: boolean;
}) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : DEFAULT_MAX;
  const safeValue = Number.isFinite(value) ? Math.max(0, Math.min(safeMax, value)) : 0;
  const ratio = safeMax > 0 ? safeValue / safeMax : 0;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className={`text-[10px] font-semibold tabular-nums ${textTone}`}>
          {label} {Math.round(safeValue)}/{Math.round(safeMax)}
        </span>
        <span className="shrink-0 text-[8px] tabular-nums tracking-[0.12em] text-muted/80">
          {Math.round(ratio * 100)}%
        </span>
      </div>
      <SegmentedBar
        bare
        size="sm"
        segments={16}
        tone={tone}
        value={safeValue}
        max={safeMax}
        ariaLabel={ariaLabel}
        pulse={pulse}
        className="mt-1"
      />
    </div>
  );
}

/**
 * Bloco compacto e de alto contraste com HP e ESTAMINA do operador em incursão.
 *
 * Fica na coluna esquerda do `InventoryWorkspace`, entre o retrato do operador
 * e a faixa de equipamento. Aparece somente quando o chamador fornece `vitals`
 * (ou seja, quando o overlay detecta incursão); fora dela o bloco não existe.
 */
export function OperatorVitals({ vitals, className }: OperatorVitalsProps) {
  const { hp, maxHp, stamina, maxStamina } = normalize(vitals);
  const hpRatio = maxHp > 0 ? hp / maxHp : 0;
  const staminaRatio = maxStamina > 0 ? stamina / maxStamina : 0;

  const hpTone: SegmentedTone = hpRatio <= 0.3 ? 'rust' : hpRatio <= 0.6 ? 'amber' : 'olive';
  const hpTextTone = hpRatio <= 0.3 ? 'text-rust' : hpRatio <= 0.6 ? 'text-amber' : 'text-olive';
  const staminaTone: SegmentedTone = staminaRatio <= 0.25 ? 'amber' : 'cyan';
  const staminaTextTone = staminaRatio <= 0.25 ? 'text-amber' : 'text-cyan';

  return (
    <section
      aria-label="Vitais do operador"
      className={`tac-chassis min-w-0 border border-ink/40 bg-void/85 px-2 py-1.5 ${className ?? ''}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[9px] font-semibold tracking-[0.2em] text-ink">
          VITAIS DO OPERADOR
        </h2>
        <span aria-hidden className="text-[8px] tracking-[0.14em] text-muted/75">
          EM CAMPO
        </span>
      </div>

      <div className="mt-1.5 space-y-1.5">
        <VitalRow
          label="HP"
          value={hp}
          max={maxHp}
          tone={hpTone}
          textTone={hpTextTone}
          ariaLabel="Vida do operador (HP)"
          pulse={hpRatio <= 0.25}
        />
        <VitalRow
          label="ESTAMINA"
          value={stamina}
          max={maxStamina}
          tone={staminaTone}
          textTone={staminaTextTone}
          ariaLabel="Estamina do operador"
        />
      </div>
    </section>
  );
}
