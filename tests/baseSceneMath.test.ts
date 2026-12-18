import { describe, expect, it } from 'vitest';
import {
  BASE_ARENA_LIGHT_PALETTE,
  BASE_CEILING_FIXTURE_Y,
  BASE_CEILING_LIGHTS,
  BASE_CEILING_Y,
  BASE_DUST_MOTES,
  BASE_DUST_MOTE_COUNT,
  BASE_INTERACTION_RANGE_PX,
  BASE_PARALLAX_LAYERS,
  BASE_PLATFORM_DRESSING,
  BASE_PLATFORMS,
  BASE_SCENE_ASSET_SPECS,
  BASE_SHORTCUTS,
  BASE_SPAWN,
  BASE_STATIONS,
  BASE_VAULT_DOOR_SCALE,
  BASE_WING_BANNER_Y,
  BASE_WING_BANNERS,
  BASE_WING_DOORS,
  BASE_WING_LED_COLORS,
  BASE_WING_LIGHT_PALETTES,
  BASE_WING_SHADE_DEFS,
  BASE_WORLD,
  applyShortcutIntent,
  baseAssetOrigin,
  buildBaseDustMotes,
  findNearestStation,
  resolveBaseShortcut,
  resolveBaseStations,
} from '../src/shared/baseSceneMath';
import { GameBus } from '../src/shared/gameBus';

