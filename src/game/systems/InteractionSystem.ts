/**
 * Interação por proximidade entre o jogador e alvos do mundo.
 *
 * O sistema não lê input: o WP9 liga a tecla `E` e chama `interact()`. Ele
 * mantém o alvo mais próximo a até 72 px, publica o prompt via `getPrompt()`
 * (consumido pelo snapshot do HUD) e roteia abertura/fechamento de containers.
 *
 * O estado de container aberto é lido do `GameBus`, fonte única publicada pelo
 * próprio Container; assim o prompt some enquanto o overlay estiver aberto.
 */
import { gameBus } from '../../shared/gameBus';
import type { Vec2 } from '../../shared/state';
import {
  INTERACTION_RANGE_PX,
  nearestInteraction,
  type InteractionCandidate,
} from './interactionMath';

/** v0.4/D5: a porta do cofre é um alvo de proximidade como os demais. */
export type InteractionKind = 'container' | 'pickup' | 'vaultDoor';

/**
 * Alvo interativo implementado por `Container` e `LootPickup`.
 *
 * `interactionPoint` é o ponto usado para medir distância (centro do alvo).
 */
export interface Interactable {
  readonly interactionId: string;
  readonly interactionKind: InteractionKind;
  readonly interactionPoint: Vec2;
  readonly interactionPrompt: string;
  readonly interactionEnabled: boolean;
  /** Ação padrão: container alterna aberto/fechado; pickup coleta. */
  interact(): void;
  /** Container: abre sem alternar (usado por `openContainer`). */
  openInteraction?(): void;
  /** Container: fecha sem alternar (usado por `closeContainer`). */
  closeInteraction?(): void;
}

export interface InteractionSystemOptions {
  /** Posição dos pés do jogador, em px de mundo. */
  readonly getPlayerPosition: () => Vec2;
  /** Alcance em px; padrão 72. */
  readonly rangePx?: number;
  /** Quando falso (inventário/morte/overlay), nenhum prompt é publicado. */
  readonly isGameplayActive?: () => boolean;
}

export class InteractionSystem {
  private readonly getPlayerPosition: () => Vec2;
  private readonly rangePx: number;
  private readonly isGameplayActive: () => boolean;
  private readonly targets = new Map<string, Interactable>();

  private nearest: Interactable | null = null;
  private destroyed = false;

  constructor(options: InteractionSystemOptions) {
    this.getPlayerPosition = options.getPlayerPosition;
    this.rangePx = options.rangePx ?? INTERACTION_RANGE_PX;
    this.isGameplayActive = options.isGameplayActive ?? (() => true);
  }

  register(target: Interactable): void {
    if (this.destroyed) {
      return;
    }

    this.targets.set(target.interactionId, target);
  }

  unregister(interactionId: string): void {
    this.targets.delete(interactionId);
    if (this.nearest?.interactionId === interactionId) {
      this.nearest = null;
    }
  }

  /**
   * Recalcula o alvo mais próximo. Chamado uma vez por frame pela cena,
   * depois de inimigos/projéteis e antes do StatePublisher (ordem 4.4).
   */
  update(): void {
    if (
      this.destroyed ||
      !this.isGameplayActive() ||
      gameBus.getContainer() !== null
    ) {
      this.nearest = null;
      return;
    }

    const origin = this.getPlayerPosition();
    const candidates: InteractionCandidate[] = [];

    for (const target of this.targets.values()) {
      if (!target.interactionEnabled) {
        continue;
      }

      candidates.push({
        id: target.interactionId,
        x: target.interactionPoint.x,
        y: target.interactionPoint.y,
      });
    }

    const result = nearestInteraction(origin, candidates, this.rangePx);
    this.nearest = result ? this.targets.get(result.target.id) ?? null : null;
  }

  /** Prompt pronto para o HUD; `null` quando não há alvo válido. */
  getPrompt(): string | null {
    if (
      this.destroyed ||
      !this.isGameplayActive() ||
      gameBus.getContainer() !== null
    ) {
      return null;
    }

    return this.nearest?.interactionPrompt ?? null;
  }

  getNearest(): Interactable | null {
    return this.nearest;
  }

  hasTarget(): boolean {
    return this.nearest !== null;
  }

  /**
   * Ação da tecla `E`:
   * - com container aberto, fecha a UI;
   * - sem alvo, devolve `false` (o WP9 pode então deixar o grapple usar `E`);
   * - com alvo, abre o container ou coleta o pickup.
   */
  interact(): boolean {
    if (this.destroyed) {
      return false;
    }

    if (gameBus.getContainer() !== null) {
      return this.closeContainer();
    }

    if (!this.isGameplayActive()) {
      return false;
    }

    const target = this.nearest;
    if (!target || !target.interactionEnabled) {
      return false;
    }

    if (target.interactionKind === 'container') {
      return this.openContainer(target.interactionId);
    }

    target.interact();
    return true;
  }

  /** Abre um container específico, fechando outro que esteja aberto. */
  openContainer(containerId: string): boolean {
    if (this.destroyed) {
      return false;
    }

    const currentId = gameBus.getContainer()?.id ?? null;
    if (currentId === containerId) {
      return true;
    }

    if (currentId !== null) {
      this.closeContainer();
    }

    const target = this.targets.get(containerId);
    if (
      !target ||
      target.interactionKind !== 'container' ||
      !target.interactionEnabled
    ) {
      return false;
    }

    if (target.openInteraction) {
      target.openInteraction();
    } else {
      target.interact();
    }

    return gameBus.getContainer()?.id === containerId;
  }

  /** Fecha o container aberto. Falso quando nenhum container está aberto. */
  closeContainer(): boolean {
    if (this.destroyed) {
      return false;
    }

    const current = gameBus.getContainer();
    if (!current) {
      return false;
    }

    const target = this.targets.get(current.id);
    if (target?.closeInteraction) {
      target.closeInteraction();
    } else {
      gameBus.emit('cmd:closeContainer', undefined);
    }

    return gameBus.getContainer() === null;
  }

  getOpenContainerId(): string | null {
    return gameBus.getContainer()?.id ?? null;
  }

  destroy(): void {
    this.destroyed = true;
    this.nearest = null;
    this.targets.clear();
  }
}
