import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { DRAG_THRESHOLD_PX, exceedsDragThreshold } from './inventoryViewMath';

/**
 * Sessão de arraste baseada em Pointer Events.
 *
 * O hook não conhece grade, item nem Phaser: ele só guarda a posição do
 * ponteiro, o offset agarrado e o `meta` que o overlay quiser carregar. O
 * ghost e a validação da queda ficam com o componente.
 */
export interface DragSession<T> {
  readonly meta: T;
  readonly startX: number;
  readonly startY: number;
  readonly x: number;
  readonly y: number;
  /** Offset em px do canto do preview até o ponto agarrado. */
  readonly grabOffsetX: number;
  readonly grabOffsetY: number;
  readonly pointerId: number;
  readonly active: boolean;
}

interface InternalSession<T> extends DragSession<T> {
  readonly element: HTMLElement;
}

export interface GrabOffset {
  readonly x: number;
  readonly y: number;
}

export interface UsePointerDragOptions<T> {
  thresholdPx?: number;
  onDrop?: (session: DragSession<T>) => void;
  onCancel?: () => void;
}

export interface UsePointerDragResult<T> {
  session: DragSession<T> | null;
  beginDrag: (
    event: ReactPointerEvent<HTMLElement>,
    meta: T,
    grabOffset: GrabOffset,
  ) => void;
  cancel: () => void;
  /** Consome o clique sintético disparado logo após um drop. */
  consumeClickSuppression: () => boolean;
}

const CLICK_SUPPRESSION_MS = 400;

function releaseCapture(element: HTMLElement, pointerId: number): void {
  try {
    if (element.hasPointerCapture(pointerId)) {
      element.releasePointerCapture(pointerId);
    }
  } catch {
    // O elemento pode ter saído do DOM durante o arraste.
  }
}

function toPublic<T>(session: InternalSession<T>): DragSession<T> {
  return {
    meta: session.meta,
    startX: session.startX,
    startY: session.startY,
    x: session.x,
    y: session.y,
    grabOffsetX: session.grabOffsetX,
    grabOffsetY: session.grabOffsetY,
    pointerId: session.pointerId,
    active: session.active,
  };
}

export function usePointerDrag<T>(
  options: UsePointerDragOptions<T> = {},
): UsePointerDragResult<T> {
  const [session, setSession] = useState<DragSession<T> | null>(null);
  const internalRef = useRef<InternalSession<T> | null>(null);
  const lastDragAtRef = useRef(0);
  const optionsRef = useRef(options);
  const threshold =
    options.thresholdPx !== undefined && options.thresholdPx > 0
      ? options.thresholdPx
      : DRAG_THRESHOLD_PX;

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  const beginDrag = useCallback(
    (
      event: ReactPointerEvent<HTMLElement>,
      meta: T,
      grabOffset: GrabOffset,
    ) => {
      // WP4.6: Ctrl/Cmd+Clique é fast-move, nunca início de arraste. Mesmo que
      // o chamador esqueça de filtrar, o hook barra o gesto modificado aqui.
      if (event.button !== 0 || event.ctrlKey || event.metaKey || internalRef.current) {
        return;
      }

      const element = event.currentTarget;
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture é opcional; os listeners de window seguem valendo.
      }

      const next: InternalSession<T> = {
        meta,
        startX: event.clientX,
        startY: event.clientY,
        x: event.clientX,
        y: event.clientY,
        grabOffsetX: grabOffset.x,
        grabOffsetY: grabOffset.y,
        pointerId: event.pointerId,
        active: false,
        element,
      };

      internalRef.current = next;
      setSession(toPublic(next));
    },
    [],
  );

  const cancel = useCallback(() => {
    const current = internalRef.current;
    internalRef.current = null;
    setSession(null);

    if (current) {
      releaseCapture(current.element, current.pointerId);
      optionsRef.current.onCancel?.();
    }
  }, []);

  useEffect(() => {
    const handleMove = (event: PointerEvent): void => {
      const current = internalRef.current;
      if (!current || event.pointerId !== current.pointerId) {
        return;
      }

      const active =
        current.active ||
        exceedsDragThreshold(
          current.startX,
          current.startY,
          event.clientX,
          event.clientY,
          threshold,
        );
      const next: InternalSession<T> = {
        ...current,
        x: event.clientX,
        y: event.clientY,
        active,
      };

      internalRef.current = next;
      setSession(toPublic(next));
    };

    const finish = (event: PointerEvent, dropped: boolean): void => {
      const current = internalRef.current;
      if (!current || event.pointerId !== current.pointerId) {
        return;
      }

      const finalSession: DragSession<T> = {
        ...toPublic(current),
        x: event.clientX,
        y: event.clientY,
      };

      internalRef.current = null;
      setSession(null);
      releaseCapture(current.element, current.pointerId);

      if (current.active) {
        lastDragAtRef.current = Date.now();
        if (dropped) {
          optionsRef.current.onDrop?.(finalSession);
        } else {
          optionsRef.current.onCancel?.();
        }
      }
    };

    const handlePointerUp = (event: PointerEvent): void => finish(event, true);
    const handlePointerCancel = (event: PointerEvent): void =>
      finish(event, false);
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && internalRef.current) {
        event.preventDefault();
        cancel();
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [cancel, threshold]);

  const consumeClickSuppression = useCallback((): boolean => {
    const elapsed = Date.now() - lastDragAtRef.current;
    if (elapsed >= 0 && elapsed < CLICK_SUPPRESSION_MS) {
      lastDragAtRef.current = 0;
      return true;
    }
    return false;
  }, []);

  return { session, beginDrag, cancel, consumeClickSuppression };
}
