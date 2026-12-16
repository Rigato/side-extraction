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
import { useGameState } from '../hooks/useGameState';
import { inventoryCommands, useInventory } from '../hooks/useInventory';
import { InventoryWorkspace } from '../inventory/InventoryWorkspace';
import { HardResetAction } from '../inventory/HardResetAction';
import { isPetUnlocked, type ItemDefLookup } from '../inventory/inventoryViewMath';
import { emitUiClick } from '../audio/uiSfx';
import { AudioControls } from '../hud/AudioControls';
import { ThinWeightBar } from '../inventory/ThinWeightBar';
import { useResponsiveCellSize } from '../inventory/useResponsiveCellSize';
import { formatSeed } from '../raid/resultViewMath';
import {
  baseLoadoutLabel,
  computeBasicKitGrant,
  isBasicKitNeeded,
  summarizeBase,
} from './baseViewMath';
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

type BaseTab = 'stash' | 'craft' | 'trader' | 'infirmary' | 'expansion';

function panelToTab(panel: BasePanelId): BaseTab {
  switch (panel) {
    case 'stash':
    case 'raid':
      return 'stash';
    case 'craft':
      return 'craft';
    case 'trader':
      return 'trader';
    case 'infirmary':
      return 'infirmary';
    case 'expansion':
      return 'expansion';
  }
}

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const PRIMARY_ACTION = `border border-amber/70 bg-amber/15 px-5 py-2.5 text-[11px] font-semibold tracking-[0.2em] text-amber transition-colors hover:border-amber hover:bg-amber/25 ${FOCUS_RING}`;

const KIT_ACTION = `border px-3 py-2.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING}`;

const BIOME_CARD_ACTION = `focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus`;

const UNLOCK_ACTION = `mt-1.5 border px-2 py-1 text-[9px] tracking-[0.14em] transition-colors ${BIOME_CARD_ACTION}`;

export interface BaseOverlayProps {
  /** Override para preview com fixtures; sem ele lê `useInventory()`. */
  state?: InventoryUiState | null;
  /**
   * Seed da última run. Sem override, lê `run.raidSeed` do snapshot (e, como
   * fallback, o último `run:ended` retido). `null` mostra `—`.
   */
  seed?: number | null;
  /** Lookup opcional para preview com fixtures; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  cellSize?: number;
  /** WP3.1: painel inicial (também controlado por `ui:basePanel` no bus). */
  initialPanel?: BasePanelId;
  className?: string;
}

/**
 * Abrigo (`UiMode 'base'`): stash destravada, operador, equipamento, mochila e
 * cinto em três colunas, com kit básico e entrada na próxima raid.
 *
 * Mantém a decisão v0.3.2: o abrigo NÃO duplica a UI — monta o MESMO
 * `InventoryWorkspace` do TAB (`stashAvailable` ligado, `allowUse` desligado) e
 * acrescenta só o chrome do modo base. Consumíveis sem USAR no abrigo porque a
 * próxima raid recria o operador com HP cheio.
 */
