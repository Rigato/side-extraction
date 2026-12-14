import type { ItemInstance } from '../../shared/items';
import { ITEM_DEFS } from '../../shared/items';
import { useCatalog } from '../hooks/useCatalog';
import { uiAssetUrl } from '../inventory/itemAssetMap';
import {
  attachedModCount,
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
 * sombra elíptica. A arma ativa não flutua sobre o rosto: o nome real e os
 * mods aparecem no rodapé do palco, e o card `ARMA 1/2` logo abaixo dá o
 * destaque da silhueta. Sem catálogo (testes/boot), desenha o Chibi geométrico.
 */
export function OperatorPreview({ loadout, className }: OperatorPreviewProps) {
  const catalog = useCatalog().catalog;
  const assets = catalog?.assets ?? null;
  const equipment = resolveEquipment(loadout);
  const weapon: ItemInstance | null = loadout
    ? (loadout.weapons[loadout.activeIndex] ?? loadout.weapon ?? null)
    : null;
  const mods = weapon ? attachedModCount(weapon) : 0;
  const hasBackpack = equipment.backpack !== null;
  const hasBelt = equipment.belt !== null;

  const armorDef = equipment.armor
    ? resolveItemDef(ITEM_DEFS, equipment.armor.defId)
    : null;
  const armorReduction = armorDef?.equipment?.damageReduction ?? null;
  const helmetDef = equipment.helmet
    ? resolveItemDef(ITEM_DEFS, equipment.helmet.defId)
    : null;
  const helmetReduction = helmetDef?.equipment?.damageReduction ?? null;
  const gasResistance = helmetDef?.equipment?.gasResistance ?? null;
  const beltDef = equipment.belt
    ? resolveItemDef(ITEM_DEFS, equipment.belt.defId)
    : null;
  const beltSlots = beltDef?.equipment?.beltSlots ?? 3;
  const weaponDef = weapon ? resolveItemDef(ITEM_DEFS, weapon.defId) : null;
  const weaponLabel = weapon
    ? `${weaponDef?.name ?? weapon.defId}${mods > 0 ? ` · M${mods}` : ''}`
    : 'SEM ARMA';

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
        <span aria-hidden className="text-[10px] text-line">
          //
        </span>
        <span className="text-[9px] tracking-[0.18em] text-muted/70">LOADOUT</span>
        <span aria-hidden className="h-px flex-1 bg-line/50" />
        <span
          className={`shrink-0 border px-1.5 py-0.5 text-[8px] tracking-[0.12em] ${
            armorReduction !== null
              ? 'border-ink/40 text-ink'
              : 'border-line/60 text-muted/70'
          }`}
          title={
            armorReduction !== null
              ? `Colete equipado: reduz ${(armorReduction * 100).toFixed(0)}% do dano`
              : 'Sem colete equipado'
          }
        >
          {armorReduction !== null
            ? `BLINDADO -${(armorReduction * 100).toFixed(0)}%`
            : 'SEM COLETE'}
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

        {(hasBelt || helmetDef) && (
          <div className="absolute left-2 top-2 z-[2] flex flex-col items-start gap-1">
            {hasBelt && (
              <span className="border border-olive/40 bg-void/75 px-1 py-0.5 text-[8px] tracking-[0.12em] text-olive">
                CINTO {beltSlots}×1
              </span>
            )}
            {helmetDef && (
              <span className="border border-cyan/40 bg-void/75 px-1 py-0.5 text-[8px] tracking-[0.12em] text-cyan">
                {gasResistance !== null
                  ? `MÁSCARA GÁS ${(gasResistance * 100).toFixed(0)}%`
                  : helmetReduction !== null
                    ? `CAPACETE -${(helmetReduction * 100).toFixed(0)}%`
                    : 'CAPACETE'}
              </span>
            )}
          </div>
        )}

        <div className="absolute inset-x-2 bottom-2 z-[2] flex items-end justify-between gap-2">
          <p
            className="min-w-0 truncate bg-void/75 px-1 py-0.5 text-[9px] tracking-[0.08em] text-ink"
            title={weaponLabel}
          >
            {weapon ? weaponLabel : 'SEM ARMA EQUIPADA'}
          </p>
          <span className="shrink-0 border border-line/70 bg-void/75 px-1 py-0.5 text-[8px] tracking-[0.1em] text-muted">
            {weapon ? 'MONTADO' : 'DESARMADO'}
          </span>
        </div>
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
