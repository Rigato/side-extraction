/**
 * Mini-grade "COFRE PET (SEGURO)" — WP1.4.
 *
 * Presentacional: recebe a grade publicada e emite a seleção do item. O envio
 * para o cofre/retirada sai como `cmd:moveSafeItem` no painel de detalhes
 * (`ItemDetails`), exatamente como o MOVER da mochila/cinto. Nada aqui conhece
 * o `InventorySystem`.
 *
 * Visual: borda ciano distinta, ícone `icon_pet_safe` (catálogo com fallback
 * SVG), badge `PROTEGIDO NA MORTE` e contador de células.
 */
import {
  ITEM_DEFS,
  type GridItem,
  type InventoryGrid,
} from '../../shared/items';
import { PetSafeIcon } from '../components/CraftIcons';
import { InventoryGrid as InventoryGridView } from './InventoryGrid';
import {
  gridUsedCells,
  type ItemDefLookup,
} from './inventoryViewMath';

export interface PetSafePanelProps {
  grid: InventoryGrid;
  defs?: ItemDefLookup;
  cellSize: number;
  selectedInstanceId?: string | null;
  onSelectItem?: (item: GridItem) => void;
  className?: string;
}

export function PetSafePanel({
  grid,
  defs: defsOverride,
  cellSize,
  selectedInstanceId,
  onSelectItem,
  className,
}: PetSafePanelProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const usedCells = gridUsedCells(grid, defs);
  const totalCells = Math.max(0, grid.width * grid.height);

  return (
    <section
      aria-label="Cofre pet (seguro)"
      className={`min-w-0 border border-cyan/45 bg-cyan/[0.04] p-2 ${className ?? ''}`}
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <PetSafeIcon size={24} />
          <span className="truncate text-[10px] tracking-[0.2em] text-cyan">
            COFRE PET (SEGURO)
          </span>
          <span
            className="shrink-0 border border-cyan/60 bg-cyan/10 px-1.5 py-0.5 text-[8px] tracking-[0.14em] text-cyan"
            title="O conteúdo volta intacto para o Abrigo mesmo se o operador morrer."
          >
            PROTEGIDO NA MORTE
          </span>
        </div>
        <span className="shrink-0 text-right text-[9px] leading-relaxed tracking-[0.12em] text-muted">
          {grid.width}×{grid.height} · {usedCells}/{totalCells} CÉLULAS
        </span>
      </div>

      <InventoryGridView
        grid={grid}
        defs={defs}
        cellSize={cellSize}
        label="COFRE PET"
        showHeader={false}
        selectedInstanceId={selectedInstanceId}
        // Arraste entre grades fica na mochila/cinto/stash; o cofre usa a ação
        // GUARDAR NO PET / RETIRAR no painel de detalhes (ver relatório).
        emptyCellsInteractive={false}
        onSelectItem={onSelectItem}
        emptyMessage="COFRE VAZIO"
      />

      <p className="mt-1 text-[8px] leading-relaxed tracking-[0.08em] text-muted/85">
        NÃO CONTA NO PESO · SOBREVIVE À MORTE · SÓ ITENS ATÉ {grid.width}×
        {grid.height} (SEM ARMAS)
      </p>
    </section>
  );
}
