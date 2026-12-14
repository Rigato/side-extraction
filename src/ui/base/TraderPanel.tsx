/**
 * Balcão do comerciante no Abrigo (WP0.4).
 *
 * Painel puramente declarativo: recebe saldo e grades da UI, resolve ofertas
 * pelo módulo puro `economy.ts` e emite comandos tipados no GameBus. Nenhum
 * acesso direto ao `InventorySystem` (regra de desacoplamento do AGENTS.md).
 *
 * Retrato: `ui_portrait_trader` do catálogo, com silhueta geométrica de
 * fallback quando o PNG ainda não estiver disponível — mesmo padrão do
 * `OperatorPreview`.
 */
import { gameBus } from '../../shared/gameBus';
import {
  formatCredits,
  isSellable,
  sellValueOf,
  TRADER_OFFERS,
  type TraderOffer,
} from '../../shared/economy';
import {
  getItemDef,
  KEYCARD_ITEM_ID,
  type InventoryGrid,
  type ItemDef,
} from '../../shared/items';
import { emitUiClick } from '../audio/uiSfx';
import { useCatalog } from '../hooks/useCatalog';
import { ItemIcon } from '../components/ItemIcon';
import type { ItemDefLookup } from '../inventory/inventoryViewMath';
import { uiAssetUrl } from '../inventory/itemAssetMap';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const ACTION_BUTTON = `shrink-0 border px-2 py-1 text-[9px] tracking-[0.12em] transition-colors ${FOCUS_RING}`;

export interface TraderPanelProps {
  /** Saldo atual em CR (publicado pelo `InventorySystem`). */
  credits: number;
  /** Stash do abrigo; origem preferencial de compras e vendas. */
  stash: InventoryGrid;
  /** Mochila do operador; segunda origem de venda e fallback de compra. */
  backpack: InventoryGrid;
  /** Catálogo fixo; override permite fixtures determinísticas em testes. */
  offers?: readonly TraderOffer[];
  /** Tabela de definições; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  /** WP3.2: multiplicador de venda (logistics_sell = 1,15; default 1). */
  sellMultiplier?: number;
  className?: string;
}

interface SellRow {
  readonly instanceId: string;
  readonly defId: string;
  readonly name: string;
  readonly quantity: number;
  readonly value: number;
  readonly source: 'stash' | 'backpack';
}

/**
 * Painel do comerciante: ofertas à esquerda, área de venda à direita.
 * O saldo fica no cabeçalho do Abrigo (`BaseOverlay`); aqui o botão de compra
 * reflete o mesmo valor recebido por prop.
 */
