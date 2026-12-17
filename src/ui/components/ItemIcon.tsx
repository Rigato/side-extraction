import { useEffect, useState } from 'react';
import type { ItemCategory } from '../../shared/items';
import { ITEM_DEFS } from '../../shared/items';
import { useCatalog } from '../hooks/useCatalog';
import { itemAssetEntry, uiAssetUrl } from '../inventory/itemAssetMap';

export interface ItemIconProps {
  /** `defId` do item em `ITEM_DEFS`. Desconhecido/ausente ⇒ fallback SVG. */
  defId?: string | null;
  /** Tamanho/classe do wrapper. Padrão: `h-6 w-6`. */
  className?: string;
  /** Tamanho quadrado em px (atalho legado; vence a classe quando informado). */
  size?: number;
  /**
   * Largura em px do wrapper (P5.10, ícones retangulares de armas/itens).
   * Quando `width` e/ou `height` são finitos e > 0, eles vencem `size` e as
   * classes default de tamanho; já aplicados no `style` inline. Se apenas um
   * dos dois for informado, o outro herda o mesmo valor (quadrado).
   */
  width?: number;
  /** Altura em px do wrapper (P5.10; ver `width`). */
  height?: number;
  /** Texto alternativo; por padrão o ícone é decorativo. */
  alt?: string;
  title?: string;
  /** Força o SVG de categoria (preview de fallback/teste). */
  forceFallback?: boolean;
}

const CATEGORY_TONE: Record<ItemCategory, string> = {
  weapon: 'text-amber',
  mod: 'text-cyan',
  ammo: 'text-olive',
  consumable: 'text-cyan',
  explosive: 'text-rust',
  equipment: 'text-ink',
  loot: 'text-muted',
};

function categoryOf(defId: string | null | undefined): ItemCategory | null {
  if (!defId) {
    return null;
  }

  return ITEM_DEFS[defId]?.category ?? null;
}

/**
 * Ícone HD 3× de um item, resolvido pelo `asset_catalog.json`.
 *
 * A arte real é a maior parte do salto visual do redesign; o fallback SVG de
 * categoria garante que nada quebre em fixtures de teste, defId desconhecido
 * ou PNG ausente (sem ícone quebrado). O componente é puramente visual:
 * `pointer-events-none`, não arrasta e é decorativo por padrão (o card/botão
 * que o envolve é quem carrega o nome acessível).
 */
export function ItemIcon({
  defId,
  className,
  size,
  width,
  height,
  alt,
  title,
  forceFallback = false,
}: ItemIconProps) {
  const entry = itemAssetEntry(defId);
  const category = categoryOf(defId);
  const catalog = useCatalog().catalog;
  const [broken, setBroken] = useState(false);

  // Precedência P5.10: `width`/`height` explícitos válidos > `size` > `className`
  // > default `h-6 w-6`. Dimensões explícitas entram no `style` inline para não
  // serem sobrescritas pelas classes default; se só um eixo vier, o outro usa
  // o mesmo valor (atalho quadrado, documentado em `ItemIconProps.width`).
  const hasWidth = typeof width === 'number' && Number.isFinite(width) && width > 0;
  const hasHeight =
    typeof height === 'number' && Number.isFinite(height) && height > 0;
  const hasExplicitRect = hasWidth || hasHeight;
  const validSize =
    typeof size === 'number' && Number.isFinite(size) && size > 0
      ? size
      : undefined;
  const styleWidth = hasExplicitRect
    ? hasWidth
      ? width
      : hasHeight
        ? height
        : validSize
    : size;
  const styleHeight = hasExplicitRect
    ? hasHeight
      ? height
      : hasWidth
        ? width
        : validSize
    : size;
  const wrapperStyle =
    styleWidth === undefined && styleHeight === undefined
      ? undefined
      : { width: styleWidth, height: styleHeight };
  const wrapperClassName = hasExplicitRect
    ? (className ?? '')
    : (className ?? (size === undefined ? 'h-6 w-6' : ''));

  // Com catálogo publicado, `path`/`available` vêm APENAS da entrada do
  // catálogo: `available:false` ou chave ausente cai no SVG de categoria.
  // Sem catálogo (boot/testes unitários), usa o mapa canônico como preview.
  const catalogEntry = entry && catalog ? catalog.assets[entry.key] ?? null : null;
  const catalogPath =
    catalogEntry && catalogEntry.available === true ? catalogEntry.path : null;
  const resolvedPath = catalog ? catalogPath : (entry?.path ?? null);
  const imagePath = forceFallback || broken ? null : resolvedPath;

  useEffect(() => {
    setBroken(false);
  }, [resolvedPath]);
  const decorative = alt === undefined;

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden ${
        category ? CATEGORY_TONE[category] : 'text-muted'
      } ${wrapperClassName}`}
      style={wrapperStyle}
      title={title}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : alt}
    >
      {imagePath ? (
        <img
          src={uiAssetUrl(imagePath)}
          alt={alt ?? ''}
          draggable={false}
          decoding="async"
          className="pointer-events-none h-full w-full select-none object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.65)]"
          onError={() => setBroken(true)}
        />
      ) : (
        <CategoryGlyph category={category} defId={defId} />
      )}
    </span>
  );
}

/** Silhueta limpa por categoria: último recurso, nunca um ícone quebrado. */
function CategoryGlyph({
  category,
  defId,
}: {
  category: ItemCategory | null;
  defId?: string | null;
}) {
  if (defId === 'item_arena_pass') {
    return (
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="square"
        strokeLinejoin="miter"
        className="pointer-events-none h-full w-full opacity-80"
      >
        <rect x="3" y="6" width="18" height="12" rx="1.5" />
        <path d="M8 6v12M16 6v12M3 12h5M16 12h5" />
        <path d="M12 9.5l1 2 2.2.2-1.7 1.4.5 2.2-2-1.2-2 1.2.5-2.2-1.7-1.4 2.2-.2z" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="square"
      strokeLinejoin="miter"
      className="pointer-events-none h-full w-full opacity-80"
    >
      {category === 'weapon' ? (
        <>
          <path d="M2 8h13v4H2z" />
          <path d="M15 9h5M5 12v5M8 12v3" />
          <path d="M11 8V6" />
        </>
      ) : category === 'mod' ? (
        <>
          <circle cx="12" cy="12" r="4.5" />
          <path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.5 2.5M16.5 16.5 19 19M19 5l-2.5 2.5M7.5 16.5 5 19" />
        </>
      ) : category === 'ammo' ? (
        <>
          <path d="M8 21V9l2-5 2 5v12z" />
          <path d="M14 21v-9l1.5-4 1.5 4v9z" />
        </>
      ) : category === 'consumable' ? (
        <>
          <rect x="4" y="6" width="16" height="14" rx="1.5" />
          <path d="M12 9v7M8.5 12.5h7" />
          <path d="M9 6V4h6v2" />
        </>
      ) : category === 'explosive' ? (
        <>
          <circle cx="12" cy="14" r="6" />
          <path d="M12 8V5M9.5 4.5 12 3l2.5 1.5M18 10l2-1.5" />
          <path d="M9 14h6" />
        </>
      ) : category === 'equipment' ? (
        <>
          <path d="M12 3 4 6v5c0 4.5 3.4 8 8 10 4.6-2 8-5.5 8-10V6z" />
          <path d="M12 7v7M9 10h6" />
        </>
      ) : (
        <>
          <path d="M3 7l9-4 9 4v10l-9 4-9-4z" />
          <path d="M3 7l9 4 9-4M12 11v10" />
        </>
      )}
    </svg>
  );
}
