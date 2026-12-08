import { useState } from 'react';
import { ITEM_DEFS, type GridItem } from '../../shared/items';
import type { ContainerUiState } from '../../shared/state';
import { containerCommands, useContainer } from '../hooks/useContainer';
import { InventoryGrid } from '../inventory/InventoryGrid';
import { ITEM_CATEGORY_LABEL } from '../inventory/ItemCard';
import {
  DEFAULT_CELL_SIZE,
  findGridItem,
  formatWeightKg,
  instanceWeightKg,
  resolveItemDef,
  type ItemDefLookup,
} from '../inventory/inventoryViewMath';

export interface ContainerOverlayProps {
  /** Override para preview com fixtures; sem ele lê `useContainer()`. */
  state?: ContainerUiState | null;
  /** Lookup opcional para preview com fixtures; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  cellSize?: number;
  onClose?: () => void;
  className?: string;
}

/**
 * Painel de um container aberto. Lista o conteúdo e emite transferência por
 * item ou "pegar tudo"; o Phaser valida espaço e peso da mochila.
 */
export function ContainerOverlay({
  state: stateOverride,
  defs: defsOverride,
  cellSize = DEFAULT_CELL_SIZE,
  onClose,
  className,
}: ContainerOverlayProps) {
  const hookState = useContainer();
  const state = stateOverride === undefined ? hookState : stateOverride;
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (!state) {
    return null;
  }

  const defs = defsOverride ?? ITEM_DEFS;
  const selected = selectedId ? findGridItem(state.grid, selectedId) : null;
  const isEmpty = state.grid.items.length === 0;

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      containerCommands.closeContainer();
    }
  };

  const handleTake = (instanceId: string) => {
    containerCommands.takeLoot(state.id, instanceId);
  };

  return (
    <div
      className={`pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-void/85 p-4 md:p-6 ${
        className ?? ''
      }`}
    >
      <section
        className="flex max-h-full w-full max-w-[58rem] flex-col border border-line bg-panel/95 shadow-[0_0_0_1px_rgba(8,10,9,0.7),0_24px_80px_rgba(0,0,0,0.55)]"
        role="dialog"
        aria-modal="true"
        aria-label={`Container ${state.title}`}
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] tracking-[0.26em] text-muted">
              SIDE EXTRACTION // CONTAINER
            </p>
            <h2 className="mt-1 truncate text-sm tracking-[0.16em] text-ink">
              {state.title.toUpperCase()}
            </h2>
            <p className="mt-1 truncate text-[8px] tracking-[0.12em] text-muted/70">
              ID {state.id} · {state.grid.width}×{state.grid.height} ·{' '}
              {state.grid.items.length} ITENS
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="border border-line px-2 py-1 text-[9px] tracking-[0.18em] text-muted transition-colors hover:border-amber/60 hover:text-amber"
          >
            FECHAR
          </button>
        </header>

        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-4 md:grid-cols-[auto_minmax(0,1fr)]">
          <InventoryGrid
            grid={state.grid}
            defs={defs}
            cellSize={cellSize}
            label="CONTEÚDO"
            hint="CLIQUE PARA SELECIONAR · PEGAR NA LISTA"
            selectedInstanceId={selectedId}
            onSelectItem={(item) => setSelectedId(item.instance.instanceId)}
            emptyMessage="CONTAINER VAZIO"
          />

          <div className="min-w-0">
            <div className="flex items-center justify-between border-b border-line pb-1.5">
              <p className="text-[10px] tracking-[0.22em] text-muted">ITENS</p>
              <span className="text-[9px] tracking-[0.12em] text-muted">
                {state.grid.items.length}
              </span>
            </div>

            {isEmpty ? (
              <div className="mt-3 border border-dashed border-line/80 px-3 py-8 text-center">
                <p className="text-[9px] tracking-[0.18em] text-muted">VAZIO</p>
                <p className="mt-1.5 text-[8px] tracking-[0.08em] text-muted/70">
                  Nada restou neste container.
                </p>
              </div>
            ) : (
              <ul className="mt-2 max-h-[21rem] space-y-1.5 overflow-y-auto pr-1">
                {state.grid.items.map((item) => (
                  <ContainerRow
                    key={item.instance.instanceId}
                    item={item}
                    defs={defs}
                    selected={selected?.instance.instanceId === item.instance.instanceId}
                    onSelect={() => setSelectedId(item.instance.instanceId)}
                    onTake={() => handleTake(item.instance.instanceId)}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5">
          <p className="text-[8px] leading-relaxed tracking-[0.12em] text-muted">
            PEGAR ITEM OU PEGAR TUDO · SE A MOCHILA NÃO COUBER, O ITEM FICA AQUI
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => containerCommands.takeAllLoot(state.id)}
              disabled={isEmpty}
              className="border border-olive/50 px-3 py-1.5 text-[9px] tracking-[0.18em] text-olive transition-colors hover:border-olive hover:bg-olive/10 disabled:cursor-not-allowed disabled:opacity-35"
            >
              PEGAR TUDO
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="border border-amber/50 px-3 py-1.5 text-[9px] tracking-[0.18em] text-amber transition-colors hover:border-amber hover:bg-amber/10"
            >
              FECHAR [E]
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function ContainerRow({
  item,
  defs,
  selected,
  onSelect,
  onTake,
}: {
  item: GridItem;
  defs?: ItemDefLookup;
  selected: boolean;
  onSelect: () => void;
  onTake: () => void;
}) {
  const def = resolveItemDef(defs, item.instance.defId);
  const name = def?.name ?? item.instance.defId;
  const category = def ? ITEM_CATEGORY_LABEL[def.category] : '?';

  return (
    <li
      className={`flex items-center gap-2 border px-2 py-1.5 ${
        selected ? 'border-cyan/60 bg-cyan/5' : 'border-line bg-void/25'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="min-w-0 flex-1 text-left"
        aria-pressed={selected}
      >
        <p className="truncate text-[10px] tracking-[0.04em] text-ink">{name}</p>
        <p className="mt-0.5 truncate text-[8px] tracking-[0.1em] text-muted">
          {category} · ×{item.instance.quantity} ·{' '}
          {formatWeightKg(instanceWeightKg(item.instance, defs))}
        </p>
      </button>

      <button
        type="button"
        onClick={onTake}
        className="shrink-0 border border-cyan/40 px-2 py-1 text-[8px] tracking-[0.16em] text-cyan transition-colors hover:border-cyan hover:bg-cyan/10"
      >
        PEGAR
      </button>
    </li>
  );
}
