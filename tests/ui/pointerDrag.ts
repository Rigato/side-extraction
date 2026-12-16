import { fireEvent } from '@testing-library/react';

/**
 * Helpers determinísticos para Pointer Events em jsdom.
 *
 * jsdom não constrói `PointerEvent` com `clientX/pointerId`; usamos um
 * `MouseEvent` com `pointerId` definido, o mesmo artifício dos testes legados.
 */
export function pointerEvent(
  type: string,
  clientX: number,
  clientY: number,
  pointerId = 1,
): Event {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button: 0,
  });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  return event;
}

/** Aponta `document.elementFromPoint` para um alvo fixo durante um trecho. */
export function stubElementFromPoint(
  target: Element | null | (() => Element | null),
): () => void {
  const original = document.elementFromPoint;
  document.elementFromPoint =
    typeof target === 'function' ? target : () => target;
  return () => {
    document.elementFromPoint = original;
  };
}

/**
 * Executa um clique com modificador (Ctrl/Meta) no elemento, sem iniciar
 * arraste — o gesto vira fast-move no Workspace.
 */
export function modifierClick(
  element: HTMLElement,
  key: 'ctrlKey' | 'metaKey' = 'ctrlKey',
): void {
  const options = { [key]: true };
  const down = new MouseEvent('pointerdown', {
    bubbles: true,
    cancelable: true,
    clientX: 8,
    clientY: 8,
    button: 0,
    ...options,
  });
  Object.defineProperty(down, 'pointerId', { value: 1 });
  const click = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    clientX: 8,
    clientY: 8,
    button: 0,
    ...options,
  });
  Object.defineProperty(click, 'pointerId', { value: 1 });
  fireEvent(element, down);
  fireEvent(element, click);
}

/** querySelector obrigatório (falha com mensagem objetiva se a UI sumir). */
export function requireElement<T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): T {
  const element = root.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Elemento não encontrado: ${selector}`);
  }
  return element;
}

export function itemCardInGrid(
  gridId: string,
  instanceId: string,
): HTMLButtonElement {
  return requireElement<HTMLButtonElement>(
    `[data-drop-grid="${gridId}"] button[title*="${instanceId}"]`,
  );
}
