/**
 * WP3.4 — navegação de overlays/menus por gamepad.
 *
 * O `GamepadSystem` transforma D-pad/LB-RB/A-B em `ui:nav` somente quando há
 * overlay/modal aberto. Este hook (montado uma única vez no `App`) move o foco
 * entre controles focáveis do dialog do topo, ajusta sliders com ←/→, cicla
 * abas com LB/RB, confirma com A/Cross e fecha/cancela com B/Circle.
 */
import { useEffect } from 'react';
import type { GamepadNavAction } from '../../shared/gamepadMath';
import { gameBus } from '../../shared/gameBus';
import { closeSettings } from './useSettings';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function topDialog(): HTMLElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"]'),
  ).filter(
    (node) =>
      node.isConnected &&
      node.getAttribute('aria-hidden') !== 'true' &&
      node.hidden !== true,
  );
  return dialogs.at(-1) ?? null;
}

function focusablesIn(root: HTMLElement): HTMLElement[] {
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

function moveFocus(dialog: HTMLElement, delta: number): void {
  const items = focusablesIn(dialog);
  if (items.length === 0) {
    if (!dialog.hasAttribute('tabindex')) {
      dialog.tabIndex = -1;
    }
    dialog.focus();
    return;
  }
  const active = document.activeElement;
  const currentIndex =
    active instanceof HTMLElement ? items.indexOf(active) : -1;
  const base = currentIndex === -1 ? (delta > 0 ? -1 : 0) : currentIndex;
  const nextIndex = (base + delta + items.length) % items.length;
  items[nextIndex]?.focus();
}

function adjustRange(input: HTMLInputElement, delta: number): void {
  const min = Number(input.min);
  const max = Number(input.max);
  const step = Number(input.step);
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const current = Number(input.value);
  if (!Number.isFinite(current)) {
    return;
  }
  const low = Number.isFinite(min) ? min : 0;
  const high = Number.isFinite(max) ? max : 100;
  const next = Math.min(high, Math.max(low, current + delta * safeStep));
  if (next === current) {
    return;
  }

  // Usa o setter nativo para o React enxergar a mudança pelo value tracker.
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  );
  descriptor?.set?.call(input, String(next));
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function cycleTab(dialog: HTMLElement, direction: 1 | -1): void {
  const tabs = Array.from(
    dialog.querySelectorAll<HTMLElement>('[role="tab"]'),
  ).filter((tab) => !tab.hasAttribute('disabled'));
  if (tabs.length === 0) {
    moveFocus(dialog, direction);
    return;
  }
  const active = document.activeElement;
  const currentIndex = tabs.findIndex(
    (tab) =>
      tab.getAttribute('aria-selected') === 'true' || tab === active,
  );
  const base = currentIndex === -1 ? (direction > 0 ? -1 : 0) : currentIndex;
  const next = tabs[(base + direction + tabs.length) % tabs.length];
  next?.focus();
  next?.click();
}

function handleNav(action: GamepadNavAction): void {
  const dialog = topDialog();
  const active =
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  if (action === 'cancel') {
    if (gameBus.getSettingsOpen()) {
      closeSettings();
      return;
    }
    if (gameBus.getSkillTreeOpen()) {
      gameBus.publishSkillTreeOpen(false);
      return;
    }
    if (gameBus.getUiMode() !== 'game') {
      gameBus.emit('cmd:closeUi', undefined);
    }
    return;
  }

  if (!dialog) {
    return;
  }

  switch (action) {
    case 'up':
      moveFocus(dialog, -1);
      return;
    case 'down':
      moveFocus(dialog, 1);
      return;
    case 'left':
    case 'right': {
      const delta = action === 'right' ? 1 : -1;
      if (active instanceof HTMLInputElement && active.type === 'range') {
        adjustRange(active, delta);
      } else {
        moveFocus(dialog, delta);
      }
      return;
    }
    case 'prev':
      cycleTab(dialog, -1);
      return;
    case 'next':
      cycleTab(dialog, 1);
      return;
    case 'confirm': {
      if (!active || !dialog.contains(active) || active === dialog) {
        moveFocus(dialog, 1);
        const focused = document.activeElement;
        if (
          focused instanceof HTMLElement &&
          dialog.contains(focused) &&
          focused !== dialog &&
          !focused.matches(':disabled')
        ) {
          focused.click();
        }
        return;
      }
      if (active.matches(':disabled')) {
        return;
      }
      active.click();
      return;
    }
  }
}

/** Montado no `App`: escuta `ui:nav` e aplica a navegação no dialog do topo. */
export function useGamepadMenuNav(): void {
  useEffect(
    () =>
      gameBus.on('ui:nav', ({ action }) => {
        handleNav(action);
      }),
    [],
  );
}