export function BaseOverlay({
  state: stateOverride,
  seed: seedOverride,
  defs: defsOverride,
  cellSize,
  initialPanel,
  className,
}: BaseOverlayProps) {
  const hookState = useInventory();
  const state = stateOverride === undefined ? hookState : stateOverride;
  /** P5.3: ausência/false do campo aditivo ⇒ Pet bloqueado. */
  const petUnlocked = isPetUnlocked(state);
  const snapshot = useGameState();
  const defs = defsOverride ?? ITEM_DEFS;
  const dialogRef = useFocusTrap<HTMLElement>();
  const autoCellSize = useResponsiveCellSize();
  const size = cellSize ?? autoCellSize;
  const [tab, setTab] = useState<BaseTab>(() =>
    panelToTab(initialPanel ?? gameBus.getBasePanel()?.panel ?? 'stash'),
  );
  const [raidFocus, setRaidFocus] = useState<boolean>(
    () => (initialPanel ?? gameBus.getBasePanel()?.panel) === 'raid',
  );
  const skillTreeOpen = useSkillTreeOpen();

  // WP3.1: BaseScene/HUD pedem painéis via `ui:basePanel` (retido no bus).
  useEffect(
    () =>
      gameBus.on('ui:basePanel', ({ panel }) => {
        setTab(panelToTab(panel));
        setRaidFocus(panel === 'raid');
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

  // WP2.3: `?test=1` e `?biome=` liberam todos os cards na UI (modo teste),
  // sem tocar no progresso persistido nem debitar CR.
  const [bypass] = useState(() => isBiomeUnlockBypass());
  const [selectedBiome, setSelectedBiome] = useState<BiomeId>(() =>
    isBiomeUnlockBypass() ? parseBiome(window.location.search) : DEFAULT_BIOME,
  );

  // Saldo sempre visível no cabeçalho, independente da aba ativa. O backend
  // publica `credits` junto de `inventory:state`; ausência => 0.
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

  const seed =
    seedOverride !== undefined
      ? seedOverride
      : (snapshot?.run.raidSeed ?? gameBus.getRunEnded()?.stats.seed ?? null);

  const summary = summarizeBase(state);
  const kitGrant = state ? computeBasicKitGrant(state) : null;
  const kitNeeded = isBasicKitNeeded(state);
  const loadoutLabel = baseLoadoutLabel(state?.loadout ?? null);
  const seedLabel = seed === null ? '—' : formatSeed(seed);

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
        eyebrow="SIDE EXTRACTION // ABRIGO"
        title="ABRIGO // REARMAR E RETORNAR"
        subtitle="STASH PERSISTENTE · EQUIPAMENTO, MOCHILA E CINTO VÃO COM VOCÊ"
        badges={
          <>
            <TerminalBadge
              tone="amber"
              title="Créditos disponíveis no comerciante (WP0.4)"
              className="tabular-nums"
            >
              SALDO {formatCredits(credits)}
            </TerminalBadge>
            <TerminalBadge
              tone="olive"
              title="Extrações bem-sucedidas e setores liberados (WP2.3)"
            >
              SETORES {progress.unlocked.length}/{BIOME_IDS.length} · EXTRAÇÕES{' '}
              {progress.extractions}
            </TerminalBadge>
            <TerminalBadge tone="cyan" title="Seed da última incursão">
              SEED {seedLabel}
            </TerminalBadge>
            <TerminalBadge
              tone={progression.unspentPoints > 0 ? 'amber' : 'ink'}
              title="Nível e pontos de talento disponíveis (WP3.2)"
            >
              NÍVEL {progression.level.toString().padStart(2, '0')} ·{' '}
              {progression.unspentPoints} PT
            </TerminalBadge>
            {state && (
              <TerminalBadge>
                REV {state.revision.toString().padStart(3, '0')}
              </TerminalBadge>
            )}
            <TerminalBadge tone={kitNeeded ? 'amber' : 'olive'}>
              {loadoutLabel}
            </TerminalBadge>
            <TerminalBadge>
              STASH {summary.stashItems} · MOCHILA {summary.backpackItems}
            </TerminalBadge>
            {petUnlocked ? (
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
            ) : (
              <TerminalBadge
                tone="rust"
                title="FABRIQUE O MINI-DRONE NA BANCADA PARA LIBERAR O COFRE SEGURO (2×2)."
              >
                COFRE PET BLOQUEADO
              </TerminalBadge>
            )}
          </>
        }
        actions={
          <button
            type="button"
            onClick={() => {
              emitUiClick(0.5);
              gameBus.emit('cmd:goToMenu', undefined);
            }}
            title="Voltar ao Menu Principal para trocar de slot de save."
            className="border border-line/80 px-2 py-1 text-[9px] tracking-[0.16em] text-muted/70 transition-colors hover:border-amber/60 hover:text-amber"
          >
            MENU PRINCIPAL
          </button>
        }
        className="h-auto max-h-[92dvh] w-fit max-w-[min(96vw,84rem)]"
        bodyClassName="p-2"
        onKeyDown={handleKeyDown}
        footer={
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[9px] leading-relaxed tracking-[0.12em] text-muted">
                EQUIPE ARMADURA, CINTO E MOCHILA NA COLUNA DO OPERADOR · CLIQUE EM
                CÉLULA DESTINO PARA MOVER
              </p>
              <p className="mt-0.5 text-[9px] leading-relaxed tracking-[0.12em] text-muted/85">
                MODS: SELECIONE O MOD E CLIQUE NO SLOT DA ARMA ATIVA · DESCARTE É
                PERMANENTE (2 CLIQUES)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {state && <ThinWeightBar weight={state.weight} />}

              <AudioControls className="border-0 bg-transparent px-0" />

              <button
                type="button"
                onClick={() => {
                  emitUiClick(0.6);
                  openSkillTree();
                }}
                title="Abrir a Árvore de Talentos (XP, níveis e RESPEC)."
                className={`${KIT_ACTION} ${
                  progression.unspentPoints > 0
                    ? 'border-amber/60 text-amber hover:border-amber hover:bg-amber/10'
                    : 'border-cyan/40 text-cyan hover:border-cyan hover:bg-cyan/10'
                }`}
              >
                TALENTOS
              </button>

              <HardResetAction />

              <button
                type="button"
                onClick={() => {
                  emitUiClick(0.6);
                  gameBus.emit('cmd:requestBasicKit', undefined);
                }}
                disabled={!kitNeeded}
                title={
                  !kitGrant
                    ? 'Inventário indisponível: botão liberado; o backend valida o grant e responde com toast.'
                    : kitNeeded
                      ? kitGrant.equipPistol
                        ? kitGrant.medkits > 0
                          ? 'Sem arma nem munição em nenhuma grade (loadout, mochila, cinto, stash ou cofre do Pet): solicita pistola, 45× 9mm e 1 medkit.'
                          : 'Sem arma nem munição em nenhuma grade (loadout, mochila, cinto, stash ou cofre do Pet): solicita pistola e 45× 9mm; não entrega medkit porque já existe ao menos 1 medkit em alguma grade.'
                        : 'Grant indisponível: o backend valida a regra estrita e responde com toast.'
                      : 'Grant vazio: há arma ou munição em alguma grade (loadout, mochila, cinto, stash ou cofre do Pet); nada a repor.'
                }
                className={`${KIT_ACTION} ${
                  kitNeeded
                    ? 'border-cyan/50 text-cyan hover:border-cyan hover:bg-cyan/10'
                    : 'cursor-not-allowed border-line bg-void/30 text-muted/70'
                }`}
              >
                EQUIPAMENTO BÁSICO
              </button>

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
            </div>
          </div>
        }
      >
        {/* WP2.3 — seletor de destino (cards com metadados e condição). */}
        <section
          className={`mb-2 border bg-void/40 p-2 ${
            raidFocus ? 'border-amber/80 ring-1 ring-amber/40' : 'border-line/50'
          }`}
          aria-label="Seletor de destino"
          data-raid-focus={raidFocus ? 'true' : undefined}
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

        <div className="mb-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Seções do abrigo">
          <button
            type="button"
            role="tab"
            id="base-tab-stash"
            aria-controls="base-panel-stash"
            aria-selected={tab === 'stash'}
            onClick={() => {
              emitUiClick(0.6);
              setRaidFocus(false);
              setTab('stash');
            }}
            className={`border px-3 py-1.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
              tab === 'stash'
                ? 'border-amber/70 bg-amber/15 text-amber'
                : 'border-line/70 text-muted hover:border-cyan/50 hover:text-cyan'
            }`}
          >
            LOADOUT &amp; STASH
          </button>
          <button
            type="button"
            role="tab"
            id="base-tab-craft"
            aria-controls="base-panel-craft"
            aria-selected={tab === 'craft'}
            onClick={() => {
              emitUiClick(0.6);
              setTab('craft');
            }}
            className={`border px-3 py-1.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
              tab === 'craft'
                ? 'border-amber/70 bg-amber/15 text-amber'
                : 'border-line/70 text-muted hover:border-cyan/50 hover:text-cyan'
            }`}
          >
            BANCADA
          </button>
          <button
            type="button"
            role="tab"
            id="base-tab-trader"
            aria-controls="base-panel-trader"
            aria-selected={tab === 'trader'}
            onClick={() => {
              emitUiClick(0.6);
              setRaidFocus(false);
              setTab('trader');
            }}
            className={`border px-3 py-1.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
              tab === 'trader'
                ? 'border-amber/70 bg-amber/15 text-amber'
                : 'border-line/70 text-muted hover:border-cyan/50 hover:text-cyan'
            }`}
          >
            COMERCIANTE
          </button>
          <button
            type="button"
            role="tab"
            id="base-tab-expansion"
            aria-controls="base-panel-expansion"
            aria-selected={tab === 'expansion'}
            onClick={() => {
              emitUiClick(0.6);
              setRaidFocus(false);
              setTab('expansion');
            }}
            className={`border px-3 py-1.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
              tab === 'expansion'
                ? 'border-amber/70 bg-amber/15 text-amber'
                : 'border-line/70 text-muted hover:border-cyan/50 hover:text-cyan'
            }`}
          >
            CONSTRUÇÃO
          </button>
          <button
            type="button"
            role="tab"
            id="base-tab-infirmary"
            aria-controls="base-panel-infirmary"
            aria-selected={tab === 'infirmary'}
            onClick={() => {
              emitUiClick(0.6);
              setRaidFocus(false);
              setTab('infirmary');
            }}
            className={`border px-3 py-1.5 text-[10px] tracking-[0.16em] transition-colors ${FOCUS_RING} ${
              tab === 'infirmary'
                ? 'border-amber/70 bg-amber/15 text-amber'
                : 'border-line/70 text-muted hover:border-cyan/50 hover:text-cyan'
            }`}
          >
            ALA MÉDICA
          </button>
        </div>

        <div
          role="tabpanel"
          id={`base-panel-${tab}`}
          aria-labelledby={`base-tab-${tab}`}
        >
          {!state ? (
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
          ) : tab === 'stash' ? (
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
          ) : tab === 'craft' ? (
            <CraftingPanel state={state} defs={defs} />
          ) : tab === 'trader' ? (
            <TraderPanel
              credits={credits}
              stash={state.stash}
              backpack={state.backpack}
              defs={defs}
              sellMultiplier={skillModifiers(progression.allocated).sellValueMultiplier}
            />
          ) : tab === 'infirmary' ? (
            <InfirmaryPanel state={state} />
          ) : (
            <ExpansionPanel state={state} />
          )}
        </div>
      </TerminalFrame>
    </div>
    {skillTreeOpen && (
      <SkillTreeOverlay state={state} onClose={closeSkillTree} />
    )}
    </>
  );
}
