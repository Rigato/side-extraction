import { useEffect, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  getItemDurability,
  getItemMaxDurability,
  durabilityRatio,
  isDurabilityLow,
  type RepairPayment,
} from '../../shared/durability';
import {
  BREACH_CHARGE_EXPLOSION,
  BREACH_CHARGE_ITEM_ID,
  BREACH_CHARGE_TIMER_MS,
} from '../../shared/breachMath';
import { formatCredits } from '../../shared/economy';
import {
  ITEM_DEFS,
  type ContainerId,
  type EquipmentSlotId,
  type EquipSlot,
  type GridItem,
  type ItemDef,
  type ItemInstance,
} from '../../shared/items';
import type { WeaponSlotIndex } from '../../shared/state';
import { getWeaponDef } from '../../shared/weapons';
import { ITEM_CATEGORY_LABEL } from './ItemCard';
import { ItemIcon } from '../components/ItemIcon';
import { SegmentedBar } from '../components/SegmentedBar';
import { DiscardAction } from '../components/DiscardAction';
import { DisassembleAction } from '../components/DisassembleAction';
import {
  EQUIP_SLOT_LABEL,
  EQUIP_SLOT_ORDER,
  EQUIP_SLOT_SHORT,
  WEARABLE_SLOT_LABEL,
  allowedModSlotsForWeapon,
  attachedModCount,
  containerLabel,
  equipmentSlotForDef,
  formatWeightKg,
  instanceWeightKg,
  itemFootprint,
  modSlotForDef,
  modSocketViews,
  modsVisibleForDef,
  resolveItemDef,
  slotAcceptsMod,
  weaponAllowsSlot,
  type ItemDefLookup,
} from './inventoryViewMath';
import { buildWeaponBench, type WeaponStatBar } from './weaponBench';
import { PET_SAFE_LOCKED_REASON } from './PetSafePanel';

export interface ItemDetailsProps {
  /** Item selecionado. `null` mostra o placeholder (nunca redimensiona). */
  item: GridItem | null;
  def?: ItemDef | null;
  /**
   * Container de origem (grade). `null` para item equipado.
   * P5.7: `'container'` identifica item da Caixa aberta na raid.
   */
  container?: ContainerId | 'container' | null;
  /** Origem usada pelo `DiscardAction`; padrão é `container`. */
  from?: ContainerId;
  defs?: ItemDefLookup;
  /** Arma ativa do loadout (recebe mods). */
  equippedWeapon?: ItemInstance | null;
  /** A arma selecionada está equipada? */
  equipped?: boolean;
  /** Slot (0/1) da arma equipada selecionada. */
  equippedSlot?: WeaponSlotIndex | null;
  /** Slot do loadout que receberá EQUIPAR. */
  activeWeaponSlot?: WeaponSlotIndex;
  /** Slot vestível da armadura/cinto/mochila selecionada e equipada. */
  equippedEquipmentSlot?: EquipmentSlotId | null;
  /** A arma selecionada é a ativa do loadout (backend só altera a ativa). */
  weaponIsActive?: boolean;
  /**
   * Mod "em mãos" (último mod selecionado na mochila/cinto/stash). Sockets
   * vazios da arma ativa oferecem ACOPLAR para ele — restaura o fluxo do
   * antigo `LoadoutPanel` (seleciona o mod, clica no slot).
   */
  modInHands?: ItemInstance | null;
  /**
   * Destinos de MOVER contextuais, na ordem dos botões. P5.7: aceita
   * `'container'` (Caixa aberta) como destino adicional.
   */
  moveTargets?: readonly (ContainerId | 'container')[];
  onMove?: (to: ContainerId | 'container') => void;
  onEquip?: (slot?: WeaponSlotIndex) => void;
  onEquipEquipment?: (slot: EquipmentSlotId) => void;
  onUse?: () => void;
  onAttachMod?: (slot: EquipSlot) => void;
  onDetachMod?: (slot: EquipSlot) => void;
  /**
   * P5.7/WP2: pointerdown em socket de mod OCUPADO da WeaponBench, para iniciar
   * o drag do mod acoplado. Só dispara para botão primário; o clique seco no
   * botão REMOVER continua funcionando como fallback.
   */
  onModSocketPointerDown?: (
    slot: EquipSlot,
    event: ReactPointerEvent<HTMLElement>,
  ) => void;
  /**
   * P5.7/WP2: socket de mod sob hover de um drag compatível. O socket
   * correspondente recebe `data-drop-highlight="true"` e destaque visual.
   */
  dropHighlightModSlot?: EquipSlot | null;
  /**
   * P5.12: descarrega o carregador da arma selecionada para mochila/cinto/stash.
   * O chamador só passa quando a arma é descarregável (equipada, mochila ou
   * stash); ausente esconde o botão e mantém apenas o contador.
   */
  onUnloadWeapon?: () => void;
  /** Desequipa a arma selecionada. */
  onUnequip?: () => void;
  /** Desequipa armadura/cinto/mochila (v0.3.2). */
  onUnequipEquipment?: (slot: EquipmentSlotId) => void;
  /**
   * P5.6: modo raid. Mostra LARGAR NO CHÃO para itens de grade, armas
   * equipadas e equipamentos vestidos, e troca os textos de descarte
   * permanente pelos de largar no chão. Padrão `false` (Base).
   */
  inRaid?: boolean;
  /** P5.6: larga a arma equipada selecionada no chão da raid. */
  onDropEquippedWeapon?: () => void;
  /** P5.6: larga o equipamento vestido selecionado no chão da raid. */
  onDropEquippedEquipment?: (slot: EquipmentSlotId) => void;
  /**
   * P5.6: exige confirmação armada de 2 cliques ao largar o equipamento
   * vestido selecionado (mochila/cinto com conteúdo). Armadura/capacete e
   * mochila/cinto vazios largam com clique único.
   */
  dropEquipmentNeedsConfirm?: boolean;
  /** `false` esconde o descarte (item equipado não está em grade). */
  discardable?: boolean;
  /**
   * WP1.3/WP4.7: mostra DESMONTAR para itens da Mochila (campo) ou também da
   * Stash (Base). O chamador já filtra categoria/equipamento; o backend valida
   * de novo antes de consumir.
   */
  disassemble?: boolean;
  /** Campo (Multitool) ou Base (grátis, +20%). Padrão: `field`. */
  disassembleMode?: 'field' | 'base';
  /** Grade de origem enviada no comando; padrão é `container`. */
  disassembleSource?: 'backpack' | 'stash';
  /** Sem Multitool utilizável em campo: botão desabilitado com aviso. */
  disassembleDisabled?: boolean;
  /** Aviso/estado da ferramenta ou o bônus da Base. */
  disassembleDetail?: string | null;
  /** Prévia do rendimento da desmontagem (ex.: `2× Sucata`). */
  disassemblyLabel?: string | null;
  /**
   * WP1.4: ação GUARDAR NO PET para o item da Mochila selecionado.
   * `null` esconde o bloco (itens fora da mochila ou equipados).
   */
  safeStore?: SafeStoreAction | null;
  onStoreInSafe?: () => void;
  /** Item selecionado está no cofre do Pet (mostra RETIRAR DO PET). */
  safeItem?: boolean;
  onRetrieveFromSafe?: () => void;
  /**
   * WP2.1: custos e disponibilidade de pagamento para REPARAR no Abrigo.
   * Presente apenas na aba do abrigo para itens duráveis elegíveis.
   */
  repair?: RepairActionView | null;
  onRepair?: (payment: RepairPayment) => void;
  emptyTitle?: string;
  emptyHint?: string;
  className?: string;
}

