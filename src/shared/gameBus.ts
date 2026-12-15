import type { CatalogReport, CatalogStatus } from './assets';
import { DEFAULT_AUDIO_SETTINGS, type AudioChannelSettings } from './audio';
import { NEUTRAL_INPUT_UI_STATE, type InputUiState } from './gamepadMath';
import { TypedEventBus, type EventHandler, type Unsubscribe } from './eventBus';
import type { GameEventMap } from './events';
import type { BasePanelId } from './baseSceneMath';
import {
  createInactiveArenaState,
  type ArenaEndedPayload,
  type ArenaHudState,
} from './arenaMath';
import type { SaveSlotId } from './persistence';
import type { SilentExtractionStatePayload } from './silentExtractionMath';
import type { XpGainedSummary } from './skills';
import type {
  ContainerUiState,
  GameState,
  InventoryUiState,
  TacticalHudState,
  UiMode,
} from './state';

/**
 * Fachada do Event Bus com retenção dos últimos valores publicados.
 *
 * O React pode montar depois do boot do Phaser; os getters devolvem o último
 * snapshot/catálogo/status para evitar perder eventos.
 */
export class GameBus {
  private readonly bus = new TypedEventBus<GameEventMap>();
  private lastSnapshot: GameState | null = null;
  private lastCatalog: CatalogReport | null = null;
  private lastCatalogStatus: CatalogStatus | null = null;
  private lastInventory: InventoryUiState | null = null;
  private lastContainer: ContainerUiState | null = null;
  private lastTacticalHud: TacticalHudState | null = null;
  private lastUiMode: UiMode = 'game';
  private lastRunEnded: GameEventMap['run:ended'] | null = null;
  private lastAudio: AudioChannelSettings = DEFAULT_AUDIO_SETTINGS;
  private lastXpGained: XpGainedSummary | null = null;
  private lastSkillTreeOpen = false;
  private lastBasePanel: { panel: BasePanelId; requestId: number } | null = null;
  private lastBaseScene: { active: boolean; prompt: string | null } = {
    active: false,
    prompt: null,
  };
  private basePanelRequestId = 0;
  private lastArenaState: ArenaHudState = createInactiveArenaState();
  private lastArenaEnded: ArenaEndedPayload | null = null;
  private lastSettingsOpen = false;
  private lastInputState: InputUiState = NEUTRAL_INPUT_UI_STATE;
  private lastActiveSlot: SaveSlotId | null = null;
  private lastSilentExtraction: SilentExtractionStatePayload | null = null;

  on<K extends keyof GameEventMap & string>(
    event: K,
    handler: EventHandler<GameEventMap[K]>,
  ): Unsubscribe {
    return this.bus.on(event, handler);
  }

  once<K extends keyof GameEventMap & string>(
    event: K,
    handler: EventHandler<GameEventMap[K]>,
  ): Unsubscribe {
    return this.bus.once(event, handler);
  }

  off<K extends keyof GameEventMap & string>(
    event: K,
    handler: EventHandler<GameEventMap[K]>,
  ): void {
    this.bus.off(event, handler);
  }

  emit<K extends keyof GameEventMap & string>(
    event: K,
    payload: GameEventMap[K],
  ): void {
    this.bus.emit(event, payload);
  }

  /** Limpa listeners e valores retidos. */
  clear(): void {
    this.bus.clear();
    this.lastSnapshot = null;
    this.lastCatalog = null;
    this.lastCatalogStatus = null;
    this.lastInventory = null;
    this.lastContainer = null;
    this.lastTacticalHud = null;
    this.lastUiMode = 'game';
    this.lastRunEnded = null;
    this.lastAudio = DEFAULT_AUDIO_SETTINGS;
    this.lastXpGained = null;
    this.lastSkillTreeOpen = false;
    this.lastBasePanel = null;
    this.lastBaseScene = { active: false, prompt: null };
    this.basePanelRequestId = 0;
    this.lastArenaState = createInactiveArenaState();
    this.lastArenaEnded = null;
    this.lastSettingsOpen = false;
    this.lastInputState = NEUTRAL_INPUT_UI_STATE;
    this.lastActiveSlot = null;
    this.lastSilentExtraction = null;
  }

  publishState(state: GameState): void {
    this.lastSnapshot = state;
    this.bus.emit('state:snapshot', state);
  }

  publishCatalog(report: CatalogReport): void {
    this.lastCatalog = report;
    this.bus.emit('catalog:loaded', report);
  }

  publishCatalogStatus(status: CatalogStatus): void {
    this.lastCatalogStatus = status;
    this.bus.emit('catalog:status', status);
  }

  getSnapshot(): GameState | null {
    return this.lastSnapshot;
  }

  getCatalog(): CatalogReport | null {
    return this.lastCatalog;
  }

  getCatalogStatus(): CatalogStatus | null {
    return this.lastCatalogStatus;
  }

  publishInventory(state: InventoryUiState): void {
    this.lastInventory = state;
    this.bus.emit('inventory:state', state);
  }

