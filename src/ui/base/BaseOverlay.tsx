import { useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  BIOME_IDS,
  DEFAULT_BIOME,
  createDefaultBiomeProgress,
  type BiomeId,
} from '../../shared/biomes';
import { createDefaultProgression, skillModifiers } from '../../shared/skills';
import { formatCredits } from '../../shared/economy';
import { gameBus } from '../../shared/gameBus';
import { ITEM_DEFS, SAFE_GRID } from '../../shared/items';
import type { BasePanelId } from '../../shared/baseSceneMath';
import { isBiomeUnlockBypass, parseBiome } from '../../shared/routes';
import type { InventoryUiState } from '../../shared/state';
import { TerminalBadge, TerminalFrame } from '../components/TerminalFrame';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { inventoryCommands, useInventory } from '../hooks/useInventory';
import { InventoryWorkspace } from '../inventory/InventoryWorkspace';
import { isPetUnlocked, type ItemDefLookup } from '../inventory/inventoryViewMath';
import { emitUiClick } from '../audio/uiSfx';
import { useResponsiveCellSize } from '../inventory/useResponsiveCellSize';
import { computeBasicKitGrant, isBasicKitNeeded } from './baseViewMath';
import { buildBiomeCard } from './biomeCardMath';
import { CraftingPanel } from './CraftingPanel';
import { ExpansionPanel } from './ExpansionPanel';
import { InfirmaryPanel } from './InfirmaryPanel';
import { TraderPanel } from './TraderPanel';
import { SkillTreeOverlay } from '../skills/SkillTreeOverlay';
import {
  closeSkillTree,
  openSkillTree,
  useSkillTreeOpen,
} from '../skills/useSkillTree';

/** P5.4: um totem = um painel focado. Títulos curtos e específicos por painel. */
const PANEL_TITLES: Record<BasePanelId, string> = {
  stash: 'STASH & EQUIPAMENTO',
  craft: 'BANCADA',
  trader: 'COMERCIANTE',
  expansion: 'EXPANSÃO DA BASE',
  infirmary: 'ALA MÉDICA',
  raid: 'ELEVADOR // INCURSÃO',
};

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const PRIMARY_ACTION = `border border-amber/70 bg-amber/15 px-5 py-2.5 text-[11px] font-semibold tracking-[0.2em] text-amber transition-colors hover:border-amber hover:bg-amber/25 ${FOCUS_RING}`;

const KIT_ACTION = `border px-3 py-2.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING}`;

const BIOME_CARD_ACTION = `focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus`;

const UNLOCK_ACTION = `mt-1.5 border px-2 py-1 text-[9px] tracking-[0.14em] transition-colors ${BIOME_CARD_ACTION}`;

export interface BaseOverlayProps {
  /** Override para preview com fixtures; sem ele lê `useInventory()`. */
  state?: InventoryUiState | null;
  /** Mantido por compatibilidade de API; o P5.4 removeu o badge `SEED`. */
  seed?: number | null;
  /** Lookup opcional para preview com fixtures; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  cellSize?: number;
  /** Painel focado inicial (também controlado por `ui:basePanel` no bus). */
  initialPanel?: BasePanelId;
  className?: string;
}

/**
 * Abrigo (`UiMode 'base'`): modal focado na estação aberta pelo totem.
 * A estação é escolhida na BaseScene (`E` junto ao totem) e chega como
 * `ui:basePanel`; não existe mais barra global de abas dentro do modal.
 *
 * Mantém a decisão v0.3.2: o painel `stash` monta o MESMO
 * `InventoryWorkspace` do TAB (`stashAvailable` ligado, `allowUse` desligado).
 */
