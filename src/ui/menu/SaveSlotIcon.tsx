import { CatalogIcon } from '../components/CraftIcons';

/** Chave canônica do catálogo (WP4); nunca uma string de path solta. */
const SAVE_SLOT_ICON_KEY = 'icon_save_slot';

function SaveSlotGlyph() {
  return (
    <svg
      role="img"
      aria-label="Slot de save"
      viewBox="0 0 32 32"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      className="text-amber/80"
    >
      <rect x="3" y="5" width="26" height="22" rx="2" />
      <path d="M3 11h26M8 5V3M24 5V3" />
      <path d="M10 17h12M10 21h8" />
      <circle cx="22" cy="21" r="2" />
    </svg>
  );
}

/** Ícone do slot: PNG do catálogo quando disponível, SVG noir como fallback. */
export function SaveSlotIcon({ size = 32 }: { size?: number }) {
  return (
    <CatalogIcon
      iconKey={SAVE_SLOT_ICON_KEY}
      alt="Slot de save"
      width={size}
      height={size}
      fallback={<SaveSlotGlyph />}
    />
  );
}
