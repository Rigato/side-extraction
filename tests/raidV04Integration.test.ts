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
  it('publica o prompt e roteia E para cmd:openVaultDoor', () => {
    let enabled = true;
    let hasKeycard = false;
    const door: Interactable = {
      interactionId: 'vault-door:vault-door',
      interactionKind: 'vaultDoor',
      interactionPoint: { x: 40, y: 0 },
      get interactionPrompt() {
        return hasKeycard
          ? 'E // ABRIR COFRE (KEYCARD)'
          : 'E // COFRE TRAVADO — KEYCARD NECESSÁRIO';
      },
      get interactionEnabled() {
        return enabled;
      },
      interact() {
        gameBus.emit('cmd:openVaultDoor', { doorId: 'vault-door' });
      },
    };

    const system = new InteractionSystem({
      getPlayerPosition: () => ({ x: 0, y: 0 }),
      isGameplayActive: () => true,
    });
    system.register(door);

    const received: string[] = [];
    const unsubscribe = gameBus.on('cmd:openVaultDoor', ({ doorId }) => received.push(doorId));

    try {
      system.update();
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
