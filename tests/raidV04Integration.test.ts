/**
 * v0.4 Onda 3 — integração sem Phaser: a porta do cofre como alvo de
 * proximidade e a publicação retida do HUD tático no barramento.
 */
import { describe, expect, it } from 'vitest';
import { gameBus, GameBus } from '../src/shared/gameBus';
import type { InventoryGrid } from '../src/shared/items';
import { publishTacticalHud } from '../src/game/systems/ExplosionSystem';
import {
  InteractionSystem,
  type Interactable,
} from '../src/game/systems/InteractionSystem';

function grid(items: InventoryGrid['items']): InventoryGrid {
  return { width: 8, height: 6, items };
}

describe('integração v0.4 — interação com a porta do cofre', () => {
  // AABB real da seed 42: 48×96 em (2016, 1008), piso em y=1104.
  const doorRect = { x: 2016, y: 1008, width: 48, height: 96 } as const;
  const floorY = doorRect.y + doorRect.height;
  const playerHalfWidth = 10;
  /** Pés no piso, colados à face esquerda da porta (sem pular). */
  const adjacentFeet = { x: doorRect.x - playerHalfWidth, y: floorY };
  /** Mesmo cálculo de `RaidScene.createVaultDoorInteractable`. */
  const doorPoint = {
    x: doorRect.x + doorRect.width / 2,
    y: doorRect.y + doorRect.height - 24,
  };

  function makeDoor(
    hasKeycard: () => boolean,
    enabled: () => boolean,
  ): Interactable {
    return {
      interactionId: 'vault-door:vault-door',
      interactionKind: 'vaultDoor',
      interactionPoint: doorPoint,
      get interactionPrompt() {
        return hasKeycard()
          ? 'E // ABRIR COFRE (KEYCARD)'
          : 'E // COFRE TRAVADO — KEYCARD NECESSÁRIO';
      },
      get interactionEnabled() {
        return enabled();
      },
      interact() {
        gameBus.emit('cmd:openVaultDoor', { doorId: 'vault-door' });
      },
    };
  }

  it('publica o prompt e roteia E para cmd:openVaultDoor com a AABB real da porta', () => {
    let enabled = true;
    let hasKeycard = false;
    const door = makeDoor(() => hasKeycard, () => enabled);

    const system = new InteractionSystem({
      getPlayerPosition: () => adjacentFeet,
      isGameplayActive: () => true,
    });
    system.register(door);

    const received: string[] = [];
    const unsubscribe = gameBus.on('cmd:openVaultDoor', ({ doorId }) => received.push(doorId));

    try {
      // 34 px horizontais + 24 px verticais ≈ 41,6 px: dentro dos 72 px,
      // sem a necessidade de pulo que o ponto antigo (y=1032) impunha.
      system.update();
      expect(system.hasTarget()).toBe(true);
      expect(system.getPrompt()).toContain('KEYCARD NECESSÁRIO');
      expect(system.interact()).toBe(true);
      expect(received).toEqual(['vault-door']);

      hasKeycard = true;
      system.update();
      expect(system.getPrompt()).toContain('ABRIR COFRE');

      enabled = false;
      system.update();
      expect(system.hasTarget()).toBe(false);
      expect(system.getPrompt()).toBeNull();
      expect(system.interact()).toBe(false);
      expect(received).toEqual(['vault-door']);
    } finally {
      unsubscribe();
      system.destroy();
    }
  });

  it('não publica prompt quando o operador está fora do alcance da porta real', () => {
    const farFeet = { x: adjacentFeet.x - 72, y: floorY };
    const system = new InteractionSystem({
      getPlayerPosition: () => farFeet,
      isGameplayActive: () => true,
    });
    system.register(makeDoor(() => true, () => true));

    try {
      system.update();
      expect(system.hasTarget()).toBe(false);
      expect(system.getPrompt()).toBeNull();
      expect(system.interact()).toBe(false);
    } finally {
      system.destroy();
    }
  });
});

describe('integração v0.4 — HUD tático retido', () => {
  it('conta granadas/keycard em mochila+cinto e publica o estado da porta', () => {
    const bus = new GameBus();
    const backpack = grid([
      { instance: { instanceId: 'g-1', defId: 'item_grenade', quantity: 1 }, x: 0, y: 0 },
      { instance: { instanceId: 'g-2', defId: 'item_grenade', quantity: 1 }, x: 1, y: 0 },
    ]);
    const belt = grid([
      { instance: { instanceId: 'k-1', defId: 'item_keycard', quantity: 1 }, x: 0, y: 0 },
    ]);

    expect(publishTacticalHud(backpack, belt, false, bus)).toEqual({
      grenadeCount: 2,
      hasKeycard: true,
      vaultDoorOpen: false,
    });
    expect(bus.getTacticalHud()).toEqual({
      grenadeCount: 2,
      hasKeycard: true,
      vaultDoorOpen: false,
    });

    publishTacticalHud(backpack, null, true, bus);
    expect(bus.getTacticalHud()).toEqual({
      grenadeCount: 2,
      hasKeycard: false,
      vaultDoorOpen: true,
    });
  });
});
