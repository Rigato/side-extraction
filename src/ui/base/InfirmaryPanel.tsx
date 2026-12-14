import {
  MEDIC_BUFF_COST_CR,
  PRE_RAID_BUFF_DEFS,
  PRE_RAID_BUFF_KINDS,
  countDefInBaseMaterials,
  isWingUnlocked,
} from '../../shared/baseExpansion';
import { formatCredits } from '../../shared/economy';
import { emitUiClick } from '../audio/uiSfx';
import { inventoryCommands } from '../hooks/useInventory';
import type { InventoryUiState } from '../../shared/state';
import { NpcPortrait } from './NpcPortrait';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const ACTION_BUTTON = `border px-2.5 py-1.5 text-[9px] tracking-[0.14em] transition-colors ${FOCUS_RING}`;

export interface InfirmaryPanelProps {
  state: InventoryUiState;
  className?: string;
}

/**
 * WP3.1 — painel ALA MÉDICA: atendimento do Médico (cura total) e compra do
 * buff pré-raid pago em CR (`+15 HP máximo` ou `+10% resistência`). Todo o
 * estado vem de `inventory:state`; ações saem como `cmd:*`.
 */
export function InfirmaryPanel({ state, className }: InfirmaryPanelProps) {
  const credits = state.credits ?? 0;
  const wings = state.baseWings;
  const unlocked = isWingUnlocked(wings, 3);
  const activeBuff = state.preRaidBuff ?? null;
  const medSupplies = countDefInBaseMaterials(
    'loot_medsupplies',
    state.stash,
    state.backpack,
  );
  const canBuyBuff = unlocked && activeBuff === null && credits >= MEDIC_BUFF_COST_CR;

  return (
    <section
      aria-label="Ala Médica"
      className={`min-w-0 space-y-2 ${className ?? ''}`}
    >
      <div className="grid gap-3 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        <aside className="flex min-h-[10rem] flex-col items-center justify-end gap-2 border border-line/70 bg-void/30 p-2">
          <NpcPortrait
            portraitKey="ui_portrait_medic"
            alt="Retrato do médico"
            width={96}
            height={108}
          />
          <p className="border border-cyan/40 bg-void/80 px-2 py-0.5 text-[9px] tracking-[0.16em] text-cyan">
            MÉDICO // ALA MÉDICA
          </p>
          <p className="text-center text-[8px] leading-relaxed tracking-[0.08em] text-muted">
            ARMÁRIO MÉDICO: {medSupplies}× suprimentos médicos (stash + mochila)
          </p>
        </aside>

        <div className="min-w-0 space-y-2">
          {!unlocked && (
            <p className="border border-rust/50 bg-rust/[0.06] px-2.5 py-2 text-[9px] leading-relaxed tracking-[0.1em] text-rust">
              ALA 3 BLOQUEADA · desbloqueie em [B] → CONSTRUÇÃO (900 CR + 2×
              Eletrônicos + 2× Suprimentos médicos).
            </p>
          )}

          <div className="border border-line/70 bg-void/30 p-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[10px] tracking-[0.18em] text-ink">
                ATENDIMENTO MÉDICO // CURA TOTAL
              </h3>
              <span className="text-[9px] tracking-[0.12em] text-cyan">
                SEM CUSTO
              </span>
            </div>
            <p className="mt-1 text-[9px] leading-relaxed tracking-[0.06em] text-muted">
              Restaura o HP do operador ao máximo antes de voltar à incursão.
            </p>
            <div className="mt-2">
              <button
                type="button"
                disabled={!unlocked}
                title={
                  unlocked
                    ? 'Cura total no Médico.'
                    : 'Requer Ala 3 desbloqueada.'
                }
                onClick={() => {
                  emitUiClick(0.6);
                  inventoryCommands.medicHeal();
                }}
                className={`${ACTION_BUTTON} ${
                  unlocked
                    ? 'border-cyan/60 bg-cyan/10 text-cyan hover:border-cyan hover:bg-cyan/20'
                    : 'cursor-not-allowed border-line bg-void/30 text-muted/70'
                }`}
              >
                ATENDIMENTO MÉDICO
              </button>
            </div>
          </div>

          <div className="border border-line/70 bg-void/30 p-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[10px] tracking-[0.18em] text-ink">
                BUFF PRÉ-RAID // PRÓXIMA INCURSÃO
              </h3>
              <span
                className={`text-[9px] tracking-[0.12em] ${
                  activeBuff ? 'text-amber' : 'text-muted'
                }`}
              >
                {activeBuff
                  ? `ATIVO: ${PRE_RAID_BUFF_DEFS[activeBuff.kind].label}`
                  : 'SEM BUFF ATIVO'}
              </span>
            </div>
            <p className="mt-1 text-[9px] leading-relaxed tracking-[0.06em] text-muted">
              Custo: {formatCredits(MEDIC_BUFF_COST_CR)} · vale apenas para a
              próxima raid e é consumido ao entrar nela.
            </p>

            <div className="mt-2 grid gap-2 md:grid-cols-2">
              {PRE_RAID_BUFF_KINDS.map((kind) => {
                const def = PRE_RAID_BUFF_DEFS[kind];
                const disabled = !canBuyBuff;
                const reason = !unlocked
                  ? 'Requer Ala 3 desbloqueada.'
                  : activeBuff !== null
                    ? 'Já existe um buff pré-raid ativo.'
                    : credits < MEDIC_BUFF_COST_CR
                      ? `Créditos insuficientes: custa ${formatCredits(MEDIC_BUFF_COST_CR)}.`
                      : `Compra ${def.label} por ${formatCredits(MEDIC_BUFF_COST_CR)}.`;
                return (
                  <div
                    key={kind}
                    data-buff={kind}
                    className="flex flex-col justify-between gap-2 border border-line/70 bg-panel-2/40 p-2"
                  >
                    <div>
                      <p className="text-[10px] font-semibold tracking-[0.12em] text-amber">
                        {def.label}
                      </p>
                      <p className="mt-0.5 text-[9px] leading-relaxed tracking-[0.06em] text-muted">
                        {def.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Comprar ${def.label}`}
                      disabled={disabled}
                      title={reason}
                      onClick={() => {
                        emitUiClick(0.6);
                        inventoryCommands.buyPreRaidBuff(kind);
                      }}
                      className={`${ACTION_BUTTON} self-start ${
                        disabled
                          ? 'cursor-not-allowed border-line bg-void/30 text-muted/70'
                          : 'border-amber/60 bg-amber/10 text-amber hover:border-amber hover:bg-amber/20'
                      }`}
                    >
                      COMPRAR {def.label} ({formatCredits(MEDIC_BUFF_COST_CR)})
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
