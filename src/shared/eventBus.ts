export type EventHandler<Payload> = (payload: Payload) => void;

export type Unsubscribe = () => void;

type InternalHandler = (payload: unknown) => void;

interface Listener {
  /** Identidade usada por `off` para localizar o handler original. */
  readonly original: InternalHandler;
  readonly handle: InternalHandler;
}

/**
 * Event bus síncrono e tipado.
 *
 * - `on` devolve uma função de unsubscribe idempotente.
 * - `emit` itera sobre uma cópia dos listeners, então unsubscribe durante o
 *   dispatch não altera a rodada corrente.
 * - Casts de tipo ficam confinados a esta implementação.
 */
export class TypedEventBus<Events extends object> {
  private readonly listeners = new Map<string, Listener[]>();

  on<K extends keyof Events & string>(
    event: K,
    handler: EventHandler<Events[K]>,
  ): Unsubscribe {
    const original = handler as unknown as InternalHandler;
    const listener: Listener = {
      original,
      handle: (payload) => handler(payload as Events[K]),
    };

    const current = this.listeners.get(event);
    if (current) {
      current.push(listener);
    } else {
      this.listeners.set(event, [listener]);
    }

    return () => {
      this.removeListener(event, listener);
    };
  }

  once<K extends keyof Events & string>(
    event: K,
    handler: EventHandler<Events[K]>,
  ): Unsubscribe {
    let active = true;
    const wrapped: EventHandler<Events[K]> = (payload) => {
      if (!active) {
        return;
      }
      active = false;
      this.off(event, wrapped);
      handler(payload);
    };

    const unsubscribe = this.on(event, wrapped);
    return () => {
      active = false;
      unsubscribe();
    };
  }

  off<K extends keyof Events & string>(
    event: K,
    handler: EventHandler<Events[K]>,
  ): void {
    const current = this.listeners.get(event);
    if (!current) {
      return;
    }

    const original = handler as unknown as InternalHandler;
    const index = current.findIndex((listener) => listener.original === original);
    if (index === -1) {
      return;
    }

    current.splice(index, 1);
    if (current.length === 0) {
      this.listeners.delete(event);
    }
  }

  emit<K extends keyof Events & string>(event: K, payload: Events[K]): void {
    const current = this.listeners.get(event);
    if (!current) {
      return;
    }

    const snapshot = [...current];
    for (const listener of snapshot) {
      listener.handle(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }

  private removeListener(event: string, listener: Listener): void {
    const current = this.listeners.get(event);
    if (!current) {
      return;
    }

    const index = current.indexOf(listener);
    if (index === -1) {
      return;
    }

    current.splice(index, 1);
    if (current.length === 0) {
      this.listeners.delete(event);
    }
  }
}
