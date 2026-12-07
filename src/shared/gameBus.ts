import type { CatalogReport, CatalogStatus } from './assets';
import { TypedEventBus, type EventHandler, type Unsubscribe } from './eventBus';
import type { GameEventMap } from './events';
import type { GameState } from './state';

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
}

export const gameBus = new GameBus();