export function TraderPanel({
  credits,
  stash,
  backpack,
  offers = TRADER_OFFERS,
  defs,
  sellMultiplier = 1,
  className,
}: TraderPanelProps) {
  const catalog = useCatalog().catalog;
  // Chave canônica do catálogo; caminho, dimensões lógicas e disponibilidade
  // vêm APENAS da entrada (nunca string solta). PNG HD 3× (288×336) é
  // limitado ao tamanho lógico 96×112 declarado no catálogo.
  const portraitEntry = catalog?.assets?.['ui_portrait_trader'] ?? null;
  const portraitPath = portraitEntry?.available ? portraitEntry.path : null;
  const portraitWidth = portraitEntry?.width ?? 96;
  const portraitHeight = portraitEntry?.height ?? 112;

  const resolveDef = (defId: string): ItemDef | undefined =>
    getItemDef(defId, defs ?? undefined);

  const sellRows: SellRow[] = [];
  let lootCount = 0;
  let hasKeycard = false;

  for (const source of ['stash', 'backpack'] as const) {
    const grid = source === 'stash' ? stash : backpack;
    for (const entry of grid.items) {
      const def = resolveDef(entry.instance.defId);
      if (!def) {
        continue;
      }

      if (entry.instance.defId === KEYCARD_ITEM_ID) {
        hasKeycard = true;
        continue;
      }

      if (def.category === 'loot') {
        lootCount += 1;
      }

      if (!isSellable(entry.instance.defId)) {
        continue;
      }

      const value = sellValueOf(entry.instance, sellMultiplier);
      if (value <= 0) {
        continue;
      }

      sellRows.push({
        instanceId: entry.instance.instanceId,
        defId: entry.instance.defId,
        name: def.name,
        quantity: entry.instance.quantity,
        value,
        source,
      });
    }
  }

  return (
    <section
      aria-label="Comerciante"
      className={`min-w-0 ${className ?? ''}`}
    >
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-[10px] tracking-[0.22em] text-muted">COMERCIANTE</span>
        <span aria-hidden className="text-[10px] text-line">//</span>
        <span className="text-[9px] tracking-[0.18em] text-muted/70">
          BALCÃO DE TROCA
        </span>
        <span aria-hidden className="h-px flex-1 bg-line/50" />
        <span className="text-[9px] tracking-[0.1em] text-amber">
          RECOMPRA: LOOT 100% · DURÁVEIS 60%
        </span>
      </div>

      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <aside className="tac-grid tac-crosshair relative flex min-h-[9rem] flex-col items-center justify-end overflow-hidden border border-line/80 bg-void/30 pb-2">
          <span aria-hidden className="tac-scanlines absolute inset-0 opacity-50" />
          {portraitPath ? (
            <img
              src={uiAssetUrl(portraitPath)}
              alt="Retrato do comerciante"
              draggable={false}
              width={portraitWidth}
              height={portraitHeight}
              style={{ width: portraitWidth, height: portraitHeight }}
              className="pointer-events-none relative z-[1] max-w-full select-none object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]"
            />
          ) : (
            <TraderFallback
              width={portraitWidth}
              height={portraitHeight}
            />
          )}
          <p className="relative z-[2] mt-1 border border-amber/40 bg-void/80 px-2 py-0.5 text-[9px] tracking-[0.16em] text-amber">
            COMERCIANTE // SETOR 7
          </p>
        </aside>

        <div className="grid min-w-0 gap-3 md:grid-cols-2">
          <section aria-label="Catálogo do comerciante" className="min-w-0">
            <div className="mb-1.5 flex items-baseline gap-1.5">
              <span className="text-[10px] tracking-[0.2em] text-muted">
                CATÁLOGO DO COMERCIANTE
              </span>
              <span aria-hidden className="text-[9px] text-line">//</span>
              <span className="text-[9px] tracking-[0.12em] text-muted/70">
                {offers.length} OFERTAS
              </span>
            </div>

            <ul className="max-h-[22rem] space-y-1 overflow-y-auto pr-1">
              {offers.map((offer) => {
                const def = resolveDef(offer.defId);
                const name = def?.name ?? offer.defId;
                const affordable = credits >= offer.price;
                const label = `Comprar ${name} ×${offer.quantity} por ${formatCredits(offer.price)}`;

                return (
                  <li
                    key={offer.offerId}
                    className="flex min-w-0 items-center gap-2 border border-line/70 bg-panel-2/40 px-2 py-1.5"
                  >
                    <ItemIcon defId={offer.defId} size={26} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[10px] tracking-[0.06em] text-ink" title={name}>
                        {name}
                        {offer.quantity > 1 ? ` ×${offer.quantity}` : ''}
                      </p>
                      <p className="text-[9px] tracking-[0.1em] text-amber">
                        {formatCredits(offer.price)}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={label}
                      title={
                        affordable
                          ? 'Compra debita CR e guarda o item na stash (ou mochila, se a stash estiver cheia).'
                          : `Saldo insuficiente: ${formatCredits(offer.price)} necessários.`
                      }
                      disabled={!affordable}
                      onClick={() => {
                        emitUiClick(0.6);
                        gameBus.emit('cmd:buyItem', { offerId: offer.offerId });
                      }}
                      className={`${ACTION_BUTTON} ${
                        affordable
                          ? 'border-amber/60 text-amber hover:border-amber hover:bg-amber/15'
                          : 'cursor-not-allowed border-line/50 text-muted/45'
                      }`}
                    >
                      COMPRAR
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-label="Vender itens" className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <span className="text-[10px] tracking-[0.2em] text-muted">
                VENDER ITENS
              </span>
              <span aria-hidden className="text-[9px] text-line">//</span>
              <span className="text-[9px] tracking-[0.12em] text-muted/70">
                STASH + MOCHILA
              </span>
            </div>

            <button
              type="button"
              disabled={lootCount === 0}
              title={
                lootCount > 0
                  ? `Vende ${lootCount}× loot; cartão-chave preservado.`
                  : 'Nenhum loot vendável na stash ou na mochila.'
              }
              onClick={() => {
                emitUiClick(0.6);
                gameBus.emit('cmd:sellAllLoot', { from: 'both' });
              }}
              className={`mb-1.5 w-full border px-2 py-1.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
                lootCount > 0
                  ? 'border-olive/60 text-olive hover:border-olive hover:bg-olive/10'
                  : 'cursor-not-allowed border-line/50 text-muted/45'
              }`}
            >
              VENDER TODO LOOT
            </button>

            {hasKeycard && (
              <p className="mb-1.5 border border-line/70 bg-void/40 px-2 py-1 text-[9px] tracking-[0.08em] text-muted/85">
                CARTÃO-CHAVE PRESERVADO · NÃO VENDÁVEL
              </p>
            )}

            <ul className="max-h-[19rem] space-y-1 overflow-y-auto pr-1">
              {sellRows.map((row) => (
                <li
                  key={`${row.source}-${row.instanceId}`}
                  className="flex min-w-0 items-center gap-2 border border-line/70 bg-panel-2/40 px-2 py-1.5"
                >
                  <ItemIcon defId={row.defId} size={26} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[10px] tracking-[0.06em] text-ink" title={row.name}>
                      {row.name}
                      {row.quantity > 1 ? ` ×${row.quantity}` : ''}
                    </p>
                    <p className="text-[9px] tracking-[0.1em] text-olive">
                      {formatCredits(row.value)} · {row.source === 'stash' ? 'STASH' : 'MOCHILA'}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Vender ${row.name} ×${row.quantity} da ${row.source}`}
                    title="Vende a pilha inteira por fração do valor de mercado."
                    onClick={() => {
                      emitUiClick(0.6);
                      gameBus.emit('cmd:sellItem', {
                        instanceId: row.instanceId,
                        from: row.source,
                      });
                    }}
                    className={`${ACTION_BUTTON} border-line/80 text-muted hover:border-rust/70 hover:text-rust`}
                  >
                    VENDER
                  </button>
                </li>
              ))}
              {sellRows.length === 0 && (
                <li className="border border-dashed border-line/80 px-3 py-4 text-center text-[9px] tracking-[0.12em] text-muted/80">
                  NENHUM ITEM VENDÁVEL NO STASH OU NA MOCHILA
                </li>
              )}
            </ul>
          </section>
        </div>
      </div>
    </section>
  );
}

/**
 * Retrato geométrico de fallback (sem catálogo/PNG indisponível).
 * Mesmo aspecto do retrato real: `viewBox` fixo 96×112 e dimensões derivadas
 * do catálogo, para o SVG nunca estourar o painel.
 */
function TraderFallback({ width, height }: { width: number; height: number }) {
  return (
    <svg
      role="img"
      aria-label="Retrato do comerciante"
      viewBox="0 0 96 112"
      preserveAspectRatio="xMidYMid meet"
      width={width}
      height={height}
      className="relative z-[1] mb-1 max-w-full text-line-hi"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M20 104V52c0-16 12-28 28-28s28 12 28 28v52z" className="text-amber/50" />
      <path d="M32 104V58c0-10 7-18 16-18s16 8 16 18v46z" className="text-ink/60" />
      <circle cx="48" cy="44" r="12" className="text-ink/70" />
      <path d="M38 43h20M44 43v3M52 43v3" className="text-amber/80" />
      <path d="M40 68h16M40 76h16" className="text-muted/80" />
    </svg>
  );
}