  publishContainer(state: ContainerUiState | null): void {
    this.lastContainer = state;
    this.bus.emit('container:state', state);
  }

  publishTacticalHud(state: TacticalHudState): void {
    this.lastTacticalHud = state;
    this.bus.emit('hud:tactical', state);
  }

  publishUiMode(mode: UiMode): void {
    this.lastUiMode = mode;
    this.bus.emit('ui:mode', { mode });
  }

  publishRunEnded(payload: GameEventMap['run:ended']): void {
    this.lastRunEnded = payload;
    this.bus.emit('run:ended', payload);
  }

  /** WP0.4: mixer publica as configurações para a UI de áudio. */
  publishAudio(settings: AudioChannelSettings): void {
    this.lastAudio = settings;
    this.bus.emit('audio:state', settings);
  }

  /** WP3.2: resumo de XP retido para o ResultOverlay. */
  publishXpGained(payload: XpGainedSummary): void {
    this.lastXpGained = payload;
    this.bus.emit('progression:xpGained', payload);
  }

  getXpGained(): XpGainedSummary | null {
    return this.lastXpGained;
  }

  /** WP3.2: abre/fecha o SkillTreeOverlay (retido e reemitido). */
  publishSkillTreeOpen(open: boolean): void {
    this.lastSkillTreeOpen = open;
    this.bus.emit('ui:skillTree', { open });
  }

  getSkillTreeOpen(): boolean {
    return this.lastSkillTreeOpen;
  }

  getAudio(): AudioChannelSettings {
    return this.lastAudio;
  }

  /** WP3.1: pedido de painel do BaseOverlay (retido para montagem tardia). */
  publishBasePanel(panel: BasePanelId): void {
    this.basePanelRequestId += 1;
    const payload = { panel, requestId: this.basePanelRequestId };
    this.lastBasePanel = payload;
    this.bus.emit('ui:basePanel', payload);
  }

  getBasePanel(): { panel: BasePanelId; requestId: number } | null {
    return this.lastBasePanel;
  }

  /** WP3.1: estado ativo/prompt da BaseScene para o HUD. */
  publishBaseScene(payload: { active: boolean; prompt: string | null }): void {
    this.lastBaseScene = payload;
    this.bus.emit('ui:baseScene', payload);
  }

  getBaseScene(): { active: boolean; prompt: string | null } {
    return this.lastBaseScene;
  }

  /** WP3.3: estado da Arena retido para HUD/overlay em montagem tardia. */
  publishArenaState(payload: ArenaHudState): void {
    this.lastArenaState = payload;
    this.bus.emit('arena:state', payload);
  }

  getArenaState(): ArenaHudState {
    return this.lastArenaState;
  }

  /** WP4.11: publica/retém o estado da saída silenciosa (trancada/liberada). */
  publishSilentExtraction(state: SilentExtractionStatePayload | null): void {
    this.lastSilentExtraction = state;
    this.bus.emit('silentExtraction:state', state);
  }

  getSilentExtractionState(): SilentExtractionStatePayload | null {
    return this.lastSilentExtraction;
  }

  /** WP3.3: relatório de encerramento da Arena retido para o overlay final. */
  publishArenaEnded(payload: ArenaEndedPayload): void {
    this.lastArenaEnded = payload;
    this.bus.emit('arena:ended', payload);
  }

  getArenaEnded(): ArenaEndedPayload | null {
    return this.lastArenaEnded;
  }

  /** WP3.4: abre/fecha o painel de configurações (retido e reemitido). */
  publishSettingsOpen(open: boolean): void {
    const next = open === true;
    this.lastSettingsOpen = next;
    this.bus.emit('ui:settings', { open: next });
  }

  getSettingsOpen(): boolean {
    return this.lastSettingsOpen;
  }

  /** WP3.4: `GamepadSystem` publica o snapshot discreto de input para a UI. */
  publishInputState(state: InputUiState): void {
    this.lastInputState = state;
    this.bus.emit('input:state', state);
  }

  getInputState(): InputUiState {
    return this.lastInputState;
  }

  /** WP4.1: publica/retém o slot ativo para o Menu Principal/HUD da Base. */
  publishActiveSlot(slot: SaveSlotId | null): void {
    this.lastActiveSlot = slot;
    this.bus.emit('ui:activeSlot', { slot });
  }

  getActiveSlot(): SaveSlotId | null {
    return this.lastActiveSlot;
  }

  getInventory(): InventoryUiState | null {
    return this.lastInventory;
  }

  getContainer(): ContainerUiState | null {
    return this.lastContainer;
  }

  getTacticalHud(): TacticalHudState | null {
    return this.lastTacticalHud;
  }

  getUiMode(): UiMode {
    return this.lastUiMode;
  }

  getRunEnded(): GameEventMap['run:ended'] | null {
    return this.lastRunEnded;
  }
}

export const gameBus = new GameBus();
