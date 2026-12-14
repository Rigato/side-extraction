/**
 * Ícones técnicos da Bancada/Desmontagem (WP1.3) e do cofre do companion (WP1.4).
 *
 * Toda a arte vem de `asset_catalog.json`: `CatalogIcon` recebe a chave canônica,
 * lê `path`/`width`/`height`/`available` da entrada publicada no GameBus e só
 * usa o PNG quando `available === true`. Sem chave, PNG ausente ou
 * `available:false`, desenhamos um SVG proporcional no mesmo chassi Noir
 * Industrial. Nunca há string de caminho solta.
 */
import type { ReactNode } from 'react';
import { useCatalog } from '../hooks/useCatalog';
import { uiAssetUrl } from '../inventory/itemAssetMap';

/** Chaves P1 publicadas no catálogo (PNG 96×96 exibido em 32×32 lógicos). */
export const CATALOG_ICON_KEYS = {
  workbench: 'icon_workbench',
  disassemble: 'icon_disassemble',
  petSafe: 'icon_pet_safe',
  quickStack: 'icon_quick_stack',
} as const;

export interface CatalogIconProps {
  /** Chave canônica em `asset_catalog.json`. */
  iconKey: string;
  alt: string;
  width: number;
  height: number;
  /** SVG desenhado quando a chave não existe ou `available === false`. */
  fallback: ReactNode;
  className?: string;
}

export function CatalogIcon({
  iconKey,
  alt,
  width,
  height,
  fallback,
  className,
}: CatalogIconProps) {
  const entry = useCatalog().catalog?.assets?.[iconKey] ?? null;
  const available = entry?.available === true;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${className ?? ''}`}
      style={{ width, height }}
      title={alt}
    >
      {available && entry ? (
        <img
          src={uiAssetUrl(entry.path)}
          alt={alt}
          draggable={false}
          decoding="async"
          // Dimensões lógicas do catálogo (32×32), não o frame físico 3× (96×96).
          width={entry.width}
          height={entry.height}
          className="pointer-events-none max-h-full max-w-full select-none object-contain"
        />
      ) : (
        fallback
      )}
    </span>
  );
}

/** Bancada de trabalho: mesa, morsa e braço de solda. */
export function WorkbenchGlyph({ className }: { className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Bancada de trabalho"
      viewBox="0 0 48 48"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      className={`text-amber/80 ${className ?? ''}`}
    >
      <path d="M4 34h40M7 34v9M41 34v9" />
      <path d="M10 24h28v10H10z" />
      <path d="M14 24V14h9v10" />
      <path d="M17 14V8h4v6M23 11h7M27 11l6-5M33 6l4 4" />
      <path d="M13 29h6M29 29h6" />
    </svg>
  );
}

/** Desmontagem: peça sendo aberta por uma chave/alicate. */
export function DisassembleGlyph({ className }: { className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Desmontagem"
      viewBox="0 0 48 48"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      className={`text-rust/80 ${className ?? ''}`}
    >
      <rect x="8" y="20" width="16" height="16" />
      <path d="M8 26h16M16 20v16" />
      <path d="M31 9l8 8M39 9l-8 8" />
      <path d="M24 12h14M31 5v14" />
      <path d="M4 40h40" />
    </svg>
  );
}

/**
 * Cofre seguro do companion — helper reutilizável para o safeGrid do WP1.4.
 * A chave `icon_pet_safe` já está publicada; quando o PNG falta, o glyph
 * abaixo mantém o mesmo chassi dos demais ícones técnicos.
 */
export function PetSafeIcon({
  size = 32,
  className,
}: {
  /** Tamanho lógico em px; o catálogo declara 32×32. */
  size?: number;
  className?: string;
}) {
  return (
    <CatalogIcon
      iconKey={CATALOG_ICON_KEYS.petSafe}
      alt="Cofre seguro do companion"
      width={size}
      height={size}
      fallback={<PetSafeGlyph />}
      className={className}
    />
  );
}

/**
 * Quick-Stack (WP3.1): caixas empilhadas com seta para a Stash. Usado quando
 * `icon_quick_stack` ainda não está disponível no catálogo.
 */
export function QuickStackGlyph({ className }: { className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Quick-Stack"
      viewBox="0 0 32 32"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="square"
      className={`text-amber/85 ${className ?? ''}`}
    >
      <rect x="3" y="18" width="10" height="9" />
      <rect x="15" y="18" width="10" height="9" />
      <path d="M8 18V9M20 18V9" />
      <path d="M4 12l4-5 4 5M16 12l4-5 4 5M26 8v12" />
      <path d="M23 17l3 4 3-4" />
    </svg>
  );
}

export function QuickStackIcon({ size = 14 }: { size?: number }) {
  return (
    <CatalogIcon
      iconKey={CATALOG_ICON_KEYS.quickStack}
      alt="Quick-Stack"
      width={size}
      height={size}
      fallback={<QuickStackGlyph />}
    />
  );
}

/** Escudo/cofre com núcleo ciano: legível em 32×32. */
export function PetSafeGlyph({ className }: { className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Cofre seguro do companion"
      viewBox="0 0 48 48"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      className={`text-cyan/80 ${className ?? ''}`}
    >
      <path d="M24 4 40 10v13c0 10-7 17-16 21C15 40 8 33 8 23V10z" />
      <path d="M24 12v24M16 24h16" />
      <circle cx="24" cy="24" r="5" />
    </svg>
  );
}
