import { describe, expect, it } from 'vitest';
import {
  BASE_INTERACTION_RANGE_PX,
  BASE_SCENE_ASSET_SPECS,
  BASE_SHORTCUTS,
  BASE_STATIONS,
  BASE_WORLD,
  applyShortcutIntent,
  baseAssetOrigin,
  findNearestStation,
  resolveBaseShortcut,
  resolveBaseStations,
} from '../src/shared/baseSceneMath';
import { GameBus } from '../src/shared/gameBus';

describe('baseSceneMath — estações/NPCs por ala', () => {
  it('Ala 1 inicial expõe apenas estações/NPCs do abrigo inicial', () => {
    const ids = resolveBaseStations({ unlocked: [1] }).map((s) => s.id);
    expect(ids).toEqual(['elevator', 'trader', 'ammo_crate', 'stash']);
  });

  it('Ala 2 libera Mecânico, Bancada e Rack de Armas', () => {
    const ids = resolveBaseStations({ unlocked: [1, 2] }).map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining(['npc_mechanic', 'workbench', 'weapon_rack']),
    );
    expect(ids).not.toContain('npc_medic');
    expect(ids).not.toContain('arena_gate');
  });

  it('Ala 3 libera Médico, Armário, Especialista/Doca e Portão da Arena', () => {
    const stations = resolveBaseStations({ unlocked: [1, 2, 3] });
    expect(stations).toHaveLength(BASE_STATIONS.length);
    const ids = stations.map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'npc_medic',
        'med_cabinet',
        'npc_pet_handler',
        'pet_station',
        'arena_gate',
      ]),
    );
    const gate = stations.find((s) => s.id === 'arena_gate');
    expect(gate).toMatchObject({
      wing: 3,
      action: 'arenaGate',
      panel: null,
      spriteKey: 'prop_arena_gate',
    });
  });

  it('mapeia cada NPC/estação para o painel correto do BaseOverlay', () => {
    const byId = new Map(BASE_STATIONS.map((s) => [s.id, s]));
    expect(byId.get('elevator')?.panel).toBe('raid');
    expect(byId.get('trader')?.panel).toBe('trader');
    expect(byId.get('ammo_crate')?.panel).toBe('trader');
    expect(byId.get('stash')?.panel).toBe('stash');
    expect(byId.get('npc_mechanic')?.panel).toBe('craft');
    expect(byId.get('workbench')?.panel).toBe('craft');
    expect(byId.get('weapon_rack')?.panel).toBe('stash');
    expect(byId.get('npc_medic')?.panel).toBe('infirmary');
    expect(byId.get('med_cabinet')?.panel).toBe('infirmary');
    expect(byId.get('npc_pet_handler')?.panel).toBe('expansion');
    expect(byId.get('pet_station')?.panel).toBe('expansion');
  });

  it('todas as estações ficam dentro do mundo e apoiadas no piso', () => {
    for (const station of BASE_STATIONS) {
      expect(station.x).toBeGreaterThan(0);
      expect(station.x).toBeLessThan(BASE_WORLD.width);
      expect(station.y).toBe(BASE_WORLD.floorTop);
    }
  });
});

describe('baseSceneMath — proximidade (E)', () => {
  const stations = resolveBaseStations({ unlocked: [1, 2, 3] });

  it('encontra a estação mais próxima dentro do alcance', () => {
    const trader = stations.find((s) => s.id === 'trader');
    expect(trader).toBeDefined();
    if (!trader) return;
    const found = findNearestStation(
      { x: trader.x + 20, y: trader.y },
      stations,
    );
    expect(found?.id).toBe('trader');
  });

  it('retorna null quando nenhuma estação está no raio', () => {
    expect(
      findNearestStation(
        { x: BASE_WORLD.width / 2, y: 120 },
        stations,
        BASE_INTERACTION_RANGE_PX,
      ),
    ).toBeNull();
  });

  it('escolhe a mais próxima entre duas candidatas e respeita alcance customizado', () => {
    const a = BASE_STATIONS.find((s) => s.id === 'trader');
    const b = BASE_STATIONS.find((s) => s.id === 'ammo_crate');
    expect(a && b).toBeTruthy();
    if (!a || !b) return;
    const nearA = findNearestStation({ x: a.x + 10, y: a.y }, [a, b]);
    expect(nearA?.id).toBe('trader');
    const nearB = findNearestStation({ x: b.x - 10, y: b.y }, [a, b]);
    expect(nearB?.id).toBe('ammo_crate');
    expect(findNearestStation({ x: a.x + 30, y: a.y }, [a], 10)).toBeNull();
  });
});

