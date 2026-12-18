import { useEffect, useState } from 'react';
import { gameBus } from '../../shared/gameBus';
import { MULTITOOL_REQUIRED_LABEL } from '../../shared/disassemblyMath';
import {
  CATALOG_ICON_KEYS,
  CatalogIcon,
  DisassembleGlyph,
} from './CraftIcons';

/** Janela de confirmação armada, igual ao `DiscardAction`/RESET GERAL. */
const CONFIRM_WINDOW_MS = 3000;

/** Chave P4 publicada no catálogo (fallback SVG quando o PNG ainda não existe). */
const MULTITOOL_ICON_KEY = 'icon_multitool';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

export interface DisassembleActionProps {
  /** Instância da grade selecionada que será convertida em sucata/eletrônicos. */
  instanceId: string;
  /** Nome legível do item, usado em aria-label/título. */
  itemLabel: string;
  /** Prévia determinística do rendimento (ex.: `2× Sucata`). */
  yieldLabel?: string | null;
  /**
   * Grade de origem da instância. O backend volta a validar; informar
   * `stash`/`belt` permite desmontar direto do Abrigo/cinto (WP4.7/P6.4).
   * Padrão: `backpack`.
   */
  source?: 'backpack' | 'stash' | 'belt';
  /** Campo (exige Multitool) ou Base (grátis, +20%). Padrão: `field`. */
  mode?: 'field' | 'base';
  /** Campo sem ferramenta utilizável: botão desabilitado com aviso claro. */
  disabled?: boolean;
  /** Texto do aviso quando desabilitado; padrão `REQUER MULTITOOL`. */
  disabledLabel?: string;
  /** Linha extra: cargas da ferramenta ou o bônus da Base. */
  detail?: string | null;
  className?: string;
}

/** Multitool tática em SVG (32×32 lógicos) enquanto o PNG não é publicado. */
export function MultitoolGlyph({ className }: { className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Multitool"
      viewBox="0 0 48 48"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="square"
      className={`text-cyan/80 ${className ?? ''}`}
    >
      <path d="M9 10h22l8 8v20H9z" />
      <path d="M31 10v8h8" />
      <path d="M14 24h16M14 30h11M14 35h8" />
      <path d="M34 26v10M30 31h8" />
    </svg>
  );
}

/**
 * Desmontagem com confirmação armada de 2 cliques — funciona por ponteiro e
 * teclado (o `<button>` responde a Enter/Espaço). O primeiro clique arma por
 * 3 s; o segundo emite `cmd:disassembleItem` com a origem informada.
 *
 * Em campo o backend exige Multitool com carga; sem ela o botão aparece
 * desabilitado com `REQUER MULTITOOL` e o ícone da ferramenta. Na Base a ação
 * é gratuita e o rendimento já vem com +20% aplicado na prévia.
 */
export function DisassembleAction({
  instanceId,
  itemLabel,
  yieldLabel,
  source,
  mode = 'field',
  disabled = false,
  disabledLabel = MULTITOOL_REQUIRED_LABEL,
  detail,
  className,
}: DisassembleActionProps) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) {
      return;
    }

    const timer = window.setTimeout(() => setArmed(false), CONFIRM_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);

  // Trocar a seleção desarma qualquer confirmação pendente.
  useEffect(() => {
    setArmed(false);
  }, [instanceId]);

  const handleClick = () => {
    if (disabled) {
      return;
    }
    if (!armed) {
      setArmed(true);
      return;
    }

    setArmed(false);
    const payload = { instanceId } as {
      instanceId: string;
      source?: 'backpack' | 'stash' | 'belt';
    };
    if (source !== undefined) {
      payload.source = source;
    }
    gameBus.emit('cmd:disassembleItem', payload);
  };

  const isBlocked = disabled && mode === 'field';
  const ariaLabel = isBlocked
    ? `${MULTITOOL_REQUIRED_LABEL} para desmontar ${itemLabel}`
    : armed
      ? `Confirmar desmontagem de ${itemLabel}`
      : `Desmontar ${itemLabel} ${mode === 'base' ? 'na base' : 'da mochila'}`;
  const buttonLabel = isBlocked
    ? MULTITOOL_REQUIRED_LABEL
    : armed
      ? 'CONFIRMAR DESMONTAGEM?'
      : mode === 'base'
        ? 'DESMONTAR +20%'
        : 'DESMONTAR';

  return (
    <div className={className}>
      <button
        type="button"
        disabled={isBlocked}
        onClick={handleClick}
        aria-pressed={armed}
        aria-label={ariaLabel}
        title={
          isBlocked
            ? `${disabledLabel}: desmonte em campo exige uma Multitool com carga na Mochila, Cinto ou Cofre do Pet.`
            : armed
              ? 'Segundo clique confirma a desmontagem; o backend preserva o item se o resultado não couber.'
              : `Primeiro clique arma a confirmação por 3 segundos.${
                  yieldLabel ? ` Rendimento: ${yieldLabel}.` : ''
                }`
        }
        className={`flex w-full items-center justify-center gap-1.5 border px-2 py-1.5 text-[9px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
          isBlocked
            ? 'cursor-not-allowed border-rust/40 bg-void/30 text-rust/80'
            : armed
              ? 'border-rust bg-rust/15 text-rust hover:bg-rust/25'
              : 'border-line text-muted hover:border-rust/60 hover:text-rust'
        }`}
      >
        {mode === 'field' && (
          <CatalogIcon
            iconKey={MULTITOOL_ICON_KEY}
            alt="Multitool"
            width={16}
            height={16}
            fallback={<MultitoolGlyph />}
          />
        )}
        <CatalogIcon
          iconKey={CATALOG_ICON_KEYS.disassemble}
          alt="Desmontagem"
          width={16}
          height={16}
          fallback={<DisassembleGlyph />}
        />
        {buttonLabel}
      </button>

      <p
        className={`mt-1 text-[8px] leading-relaxed tracking-[0.08em] ${
          isBlocked || armed ? 'text-rust' : 'text-muted/85'
        }`}
        aria-live="polite"
      >
        {isBlocked
          ? disabledLabel
          : armed
            ? 'CLIQUE DE NOVO PARA CONFIRMAR · 3 S'
            : detail
              ? `${detail}${yieldLabel ? ` · ${yieldLabel}` : ''}`
              : (yieldLabel ?? 'CONVERTE O ITEM EM MATERIAIS MAIS COMPACTOS')}
      </p>
    </div>
  );
}
