import type { CSSProperties } from 'react';
import type { ItemInstance } from '../../shared/items';
import { ItemIcon } from '../components/ItemIcon';
import { useCatalog } from '../hooks/useCatalog';
import { uiAssetUrl } from '../inventory/itemAssetMap';
import {
  attachedModCount,
  resolveEquipment,
  type LoadoutEquipmentView,
} from '../inventory/inventoryViewMath';

export interface OperatorPreviewProps {
  loadout: LoadoutEquipmentView | null;
  className?: string;
}

interface SpriteProps {
  path: string | null;
  width: number;
  height: number;
  className?: string;
  style?: CSSProperties;
  alt: string;
}

function Sprite({ path, width, height, className, style, alt }: SpriteProps) {
  if (!path) {
    return null;
  }

  return (
    <img
      src={uiAssetUrl(path)}
      alt={alt}
      draggable={false}
      className={`pointer-events-none absolute select-none object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.55)] ${className ?? ''}`}
      style={{ width, height, ...style }}
    />
  );
}

/**
 * Paper-doll do operador Chibi 1.6H montado ao vivo.
 *
 * Usa as imagens reais do catálogo (`char_operator_backpack`, `body`, `foot` e
 * a arma ativa). Desequipar a mochila esconde a mochila; trocar de arma troca
 * a silhueta em frente ao corpo. Sem catálogo (testes/boot), desenha um Chibi
 * geométrico limpo — nunca um quadro vazio.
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
  const hasArmor = equipment.armor !== null;
  const hasBelt = equipment.belt !== null;

  const body = assets?.char_operator_body?.path ?? null;
  const foot = assets?.char_operator_foot?.path ?? null;
  const backpack = assets?.char_operator_backpack?.path ?? null;
  const weaponAsset = weapon
    ? (assets?.[weapon.defId]?.path ?? null)
    : null;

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
            hasArmor ? 'border-ink/40 text-ink' : 'border-line/60 text-muted/60'
          }`}
          title={hasArmor ? 'Colete equipado' : 'Sem colete'}
        >
          {hasArmor ? 'BLINDADO' : 'SEM COLETE'}
        </span>
      </div>

      <div className="tac-grid tac-crosshair relative h-[13.5rem] overflow-hidden border border-line/80">
        <span aria-hidden className="tac-scanlines absolute inset-0 opacity-60" />

        {catalog ? (
          <>
            {hasBackpack && (
              <Sprite
                path={backpack}
                width={44}
                height={54}
                alt="Mochila equipada"
                className="left-[50%] top-[27%] -translate-x-[92%]"
              />
            )}

            {foot && (
              <>
                <Sprite
                  path={foot}
                  width={30}
                  height={22}
                  alt="Pé esquerdo"
                  className="bottom-[1.4rem] left-[36%]"
                />
                <Sprite
                  path={foot}
                  width={30}
                  height={22}
                  alt="Pé direito"
                  className="bottom-[1.4rem] left-[56%]"
                />
              </>
            )}

            <Sprite
              path={body}
              width={76}
              height={94}
              alt="Corpo do operador"
              className="bottom-[2.1rem] left-1/2 -translate-x-1/2"
            />

            {weapon ? (
              weaponAsset ? (
                <Sprite
                  path={weaponAsset}
                  width={96}
                  height={48}
                  alt="Arma ativa"
                  className="bottom-[4.4rem] left-[54%]"
                />
              ) : (
                <span className="absolute bottom-[4.6rem] left-[56%]">
                  <ItemIcon defId={weapon.defId} className="h-10 w-20" />
                </span>
              )
            ) : null}
          </>
        ) : (
          <FallbackChibi hasBackpack={hasBackpack} hasWeapon={weapon !== null} />
        )}

        <span
          aria-hidden
          className="absolute inset-x-4 bottom-4 h-px bg-line-hi/60"
        />
        <span
          aria-hidden
          className="absolute bottom-2 left-1/2 h-2 w-16 -translate-x-1/2 rounded-full bg-black/45 blur-[3px]"
        />

        <div className="absolute left-2 top-2 flex flex-col gap-1">
          <span className="border border-line/70 bg-void/70 px-1 py-0.5 text-[8px] tracking-[0.12em] text-muted">
            CHIBI 1.6H
          </span>
          {hasBelt && (
            <span className="border border-olive/40 bg-void/70 px-1 py-0.5 text-[8px] tracking-[0.12em] text-olive">
              CINTO 3×1
            </span>
          )}
        </div>

        <div className="absolute inset-x-2 bottom-2 flex items-end justify-between gap-2">
          <p
            className="min-w-0 truncate bg-void/75 px-1 py-0.5 text-[9px] tracking-[0.08em] text-ink"
            title={weapon ? (catalog?.assets[weapon.defId]?.tags.join(' ') ?? weapon.defId) : 'Sem arma'}
          >
            {weapon ? `ARMA ATIVA · M${mods}` : 'SEM ARMA EQUIPADA'}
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
function FallbackChibi({
  hasBackpack,
  hasWeapon,
}: {
  hasBackpack: boolean;
  hasWeapon: boolean;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 120 170"
      className="absolute bottom-8 left-1/2 h-[9.5rem] -translate-x-1/2 text-line-hi"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      {hasBackpack && (
        <rect x="34" y="62" width="24" height="44" rx="3" className="text-muted" />
      )}
      <circle cx="66" cy="44" r="18" className="text-ink/70" />
      <rect x="52" y="62" width="30" height="50" rx="4" className="text-ink/60" />
      <rect x="53" y="112" width="11" height="38" rx="3" className="text-muted" />
      <rect x="68" y="112" width="11" height="38" rx="3" className="text-muted" />
      <path d="M54 91h26" className="text-amber/60" />
      {hasWeapon && (
        <g className="text-amber/70">
          <path d="M82 92h30v7H82z" />
          <path d="M88 99v9M102 99v7" />
        </g>
      )}
    </svg>
  );
}
