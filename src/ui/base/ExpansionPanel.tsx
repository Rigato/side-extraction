import {
  BASE_WING_COSTS,
  BASE_WING_DEFINITIONS,
  DRONE_SAFE_UPGRADE_COST,
  baseCostItemName,
  baseRepairCraftCostMultiplier,
  checkBaseCost,
  formatBaseCost,
  isWingUnlocked,
  type BaseCost,
  type BaseWingId,
} from '../../shared/baseExpansion';
import { formatCredits } from '../../shared/economy';
import { emitUiClick } from '../audio/uiSfx';
import { inventoryCommands } from '../hooks/useInventory';
import type { InventoryUiState } from '../../shared/state';
import { isPetUnlocked } from '../inventory/inventoryViewMath';
import { NpcPortrait } from './NpcPortrait';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const ACTION_BUTTON = `border px-2.5 py-1.5 text-[9px] tracking-[0.14em] transition-colors ${FOCUS_RING}`;

export interface ExpansionPanelProps {
  state: InventoryUiState;
  className?: string;
}

function shortfallLabel(
  cost: BaseCost,
  credits: number,
  state: InventoryUiState,
): string | null {
  const check = checkBaseCost(cost, credits, state.stash, state.backpack);
  if (check.affordable) {
    return null;
  }
  const parts: string[] = [];
  if (check.creditsShort > 0) {
    parts.push(`faltam ${formatCredits(check.creditsShort)}`);
  }
  for (const missing of check.missing) {
    parts.push(`faltam ${missing.quantity}× ${baseCostItemName(missing.defId)}`);
  }
  return parts.join(' · ');
}

function WingActionButton({
  wing,
  state,
}: {
  wing: 2 | 3;
  state: InventoryUiState;
}) {
  const wings = state.baseWings;
  const unlocked = isWingUnlocked(wings, wing);
  const cost = BASE_WING_COSTS[wing];
  const definition = BASE_WING_DEFINITIONS[wing];
  const credits = state.credits ?? 0;
  const check = checkBaseCost(cost, credits, state.stash, state.backpack);
  const disabled = unlocked || !check.affordable;

  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <span
        className={`text-[9px] tracking-[0.12em] ${
          !unlocked && !check.affordable ? 'text-rust' : 'text-muted'
        }`}
      >
        {unlocked
          ? 'ESTADO: DESBLOQUEADA'
          : `CUSTO: ${formatBaseCost(cost)}${
              !check.affordable
                ? ` · ${shortfallLabel(cost, credits, state) ?? 'requisitos insuficientes'}`
                : ''
            }`}
      </span>
      {!unlocked && (
        <button
          type="button"
          aria-label={`Desbloquear ${definition.name}`}
          disabled={disabled}
          title={
            check.affordable
              ? `Debita ${formatBaseCost(cost)} e libera ${definition.name}.`
              : 'Saldo ou materiais insuficientes (Stash + Mochila).'
          }
          onClick={() => {
            emitUiClick(0.7);
            inventoryCommands.unlockBaseWing(wing);
          }}
          className={`${ACTION_BUTTON} ${
            disabled
              ? 'cursor-not-allowed border-line bg-void/30 text-muted/70'
              : 'border-amber/60 bg-amber/10 text-amber hover:border-amber hover:bg-amber/20'
          }`}
        >
          DESBLOQUEAR ALA {wing}
        </button>
      )}
    </div>
  );
}

/**
 * WP3.1 — painel CONSTRUÇÃO: mostra as 3 alas, custos/requisitos/estado e o
 * upgrade do cofre do Drone (2×2 → 3×2). Emite os comandos tipados no bus; o
 * backend valida e publica o novo `inventory:state`.
 */
