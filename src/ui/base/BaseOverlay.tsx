import { useState } from 'react';
import { formatCredits } from '../../shared/economy';
import { gameBus } from '../../shared/gameBus';
import { ITEM_DEFS, SAFE_GRID } from '../../shared/items';
import type { InventoryUiState } from '../../shared/state';
import { TerminalBadge, TerminalFrame } from '../components/TerminalFrame';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useGameState } from '../hooks/useGameState';
import { useInventory } from '../hooks/useInventory';
import { InventoryWorkspace } from '../inventory/InventoryWorkspace';
import { HardResetAction } from '../inventory/HardResetAction';
import type { ItemDefLookup } from '../inventory/inventoryViewMath';
import { emitUiClick } from '../audio/uiSfx';
import { AudioControls } from '../hud/AudioControls';
import { ThinWeightBar } from '../inventory/ThinWeightBar';
import { useResponsiveCellSize } from '../inventory/useResponsiveCellSize';
import { formatSeed } from '../raid/resultViewMath';
import {
  baseLoadoutLabel,
  computeBasicKitGrant,
  isBasicKitNeeded,
  summarizeBase,
} from './baseViewMath';
import { CraftingPanel } from './CraftingPanel';
import { TraderPanel } from './TraderPanel';

type BaseTab = 'stash' | 'craft' | 'trader';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const PRIMARY_ACTION = `border border-amber/70 bg-amber/15 px-5 py-2.5 text-[11px] font-semibold tracking-[0.2em] text-amber transition-colors hover:border-amber hover:bg-amber/25 ${FOCUS_RING}`;

const KIT_ACTION = `border px-3 py-2.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING}`;