describe('baseSceneMath — atalhos rápidos [I]/[T]/[B]/[R]', () => {
  it('define os quatro atalhos na ordem canônica', () => {
    expect(BASE_SHORTCUTS.map((s) => s.key)).toEqual(['I', 'T', 'B', 'R']);
    expect(BASE_SHORTCUTS.map((s) => s.intent)).toEqual([
      { type: 'panel', panel: 'stash' },
      { type: 'skillTree' },
      { type: 'panel', panel: 'trader' },
      { type: 'panel', panel: 'raid' },
    ]);
  });

  it('resolve atalhos por tecla (case-insensitive) e ignora desconhecidos', () => {
    expect(resolveBaseShortcut('i')?.intent).toEqual({
      type: 'panel',
      panel: 'stash',
    });
    expect(resolveBaseShortcut('t')?.intent).toEqual({ type: 'skillTree' });
    expect(resolveBaseShortcut('b')?.intent).toEqual({
      type: 'panel',
      panel: 'trader',
    });
    expect(resolveBaseShortcut('r')?.intent).toEqual({
      type: 'panel',
      panel: 'raid',
    });
    expect(resolveBaseShortcut('E')).toBeNull();
    expect(applyShortcutIntent('x')).toBeNull();
  });

  it('applyShortcutIntent devolve painel/estado puro para a cena', () => {
    expect(applyShortcutIntent('I')).toEqual({
      kind: 'panel',
      panel: 'stash',
    });
    expect(applyShortcutIntent('T')).toEqual({ kind: 'skillTree' });
    expect(applyShortcutIntent('B')).toEqual({
      kind: 'panel',
      panel: 'trader',
    });
    expect(applyShortcutIntent('R')).toEqual({
      kind: 'panel',
      panel: 'raid',
    });
  });
});

describe('baseSceneMath — assets P3 e fallback', () => {
  it('specs respeitam dimensões/pivôs congelados do plano P3', () => {
    expect(BASE_SCENE_ASSET_SPECS.tile_base_floor).toMatchObject({
      width: 48,
      height: 48,
      pivot: { x: 0, y: 0 },
    });
    expect(BASE_SCENE_ASSET_SPECS.tile_base_wall).toMatchObject({
      width: 48,
      height: 48,
      pivot: { x: 0, y: 0 },
    });
    expect(BASE_SCENE_ASSET_SPECS.tile_base_platform).toMatchObject({
      width: 48,
      height: 48,
      pivot: { x: 0, y: 0 },
    });
    expect(BASE_SCENE_ASSET_SPECS.bg_base_bunker).toMatchObject({
      width: 216,
      height: 96,
      pivot: { x: 108, y: 96 },
    });
    expect(BASE_SCENE_ASSET_SPECS.prop_base_elevator).toMatchObject({
      width: 56,
      height: 68,
      pivot: { x: 28, y: 68 },
    });
    expect(BASE_SCENE_ASSET_SPECS.prop_base_weapon_rack).toMatchObject({
      width: 44,
      height: 48,
      pivot: { x: 22, y: 48 },
    });
    expect(BASE_SCENE_ASSET_SPECS.prop_base_med_cabinet).toMatchObject({
      width: 36,
      height: 48,
      pivot: { x: 18, y: 48 },
    });
    expect(BASE_SCENE_ASSET_SPECS.prop_base_ammo_crate).toMatchObject({
      width: 40,
      height: 32,
      pivot: { x: 20, y: 32 },
    });
    expect(BASE_SCENE_ASSET_SPECS.prop_base_workbench).toMatchObject({
      width: 52,
      height: 40,
      pivot: { x: 26, y: 40 },
    });
    expect(BASE_SCENE_ASSET_SPECS.prop_base_pet_station).toMatchObject({
      width: 40,
      height: 42,
      pivot: { x: 20, y: 42 },
    });
    expect(BASE_SCENE_ASSET_SPECS.prop_arena_gate).toMatchObject({
      width: 56,
      height: 64,
      pivot: { x: 28, y: 64 },
    });
    for (const npcKey of [
      'npc_trader_idle',
      'npc_mechanic_idle',
      'npc_medic_idle',
      'npc_pet_handler_idle',
    ] as const) {
      expect(BASE_SCENE_ASSET_SPECS[npcKey]).toMatchObject({
        width: 36,
        height: 44,
        pivot: { x: 18, y: 44 },
      });
      expect(baseAssetOrigin(BASE_SCENE_ASSET_SPECS[npcKey]!)).toEqual({
        x: 0.5,
        y: 1,
      });
    }
    for (const key of [
      'prop_base_elevator',
      'prop_base_weapon_rack',
      'prop_base_med_cabinet',
      'prop_base_ammo_crate',
      'prop_base_workbench',
      'prop_base_pet_station',
      'prop_arena_gate',
      'bg_base_bunker',
    ] as const) {
      expect(baseAssetOrigin(BASE_SCENE_ASSET_SPECS[key]!)).toEqual({
        x: 0.5,
        y: 1,
      });
    }
  });

  it('GameBus retém ui:basePanel/ui:baseScene e incrementa requestId', () => {
    const bus = new GameBus();
    const panels: string[] = [];
    const scenes: Array<{ active: boolean; prompt: string | null }> = [];
    bus.on('ui:basePanel', (p) => panels.push(p.panel));
    bus.on('ui:baseScene', (s) => scenes.push(s));

    bus.publishBasePanel('trader');
    expect(bus.getBasePanel()).toMatchObject({ panel: 'trader', requestId: 1 });
    bus.publishBasePanel('raid');
    expect(bus.getBasePanel()).toMatchObject({ panel: 'raid', requestId: 2 });
    expect(panels).toEqual(['trader', 'raid']);

    bus.publishBaseScene({ active: true, prompt: '[E] COMERCIANTE' });
    expect(bus.getBaseScene()).toEqual({
      active: true,
      prompt: '[E] COMERCIANTE',
    });
    expect(scenes).toEqual([{ active: true, prompt: '[E] COMERCIANTE' }]);

    bus.clear();
    expect(bus.getBasePanel()).toBeNull();
    expect(bus.getBaseScene()).toEqual({ active: false, prompt: null });
  });
});