export function BaseOverlay({
  state: stateOverride,
  defs: defsOverride,
  cellSize,
  initialPanel,
  className,
}: BaseOverlayProps) {
  const hookState = useInventory();
  const state = stateOverride === undefined ? hookState : stateOverride;
  /** Ausência/false do campo aditivo ⇒ Pet bloqueado. */
  const petUnlocked = isPetUnlocked(state);
  const defs = defsOverride ?? ITEM_DEFS;
  const dialogRef = useFocusTrap<HTMLElement>();
  const autoCellSize = useResponsiveCellSize();
  const size = cellSize ?? autoCellSize;
  /** P5.4: o painel é diretamente o `BasePanelId` pedido pelo totem. */
  const [panel, setPanel] = useState<BasePanelId>(
    () => initialPanel ?? gameBus.getBasePanel()?.panel ?? 'stash',
  );
  const skillTreeOpen = useSkillTreeOpen();

  // BaseScene/HUD pedem painéis via `ui:basePanel` (retido no bus).
  useEffect(
    () =>
      gameBus.on('ui:basePanel', ({ panel: requested }) => {
        setPanel(requested);
      }),
    [],
  );

  // Ao sair do Abrigo (troca de cena/overlay), o modal de talentos fecha.
  useEffect(() => () => closeSkillTree(), []);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') {
      return;
    }
    event.stopPropagation();
    if (skillTreeOpen) {
      closeSkillTree();
      return;
    }
    gameBus.emit('cmd:closeUi', undefined);
  };

  const progression = state?.progression ?? createDefaultProgression();

  // `?test=1` e `?biome=` liberam todos os cards na UI (modo teste), sem
  // tocar no progresso persistido nem debitar CR.
  const [bypass] = useState(() => isBiomeUnlockBypass());
  const [selectedBiome, setSelectedBiome] = useState<BiomeId>(() =>
    isBiomeUnlockBypass() ? parseBiome(window.location.search) : DEFAULT_BIOME,
  );

  const credits = state?.credits ?? 0;
  const progress = state?.biomeProgress ?? createDefaultBiomeProgress();
  const cards = BIOME_IDS.map((biome) =>
    buildBiomeCard(biome, progress, credits, bypass),
  );
  // Um destino pode ter sido relido como bloqueado entre renders (save novo).
  const selected =
    cards.some((card) => card.biome === selectedBiome && card.selectable)
      ? selectedBiome
      : DEFAULT_BIOME;

  const kitGrant = state ? computeBasicKitGrant(state) : null;
  const kitNeeded = isBasicKitNeeded(state);
  // P5.10: o grant pode incluir a Pochete de mochila anti-softlock mesmo com
  // arma/munição (sem nenhuma mochila). Quando `equipPouch` não se aplica, os
  // textos legados permanecem exatamente iguais.
  const kitTitle = !kitGrant
    ? 'Inventário indisponível: botão liberado; o backend valida o grant e responde com toast.'
    : kitNeeded
      ? kitGrant.equipPouch
        ? kitGrant.equipPistol
          ? kitGrant.medkits > 0
            ? 'Sem arma nem munição em nenhuma grade (loadout, mochila, cinto, stash ou cofre do Pet) e sem mochila em nenhuma grade: solicita pistola, 45× 9mm, 1 medkit e 1× Pochete de mochila (anti-softlock, grade 3×3).'
            : 'Sem arma nem munição em nenhuma grade (loadout, mochila, cinto, stash ou cofre do Pet) e sem mochila em nenhuma grade: solicita pistola, 45× 9mm e 1× Pochete de mochila (anti-softlock, grade 3×3); não entrega medkit porque já existe ao menos 1 medkit em alguma grade.'
          : 'Sem mochila em nenhuma grade: concede apenas 1× Pochete de mochila (anti-softlock, grade 3×3); há arma ou munição em alguma grade, então não repõe pistola, munição ou medkit.'
        : kitGrant.equipPistol
          ? kitGrant.medkits > 0
            ? 'Sem arma nem munição em nenhuma grade (loadout, mochila, cinto, stash ou cofre do Pet): solicita pistola, 45× 9mm e 1 medkit.'
            : 'Sem arma nem munição em nenhuma grade (loadout, mochila, cinto, stash ou cofre do Pet): solicita pistola e 45× 9mm; não entrega medkit porque já existe ao menos 1 medkit em alguma grade.'
          : 'Grant indisponível: o backend valida a regra estrita e responde com toast.'
      : 'Grant vazio: há arma ou munição em alguma grade (loadout, mochila, cinto, stash ou cofre do Pet); nada a repor.';
  const title = PANEL_TITLES[panel];

  const destinationSelector = (
    <section
      className="mb-2 border border-amber/80 bg-void/40 p-2 ring-1 ring-amber/40"
      aria-label="Seletor de destino"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] tracking-[0.2em] text-amber">
          DESTINO DA INCURSÃO // SELETOR DE SETOR
        </p>
        <p className="text-[9px] tracking-[0.12em] text-muted">
          SELECIONE UM SETOR ANTES DE ENTRAR · {progress.extractions}{' '}
          EXTRAÇÃO(ÕES) BEM-SUCEDIDAS
        </p>
      </div>
      <div
        role="radiogroup"
        aria-label="Destino da incursão"
        className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-4"
      >
        {cards.map((card) => {
          const active = card.biome === selected;
          return (
            <div
              key={card.biome}
              data-biome={card.biome}
              className={`flex flex-col border p-2 ${
                active
                  ? 'border-amber/80 bg-amber/5'
                  : card.selectable
                    ? 'border-line/60 bg-void/30'
                    : 'border-line/30 bg-void/20 opacity-70'
              }`}
            >
              <button
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={`Selecionar ${card.name}`}
                disabled={!card.selectable}
                onClick={() => {
                  emitUiClick(0.6);
                  setSelectedBiome(card.biome);
                }}
                className={`w-full text-left ${BIOME_CARD_ACTION} ${
                  card.selectable ? 'cursor-pointer' : 'cursor-not-allowed'
                }`}
              >
                <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink">
                    {card.name}
                  </span>
                  <span className="text-[9px] tracking-[0.1em] text-amber">
                    NÍVEL {card.dangerLevel} · {card.dangerLabel}
                  </span>
                </span>
                <span className="mt-0.5 block text-[9px] text-muted">
                  {card.subtitle}
                </span>
                <span className="mt-1 block text-[9px] leading-relaxed text-muted/85">
                  HAZARDS: {card.hazards.join(' · ')}
                </span>
                <span className="mt-0.5 block text-[9px] leading-relaxed text-muted/85">
                  LOOT: {card.lootSummary} [{card.lootRarity}]
                </span>
                <span
                  className={`mt-1 block text-[9px] tracking-[0.12em] ${
                    card.selectable ? 'text-olive' : 'text-rust'
                  }`}
                >
                  {card.selectable ? 'LIVRE' : 'BLOQUEADO'} · {card.condition}
                </span>
              </button>
              {card.canPay && (
                <button
                  type="button"
                  aria-label={`Desbloquear ${card.name} por ${formatCredits(card.view.costCr)}`}
                  disabled={!card.canAfford}
                  title={
                    card.canAfford
                      ? `Debita ${formatCredits(card.view.costCr)} e libera ${card.name}.`
                      : `Saldo insuficiente: ${formatCredits(card.view.costCr)} necessários.`
                  }
                  onClick={() => {
                    emitUiClick(0.7);
                    inventoryCommands.unlockBiome(card.biome);
                  }}
                  className={`${UNLOCK_ACTION} ${
                    card.canAfford
                      ? 'border-amber/60 text-amber hover:border-amber hover:bg-amber/10'
                      : 'cursor-not-allowed border-line bg-void/30 text-muted/70'
                  }`}
                >
                  DESBLOQUEAR ({formatCredits(card.view.costCr)})
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );

  const panelContent = !state ? (
    <div className="flex min-h-[18rem] items-center justify-center border border-dashed border-line px-4 py-12 text-center">
      <div>
        <p className="text-[10px] tracking-[0.2em] text-muted">
          AGUARDANDO INVENTÁRIO DO ABRIGO...
        </p>
        <p className="mt-2 text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
          O setor publica stash, mochila e loadout ao entrar no modo base.
        </p>
      </div>
    </div>
  ) : panel === 'raid' ? (
    destinationSelector
  ) : panel === 'stash' ? (
    <InventoryWorkspace
      state={state}
      defs={defs}
      cellSize={size}
      stashAvailable
      allowUse={false}
      allowDisassemble
      allowFastMove
      disassemblyMode="base"
      allowRepair
    />
  ) : panel === 'craft' ? (
    <CraftingPanel state={state} defs={defs} />
  ) : panel === 'trader' ? (
    <TraderPanel
      credits={credits}
      stash={state.stash}
      backpack={state.backpack}
      defs={defs}
      sellMultiplier={skillModifiers(progression.allocated).sellValueMultiplier}
    />
  ) : panel === 'infirmary' ? (
    <InfirmaryPanel state={state} />
  ) : (
    <ExpansionPanel state={state} />
  );

  return (
    <>
      <div
        className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-void/90 p-2 md:p-3 ${
          className ?? ''
        }`}
      >
        <TerminalFrame
          frameRef={dialogRef}
          role="dialog"
          ariaModal
          ariaLabel="Abrigo"
          accent="amber"
          title={title}
          badges={
            <>
              <TerminalBadge
                tone="amber"
                title="Créditos disponíveis no comerciante"
                className="tabular-nums"
              >
                SALDO {formatCredits(credits)}
              </TerminalBadge>
              {panel === 'raid' && (
                <TerminalBadge
                  tone="olive"
                  title="Extrações bem-sucedidas e setores liberados"
                >
                  SETORES {progress.unlocked.length}/{BIOME_IDS.length} ·{' '}
                  EXTRAÇÕES {progress.extractions}
                </TerminalBadge>
              )}
              {panel === 'stash' && petUnlocked && (
                <TerminalBadge
                  tone="cyan"
                  title="Cofre seguro do pet: o conteúdo sobrevive à morte."
                >
                  COFRE PET {state?.safeGrid?.items.length ?? 0}/
                  {Math.max(
                    0,
                    (state?.safeGrid?.width ?? SAFE_GRID.w) *
                      (state?.safeGrid?.height ?? SAFE_GRID.h),
                  )}
                </TerminalBadge>
              )}
            </>
          }
          className="h-auto max-h-[92dvh] w-fit max-w-[min(96vw,84rem)]"
          bodyClassName="p-2"
          onKeyDown={handleKeyDown}
          footer={
            <div className="flex flex-wrap items-center justify-end gap-2">
              {panel === 'stash' && (
                <button
                  type="button"
                  onClick={() => {
                    emitUiClick(0.6);
                    gameBus.emit('cmd:requestBasicKit', undefined);
                  }}
                  disabled={!kitNeeded}
                  title={kitTitle}
                  className={`${KIT_ACTION} ${
                    kitNeeded
                      ? 'border-cyan/50 text-cyan hover:border-cyan hover:bg-cyan/10'
                      : 'cursor-not-allowed border-line bg-void/30 text-muted/70'
                  }`}
                >
                  EQUIPAMENTO BÁSICO
                </button>
              )}

              {panel === 'raid' && (
                <button
                  type="button"
                  onClick={() => {
                    emitUiClick(0.8);
                    closeSkillTree();
                    gameBus.emit('cmd:startRun', { biome: selected });
                  }}
                  title={`Inicia uma nova incursão em ${cards.find((card) => card.biome === selected)?.name ?? 'Complexo Industrial'} com seed aleatória; equipamento, mochila e cinto atuais seguem com você.`}
                  className={PRIMARY_ACTION}
                >
                  ENTRAR NA INCURSÃO
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  emitUiClick(0.5);
                  closeSkillTree();
                  gameBus.emit('cmd:closeUi', undefined);
                }}
                title="Fechar esta estação e voltar à Base 2D."
                className={`border border-line/80 px-3 py-2 text-[10px] tracking-[0.16em] text-muted transition-colors hover:border-amber/60 hover:text-amber ${FOCUS_RING}`}
              >
                FECHAR [ESC]
              </button>
            </div>
          }
        >
          {panelContent}
        </TerminalFrame>
      </div>
      {skillTreeOpen && (
        <SkillTreeOverlay state={state} onClose={closeSkillTree} />
      )}
    </>
  );
}