export interface BaseOverlayProps {
  /** Override para preview com fixtures; sem ele lê `useInventory()`. */
  state?: InventoryUiState | null;
  /**
   * Seed da última run. Sem override, lê `run.raidSeed` do snapshot (e, como
   * fallback, o último `run:ended` retido). `null` mostra `—`.
   */
  seed?: number | null;
  /** Lookup opcional para preview com fixtures; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  cellSize?: number;
  className?: string;
}

/**
 * Abrigo (`UiMode 'base'`): stash destravada, operador, equipamento, mochila e
 * cinto em três colunas, com kit básico e entrada na próxima raid.
 *
 * Mantém a decisão v0.3.2: o abrigo NÃO duplica a UI — monta o MESMO
 * `InventoryWorkspace` do TAB (`stashAvailable` ligado, `allowUse` desligado) e
 * acrescenta só o chrome do modo base. Consumíveis sem USAR no abrigo porque a
 * próxima raid recria o operador com HP cheio.
 */
export function BaseOverlay({
  state: stateOverride,
  seed: seedOverride,
  defs: defsOverride,
  cellSize,
  className,
}: BaseOverlayProps) {
  const hookState = useInventory();
  const state = stateOverride === undefined ? hookState : stateOverride;
  const snapshot = useGameState();
  const defs = defsOverride ?? ITEM_DEFS;
  const dialogRef = useFocusTrap<HTMLElement>();
  const autoCellSize = useResponsiveCellSize();
  const size = cellSize ?? autoCellSize;
  const [tab, setTab] = useState<BaseTab>('stash');

  // Saldo sempre visível no cabeçalho, independente da aba ativa. O backend
  // publica `credits` junto de `inventory:state`; ausência => 0.
  const credits = state?.credits ?? 0;

  const seed =
    seedOverride !== undefined
      ? seedOverride
      : (snapshot?.run.raidSeed ?? gameBus.getRunEnded()?.stats.seed ?? null);

  const summary = summarizeBase(state);
  const kitGrant = state ? computeBasicKitGrant(state) : null;
  const kitNeeded = isBasicKitNeeded(state);
  const loadoutLabel = baseLoadoutLabel(state?.loadout ?? null);
  const seedLabel = seed === null ? '—' : formatSeed(seed);

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-void/90 p-2 md:p-3 ${
        className ?? ''
      }`}
    >
      <TerminalFrame
        frameRef={dialogRef}
        role="dialog"
        ariaModal
        ariaLabel="Abrigo"
        accent="amber"
        eyebrow="SIDE EXTRACTION // ABRIGO"
        title="ABRIGO // REARMAR E RETORNAR"
        subtitle="STASH PERSISTENTE · EQUIPAMENTO, MOCHILA E CINTO VÃO COM VOCÊ"
        badges={
          <>
            <TerminalBadge
              tone="amber"
              title="Créditos disponíveis no comerciante (WP0.4)"
              className="tabular-nums"
            >
              SALDO {formatCredits(credits)}
            </TerminalBadge>
            <TerminalBadge tone="cyan" title="Seed da última incursão">
              SEED {seedLabel}
            </TerminalBadge>
            {state && (
              <TerminalBadge>
                REV {state.revision.toString().padStart(3, '0')}
              </TerminalBadge>
            )}
            <TerminalBadge tone={kitNeeded ? 'amber' : 'olive'}>
              {loadoutLabel}
            </TerminalBadge>
            <TerminalBadge>
              STASH {summary.stashItems} · MOCHILA {summary.backpackItems}
            </TerminalBadge>
            <TerminalBadge
              tone="cyan"
              title="Cofre seguro do pet: o conteúdo sobrevive à morte."
            >
              COFRE PET {state?.safeGrid?.items.length ?? 0}/
              {Math.max(
                0,
                (state?.safeGrid?.width ?? SAFE_GRID.w) *
                  (state?.safeGrid?.height ?? SAFE_GRID.h),
              )}
            </TerminalBadge>
          </>
        }
        className="h-auto max-h-[92dvh] w-fit max-w-[min(96vw,84rem)]"
        bodyClassName="p-2"
        footer={
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[9px] leading-relaxed tracking-[0.12em] text-muted">
                EQUIPE ARMADURA, CINTO E MOCHILA NA COLUNA DO OPERADOR · CLIQUE EM
                CÉLULA DESTINO PARA MOVER
              </p>
              <p className="mt-0.5 text-[9px] leading-relaxed tracking-[0.12em] text-muted/85">
                MODS: SELECIONE O MOD E CLIQUE NO SLOT DA ARMA ATIVA · DESCARTE É
                PERMANENTE (2 CLIQUES)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {state && <ThinWeightBar weight={state.weight} />}

              <AudioControls className="border-0 bg-transparent px-0" />

              <HardResetAction />

              <button
                type="button"
                onClick={() => {
                  emitUiClick(0.6);
                  gameBus.emit('cmd:requestBasicKit', undefined);
                }}
                disabled={!kitNeeded}
                title={
                  !kitGrant
                    ? 'Inventário indisponível: botão liberado; o backend valida o grant e responde com toast.'
                    : kitNeeded
                      ? kitGrant.equipPistol
                        ? 'Sem arma nos 2 slots: solicita pistola, 45× 9mm e 1 medkit.'
                        : 'Arma equipada sem munição do tipo na mochila: solicita apenas a munição correspondente.'
                      : 'Grant vazio: arma equipada e munição do tipo já na mochila; nada a repor.'
                }
                className={`${KIT_ACTION} ${
                  kitNeeded
                    ? 'border-cyan/50 text-cyan hover:border-cyan hover:bg-cyan/10'
                    : 'cursor-not-allowed border-line bg-void/30 text-muted/70'
                }`}
              >
                EQUIPAMENTO BÁSICO
              </button>

              <button
                type="button"
                onClick={() => {
                  emitUiClick(0.8);
                  gameBus.emit('cmd:startRun', {});
                }}
                title="Inicia uma nova incursão com seed aleatória; equipamento, mochila e cinto atuais seguem com você."
                className={PRIMARY_ACTION}
              >
                ENTRAR NA INCURSÃO
              </button>
            </div>
          </div>
        }
      >
        <div className="mb-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Seções do abrigo">
          <button
            type="button"
            role="tab"
            id="base-tab-stash"
            aria-controls="base-panel-stash"
            aria-selected={tab === 'stash'}
            onClick={() => {
              emitUiClick(0.6);
              setTab('stash');
            }}
            className={`border px-3 py-1.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
              tab === 'stash'
                ? 'border-amber/70 bg-amber/15 text-amber'
                : 'border-line/70 text-muted hover:border-cyan/50 hover:text-cyan'
            }`}
          >
            LOADOUT &amp; STASH
          </button>
          <button
            type="button"
            role="tab"
            id="base-tab-craft"
            aria-controls="base-panel-craft"
            aria-selected={tab === 'craft'}
            onClick={() => {
              emitUiClick(0.6);
              setTab('craft');
            }}
            className={`border px-3 py-1.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
              tab === 'craft'
                ? 'border-amber/70 bg-amber/15 text-amber'
                : 'border-line/70 text-muted hover:border-cyan/50 hover:text-cyan'
            }`}
          >
            BANCADA
          </button>
          <button
            type="button"
            role="tab"
            id="base-tab-trader"
            aria-controls="base-panel-trader"
            aria-selected={tab === 'trader'}
            onClick={() => {
              emitUiClick(0.6);
              setTab('trader');
            }}
            className={`border px-3 py-1.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
              tab === 'trader'
                ? 'border-amber/70 bg-amber/15 text-amber'
                : 'border-line/70 text-muted hover:border-cyan/50 hover:text-cyan'
            }`}
          >
            COMERCIANTE
          </button>
        </div>

        <div
          role="tabpanel"
          id={`base-panel-${tab}`}
          aria-labelledby={`base-tab-${tab}`}
        >
          {!state ? (
            <div className="flex min-h-[18rem] items-center justify-center border border-dashed border-line px-4 py-12 text-center">
              <div>
                <p className="text-[10px] tracking-[0.2em] text-muted">
                  AGUARDANDO INVENTÁRIO DO ABRIGO...
                </p>
                <p className="mt-2 text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
                  O setor publica stash, mochila e loadout ao entrar no modo base.
                </p>
              </div>
            </div>
          ) : tab === 'stash' ? (
            <InventoryWorkspace
              state={state}
              defs={defs}
              cellSize={size}
              stashAvailable
              allowUse={false}
              allowDisassemble={false}
              allowRepair
            />
          ) : tab === 'craft' ? (
            <CraftingPanel state={state} defs={defs} />
          ) : (
            <TraderPanel
              credits={credits}
              stash={state.stash}
              backpack={state.backpack}
              defs={defs}
            />
          )}
        </div>
      </TerminalFrame>
    </div>
  );
}
