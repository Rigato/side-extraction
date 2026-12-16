/**
 * Mini-grade "COFRE PET (SEGURO)" — WP1.4 / P5.3.
 *
 * Presentacional: recebe a grade publicada e emite a seleção do item. O envio
 * para o cofre/retirada sai como `cmd:moveSafeItem` no painel de detalhes
 * (`ItemDetails`), exatamente como o MOVER da mochila/cinto. Nada aqui conhece
 * o `InventorySystem`.
 *
 * Visual: borda ciano distinta, ícone `icon_pet_safe` (catálogo com fallback
 * SVG), badge `PROTEGIDO NA MORTE` e contador de células. Com `locked` (antes
 * de fabricar o Mini-Drone), a grade é substituída por um estado de trava —
 * nenhuma seleção, nenhuma célula interativa e nenhuma mensagem "vazia".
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

/** Textos canônicos do estado bloqueado (P5.3) — reutilizados pela Workspace. */
export const PET_SAFE_LOCKED_TITLE = 'COFRE DO PET BLOQUEADO';
export const PET_SAFE_LOCKED_REASON =
  'FABRIQUE O MINI-DRONE NA BANCADA PARA LIBERAR O COFRE SEGURO (2×2).';

/** Cadeado vetorial local: nunca depende de PNG nem de path solto. */
function LockGlyph() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      className="h-full w-full opacity-80"
    >
      <rect x="5" y="10" width="14" height="10" rx="1" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      <path d="M12 14v2" />
    </svg>
  );
}

export interface PetSafePanelProps {
  grid: InventoryGrid;
  defs?: ItemDefLookup;
  cellSize: number;
  selectedInstanceId?: string | null;
  onSelectItem?: (item: GridItem) => void;
  className?: string;
  /** P5.3: `true` enquanto o Mini-Drone não foi fabricado. Padrão: `false`. */
  locked?: boolean;
  /** Instrução exibida no estado bloqueado. */
  lockedReason?: string;
}

export function PetSafePanel({
  grid,
  defs: defsOverride,
  cellSize,
  selectedInstanceId,
  onSelectItem,
  className,
  locked = false,
  lockedReason = PET_SAFE_LOCKED_REASON,
}: PetSafePanelProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const usedCells = gridUsedCells(grid, defs);
  const totalCells = Math.max(0, grid.width * grid.height);

  if (locked) {
    const width = Math.max(1, grid.width) * cellSize;
    const height = Math.max(1, grid.height) * cellSize;
    return (
      <section
        aria-label={PET_SAFE_LOCKED_TITLE}
        data-pet-locked="true"
        className={`min-w-0 border border-rust/45 bg-rust/[0.04] p-2 ${className ?? ''}`}
      >
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
          <PetSafeIcon size={24} className="opacity-50" />
          <span className="truncate text-[10px] tracking-[0.2em] text-rust">
            {PET_SAFE_LOCKED_TITLE}
          </span>
          <span className="shrink-0 border border-rust/60 bg-rust/10 px-1.5 py-0.5 text-[8px] tracking-[0.14em] text-rust">
            BLOQUEADO
          </span>
        </div>
        <div
          className="flex items-center justify-center border border-dashed border-rust/40 bg-void/30 p-1.5 text-rust/80"
          style={{ width, height }}
        >
          <span className="flex h-7 w-7 items-center justify-center">
            <LockGlyph />
          </span>
        </div>
        <p className="mt-1 text-[8px] leading-relaxed tracking-[0.08em] text-rust/90">
          {lockedReason}
        </p>
        <p className="mt-0.5 text-[8px] leading-relaxed tracking-[0.08em] text-muted/85">
          COFRE SEGURO 2×2 · DISPONÍVEL APÓS FABRICAÇÃO
        </p>
      </section>
    );
  }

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