export function ExpansionPanel({ state, className }: ExpansionPanelProps) {
  const credits = state.credits ?? 0;
  const wings = state.baseWings;
  const safeWidth = state.safeGrid?.width ?? 2;
  const safeHeight = state.safeGrid?.height ?? 2;
  const upgraded = safeWidth === 3 && safeHeight === 2;
  const wing3 = isWingUnlocked(wings, 3);
  /** P5.3: sem Mini-Drone fabricado o cofre não existe — upgrade travado. */
  const petUnlocked = isPetUnlocked(state);
  const droneCost = DRONE_SAFE_UPGRADE_COST;
  const droneCheck = checkBaseCost(
    droneCost,
    credits,
    state.stash,
    state.backpack,
  );
  const droneDisabled =
    !wing3 || !petUnlocked || upgraded || !droneCheck.affordable;
  const discountPercent = Math.round(
    (1 - baseRepairCraftCostMultiplier(wings)) * 100,
  );

  const wingIds: BaseWingId[] = [1, 2, 3];

  return (
    <section
      aria-label="Construção da Base"
      className={`min-w-0 space-y-2 ${className ?? ''}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border border-line/60 bg-void/35 px-2.5 py-2">
        <div>
          <p className="text-[10px] tracking-[0.2em] text-amber">
            CONSTRUÇÃO // EXPANSÃO DA BASE
          </p>
          <p className="mt-0.5 text-[9px] leading-relaxed tracking-[0.08em] text-muted">
            CR + MATERIAIS DA STASH E MOCHILA · DESBLOQUEIO ATÔMICO E PERMANENTE
          </p>
        </div>
        <span className="text-[9px] tracking-[0.14em] text-cyan tabular-nums">
          SALDO {formatCredits(credits)}
        </span>
      </div>

      <div className="grid gap-2 lg:grid-cols-2">
        {wingIds.map((wing) => {
          const definition = BASE_WING_DEFINITIONS[wing];
          const unlocked = isWingUnlocked(wings, wing);
          return (
            <article
              key={wing}
              data-wing={wing}
              className={`border p-2.5 ${
                unlocked
                  ? 'border-amber/55 bg-amber/[0.05]'
                  : 'border-line/60 bg-void/30'
              }`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[10px] font-semibold tracking-[0.16em] text-ink">
                  {definition.name}
                </h3>
                <span
                  className={`text-[9px] tracking-[0.14em] ${
                    unlocked ? 'text-cyan' : 'text-rust'
                  }`}
                >
                  {unlocked ? 'DESBLOQUEADA' : 'BLOQUEADA'}
                </span>
              </div>
              <p className="mt-1 text-[9px] leading-relaxed tracking-[0.06em] text-muted">
                {definition.subtitle}
              </p>
              <p className="mt-1 text-[9px] leading-relaxed tracking-[0.06em] text-muted/85">
                LIBERA: {definition.unlocks.join(' · ')}
              </p>
              {definition.bonus && (
                <p className="mt-0.5 text-[9px] leading-relaxed tracking-[0.06em] text-amber">
                  BÔNUS: {definition.bonus}
                  {wing === 2 && discountPercent > 0 ? ' (ATIVO)' : ''}
                </p>
              )}
              {wing === 1 ? (
                <p className="mt-2 text-[9px] tracking-[0.12em] text-cyan">
                  ESTADO: DESBLOQUEADA DESDE O INÍCIO
                </p>
              ) : (
                <WingActionButton wing={wing} state={state} />
              )}
            </article>
          );
        })}

        <article
          data-drone-upgrade="true"
          className={`border p-2.5 lg:col-span-2 ${
            upgraded
              ? 'border-cyan/50 bg-cyan/[0.05]'
              : 'border-line/60 bg-void/30'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {/* WP3: retrato do tratador de pets / especialista em drones. */}
              <NpcPortrait
                portraitKey="ui_portrait_pet_handler"
                alt="Retrato da especialista em drones"
                width={34}
                height={40}
              />
              <h3 className="text-[10px] font-semibold tracking-[0.16em] text-ink">
                ESPECIALISTA EM DRONES // COFRE SEGURO
              </h3>
            </div>
            <span className="text-[9px] tracking-[0.14em] text-cyan">
              COFRE {safeWidth}×{safeHeight} → 3×2 (6 CÉLULAS)
            </span>
          </div>
          <p className="mt-1 text-[9px] leading-relaxed tracking-[0.06em] text-muted">
            Expande o cofre do drone de 2×2 para 3×2 preservando os itens e as
            regras atuais (nunca aceita armas). Requer Ala 3 desbloqueada e
            Mini-Drone fabricado na Bancada.
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <span
              className={`text-[9px] tracking-[0.12em] ${
                upgraded
                  ? 'text-cyan'
                  : !wing3 || !petUnlocked || !droneCheck.affordable
                    ? 'text-rust'
                    : 'text-muted'
              }`}
            >
              {upgraded
                ? 'ESTADO: COFRE EXPANDIDO (3×2)'
                : !wing3
                  ? `REQUER ALA 3 · CUSTO: ${formatBaseCost(droneCost)}`
                  : !petUnlocked
                    ? `REQUER MINI-DRONE FABRICADO · CUSTO: ${formatBaseCost(droneCost)}`
                    : `CUSTO: ${formatBaseCost(droneCost)}${
                        !droneCheck.affordable
                          ? ` · ${shortfallLabel(droneCost, credits, state) ?? 'requisitos insuficientes'}`
                          : ''
                      }`}
            </span>
            {!upgraded && (
              <button
                type="button"
                aria-label="Expandir cofre do drone para 3×2"
                disabled={droneDisabled}
                title={
                  !wing3
                    ? 'Desbloqueie a Ala 3 primeiro.'
                    : !petUnlocked
                      ? 'Fabrique o Mini-Drone na Bancada para liberar o cofre.'
                      : !droneCheck.affordable
                        ? 'Saldo ou eletrônicos insuficientes.'
                        : `Debita ${formatBaseCost(droneCost)} e expande o cofre para 3×2.`
                }
                onClick={() => {
                  if (droneDisabled) {
                    return;
                  }
                  emitUiClick(0.7);
                  inventoryCommands.upgradeDroneSafe();
                }}
                className={`${ACTION_BUTTON} ${
                  droneDisabled
                    ? 'cursor-not-allowed border-line bg-void/30 text-muted/70'
                    : 'border-cyan/60 bg-cyan/10 text-cyan hover:border-cyan hover:bg-cyan/20'
                }`}
              >
                EXPANDIR COFRE (3×2)
              </button>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}