/** Estado da ação GUARDAR NO PET: habilitada + motivo para o tooltip. */
export interface SafeStoreAction {
  readonly enabled: boolean;
  readonly reason: string;
}

/** Estado da ação REPARAR no Abrigo (custo em CR/sucata + saldo atual). */
export interface RepairActionView {
  readonly full: boolean;
  readonly current: number;
  readonly max: number;
  readonly creditsCost: number;
  readonly scrapCost: number;
  readonly creditsAvailable: number;
  readonly scrapAvailable: number;
  readonly canRepairCredits: boolean;
  readonly canRepairScrap: boolean;
}

/** Barra de durabilidade com percentual e cor de alerta (Noir Industrial). */
function DurabilityBlock({
  instance,
  def,
}: {
  instance: ItemInstance;
  def?: ItemDef | null;
}) {
  const resolvedDef = def ?? ITEM_DEFS[instance.defId] ?? null;
  const max = getItemMaxDurability(resolvedDef ?? instance.defId);
  if (max <= 0) {
    return null;
  }

  const current = getItemDurability(instance, resolvedDef);
  const broken = current <= 0;
  const low = isDurabilityLow(current, max);
  const percent = Math.round(durabilityRatio(current, max) * 100);
  const tone = broken ? 'rust' : low ? 'amber' : 'olive';
  const toneText = broken ? 'text-rust' : low ? 'text-amber' : 'text-ink';
  const isWeapon = resolvedDef?.category === 'weapon';
  const hint = broken
    ? isWeapon
      ? 'ARMA TRAVADA — REPARE NO ABRIGO'
      : 'PROTEÇÃO ZERADA — REPARE NO ABRIGO'
    : low
      ? isWeapon
        ? 'DESGASTE CRÍTICO · DISPERSÃO ×1,5'
        : 'DESGASTE CRÍTICO · PROTEÇÃO REDUZIDA'
      : null;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[8px] tracking-[0.16em] text-muted">
          DURABILIDADE
        </span>
        <span className={`text-[9px] tabular-nums ${toneText}`}>
          {`${current}/${max} · ${percent}%`}
        </span>
      </div>
      <SegmentedBar
        className="mt-0.5"
        bare
        size="sm"
        segments={12}
        tone={tone}
        value={current}
        max={max}
        ariaLabel="Durabilidade"
        pulse={broken || low}
      />
      {hint && (
        <p className={`mt-0.5 text-[8px] leading-tight tracking-[0.08em] ${toneText}`}>
          {hint}
        </p>
      )}
    </div>
  );
}

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const ACTION = `border border-line px-2 py-1.5 text-[10px] tracking-[0.14em] text-muted transition-colors hover:border-ink/50 hover:text-ink disabled:cursor-not-allowed disabled:border-line disabled:bg-void/30 disabled:text-muted/70 ${FOCUS_RING}`;

const PRIMARY_ACTION = `border border-cyan/50 px-2 py-1.5 text-[10px] tracking-[0.14em] text-cyan transition-colors hover:bg-cyan/10 disabled:cursor-not-allowed disabled:border-line disabled:bg-void/30 disabled:text-muted/70 ${FOCUS_RING}`;

const AMBER_ACTION = `border border-amber/55 px-2 py-1.5 text-[10px] tracking-[0.14em] text-amber transition-colors hover:bg-amber/10 ${FOCUS_RING}`;

const BAR_TONE: Record<WeaponStatBar['id'], 'amber' | 'cyan' | 'olive'> = {
  damage: 'amber',
  stability: 'cyan',
  rpm: 'olive',
  magazine: 'cyan',
};

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-line/40 pb-0.5 last:border-b-0">
      <dt className="text-[9px] tracking-[0.12em] text-muted">{label}</dt>
      <dd className="truncate text-right text-[10px] tabular-nums text-ink">{value}</dd>
    </div>
  );
}

