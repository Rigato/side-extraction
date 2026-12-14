import { useCallback, useEffect, useRef } from 'react';

/**
 * Elementos que participam da navegação por Tab dentro de um overlay.
 * Segue a mesma ordem que o navegador usa; `tabindex="-1"` fica de fora, pois
 * é o próprio container (fallback quando não há filhos focáveis) e as grades
 * usam esse valor para manter uma única célula na ordem de Tab.
 */
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function focusableIn(root: HTMLElement): HTMLElement[] {
  const result: HTMLElement[] = [];

  for (const element of root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)) {
    if (element.hidden) {
      continue;
    }
    if (element.getAttribute('aria-hidden') === 'true') {
      continue;
    }
    if (element.closest('[aria-hidden="true"]')) {
      continue;
    }
    result.push(element);
  }

  return result;
}

function focusFirst(root: HTMLElement): void {
  const first = focusableIn(root)[0] ?? root;

  // O container só precisa entrar na ordem de foco quando não há nada dentro
  // dele; nesse caso um `tabIndex=-1` programático não muda layout nem ARIA.
  if (first === root && !root.hasAttribute('tabindex')) {
    root.tabIndex = -1;
  }

  first.focus();
}

/** Alvo do foco inicial quando o overlay abre. */
export type FocusTrapInitialFocus =
  /** Primeiro elemento focável do overlay (default histórico). */
  | 'first'
  /** O próprio container `role="dialog"` (`tabIndex=-1` programático). */
  | 'container'
  /** Elemento escolhido pelo overlay (ex.: botão de fechar). */
  | (() => HTMLElement | null);

export interface FocusTrapOptions {
  /**
   * Foco inicial. `'container'` evita que grades focáveis pareçam
   * selecionadas/roubem o primeiro gesto do item (WP0.2, caixa de loot).
   */
  readonly initialFocus?: FocusTrapInitialFocus;
}

function focusInitial(root: HTMLElement, options: FocusTrapOptions): void {
  const target = options.initialFocus;

  if (target === 'container') {
    if (!root.hasAttribute('tabindex')) {
      root.tabIndex = -1;
    }
    root.focus();
    return;
  }

  if (typeof target === 'function') {
    const element = target();
    if (element) {
      element.focus();
      return;
    }
  }

  focusFirst(root);
}

/**
 * Focus trap de overlays modais (v0.4, T3).
 *
 * - ao montar/abrir, o foco entra no overlay conforme `initialFocus`
 *   (`'first'` = primeiro elemento focável, o default histórico; `'container'`
 *   = o próprio dialog, usado pela caixa de loot para não elevar uma célula de
 *   fundo acima do item no primeiro gesto);
 * - Tab e Shift+Tab ciclam dentro dele, sem vazar para o DOM por trás;
 * - ao desmontar/fechar, o foco volta para o elemento que o tinha antes;
 * - a troca do nó (ex.: `ResultOverlay` do estado "aguardando" para o
 *   relatório) também recoloca o foco dentro do novo conteúdo.
 *
 * O listener de Tab vive em `document` na fase de captura: assim ele intercepta
 * a tecla antes de qualquer handler do React e antes da navegação padrão do
 * navegador. Nenhum atributo estrutural/visual dos overlays é alterado — basta
 * espalhar o ref retornado no elemento que tem `role="dialog"`.
 */
export function useFocusTrap<T extends HTMLElement>(
  active = true,
  options: FocusTrapOptions = {},
): (node: T | null) => void {
  const nodeRef = useRef<T | null>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const engagedRef = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const release = useCallback((): void => {
    if (!engagedRef.current) {
      return;
    }

    engagedRef.current = false;
    const previous = restoreRef.current;
    restoreRef.current = null;

    if (previous?.isConnected) {
      previous.focus();
    }
  }, []);

  // Ref estável: o React só o chama quando o nó muda (não a cada render), o que
  // evita roubar o foco do usuário durante interações no overlay.
  const ref = useCallback(
    (node: T | null): void => {
      const previousNode = nodeRef.current;
      nodeRef.current = node;

      if (!node) {
        release();
        return;
      }
      if (!activeRef.current) {
        return;
      }

      if (!engagedRef.current) {
        const current = document.activeElement;
        restoreRef.current =
          current instanceof HTMLElement && current !== document.body
            ? current
            : null;
        engagedRef.current = true;
      }

      if (previousNode !== node) {
        const current = document.activeElement;
        if (!node.contains(current) || current === node) {
          focusInitial(node, optionsRef.current);
        }
      }
    },
    [release],
  );

  useEffect(() => {
    if (!active) {
      release();
    }
  }, [active, release]);

  useEffect(() => {
    if (!active) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (
        event.key !== 'Tab' ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return;
      }

      const node = nodeRef.current;
      if (!node || !engagedRef.current || !activeRef.current) {
        return;
      }

      // Pilha de modais (ex.: SettingsOverlay aberto sobre o Abrigo): só o
      // dialog do topo (último no DOM) prende o Tab; os traps de baixo ignoram.
      const dialogs = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"]'),
      );
      const top = dialogs[dialogs.length - 1];
      if (top && top !== node && !node.contains(top) && !top.contains(node)) {
        return;
      }

      const current = document.activeElement;

      // O foco escapou (ex.: clique em área externa): puxa de volta.
      if (!node.contains(current) || current === node) {
        event.preventDefault();
        focusFirst(node);
        return;
      }

      const items = focusableIn(node);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        focusFirst(node);
        return;
      }

      if (event.shiftKey && current === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [active]);

  // Segunda rede de segurança para o caso de desmontagem sem o ref ser
  // desanexado (compatibilidade com StrictMode/remounts do React 19).
  useEffect(() => () => release(), [release]);

  return ref;
}