describe('baseSceneMath — estações/NPCs por ala', () => {
  it('Ala 1 inicial expõe exatamente os 6 totens simétricos do abrigo inicial, em ordem', () => {
    const ids = resolveBaseStations({ unlocked: [1] }).map((s) => s.id);
    expect(ids).toEqual([
      'elevator_left',
      'improvised_workbench',
      'trader',
      'stash',
      'base_terminal',
      'elevator_right',
    ]);
  });

  it('Ala 1: contrato congelado das 6 estações (posições/painéis/rótulos) e dois elevadores', () => {
    const byId = new Map(BASE_STATIONS.map((s) => [s.id, s]));
    const wing1 = resolveBaseStations({ unlocked: [1] });

    expect(byId.get('elevator_left')).toMatchObject({
      id: 'elevator_left',
      wing: 1,
      kind: 'prop',
      spriteKey: 'prop_base_elevator',
      label: 'ELEVADOR DE INCURSÃO',
      prompt: '[E] ELEVADOR — SELECIONAR SETOR',
      x: 120,
      y: BASE_WORLD.floorTop,
      action: 'panel',
      panel: 'raid',
    });
    expect(byId.get('improvised_workbench')).toMatchObject({
      id: 'improvised_workbench',
      wing: 1,
      kind: 'prop',
      spriteKey: 'prop_base_workbench',
      label: 'BANCADA IMPROVISADA',
      prompt: '[E] BANCADA IMPROVISADA — FABRICAR',
      x: 290,
      y: BASE_WORLD.floorTop,
      action: 'panel',
      panel: 'craft',
    });
    expect(byId.get('trader')).toMatchObject({
      id: 'trader',
      wing: 1,
      kind: 'npc',
      spriteKey: 'npc_trader_idle',
      label: 'COMERCIANTE',
      prompt: '[E] COMERCIANTE — NEGOCIAR',
      x: 460,
      y: BASE_WORLD.floorTop,
      action: 'panel',
      panel: 'trader',
    });
    expect(byId.get('stash')).toMatchObject({
      id: 'stash',
      wing: 1,
      kind: 'prop',
      spriteKey: 'prop_locker',
      label: 'STASH PRINCIPAL',
      prompt: '[E] STASH PRINCIPAL — ABRIR',
      x: 780,
      y: BASE_WORLD.floorTop,
      action: 'panel',
      panel: 'stash',
    });
    expect(byId.get('base_terminal')).toMatchObject({
      id: 'base_terminal',
      wing: 1,
      kind: 'prop',
      spriteKey: 'prop_terminal',
      label: 'TERMINAL DA BASE',
      prompt: '[E] TERMINAL DA BASE — EXPANSÃO',
      x: 950,
      y: BASE_WORLD.floorTop,
      action: 'panel',
      panel: 'expansion',
    });
    expect(byId.get('elevator_right')).toMatchObject({
      id: 'elevator_right',
      wing: 1,
      kind: 'prop',
      spriteKey: 'prop_base_elevator',
      label: 'ELEVADOR DE INCURSÃO',
      prompt: '[E] ELEVADOR — SELECIONAR SETOR',
      x: 1120,
      y: BASE_WORLD.floorTop,
      action: 'panel',
      panel: 'raid',
    });

    // P5.5: um elevador em cada ponta; `ammo_crate`/`elevator` não são estações.
    const ids = BASE_STATIONS.map((s) => s.id);
    expect(ids).not.toContain('ammo_crate');
    expect(ids).not.toContain('elevator');
    expect(wing1.filter((s) => s.spriteKey === 'prop_base_elevator')).toHaveLength(2);
    expect(wing1.filter((s) => s.panel === 'raid').map((s) => s.id)).toEqual([
      'elevator_left',
      'elevator_right',
    ]);
  });

  it('Ala 1 é simétrica em torno do spawn central (x=620), com passo 170 px sem sobreposição de prompt', () => {
    expect(BASE_SPAWN).toEqual({ x: 620, y: BASE_WORLD.floorTop });
    const wing1 = resolveBaseStations({ unlocked: [1] });
    expect(wing1).toHaveLength(6);

    const xs = wing1.map((s) => s.x);
    expect(xs).toEqual([120, 290, 460, 780, 950, 1120]);

    for (const station of wing1) {
      expect(station.wing).toBe(1);
      expect(station.x).toBeGreaterThan(0);
      expect(station.x).toBeLessThan(BASE_WORLD.width);
      expect(station.y).toBe(BASE_WORLD.floorTop);
    }

    // Passo uniforme de 170 px; o vão sobre o spawn é de dois passos (320 px).
    expect(xs.slice(1).map((x, i) => x - xs[i]!)).toEqual([170, 170, 320, 170, 170]);
    for (let index = 1; index < xs.length; index += 1) {
      expect(xs[index]! - xs[index - 1]!).toBeGreaterThan(
        BASE_INTERACTION_RANGE_PX,
      );
    }

    // Simetria exata: elevador ↔ elevador, bancada ↔ terminal, comerciante ↔ stash.
    const left = xs.slice(0, 3);
    const right = xs.slice(3).reverse();
    for (let i = 0; i < 3; i += 1) {
      expect(BASE_SPAWN.x - left[i]!).toBe(right[i]! - BASE_SPAWN.x);
    }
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
    expect(byId.get('improvised_workbench')?.panel).toBe('craft');
    expect(byId.get('base_terminal')?.panel).toBe('expansion');
    expect(byId.get('elevator_left')?.panel).toBe('raid');
    expect(byId.get('elevator_right')?.panel).toBe('raid');
    expect(byId.get('trader')?.panel).toBe('trader');
    expect(byId.get('stash')?.panel).toBe('stash');
    expect(byId.get('npc_mechanic')?.panel).toBe('craft');
    expect(byId.get('workbench')?.panel).toBe('craft');
    expect(byId.get('weapon_rack')?.panel).toBe('stash');
    expect(byId.get('npc_medic')?.panel).toBe('infirmary');
    expect(byId.get('med_cabinet')?.panel).toBe('infirmary');
    expect(byId.get('npc_pet_handler')?.panel).toBe('expansion');
    expect(byId.get('pet_station')?.panel).toBe('expansion');
    expect(BASE_STATIONS.some((s) => (s.id as string) === 'ammo_crate')).toBe(false);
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

  it('encontra os totens simétricos da Ala 1 (BANCADA/TERMINAL e elevadores)', () => {
    const byId = new Map(stations.map((s) => [s.id, s]));
    const bench = byId.get('improvised_workbench');
    const terminal = byId.get('base_terminal');
    const left = byId.get('elevator_left');
    const right = byId.get('elevator_right');
    expect(bench && terminal && left && right).toBeTruthy();
    if (!bench || !terminal || !left || !right) return;

    expect(findNearestStation({ x: bench.x + 10, y: bench.y }, stations)?.id).toBe(
      'improvised_workbench',
    );
    expect(
      findNearestStation({ x: terminal.x - 10, y: terminal.y }, stations)?.id,
    ).toBe('base_terminal');
    expect(findNearestStation({ x: left.x + 10, y: left.y }, stations)?.id).toBe(
      'elevator_left',
    );
    expect(findNearestStation({ x: right.x - 10, y: right.y }, stations)?.id).toBe(
      'elevator_right',
    );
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

  it('os dois elevadores não competem entre si e respeitam alcance customizado', () => {
    const left = BASE_STATIONS.find((s) => s.id === 'elevator_left');
    const right = BASE_STATIONS.find((s) => s.id === 'elevator_right');
    expect(left && right).toBeTruthy();
    if (!left || !right) return;

    expect(
      findNearestStation({ x: left.x + 10, y: left.y }, [left, right])?.id,
    ).toBe('elevator_left');
    expect(
      findNearestStation({ x: right.x - 10, y: right.y }, [left, right])?.id,
    ).toBe('elevator_right');
    expect(findNearestStation({ x: left.x + 30, y: left.y }, [left], 10)).toBeNull();
  });

  it('spawn central fica a 160 px de trader/stash, sem ambiguidade de interação', () => {
    const byId = new Map(BASE_STATIONS.map((s) => [s.id, s]));
    const trader = byId.get('trader')!;
    const stash = byId.get('stash')!;
    expect(BASE_SPAWN.x - trader.x).toBe(160);
    expect(stash.x - BASE_SPAWN.x).toBe(160);
    // Ambos fora do raio padrão (≈162 px > 118 px): nenhum totem no spawn.
    expect(findNearestStation(BASE_SPAWN, [trader, stash])).toBeNull();
    // Com raio maior, o desempate é determinístico pela ordem de BASE_STATIONS.
    expect(findNearestStation(BASE_SPAWN, [trader, stash], 200)?.id).toBe('trader');
  });
});

describe('baseSceneMath — atalho único [T] (P5.4)', () => {
  it('define somente T → TALENTOS, sem I/B/R', () => {
    expect(BASE_SHORTCUTS.map((s) => s.key)).toEqual(['T']);
    expect(BASE_SHORTCUTS).toEqual([
      {
        key: 'T',
        label: 'TALENTOS',
        description: 'Abrir a Árvore de Talentos.',
        intent: { type: 'skillTree' },
      },
    ]);
  });

  it('resolveBaseShortcut resolve só T (case-insensitive); I/B/R/E retornam null', () => {
    expect(resolveBaseShortcut('t')?.intent).toEqual({ type: 'skillTree' });
    expect(resolveBaseShortcut('T')?.key).toBe('T');
    for (const key of ['i', 'I', 'b', 'B', 'r', 'R', 'E', 'x']) {
      expect(resolveBaseShortcut(key)).toBeNull();
    }
  });

  it('applyShortcutIntent devolve skillTree só para T; nada para I/B/R', () => {
    expect(applyShortcutIntent('T')).toEqual({ kind: 'skillTree' });
    expect(applyShortcutIntent('t')).toEqual({ kind: 'skillTree' });
    for (const key of ['I', 'i', 'B', 'b', 'R', 'r', 'x']) {
      expect(applyShortcutIntent(key)).toBeNull();
    }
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
    expect(BASE_SCENE_ASSET_SPECS.prop_locker).toMatchObject({
      width: 48,
      height: 64,
      pivot: { x: 24, y: 64 },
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
      'prop_locker',
      'bg_base_bunker',
    ] as const) {
      expect(baseAssetOrigin(BASE_SCENE_ASSET_SPECS[key]!)).toEqual({
        x: 0.5,
        y: 1,
      });
    }
  });

  it('prop_base_ammo_crate permanece nas specs para futuros baús, mas não é estação', () => {
    expect(BASE_SCENE_ASSET_SPECS.prop_base_ammo_crate).toMatchObject({
      key: 'prop_base_ammo_crate',
      width: 40,
      height: 32,
      pivot: { x: 20, y: 32 },
      kind: 'prop',
    });
    expect(BASE_STATIONS.map((s) => s.id)).not.toContain('ammo_crate');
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

describe('baseSceneMath — P6.3 cenário/parallax, portas e iluminação (dados puros)', () => {
  it('BASE_PARALLAX_LAYERS tem 4 camadas com scrollFactor 0.25/0.45/0.65/1.0 e chaves do catálogo', () => {
    expect(BASE_PARALLAX_LAYERS.map((layer) => layer.key)).toEqual([
      'bg_industrial_arches',
      'bg_industrial_pipes',
      'bg_industrial_machinery',
      'bg_base_bunker',
    ]);
    expect(BASE_PARALLAX_LAYERS.map((layer) => layer.scrollFactor)).toEqual([
      0.25, 0.45, 0.65, 1,
    ]);
    expect(new Set(BASE_PARALLAX_LAYERS.map((layer) => layer.id)).size).toBe(4);
    expect(new Set(BASE_PARALLAX_LAYERS.map((layer) => layer.depth)).size).toBe(4);

    for (const layer of BASE_PARALLAX_LAYERS) {
      expect(layer.alpha, layer.key).toBeGreaterThan(0);
      expect(layer.alpha, layer.key).toBeLessThanOrEqual(1);
      expect(Number.isFinite(layer.tint), layer.key).toBe(true);
      const spec = BASE_SCENE_ASSET_SPECS[layer.key];
      expect(spec, `${layer.key} sem spec local`).toBeDefined();
      expect(spec?.kind, layer.key).toBe('bg');
    }
  });

  it('BASE_WING_DOORS: Ala 2 em x=1200 e Ala 3 em x=2160 com porta/leitor e LED por estado', () => {
    expect(BASE_WING_DOORS).toEqual([
      { wing: 2, x: 1200, label: 'ALA 2' },
      { wing: 3, x: 2160, label: 'ALA 3' },
    ]);
    for (const door of BASE_WING_DOORS) {
      expect(door.x).toBeGreaterThan(0);
      expect(door.x).toBeLessThan(BASE_WORLD.width);
    }
    expect(BASE_VAULT_DOOR_SCALE).toBeGreaterThan(1);
    expect(BASE_SCENE_ASSET_SPECS.prop_vault_door).toMatchObject({
      kind: 'prop',
      width: 48,
      height: 96,
    });
    expect(BASE_SCENE_ASSET_SPECS.prop_keycard_reader).toMatchObject({
      kind: 'prop',
      width: 12,
      height: 16,
    });

    // Vermelho quando bloqueada; verde (Ala 2) e ciano (Ala 3) ao destravar.
    expect(BASE_WING_LED_COLORS.locked).not.toBe(BASE_WING_LED_COLORS.wing2Unlocked);
    expect(BASE_WING_LED_COLORS.locked).not.toBe(BASE_WING_LED_COLORS.wing3Unlocked);
    expect(BASE_WING_LED_COLORS.wing2Unlocked).not.toBe(BASE_WING_LED_COLORS.wing3Unlocked);
    const red = BASE_WING_LED_COLORS.locked;
    const green = BASE_WING_LED_COLORS.wing2Unlocked;
    const cyan = BASE_WING_LED_COLORS.wing3Unlocked;
    expect((red >> 16) & 0xff).toBeGreaterThan((red >> 8) & 0xff);
    expect((green >> 8) & 0xff).toBeGreaterThan((green >> 16) & 0xff);
    expect((cyan >> 8) & 0xff).toBeGreaterThan((cyan >> 16) & 0xff);
    expect(cyan & 0xff).toBeGreaterThan((cyan >> 16) & 0xff);
  });

  it('BASE_WING_SHADE_DEFS cobrem Alas 2/3 até o piso sem invadir a Ala 1', () => {
    expect(BASE_WING_SHADE_DEFS.map((shade) => shade.wing)).toEqual([2, 3]);
    for (const shade of BASE_WING_SHADE_DEFS) {
      expect(shade.y).toBe(BASE_CEILING_Y);
      expect(shade.height).toBe(BASE_WORLD.floorTop - BASE_CEILING_Y);
      expect(shade.width).toBeGreaterThan(0);
      expect(shade.x).toBeGreaterThanOrEqual(1200);
      expect(shade.x + shade.width).toBeLessThanOrEqual(BASE_WORLD.width);
      expect(shade.y + shade.height).toBe(BASE_WORLD.floorTop);
    }
    const [wing2, wing3] = BASE_WING_SHADE_DEFS;
    expect(wing2?.x).toBe(BASE_WING_DOORS[0]?.x);
    expect(wing3?.x).toBe(BASE_WING_DOORS[1]?.x);
    expect((wing2?.x ?? 0) + (wing2?.width ?? 0)).toBe(wing3?.x);
  });

  it('BASE_WING_BANNERS ficam em altura legível de câmera (560–620) e dentro do mundo', () => {
    expect(BASE_WING_BANNER_Y).toBeGreaterThanOrEqual(560);
    expect(BASE_WING_BANNER_Y).toBeLessThanOrEqual(620);
    expect(BASE_WING_BANNERS.map((banner) => banner.wing)).toEqual([1, 2, 3]);
    for (const banner of BASE_WING_BANNERS) {
      expect(banner.title.length).toBeGreaterThan(0);
      expect(banner.width).toBeGreaterThan(0);
      expect(banner.x - banner.width / 2).toBeGreaterThanOrEqual(0);
      expect(banner.x + banner.width / 2).toBeLessThanOrEqual(BASE_WORLD.width);
    }
  });

  it('BASE_CEILING_LIGHTS: paletas distintas por Ala e pulso vermelho-âmbar só na Arena', () => {
    expect(BASE_CEILING_LIGHTS.length).toBeGreaterThanOrEqual(12);
    expect(BASE_CEILING_LIGHTS.filter((light) => light.wing === 1).length).toBeGreaterThan(0);
    expect(BASE_CEILING_LIGHTS.filter((light) => light.wing === 2).length).toBeGreaterThan(0);
    expect(BASE_CEILING_LIGHTS.filter((light) => light.zone === 'medical').length).toBeGreaterThan(0);
    expect(BASE_CEILING_LIGHTS.filter((light) => light.zone === 'arena').length).toBeGreaterThan(0);

    for (const light of BASE_CEILING_LIGHTS) {
      expect(light.x, light.id).toBeGreaterThan(0);
      expect(light.x, light.id).toBeLessThan(BASE_WORLD.width);
      expect(light.y, light.id).toBe(BASE_CEILING_FIXTURE_Y);
      expect(light.y, light.id).toBeLessThan(BASE_CEILING_Y);
      expect(light.coneAlpha, light.id).toBeGreaterThan(0);
      expect(light.coneAlpha, light.id).toBeLessThanOrEqual(1);
      expect(light.glowAlpha, light.id).toBeGreaterThan(0);
      expect(light.glowAlpha, light.id).toBeLessThanOrEqual(1);
      expect(light.pulse, light.id).toBe(light.zone === 'arena');
      if (light.wing === 1) expect(light.zone, light.id).toBe('shelter');
      if (light.wing === 2) expect(light.zone, light.id).toBe('workshop');
      if (light.wing === 3) expect(['medical', 'arena'], light.id).toContain(light.zone);

      const palette =
        light.zone === 'arena'
          ? BASE_ARENA_LIGHT_PALETTE
          : BASE_WING_LIGHT_PALETTES[light.wing];
      expect(light.fixtureTint, light.id).toBe(palette.fixture);
      expect(light.coneTint, light.id).toBe(palette.cone);
      expect(light.glowTint, light.id).toBe(palette.glow);
    }

    const signature = (palette: { fixture: number; cone: number; glow: number }): string =>
      `${palette.fixture.toString(16)}:${palette.cone.toString(16)}:${palette.glow.toString(16)}`;
    const signatures = [
      signature(BASE_WING_LIGHT_PALETTES[1]),
      signature(BASE_WING_LIGHT_PALETTES[2]),
      signature(BASE_WING_LIGHT_PALETTES[3]),
      signature(BASE_ARENA_LIGHT_PALETTE),
    ];
    expect(new Set(signatures).size).toBe(4);
  });

  it('BASE_PLATFORM_DRESSING usa chaves permitidas e fica dentro das 6 plataformas', () => {
    const allowed = new Set([
      'prop_crate',
      'prop_base_ammo_crate',
      'prop_sign_industrial',
    ]);
    expect(BASE_PLATFORM_DRESSING.length).toBeGreaterThanOrEqual(BASE_PLATFORMS.length);
    for (const dressing of BASE_PLATFORM_DRESSING) {
      expect(allowed.has(dressing.key), dressing.key).toBe(true);
      expect(BASE_SCENE_ASSET_SPECS[dressing.key], dressing.key).toBeDefined();
      expect(dressing.scale, dressing.key).toBeGreaterThan(0);
      expect(Number.isFinite(dressing.tint), dressing.key).toBe(true);
      const host = BASE_PLATFORMS.find(
        (platform) =>
          dressing.x >= platform.x &&
          dressing.x <= platform.x + platform.width &&
          dressing.y >= platform.y &&
          dressing.y <= platform.y + platform.height,
      );
      expect(host, `${dressing.key}@${dressing.x},${dressing.y}`).toBeDefined();
    }
    for (const platform of BASE_PLATFORMS) {
      const onPlatform = BASE_PLATFORM_DRESSING.filter(
        (dressing) =>
          dressing.x >= platform.x &&
          dressing.x <= platform.x + platform.width &&
          dressing.y >= platform.y &&
          dressing.y <= platform.y + platform.height,
      );
      expect(onPlatform.length, platform.id).toBeGreaterThan(0);
    }
  });

  it('buildBaseDustMotes é determinístico, finito e contido no mundo', () => {
    const first = buildBaseDustMotes();
    const second = buildBaseDustMotes();
    expect(first).toEqual(second);
    expect(first).toHaveLength(BASE_DUST_MOTE_COUNT);
    expect(BASE_DUST_MOTES).toEqual(buildBaseDustMotes());
    expect(buildBaseDustMotes(123)).toEqual(buildBaseDustMotes(123));
    expect(buildBaseDustMotes(123)).not.toEqual(first);
    expect(BASE_DUST_MOTE_COUNT).toBeGreaterThan(0);

    const allowedTints = [
      BASE_WING_LIGHT_PALETTES[1].glow,
      BASE_WING_LIGHT_PALETTES[2].glow,
      BASE_WING_LIGHT_PALETTES[3].glow,
      BASE_ARENA_LIGHT_PALETTE.glow,
    ];
    expect(first.map((mote) => mote.id)).toEqual(
      Array.from({ length: BASE_DUST_MOTE_COUNT }, (_, index) => index),
    );
    for (const mote of first) {
      expect(Number.isFinite(mote.x), `x#${mote.id}`).toBe(true);
      expect(Number.isFinite(mote.y), `y#${mote.id}`).toBe(true);
      expect(mote.x, `x#${mote.id}`).toBeGreaterThanOrEqual(64);
      expect(mote.x, `x#${mote.id}`).toBeLessThanOrEqual(BASE_WORLD.width - 64);
      expect(mote.y, `y#${mote.id}`).toBeGreaterThanOrEqual(150);
      expect(mote.y, `y#${mote.id}`).toBeLessThanOrEqual(BASE_WORLD.floorTop - 90);
      expect(mote.radius, `radius#${mote.id}`).toBeGreaterThan(0);
      expect(mote.phase, `phase#${mote.id}`).toBeGreaterThanOrEqual(0);
      expect(mote.phase, `phase#${mote.id}`).toBeLessThanOrEqual(Math.PI * 2);
      expect(mote.speed, `speed#${mote.id}`).toBeGreaterThan(0);
      expect(mote.alpha, `alpha#${mote.id}`).toBeGreaterThan(0);
      expect(mote.alpha, `alpha#${mote.id}`).toBeLessThanOrEqual(1);
      expect(mote.scale, `scale#${mote.id}`).toBeGreaterThan(0);
      expect(allowedTints, `tint#${mote.id}`).toContain(mote.tint);
    }
  });
});
