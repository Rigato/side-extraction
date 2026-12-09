import { gameBus } from '../../shared/gameBus';
import { ITEM_DEFS } from '../../shared/items';
import type { InventoryUiState } from '../../shared/state';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useGameState } from '../hooks/useGameState';
import { useInventory } from '../hooks/useInventory';
import { InventoryWorkspace } from '../inventory/InventoryWorkspace';
import { ThinWeightBar } from '../inventory/ThinWeightBar';
import { DEFAULT_CELL_SIZE, type ItemDefLookup } from '../inventory/inventoryViewMath';
import { formatSeed } from '../raid/resultViewMath';
import {
  baseLoadoutLabel,
  computeBasicKitGrant,
  isBasicKitNeeded,
  summarizeBase,
} from './baseViewMath';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const PRIMARY_ACTION = `border border-amber/60 bg-amber/5 px-4 py-2.5 text-[10px] tracking-[0.22em] text-amber transition-colors hover:border-amber hover:bg-amber/10 ${FOCUS_RING}`;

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
 * Abrigo (`UiMode 'base'`): stash destravada, faixa de equipamento, mochila e
 * cinto, detalhes fixos, kit básico e entrada na próxima raid.
 *
 * Decisão v0.3.2 (E2): o abrigo NÃO duplica a UI. Ele monta o MESMO
 * `InventoryWorkspace` do TAB (`stashAvailable` ligado e `allowUse` desligado)
 * e acrescenta apenas o chrome do modo base — seed, botão do kit e ENTRAR NA
 * INCURSÃO. Assim equipar/desequipar armadura, cinto e mochila é idêntico nos
 * dois lugares e não há duas implementações de drag/seleção para manter.
 *
 * Consumíveis continuam sem USAR no abrigo: a próxima raid recria o operador
 * com HP cheio, então `allowUse={false}` desliga só essa ação.
 */
export function BaseOverlay({
  state: stateOverride,
  seed: seedOverride,
  defs: defsOverride,
  cellSize = DEFAULT_CELL_SIZE,
  className,
}: BaseOverlayProps) {
  const hookState = useInventory();
  const state = stateOverride === undefined ? hookState : stateOverride;
  const snapshot = useGameState();
  const defs = defsOverride ?? ITEM_DEFS;
  const dialogRef = useFocusTrap<HTMLElement>();

  const seed =
    seedOverride !== undefined
      ? seedOverride
      : (snapshot?.run.raidSeed ??
        gameBus.getRunEnded()?.stats.seed ??
        null);

  const summary = summarizeBase(state);
  const kitGrant = state ? computeBasicKitGrant(state) : null;
  const kitNeeded = isBasicKitNeeded(state);
  const loadoutLabel = baseLoadoutLabel(state?.loadout ?? null);
  const seedLabel = seed === null ? '—' : formatSeed(seed);

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-void/90 p-4 md:p-6 ${
        className ?? ''
      }`}
    >
      <section
        ref={dialogRef}
        className="pointer-events-auto flex max-h-full w-full max-w-[78rem] flex-col border border-line bg-panel/95 shadow-[0_0_0_1px_rgba(8,10,9,0.75),0_24px_80px_rgba(0,0,0,0.6)]"
        role="dialog"
        aria-modal="true"
        aria-label="Abrigo"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] tracking-[0.26em] text-muted">
              SIDE EXTRACTION // ABRIGO
            </p>
            <h2 className="mt-1 text-sm tracking-[0.16em] text-ink">
              ABRIGO // REARMAR E RETORNAR
            </h2>
            <p className="mt-1 text-[9px] tracking-[0.1em] text-muted/85">
              STASH PERSISTENTE · EQUIPAMENTO, MOCHILA E CINTO VÃO COM VOCÊ
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className="border border-cyan/35 px-2 py-1 text-[9px] tracking-[0.12em] text-cyan"
              title="Seed da última incursão"
            >
              SEED {seedLabel}
            </span>
            {state && (
              <span className="border border-line px-2 py-1 text-[9px] tracking-[0.12em] text-muted">
                REV {state.revision.toString().padStart(3, '0')}
              </span>
            )}
            <span
              className={`border px-2 py-1 text-[9px] tracking-[0.12em] ${
                kitNeeded ? 'border-amber/50 text-amber' : 'border-olive/40 text-olive'
              }`}
            >
              {loadoutLabel}
            </span>
            <span className="border border-line px-2 py-1 text-[9px] tracking-[0.12em] text-muted">
              STASH {summary.stashItems} · MOCHILA {summary.backpackItems}
            </span>
          </div>
        </header>

        {state ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <InventoryWorkspace
              state={state}
              defs={defs}
              cellSize={cellSize}
              stashAvailable
              allowUse={false}
            />
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="border border-dashed border-line px-4 py-12 text-center">
              <p className="text-[10px] tracking-[0.2em] text-muted">
                AGUARDANDO INVENTÁRIO DO ABRIGO...
              </p>
              <p className="mt-2 text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
                O setor publica stash, mochila e loadout ao entrar no modo base.
              </p>
            </div>
          </div>
        )}

        <footer className="flex flex-wrap items-end justify-between gap-3 border-t border-line px-4 py-3">
          <div className="min-w-0">
            <p className="text-[9px] leading-relaxed tracking-[0.12em] text-muted">
              EQUIPE ARMADURA, CINTO E MOCHILA PELA FAIXA DO TOPO · CLIQUE EM
              CÉLULA DESTINO PARA MOVER
            </p>
            <p className="mt-0.5 text-[9px] leading-relaxed tracking-[0.12em] text-muted/85">
              MODS: SELECIONE O MOD E CLIQUE NO SLOT DA ARMA ATIVA · DESCARTE É
              PERMANENTE (2 CLIQUES)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {state && <ThinWeightBar weight={state.weight} />}

            <button
              type="button"
              onClick={() => gameBus.emit('cmd:requestBasicKit', undefined)}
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
              className={`border px-3 py-2.5 text-[10px] tracking-[0.18em] transition-colors ${FOCUS_RING} ${
                kitNeeded
                  ? 'border-cyan/50 text-cyan hover:border-cyan hover:bg-cyan/10'
                  : 'cursor-not-allowed border-line bg-void/30 text-muted/80'
              }`}
            >
              EQUIPAMENTO BÁSICO
            </button>

            <button
              type="button"
              onClick={() => gameBus.emit('cmd:startRun', {})}
              title="Inicia uma nova incursão com seed aleatória; equipamento, mochila e cinto atuais seguem com você."
              className={PRIMARY_ACTION}
            >
              ENTRAR NA INCURSÃO
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