function WeaponBench({
  weapon,
  itemDef,
  weaponIsActive,
  modHint,
  socketViews,
  defs,
  onAttachMod,
  onDetachMod,
  onModSocketPointerDown,
  onUnloadWeapon,
  dropHighlightModSlot = null,
}: {
  weapon: ItemInstance;
  itemDef?: ItemDef | null;
  weaponIsActive: boolean;
  modHint: string;
  socketViews: ReturnType<typeof modSocketViews>;
  defs: ItemDefLookup;
  onAttachMod?: (slot: EquipSlot) => void;
  onDetachMod?: (slot: EquipSlot) => void;
  onModSocketPointerDown?: (
    slot: EquipSlot,
    event: ReactPointerEvent<HTMLElement>,
  ) => void;
  onUnloadWeapon?: () => void;
  dropHighlightModSlot?: EquipSlot | null;
}) {
  const bench = buildWeaponBench(weapon);
  const weaponDef = getWeaponDef(weapon.defId);
  const supportedSlotCount = bench?.supportedSlotCount ?? socketViews.length;
  const magazineCapacity = bench?.stats.magazineSize ?? weaponDef?.magazineSize ?? 0;
  const rawAmmo = weapon.ammoInMagazine ?? magazineCapacity;
  const currentAmmo = Math.max(
    0,
    Math.min(
      magazineCapacity,
      Number.isFinite(rawAmmo) ? Math.floor(rawAmmo) : magazineCapacity,
    ),
  );

  return (
    <div className="space-y-2 border-t border-line pt-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[8px] tracking-[0.2em] text-muted">BANCADA // ARMA</p>
        <span className="shrink-0 text-[8px] tracking-[0.1em] text-muted/80">
          {attachedModCount(weapon)}/{supportedSlotCount} MODS
        </span>
      </div>

      <DurabilityBlock instance={weapon} def={itemDef} />

      {weaponDef && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[8px] tracking-[0.1em] text-muted">
          <span>
            CALIBRE <span className="text-amber">{weaponDef.ammoType}</span>
          </span>
          <span>
            MODO{' '}
            <span className="text-ink">
              {weaponDef.fireMode === 'auto' ? 'AUTO' : 'SEMI'}
            </span>
          </span>
          <span>
            CARREGADOR:{' '}
            <span className="text-ink">{`${currentAmmo} / ${magazineCapacity}`}</span>
          </span>
          {bench && (
            <>
              <span>
                PESO <span className="text-ink">{bench.stats.weightKg.toFixed(1)} KG</span>
              </span>
              <span>
                MIRA <span className="text-ink">{Math.round(bench.stats.aimMs)} MS</span>
              </span>
            </>
          )}
          {weaponDef.explosion && (
            <span className="text-rust">
              EXPLOSIVO {weaponDef.explosion.damage} / {weaponDef.explosion.radiusPx}PX
            </span>
          )}
        </div>
      )}

      {weaponDef && onUnloadWeapon && (
        <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-1.5">
          <span className="text-[8px] tracking-[0.1em] text-muted">
            MUNIÇÃO NO CARREGADOR
          </span>
          {currentAmmo > 0 ? (
            <button
              type="button"
              onClick={onUnloadWeapon}
              aria-label={`Descarregar ${currentAmmo} munições ${weaponDef.ammoType} do carregador`}
              title="Transfere as balas do carregador para a mochila, cinto ou stash."
              className={PRIMARY_ACTION}
            >
              {`DESCARREGAR (${currentAmmo}× ${weaponDef.ammoType})`}
            </button>
          ) : (
            <button
              type="button"
              disabled
              aria-label="Carregador vazio"
              title="O carregador já está vazio."
              className={ACTION}
            >
              CARREGADOR VAZIO
            </button>
          )}
        </div>
      )}

      <div className="tac-grid relative flex h-20 items-center justify-center overflow-hidden border border-line/80 px-2">
        <span aria-hidden className="tac-scanlines absolute inset-0 opacity-50" />
        <ItemIcon defId={weapon.defId} className="relative h-16 w-full" />

        <div className="absolute inset-x-1.5 bottom-1.5 flex items-center gap-1">
          {socketViews.map((view) => {
            const mod = view.mod;
            return (
              <span
                key={view.slot}
                title={
                  mod
                    ? (resolveItemDef(defs, mod.defId)?.name ?? mod.defId)
                    : `${view.label} vazio`
                }
                className={`flex h-5 w-5 items-center justify-center border ${
                  mod
                    ? 'border-cyan/50 bg-void/80'
                    : 'border-dashed border-line/60 bg-void/40'
                }`}
              >
                {mod ? (
                  <ItemIcon defId={mod.defId} size={14} />
                ) : (
                  <span className="text-[7px] text-muted/60">
                    {view.short.slice(0, 1)}
                  </span>
                )}
              </span>
            );
          })}
          <span className="ml-auto border border-line/60 bg-void/80 px-1 text-[8px] tracking-[0.08em] text-muted">
            {weaponIsActive ? 'ATIVA' : 'NA MOCHILA'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {socketViews.map((view) => {
          const attachedName = view.mod
            ? (resolveItemDef(defs, view.mod.defId)?.name ?? view.mod.defId)
            : null;
          const highlighted = dropHighlightModSlot === view.slot;
          const actionDisabled =
            !view.enabled ||
            (view.action === 'detach' ? !onDetachMod : !onAttachMod);
          const buttonLabel =
            view.action === 'detach'
              ? `Remover ${view.label}`
              : `Acoplar em ${view.label}`;

          return (
            <div
              key={view.slot}
              data-drop-mod-slot={view.slot}
              data-drop-highlight={highlighted ? 'true' : undefined}
              onPointerDown={(event) => {
                if (
                  event.button !== 0 ||
                  !view.mod ||
                  !onModSocketPointerDown
                ) {
                  return;
                }
                // O botão interno (REMOVER/ACOPLAR) continua sendo um alvo de
                // clique seco; o arraste parte do card/ícone do mod.
                if (
                  event.target instanceof Element &&
                  event.target.closest('button')
                ) {
                  return;
                }
                onModSocketPointerDown(view.slot, event);
              }}
              className={`flex min-w-0 items-center gap-1.5 border p-1 transition-colors ${
                highlighted
                  ? 'border-cyan bg-cyan/[0.12] ring-1 ring-cyan'
                  : view.mod
                    ? 'border-cyan/35 bg-cyan/[0.04]'
                    : 'border-line/70 bg-void/25'
              }`}
            >
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center border ${
                  view.mod
                    ? 'border-cyan/40 bg-void/60'
                    : 'border-dashed border-line/60 bg-void/30'
                }`}
              >
                {view.mod ? (
                  <ItemIcon defId={view.mod.defId} size={24} />
                ) : (
                  <span className="text-[7px] tracking-[0.04em] text-muted/60">
                    VAZIO
                  </span>
                )}
              </span>

              <span className="min-w-0 flex-1">
                <span className="block text-[6px] tracking-[0.1em] text-muted">
                  <span className="block truncate">{view.label}</span>
                </span>
                <span
                  className={`block truncate text-[9px] leading-tight tracking-[0.02em] ${
                    attachedName ? 'text-cyan' : 'text-muted/70'
                  }`}
                  title={attachedName ?? undefined}
                >
                  {attachedName ?? '—'}
                </span>
              </span>

              <button
                type="button"
                disabled={actionDisabled}
                title={view.reason}
                aria-label={buttonLabel}
                onClick={() =>
                  view.action === 'detach'
                    ? onDetachMod?.(view.slot)
                    : view.action === 'attach'
                      ? onAttachMod?.(view.slot)
                      : undefined
                }
                className={`shrink-0 border px-1 py-0.5 text-[7px] tracking-[0.1em] transition-colors ${FOCUS_RING} ${
                  actionDisabled
                    ? 'cursor-not-allowed border-line bg-void/30 text-muted/60'
                    : view.action === 'detach'
                      ? 'border-line text-muted hover:border-rust/60 hover:text-rust'
                      : 'border-cyan/50 text-cyan hover:bg-cyan/10'
                }`}
              >
                {view.action === 'detach' ? 'REMOVER' : 'ACOPLAR'}
              </button>
            </div>
          );
        })}
      </div>

      {bench && (
        <div className="space-y-1 border-t border-line/70 pt-1.5">
          {bench.bars.map((bar) => (
            <div key={bar.id}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[8px] tracking-[0.16em] text-muted">
                  {bar.label}
                </span>
                <span className="flex items-baseline gap-1.5 tabular-nums">
                  {bar.deltaPercent !== null && (
                    <span
                      className={`text-[8px] ${
                        bar.deltaPercent > 0 ? 'text-cyan' : 'text-rust'
                      }`}
                      title="Variação em relação à arma sem mods"
                    >
                      {bar.deltaPercent > 0 ? '+' : ''}
                      {bar.deltaPercent.toFixed(0)}%
                    </span>
                  )}
                  <span className="text-[9px] text-ink">{bar.display}</span>
                </span>
              </div>
              <SegmentedBar
                className="mt-0.5"
                bare
                size="sm"
                segments={14}
                tone={BAR_TONE[bar.id]}
                value={bar.percent}
                max={100}
                ariaLabel={`${bar.label} efetivo`}
              />
            </div>
          ))}
        </div>
      )}

      <p className="text-[8px] leading-relaxed tracking-[0.06em] text-muted/85">
        {modHint}
      </p>
    </div>
  );
}

/**
 * Coluna BANCADA // INSPEÇÃO do inventário.
 *
 * Armas ganham o modo Weapon Bench (silhueta ampliada, 4 cards de mod com arte
 * HD e 4 barras segmentadas de stats reais de `WEAPON_DEFS`/`MOD_DEFS`). Os
 * demais itens mostram ícone ampliado, descrição, propriedades e ações grandes.
 * O painel tem tamanho fixo: o conteúdo rola por dentro e o estado vazio tem
 * placeholder próprio. Todos os comandos chegam por callback.
 */
export function ItemDetails({
  item,
  def,
  container = null,
  from,
  defs: defsOverride,
  equippedWeapon,
  equipped = false,
  equippedSlot = null,
  activeWeaponSlot = 0,
  equippedEquipmentSlot = null,
  weaponIsActive = true,
  modInHands = null,
  moveTargets = [],
  onMove,
  onEquip,
  onEquipEquipment,
  onUse,
  onAttachMod,
  onDetachMod,
  onModSocketPointerDown,
  onUnloadWeapon,
  dropHighlightModSlot = null,
  onUnequip,
  onUnequipEquipment,
  inRaid = false,
  onDropEquippedWeapon,
  onDropEquippedEquipment,
  dropEquipmentNeedsConfirm = false,
  discardable = container !== null,
  disassemble = false,
  disassembleMode = 'field',
  disassembleSource,
  disassembleDisabled = false,
  disassembleDetail = null,
  disassemblyLabel = null,
  safeStore = null,
  onStoreInSafe,
  safeItem = false,
  onRetrieveFromSafe,
  repair = null,
  onRepair,
  emptyTitle = 'SELECIONE UM ITEM',
  emptyHint = 'Clique em um item da mochila ou do cinto para inspecionar e agir.',
  className,
}: ItemDetailsProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const category = def?.category ?? null;
  /**
   * P5.4: defesa extra contra callers legados que ainda publiquem o aviso de
   * trava como `safeStore`. Sem Mini-Drone o chamador deve passar `null`; aqui
   * o bloco `COFRE PET // SEGURO` / `GUARDAR NO PET` também não aparece.
   */
  const visibleSafeStore =
    safeStore && safeStore.reason !== PET_SAFE_LOCKED_REASON ? safeStore : null;
  const name = def?.name ?? item?.instance.defId ?? '';
  const footprint = itemFootprint(def);
  const discardFrom: ContainerId =
    from ?? (container && container !== 'container' ? container : 'backpack');
  const isWeapon = modsVisibleForDef(def);
  const wearableSlot = equipmentSlotForDef(def);
  const isEquippedWearable =
    wearableSlot !== null && equippedEquipmentSlot === wearableSlot;
  const canEquip = Boolean(
    item && category === 'weapon' && onEquip && !equipped && !safeItem,
  );
  const canEquipWearable = Boolean(
    item && wearableSlot && onEquipEquipment && !isEquippedWearable && !safeItem,
  );
  const canUse = Boolean(
    item && (category === 'consumable' || category === 'explosive') && onUse && !safeItem,
  );
  const useLabel = def?.id === BREACH_CHARGE_ITEM_ID ? 'PLANTAR' : 'USAR';
  const weight = item ? instanceWeightKg(item.instance, defs) : 0;
  const value = item ? (def?.value ?? 0) * item.instance.quantity : 0;
  const carryCapacityBonusKg = def?.equipment?.carryCapacityKg ?? null;
  const modSlot =
    item && category === 'mod' ? modSlotForDef(item.instance.defId) : null;
  const activeWeaponName = equippedWeapon
    ? (resolveItemDef(defs, equippedWeapon.defId)?.name ?? equippedWeapon.defId)
    : null;
  const weapon = item?.instance ?? null;
  const socketViews = isWeapon
    ? modSocketViews({ weapon, weaponIsActive, modInHands })
    : [];
  const attachedCount = isWeapon ? attachedModCount(weapon) : 0;
  const supportedSlotCount = isWeapon
    ? weapon
      ? allowedModSlotsForWeapon(weapon).length
      : socketViews.length
    : 0;
  const heldModName = modInHands
    ? (resolveItemDef(defs, modInHands.defId)?.name ?? modInHands.defId)
    : null;
  const modHint = !weaponIsActive
    ? 'SÓ A ARMA ATIVA RECEBE MODS · ATIVE O SLOT NA FAIXA'
    : attachedCount >= supportedSlotCount && supportedSlotCount > 0
      ? 'TODOS OS SLOTS OCUPADOS'
      : heldModName
        ? `MOD EM MÃOS: ${heldModName} · CLIQUE EM ACOPLAR`
        : 'SELECIONE UM MOD NA MOCHILA E CLIQUE EM ACOPLAR';
  const canDropEquippedWeapon = Boolean(
    inRaid && equipped && onDropEquippedWeapon,
  );
  const canDropEquippedEquipment = Boolean(
    inRaid && isEquippedWearable && wearableSlot && onDropEquippedEquipment,
  );
  const hasActions =
    (moveTargets.length > 0 && onMove) ||
    canEquip ||
    canEquipWearable ||
    canUse ||
    (equipped && onUnequip) ||
    (isEquippedWearable && onUnequipEquipment) ||
    canDropEquippedWeapon ||
    canDropEquippedEquipment;

  const [dropEquipmentArmed, setDropEquipmentArmed] = useState(false);

  useEffect(() => {
    if (!dropEquipmentArmed) {
      return;
    }

    const timer = window.setTimeout(() => setDropEquipmentArmed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [dropEquipmentArmed]);

  // Trocar o item selecionado (ou o modo) desarma a confirmação de drop.
  useEffect(() => {
    setDropEquipmentArmed(false);
  }, [item?.instance.instanceId, equippedEquipmentSlot, inRaid]);

  const handleDropEquippedEquipment = () => {
    if (!wearableSlot || !onDropEquippedEquipment) {
      return;
    }
    if (dropEquipmentNeedsConfirm && !dropEquipmentArmed) {
      setDropEquipmentArmed(true);
      return;
    }
    setDropEquipmentArmed(false);
    onDropEquippedEquipment(wearableSlot);
  };

  const statusBadge = equippedSlot !== null
    ? `SLOT ${equippedSlot + 1} ATIVO`
    : isEquippedWearable && wearableSlot
      ? WEARABLE_SLOT_LABEL[wearableSlot]
      : safeItem
        ? 'NO COFRE PET'
        : container
          ? `EM ${container === 'container' ? 'CAIXA' : containerLabel(container)}`
          : 'NA MOCHILA';

  return (
    <section
      className={`tac-chassis flex h-full min-h-0 flex-col p-3 ${className ?? ''}`}
      aria-label="Item e detalhes"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line pb-1.5">
        <p className="text-[9px] tracking-[0.24em] text-muted">
          BANCADA // INSPEÇÃO
        </p>
        {def && (
          <span className="border border-line px-1.5 py-0.5 text-[8px] tracking-[0.14em] text-muted">
            {ITEM_CATEGORY_LABEL[def.category]}
          </span>
        )}
      </div>

      {!item ? (
        <div className="mt-3 flex min-h-0 flex-1 flex-col items-center justify-center border border-dashed border-line px-3 py-5 text-center">
          <p className="text-[9px] tracking-[0.18em] text-muted">{emptyTitle}</p>
          <p className="mt-1.5 max-w-[15rem] text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
            {emptyHint}
          </p>
        </div>
      ) : (
        <div className="mt-2.5 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
          <div className="flex items-start gap-2">
            <div className="tac-grid relative flex h-16 w-16 shrink-0 items-center justify-center border border-line/80">
              <ItemIcon defId={item.instance.defId} className="h-14 w-14" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold tracking-[0.06em] text-ink">
                {name}
              </p>
              <p className="mt-0.5 truncate text-[8px] tracking-[0.08em] text-muted/80">
                {item.instance.instanceId}
              </p>
              <span className="mt-1 inline-block border border-amber/45 px-1.5 py-0.5 text-[8px] tracking-[0.12em] text-amber">
                {statusBadge}
              </span>
            </div>
          </div>

          {def?.description && (
            <p className="border-l-2 border-line/70 pl-2 text-[9px] leading-relaxed tracking-[0.04em] text-muted">
              {def.description}
            </p>
          )}

          {isWeapon && weapon ? (
            <WeaponBench
              weapon={weapon}
              itemDef={def}
              weaponIsActive={weaponIsActive}
              modHint={modHint}
              socketViews={socketViews}
              defs={defs}
              onAttachMod={onAttachMod}
              onDetachMod={onDetachMod}
              onModSocketPointerDown={onModSocketPointerDown}
              onUnloadWeapon={onUnloadWeapon}
              dropHighlightModSlot={dropHighlightModSlot}
            />
          ) : (
            <>
              {item && def?.maxDurability !== undefined && (
                <div className="border-t border-line pt-2">
                  <DurabilityBlock instance={item.instance} def={def} />
                </div>
              )}
              <dl className="space-y-1 border-t border-line pt-2 text-[10px]">
              <StatRow label="PESO" value={formatWeightKg(weight)} />
              <StatRow label="VALOR" value={`${value.toFixed(0)} CR`} />
              <StatRow label="GRADE" value={`${footprint.w}×${footprint.h}`} />
              <StatRow
                label="QUANTIDADE"
                value={
                  def && def.stackMax > 1
                    ? `${item.instance.quantity} / ${def.stackMax}`
                    : `${item.instance.quantity}`
                }
              />
              {def?.ammoType && (
                <StatRow label="CALIBRE" value={def.ammoType} />
              )}
              {wearableSlot && (
                <StatRow label="SLOT" value={WEARABLE_SLOT_LABEL[wearableSlot]} />
              )}
              {def?.equipment?.damageReduction !== undefined && (
                <StatRow
                  label="REDUÇÃO"
                  value={`-${(def.equipment.damageReduction * 100).toFixed(0)}% DANO`}
                />
              )}
              {def?.equipment?.gasResistance !== undefined && (
                <StatRow
                  label="GÁS"
                  value={`${(def.equipment.gasResistance * 100).toFixed(0)}% RESIST.`}
                />
              )}
              {def?.equipment?.beltSlots !== undefined && (
                <StatRow
                  label="CAPACIDADE"
                  value={`${def.equipment.beltSlots} slots 1×1`}
                />
              )}
              {def?.equipment?.backpackGrid && (
                <StatRow
                  label="CAPACIDADE"
                  value={`grade ${def.equipment.backpackGrid.w}×${def.equipment.backpackGrid.h}`}
                />
              )}
              {carryCapacityBonusKg !== null && (
                <StatRow label="CARGA" value={`+${carryCapacityBonusKg} kg`} />
              )}
              {def?.id === BREACH_CHARGE_ITEM_ID && (
                <>
                  <StatRow
                    label="TEMPORIZADOR"
                    value={`${(BREACH_CHARGE_TIMER_MS / 1000).toFixed(1).replace('.', ',')} s`}
                  />
                  <StatRow
                    label="EXPLOSÃO"
                    value={`${BREACH_CHARGE_EXPLOSION.damage} DANO / ${BREACH_CHARGE_EXPLOSION.radiusPx}PX`}
                  />
                </>
              )}
              </dl>
            </>
          )}

          {category === 'mod' && onAttachMod && !safeItem && (
            <div className="border-t border-line pt-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-[8px] tracking-[0.18em] text-muted">
                  ACOPLAR NA ARMA ATIVA
                </p>
                <span className="shrink-0 text-[8px] tracking-[0.1em] text-muted/85">
                  TIPO {modSlot ? EQUIP_SLOT_LABEL[modSlot] : '?'}
                </span>
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <ItemIcon defId={item.instance.defId} size={22} />
                <p className="min-w-0 truncate text-[10px] tracking-[0.04em] text-ink">
                  {activeWeaponName ?? 'SEM ARMA ATIVA'}
                </p>
              </div>
              {(() => {
                const attachSlots = EQUIP_SLOT_ORDER.filter((slot) =>
                  weaponAllowsSlot(equippedWeapon, slot),
                );
                if (attachSlots.length === 0) {
                  return null;
                }

                return (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {attachSlots.map((slot) => {
                      const compatible = slotAcceptsMod(
                        slot,
                        item.instance.defId,
                        undefined,
                        equippedWeapon,
                      );
                      const enabled = Boolean(
                        equippedWeapon !== null &&
                          onAttachMod !== undefined &&
                          compatible,
                      );
                      const currentMod = equippedWeapon?.mods?.[slot] ?? null;
                      const currentName = currentMod
                        ? (resolveItemDef(defs, currentMod.defId)?.name ??
                          currentMod.defId)
                        : null;
                      const title = !equippedWeapon
                        ? 'Equipe uma arma antes de acoplar mods.'
                        : !compatible
                          ? `Incompatível: o mod é ${
                              modSlot ? EQUIP_SLOT_LABEL[modSlot] : 'desconhecido'
                            }.`
                          : currentName
                            ? `Substituir ${EQUIP_SLOT_LABEL[slot]} (${currentName})`
                            : `Acoplar em ${EQUIP_SLOT_LABEL[slot]}`;

                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={!enabled}
                          onClick={() => {
                            if (enabled) {
                              onAttachMod(slot);
                            }
                          }}
                          title={title}
                          aria-label={title}
                          className={`flex min-w-[2.5rem] flex-1 flex-col items-center gap-0.5 border px-1 py-1 text-[8px] tracking-[0.06em] transition-colors ${FOCUS_RING} ${
                            enabled
                              ? 'border-cyan/50 text-cyan hover:bg-cyan/10'
                              : 'cursor-not-allowed border-line bg-void/30 text-muted/75'
                          }`}
                        >
                          <span>{EQUIP_SLOT_SHORT[slot]}</span>
                          <span className="text-[7px] opacity-80">
                            {currentMod ? 'OCUP' : 'LIVRE'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
              {!equippedWeapon ? (
                <p className="mt-1 text-[8px] leading-relaxed text-muted/85">
                  Sem arma equipada para receber o mod.
                </p>
              ) : !modSlot ? (
                <p className="mt-1 text-[8px] leading-relaxed text-muted/85">
                  Mod sem slot conhecido; não é possível acoplar.
                </p>
              ) : (
                <p className="mt-1 text-[8px] leading-relaxed text-muted/85">
                  Compatível com {EQUIP_SLOT_LABEL[modSlot]} · duplo clique na grade
                  também acopla.
                </p>
              )}
            </div>
          )}

          {hasActions && (
            <div className="space-y-1.5 border-t border-line pt-2">
              {onMove &&
                moveTargets.map((target) => (
                  <button
                    key={target}
                    type="button"
                    onClick={() => onMove(target)}
                    className={`w-full ${PRIMARY_ACTION}`}
                  >
                    MOVER PARA{' '}
                    {target === 'container' ? 'CAIXA' : containerLabel(target)}
                  </button>
                ))}

              <div className="grid grid-cols-2 gap-1.5">
                {canEquip && (
                  <>
                    {[0, 1].map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => onEquip?.(slot === 0 ? 0 : 1)}
                        className={slot === activeWeaponSlot ? AMBER_ACTION : ACTION}
                        aria-label={`Equipar no slot ${slot + 1} do loadout`}
                        title={`Equipar no slot ${slot + 1}${
                          slot === activeWeaponSlot ? ' (ativo)' : ''
                        }`}
                      >
                        EQUIPAR S{slot + 1}
                      </button>
                    ))}
                  </>
                )}

                {canEquipWearable && wearableSlot && (
                  <button
                    type="button"
                    onClick={() => onEquipEquipment?.(wearableSlot)}
                    className={`col-span-2 ${AMBER_ACTION}`}
                    aria-label={`Equipar ${WEARABLE_SLOT_LABEL[wearableSlot]}`}
                  >
                    EQUIPAR {WEARABLE_SLOT_LABEL[wearableSlot]}
                  </button>
                )}

                {canUse && (
                  <button type="button" onClick={onUse} className={PRIMARY_ACTION}>
                    {useLabel}
                  </button>
                )}

                {equipped && onUnequip && (
                  <button type="button" onClick={onUnequip} className={ACTION}>
                    DESEQUIPAR
                  </button>
                )}

                {canDropEquippedWeapon && onDropEquippedWeapon && (
                  <button
                    type="button"
                    onClick={onDropEquippedWeapon}
                    className={`${ACTION} border-amber/45 text-amber hover:border-amber hover:text-amber`}
                    aria-label={`Largar ${name} no chão`}
                    title="Larga a arma equipada no chão, preservando mods e durabilidade."
                  >
                    LARGAR NO CHÃO
                  </button>
                )}

                {isEquippedWearable && onUnequipEquipment && wearableSlot && (
                  <button
                    type="button"
                    onClick={() => onUnequipEquipment(wearableSlot)}
                    className={`${
                      canDropEquippedEquipment ? '' : 'col-span-2 '
                    }${ACTION}`}
                  >
                    DESEQUIPAR {WEARABLE_SLOT_LABEL[wearableSlot]}
                  </button>
                )}

                {canDropEquippedEquipment && onDropEquippedEquipment && wearableSlot && (
                  <button
                    type="button"
                    onClick={handleDropEquippedEquipment}
                    aria-pressed={
                      dropEquipmentNeedsConfirm ? dropEquipmentArmed : undefined
                    }
                    aria-label={
                      dropEquipmentNeedsConfirm && dropEquipmentArmed
                        ? `Confirmar largar ${WEARABLE_SLOT_LABEL[wearableSlot]} no chão`
                        : `Largar ${WEARABLE_SLOT_LABEL[wearableSlot]} no chão`
                    }
                    title={
                      dropEquipmentNeedsConfirm
                        ? 'Largar no chão exige confirmação: o conteúdo interno cai junto.'
                        : 'Larga o equipamento vestido no chão.'
                    }
                    className={
                      dropEquipmentArmed
                        ? `border border-amber bg-amber/15 px-2 py-1.5 text-[10px] tracking-[0.14em] text-amber transition-colors hover:bg-amber/25 ${FOCUS_RING}`
                        : `${ACTION} border-amber/45 text-amber hover:border-amber hover:text-amber`
                    }
                  >
                    {dropEquipmentArmed ? 'CONFIRMAR LARGAR?' : 'LARGAR NO CHÃO'}
                  </button>
                )}
              </div>

              {dropEquipmentArmed && wearableSlot && (
                <p
                  className="text-[8px] leading-relaxed tracking-[0.06em] text-amber"
                  aria-live="polite"
                >
                  CLIQUE DE NOVO PARA LARGAR {WEARABLE_SLOT_LABEL[wearableSlot]} NO
                  CHÃO · 3 S
                </p>
              )}
            </div>
          )}

          {visibleSafeStore && onStoreInSafe && (
            <div className="border-t border-cyan/35 pt-2">
              <p className="text-[8px] tracking-[0.18em] text-cyan">
                COFRE PET // SEGURO
              </p>
              <p className="mt-0.5 text-[8px] leading-relaxed tracking-[0.06em] text-muted/85">
                O conteúdo volta ao Abrigo mesmo se você morrer. Não conta no peso.
              </p>
              <button
                type="button"
                disabled={!visibleSafeStore.enabled}
                title={visibleSafeStore.reason}
                onClick={() => {
                  // Defesa extra: um snapshot travado nunca deve emitir o comando
                  // mesmo se um handler legacy ainda estiver conectado.
                  if (visibleSafeStore.enabled) {
                    onStoreInSafe();
                  }
                }}
                className={`mt-1.5 w-full ${PRIMARY_ACTION}`}
              >
                GUARDAR NO PET
              </button>
              {!visibleSafeStore.enabled && (
                <p className="mt-1 text-[8px] leading-relaxed tracking-[0.06em] text-rust/90">
                  {visibleSafeStore.reason}
                </p>
              )}
            </div>
          )}

          {repair && item && onRepair && (
            <div className="border-t border-line pt-2">
              <p className="text-[8px] tracking-[0.18em] text-muted">
                REPARO // ABRIGO
              </p>
              <p className="mt-0.5 text-[8px] leading-relaxed tracking-[0.06em] text-muted/85">
                {repair.full
                  ? 'DURABILIDADE NO MÁXIMO'
                  : `RESTAURA ${repair.current}/${repair.max} → ${repair.max} · PAGUE EM CR OU SUCATA`}
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!repair.canRepairCredits}
                  title={
                    repair.full
                      ? 'Durabilidade já está no máximo.'
                      : !repair.canRepairCredits
                        ? `Créditos insuficientes (saldo ${formatCredits(repair.creditsAvailable)}).`
                        : `Pagar ${formatCredits(repair.creditsCost)} e restaurar a durabilidade.`
                  }
                  aria-label={`Reparar ${name} com créditos (${repair.creditsCost} CR)`}
                  onClick={() => onRepair('credits')}
                  className={PRIMARY_ACTION}
                >
                  REPARAR · {repair.creditsCost} CR
                </button>
                <button
                  type="button"
                  disabled={!repair.canRepairScrap}
                  title={
                    repair.full
                      ? 'Durabilidade já está no máximo.'
                      : !repair.canRepairScrap
                        ? `Sucata insuficiente (tem ${repair.scrapAvailable}, precisa ${repair.scrapCost}).`
                        : `Consumir ${repair.scrapCost}× Sucata da Stash + Mochila e restaurar a durabilidade.`
                  }
                  aria-label={`Reparar ${name} com sucata (${repair.scrapCost}× Sucata)`}
                  onClick={() => onRepair('scrap')}
                  className={ACTION}
                >
                  REPARAR · {repair.scrapCost} SUCATA
                </button>
              </div>
              <p className="mt-1 text-[8px] leading-relaxed tracking-[0.04em] text-muted/75">
                SALDO {formatCredits(repair.creditsAvailable)} · SUCATA{' '}
                {repair.scrapAvailable}× NA STASH+MOCHILA
              </p>
            </div>
          )}

          {safeItem && onRetrieveFromSafe && (
            <div className="border-t border-cyan/35 pt-2">
              <p className="text-[8px] tracking-[0.18em] text-cyan">
                COFRE PET // SEGURO
              </p>
              <p className="mt-0.5 text-[8px] leading-relaxed tracking-[0.06em] text-muted/85">
                Retirar devolve o item à mochila (respeita o peso máximo da mochila equipada).
              </p>
              <button
                type="button"
                onClick={onRetrieveFromSafe}
                className={`mt-1.5 w-full ${PRIMARY_ACTION}`}
              >
                RETIRAR DO PET
              </button>
            </div>
          )}

          {disassemble &&
            item &&
            (disassembleMode === 'base' || container === 'backpack') && (
              <div className="border-t border-line pt-2">
                <p className="text-[8px] tracking-[0.18em] text-muted">
                  {disassembleMode === 'base'
                    ? 'DESMONTAGEM // BASE · +20%'
                    : 'DESMONTAGEM // CAMPO'}
                </p>
                <DisassembleAction
                  className="mt-1"
                  instanceId={item.instance.instanceId}
                  itemLabel={name}
                  yieldLabel={disassemblyLabel}
                  source={disassembleSource}
                  mode={disassembleMode}
                  disabled={disassembleDisabled}
                  detail={disassembleDetail}
                />
              </div>
            )}

          {discardable && (
            <div className="border-t border-line pt-2">
              <p className="text-[8px] tracking-[0.18em] text-muted">
                {inRaid ? 'LARGAR NO CHÃO // RAID' : 'DESCARTE // PERMANENTE'}
              </p>
              <DiscardAction
                className="mt-1"
                from={discardFrom}
                instanceId={item.instance.instanceId}
                itemLabel={name}
                mode={inRaid ? 'drop' : 'discard'}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
