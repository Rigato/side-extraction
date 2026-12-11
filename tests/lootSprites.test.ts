import { describe, expect, it } from 'vitest';
import { lootSpriteKey } from '../src/game/entities/LootPickup';

describe('lootSpriteKey — sprites de chão do lote v4', () => {
  it('mapeia os itens com arte dedicada', () => {
    expect(lootSpriteKey('ammo_9mm')).toBe('loot_ammo_box_9mm');
    expect(lootSpriteKey('ammo_12g')).toBe('loot_ammo_box_12g');
    expect(lootSpriteKey('item_medkit')).toBe('loot_medkit_world');
    expect(lootSpriteKey('item_grenade')).toBe('loot_grenade_box');
    expect(lootSpriteKey('loot_scrap')).toBe('loot_scrap_pile');
    expect(lootSpriteKey('item_keycard')).toBe('loot_keycard_world');
  });

  it('devolve null para itens sem arte de chão (usa o losango)', () => {
    expect(lootSpriteKey('weapon_smg')).toBeNull();
    expect(lootSpriteKey('loot_electronics')).toBeNull();
    expect(lootSpriteKey('equip_backpack_basic')).toBeNull();
  });
});
