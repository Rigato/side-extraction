import { ITEM_DEFS } from '../../shared/items';
import { useCatalog } from '../hooks/useCatalog';
import { uiAssetUrl } from '../inventory/itemAssetMap';
import {
  resolveEquipment,
  resolveItemDef,
  type LoadoutEquipmentView,
} from '../inventory/inventoryViewMath';

export interface OperatorPreviewProps {
  loadout: LoadoutEquipmentView | null;
  className?: string;
}

/**
 * Paper-doll do operador Chibi 1.6H com retrato hero coeso.
 *
 * Usa um único retrato HD 3× do catálogo (`ui_portrait_operator` com mochila,
 * `ui_portrait_operator_light` sem mochila), centralizado na linha de base com
 * sombra elíptica. O retrato fica limpo: os equipamentos individuais já vivem
 * nos cards da faixa e o resumo de proteção (colete + capacete) aparece uma
 * única vez no topo. Sem catálogo (testes/boot), desenha o Chibi geométrico.
 */
export function OperatorPreview({ loadout, className }: OperatorPreviewProps) {
  const catalog = useCatalog().catalog;
  const assets = catalog?.assets ?? null;
  const equipment = resolveEquipment(loadout);
  const hasBackpack = equipment.backpack !== null;

  const armorDef = equipment.armor
    ? resolveItemDef(ITEM_DEFS, equipment.armor.defId)
    : null;
  const armorReduction = armorDef?.equipment?.damageReduction ?? null;
  const helmetDef = equipment.helmet
    ? resolveItemDef(ITEM_DEFS, equipment.helmet.defId)
    : null;
  const helmetReduction = helmetDef?.equipment?.damageReduction ?? null;
  const gasResistance = helmetDef?.equipment?.gasResistance ?? null;
  const hasProtection = armorReduction !== null || helmetReduction !== null;
  const totalReduction = (armorReduction ?? 0) + (helmetReduction ?? 0);
  const protectionParts = [
    armorReduction !== null
      ? `Colete -${(armorReduction * 100).toFixed(0)}%`
      : null,
    helmetReduction !== null
      ? `Capacete -${(helmetReduction * 100).toFixed(0)}%`
      : null,
    gasResistance !== null
      ? `Gás ${(gasResistance * 100).toFixed(0)}%`
      : null,
  ].filter((part): part is string => part !== null);
  const protectionTitle = hasProtection
    ? `Proteção total contra dano: ${protectionParts.join(' · ')}`
    : 'Sem colete ou capacete equipado';

  const portraitKey = hasBackpack
    ? 'ui_portrait_operator'
    : 'ui_portrait_operator_light';
  const portraitPath = assets?.[portraitKey]?.path ?? null;

  return (
    <section
      aria-label="Pré-visualização do operador"
      className={`min-w-0 ${className ?? ''}`}
    >
      <div className="mb-1.5 flex items-baseline gap-1.5">
        <span className="text-[10px] tracking-[0.22em] text-muted">OPERADOR</span>
        <span aria-hidden className="h-px flex-1 bg-line/50" />
        <span
          className={`shrink-0 border px-1.5 py-0.5 text-[8px] tracking-[0.12em] ${
            hasProtection
              ? 'border-ink/40 text-ink'
              : 'border-line/60 text-muted/70'
          }`}
          title={protectionTitle}
        >
          {hasProtection
            ? `PROTEÇÃO -${(totalReduction * 100).toFixed(0)}%`
            : 'SEM PROTEÇÃO'}
        </span>
      </div>

      <div className="tac-grid tac-crosshair relative flex h-[12.5rem] items-end justify-center overflow-hidden border border-line/80 pb-5">
        <span aria-hidden className="tac-scanlines absolute inset-0 opacity-60" />

        {portraitPath ? (
          <img
            src={uiAssetUrl(portraitPath)}
            alt={
              hasBackpack
                ? 'Operador Chibi com mochila equipada'
                : 'Operador Chibi sem mochila'
            }
            draggable={false}
            className="pointer-events-none relative z-[1] h-[10.5rem] w-auto select-none object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]"
          />
        ) : (
          <FallbackChibi hasBackpack={hasBackpack} />
        )}

        <span
          aria-hidden
          className="absolute bottom-[1.05rem] left-1/2 z-0 h-2.5 w-24 -translate-x-1/2 rounded-full bg-black/55 blur-[4px]"
        />
        <span
          aria-hidden
          className="absolute inset-x-4 bottom-4 h-px bg-line-hi/60"
        />
      </div>
    </section>
  );
}

/** Silhueta Chibi de fallback (sem catálogo): geométrica e legível. */
function FallbackChibi({ hasBackpack }: { hasBackpack: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 120 160"
      className="relative z-[1] mb-1 h-[9.5rem] text-line-hi"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      {hasBackpack && (
        <rect x="34" y="58" width="24" height="42" rx="3" className="text-muted" />
      )}
      <circle cx="66" cy="42" r="18" className="text-ink/70" />
      <rect x="52" y="60" width="30" height="48" rx="4" className="text-ink/60" />
      <rect x="53" y="108" width="11" height="38" rx="3" className="text-muted" />
      <rect x="68" y="108" width="11" height="38" rx="3" className="text-muted" />
      <path d="M54 89h26" className="text-amber/60" />
    </svg>
  );
}
