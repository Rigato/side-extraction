import { useSyncExternalStore } from 'react';
import { gameBus } from '../../shared/gameBus';

const subscribe = (onStoreChange: () => void) =>
  gameBus.on('ui:skillTree', onStoreChange);

const getSnapshot = (): boolean => gameBus.getSkillTreeOpen();

/**
 * Estado de abertura do `SkillTreeOverlay`, retido no GameBus (`ui:skillTree`).
 *
 * Qualquer camada pode abrir/fechar sem importar React: o `BaseOverlay` usa
 * `openSkillTree`/`closeSkillTree`, e a `BaseScene` (WP3.1) pode ligar o
 * atalho `[T]` ao mesmo `gameBus.publishSkillTreeOpen(true)` ou usar
 * `toggleSkillTree()`.
 */
export function useSkillTreeOpen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function openSkillTree(): void {
  gameBus.publishSkillTreeOpen(true);
}

export function closeSkillTree(): void {
  gameBus.publishSkillTreeOpen(false);
}

export function toggleSkillTree(): void {
  gameBus.publishSkillTreeOpen(!gameBus.getSkillTreeOpen());
}
