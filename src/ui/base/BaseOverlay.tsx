import { useEffect, useState } from 'react';
import { gameBus } from '../../shared/gameBus';
import {
  ITEM_DEFS,
  type ContainerId,
  type GridItem,
} from '../../shared/items';
import type { InventoryUiState } from '../../shared/state';
import { useGameState } from '../hooks/useGameState';
import { inventoryCommands, useInventory } from '../hooks/useInventory';
import { InventoryGrid } from '../inventory/InventoryGrid';
import { ItemDetails } from '../inventory/ItemDetails';
import { LoadoutPanel } from '../inventory/LoadoutPanel';
import { WeightBar } from '../inventory/WeightBar';
import {
  DEFAULT_CELL_SIZE,
  activeLoadoutWeapon,
  canPlaceInstance,
  clampItemCell,
  findEquippedSlotIndex,
  findGridItem,
  formatWeightKg,
  isSameCell,
  itemFootprint,
  modSlotForDef,
  resolveItemDef,
  type Cell,
  type ItemDefLookup,
} from '../inventory/inventoryViewMath';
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

interface Selection {
  readonly item: GridItem;
  readonly container: ContainerId;
}

function containerLabel(container: ContainerId): string {
  return container === 'stash' ? 'STASH' : 'MOCHILA';
}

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
 * Abrigo mínimo (`UiMode 'base'`): stash, mochila, loadout, peso, kit básico,
 * descarte e entrada na próxima raid.
 *
 * Reusa as grades/cards e o painel de detalhes da Etapa 2; toda mutação sai
 * como `cmd:*` no GameBus (o Phaser continua dono do inventário e do save).
 * A montagem por `uiMode` é do WP7 em `App.tsx`. O botão de kit básico usa o
 * MESMO grant do backend (`buildBasicKitGrant` + munição da mochila por tipo);
 * o backend ainda é quem aplica e responde com toast quando o grant é vazio.
 * Consumíveis não têm `onUse` aqui: a cura vale só durante a run, já que a
 * próxima raid recria o operador com HP cheio.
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rejection, setRejection] = useState<string | null>(null);
  const size =
    Number.isFinite(cellSize) && cellSize > 0 ? cellSize : DEFAULT_CELL_SIZE;

  const seed =
    seedOverride !== undefined
      ? seedOverride
      : (snapshot?.run.raidSeed ??
        gameBus.getRunEnded()?.stats.seed ??
        null);

  const summary = summarizeBase(state);
  const kitGrant = state ? computeBasicKitGrant(state) : null;
  const kitNeeded = isBasicKitNeeded(state);

  useEffect(() => {
    if (!rejection) {
      return;
    }

    const timer = window.setTimeout(() => setRejection(null), 2800);
    return () => window.clearTimeout(timer);
  }, [rejection]);

  let selection: Selection | null = null;
  if (state && selectedId) {
    const inBackpack = findGridItem(state.backpack, selectedId);
    if (inBackpack) {
      selection = { item: inBackpack, container: 'backpack' };
    } else {
      const inStash = findGridItem(state.stash, selectedId);
      if (inStash) {
        selection = { item: inStash, container: 'stash' };
      }
    }
  }

  const selectedDef = selection
    ? resolveItemDef(defs, selection.item.instance.defId)
    : null;
  const activeWeapon = state ? activeLoadoutWeapon(state.loadout) : null;
  const selectedSlot =
    state && selection
      ? findEquippedSlotIndex(
          state.loadout,
          selection.item.instance.instanceId,
        )
      : null;
  const selectedEquipped = selectedSlot !== null;
  const selectedMod =
    selectedDef?.category === 'mod'
      ? (selection?.item.instance ?? null)
      : null;

  const reject = (message: string) => setRejection(message);

  const handleSelectItem = (item: GridItem) => {
    setSelectedId(item.instance.instanceId);
  };

  /** Duplo clique em mod: acopla direto no socket declarado em MOD_DEFS. */
  const handleItemDoubleClick = (item: GridItem) => {
    const def = resolveItemDef(defs, item.instance.defId);
    if (def?.category !== 'mod') {
      return;
    }

    const slot = modSlotForDef(item.instance.defId);
    if (!slot) {
      reject(`Mod sem slot conhecido: ${def.name}.`);
      return;
    }

    if (!activeWeapon) {
      reject('Equipe uma arma antes de acoplar mods.');
      return;
    }

    setSelectedId(item.instance.instanceId);
    inventoryCommands.attachMod(item.instance.instanceId, slot);
  };

  const handleMoveTo = (to: ContainerId) => {
    if (!selection) {
      return;
    }
    inventoryCommands.moveItem(
      selection.container,
      to,
      selection.item.instance.instanceId,
    );
  };

  /** Fallback clique-seleciona + clique na célula, igual ao overlay de TAB. */
  const handleCellClick = (target: ContainerId, cell: Cell) => {
    if (!state || !selection) {
      return;
    }

    const targetGrid = target === 'stash' ? state.stash : state.backpack;
    const footprint = itemFootprint(selectedDef);
    const clamped = clampItemCell(
      cell.x,
      cell.y,
      footprint.w,
      footprint.h,
      targetGrid.width,
      targetGrid.height,
    );

    if (
      !canPlaceInstance(
        targetGrid,
        selection.item.instance,
        defs,
        clamped.x,
        clamped.y,
        selection.item.instance.instanceId,
      )
    ) {
      reject(`Não cabe em ${containerLabel(target)} nessa posição.`);
      return;
    }

    if (
      selection.container === target &&
      isSameCell(clamped, { x: selection.item.x, y: selection.item.y })
    ) {
      return;
    }

    inventoryCommands.moveItem(
      selection.container,
      target,
      selection.item.instance.instanceId,
      clamped.x,
      clamped.y,
    );
  };

  const loadoutLabel = baseLoadoutLabel(state?.loadout ?? null);
  const seedLabel = seed === null ? '—' : formatSeed(seed);

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-void/90 p-4 md:p-6 ${
        className ?? ''
      }`}
    >
      <section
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
              STASH PERSISTENTE · MOCHILA E LOADOUT VÃO COM VOCÊ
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
                kitNeeded
                  ? 'border-amber/50 text-amber'
                  : 'border-olive/40 text-olive'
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
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
              <div className="grid content-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
                <InventoryGrid
                  grid={state.stash}
                  defs={defs}
                  cellSize={size}
                  label="STASH"
                  hint="PERSISTENTE · CLIQUE EM CÉLULA PARA MOVER"
                  selectedInstanceId={selectedId}
                  onSelectItem={handleSelectItem}
                  onItemDoubleClick={handleItemDoubleClick}
                  onCellClick={(cell) => handleCellClick('stash', cell)}
                  emptyMessage="STASH VAZIA"
                />

                <InventoryGrid
                  grid={state.backpack}
                  defs={defs}
                  cellSize={size}
                  label="MOCHILA"
                  hint={`${formatWeightKg(state.weight.kg)} / ${state.weight.maxKg.toFixed(
                    0,
                  )} KG · VAI COM VOCÊ`}
                  selectedInstanceId={selectedId}
                  onSelectItem={handleSelectItem}
                  onItemDoubleClick={handleItemDoubleClick}
                  onCellClick={(cell) => handleCellClick('backpack', cell)}
                  emptyMessage="MOCHILA VAZIA"
                />
              </div>

              <aside className="space-y-3">
                <WeightBar weight={state.weight} />

                <LoadoutPanel
                  loadout={state.loadout}
                  defs={defs}
                  selectedMod={selectedMod}
                  onActivateSlot={(index) =>
                    inventoryCommands.switchWeapon(index)
                  }
                  onUnequip={(index) =>
                    inventoryCommands.unequipWeapon(index)
                  }
                  onAttachMod={(slot) => {
                    if (selectedMod) {
                      inventoryCommands.attachMod(
                        selectedMod.instanceId,
                        slot,
                      );
                    }
                  }}
                  onDetachMod={(slot) => inventoryCommands.detachMod(slot)}
                />

                {/* Consumíveis são usáveis apenas durante a run: sem `onUse`
                    no abrigo, já que a próxima raid recria o player full HP. */}
                <ItemDetails
                  item={selection?.item ?? null}
                  def={selectedDef}
                  container={selection?.container ?? null}
                  defs={defs}
                  equippedWeapon={activeWeapon}
                  equipped={selectedEquipped}
                  equippedSlot={selectedSlot}
                  activeWeaponSlot={state.loadout.activeIndex}
                  onMove={handleMoveTo}
                  onEquip={(slot) => {
                    if (selection) {
                      inventoryCommands.equipWeapon(
                        selection.item.instance.instanceId,
                        slot ?? state.loadout.activeIndex,
                      );
                    }
                  }}
                  onAttachMod={(slot) => {
                    if (selection) {
                      inventoryCommands.attachMod(
                        selection.item.instance.instanceId,
                        slot,
                      );
                    }
                  }}
                  onDetachMod={
                    selectedEquipped
                      ? (slot) => inventoryCommands.detachMod(slot)
                      : undefined
                  }
                  onUnequip={() =>
                    inventoryCommands.unequipWeapon(
                      selectedSlot ?? state.loadout.activeIndex,
                    )
                  }
                />
              </aside>
            </div>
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
              CLIQUE SELECIONA · CÉLULA DESTINO MOVE · DETALHES PERMITEM MOVER,
              EQUIPAR E DESCARTAR
            </p>
            <p className="mt-0.5 text-[9px] leading-relaxed tracking-[0.12em] text-muted/85">
              DESCARTE É PERMANENTE E REMOVE A PILHA INTEIRA (2 CLIQUES)
            </p>
            {rejection && (
              <p
                role="alert"
                className="mt-1 text-[10px] tracking-[0.12em] text-rust"
              >
                ✕ {rejection}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              title="Inicia uma nova incursão com seed aleatória; mochila e loadout atuais seguem com você."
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
