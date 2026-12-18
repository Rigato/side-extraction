/**
 * WP3.1 — matemática pura da BaseScene 2D (sem Phaser).
 *
 * Centraliza layout lógico, estações/NPCs por ala, proximidade (`E`),
 * atalho rápido de teclado (`[T]` Talentos; `[Esc]` fecha) e os metadados
 * dos assets P3 (chaves/dimensões/pivôs do contrato congelado). A cena
 * Phaser consome estes dados; quando o catálogo ainda não tem a chave P3, a
 * cena desenha o fallback geométrico a partir daqui.
 */
import { isWingUnlocked, type BaseWingId, type BaseWings } from './baseExpansion';
import type { Point } from './assets';
import { mulberry32 } from './rng';

export type BasePanelId =
  | 'stash'
  | 'craft'
  | 'trader'
  | 'infirmary'
  | 'expansion'
  | 'raid';

export type BaseStationId =
  | 'elevator_left'
  | 'elevator_right'
  | 'trader'
  | 'stash'
  | 'improvised_workbench'
  | 'base_terminal'
  | 'npc_mechanic'
  | 'workbench'
  | 'weapon_rack'
  | 'npc_medic'
  | 'med_cabinet'
  | 'npc_pet_handler'
  | 'pet_station'
  | 'arena_gate';

export interface BaseStationDef {
  readonly id: BaseStationId;
  readonly wing: BaseWingId;
  readonly kind: 'prop' | 'npc';
  readonly spriteKey: string;
  /** Rótulo curto exibido acima/abaixo do sprite e no HUD. */
  readonly label: string;
  /** Prompt de interação por proximidade (`E`). */
  readonly prompt: string;
  /** Centro horizontal do sprite em px de mundo. */
  readonly x: number;
  /** Base do sprite (piso) em px de mundo. */
  readonly y: number;
  /** Ação ao pressionar `E`: abre um painel ou dispara o gancho da Arena. */
  readonly action: 'panel' | 'arenaGate';
  readonly panel: BasePanelId | null;
}

export const BASE_WORLD = {
  width: 3400,
  height: 1080,
  floorTop: 936,
  tileSize: 48,
} as const;

/** Alcance padrão de interação por proximidade na Base (px). */
export const BASE_INTERACTION_RANGE_PX = 118;

/** Plataformas alcançáveis por pulo (topo em y, largura em px). */
export interface BasePlatformDef {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const BASE_PLATFORMS: readonly BasePlatformDef[] = [
  { id: 'p1-a', x: 320, y: 768, width: 480, height: 24 },
  { id: 'p1-b', x: 760, y: 600, width: 384, height: 24 },
  { id: 'p2-a', x: 1280, y: 768, width: 480, height: 24 },
  { id: 'p2-b', x: 1720, y: 600, width: 384, height: 24 },
  { id: 'p3-a', x: 2240, y: 768, width: 480, height: 24 },
  { id: 'p3-b', x: 2680, y: 600, width: 384, height: 24 },
];

/** Spawn centralizado na Ala 1 (`x = 620`, centro de `48..1190`). */
export const BASE_SPAWN: Point = { x: 620, y: BASE_WORLD.floorTop };

/** Teto lógico da base para o fundo e as paredes. */
export const BASE_CEILING_Y = 120;

/* -------------------------------------------------------------------------- */
/* P6.3 — cenário, iluminação, portas e vida ambiente (dados puros)           */
/* -------------------------------------------------------------------------- */

/** Portas blindadas entre alas: cada uma controla o acesso à ala indicada. */
export interface BaseWingDoorDef {
  readonly wing: 2 | 3;
  readonly x: number;
  readonly label: string;
}

export const BASE_WING_DOORS: readonly BaseWingDoorDef[] = [
  { wing: 2, x: 1200, label: 'ALA 2' },
  { wing: 3, x: 2160, label: 'ALA 3' },
];

/** Escala visual da porta blindada sobre o tamanho lógico do catálogo (48×96). */
export const BASE_VAULT_DOOR_SCALE = 1.7;

/** Cores do LED do leitor de keycard por estado da ala. */
export const BASE_WING_LED_COLORS = {
  locked: 0xff4d3a,
  wing2Unlocked: 0x58ff9e,
  wing3Unlocked: 0x4fe8f0,
} as const;

/** Overlays escuros que cobrem Alas 2/3 enquanto bloqueadas. */
export interface BaseWingShadeDef {
  readonly wing: 2 | 3;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const BASE_WING_SHADE_DEFS: readonly BaseWingShadeDef[] = [
  {
    wing: 2,
    x: 1200,
    y: BASE_CEILING_Y,
    width: 960,
    height: BASE_WORLD.floorTop - BASE_CEILING_Y,
  },
  {
    wing: 3,
    x: 2160,
    y: BASE_CEILING_Y,
    width: BASE_WORLD.width - 48 - 2160,
    height: BASE_WORLD.floorTop - BASE_CEILING_Y,
  },
];

/** Camadas reais de parallax do fundo (horizontal; câmera cobre 1080 de altura). */
export interface BaseParallaxLayerDef {
  readonly id: 'arches' | 'pipes' | 'machinery' | 'bunker';
  readonly key: string;
  readonly scrollFactor: number;
  readonly depth: number;
  readonly alpha: number;
  readonly tint: number;
}

export const BASE_PARALLAX_LAYERS: readonly BaseParallaxLayerDef[] = [
  {
    id: 'arches',
    key: 'bg_industrial_arches',
    scrollFactor: 0.25,
    depth: -30,
    alpha: 0.55,
    tint: 0x6b4a30,
  },
  {
    id: 'pipes',
    key: 'bg_industrial_pipes',
    scrollFactor: 0.45,
    depth: -28,
    alpha: 0.5,
    tint: 0x5a4632,
  },
  {
    id: 'machinery',
    key: 'bg_industrial_machinery',
    scrollFactor: 0.65,
    depth: -26,
    alpha: 0.55,
    tint: 0x4a382a,
  },
  {
    id: 'bunker',
    key: 'bg_base_bunker',
    scrollFactor: 1,
    depth: -22,
    alpha: 0.94,
    tint: 0xdcc8a8,
  },
];

/** Placas de ala em altura legível de câmera (moldura metálica discreta). */
export interface BaseWingBannerDef {
  readonly wing: BaseWingId;
  readonly x: number;
  readonly width: number;
  readonly title: string;
}

export const BASE_WING_BANNER_Y = 560;

export const BASE_WING_BANNERS: readonly BaseWingBannerDef[] = [
  { wing: 1, x: 720, width: 280, title: 'ALA 1 · ABRIGO INICIAL' },
  { wing: 2, x: 1680, width: 300, title: 'ALA 2 · OFICINA & ARSENAL' },
  { wing: 3, x: 2780, width: 360, title: 'ALA 3 · ALA MÉDICA · DRONE · ARENA' },
];

/** Paletas de iluminação atmosférica por ala (e pulso vermelho-âmbar da Arena). */
export interface BaseLightPalette {
  readonly fixture: number;
  readonly cone: number;
  readonly glow: number;
}

export const BASE_WING_LIGHT_PALETTES: Readonly<Record<BaseWingId, BaseLightPalette>> = {
  1: { fixture: 0xffe2a8, cone: 0xffb347, glow: 0xffc66a },
  2: { fixture: 0xffc48a, cone: 0xff8a3c, glow: 0xe87028 },
  3: { fixture: 0x9ff5ff, cone: 0x38d6e6, glow: 0x4fe0e6 },
};

export const BASE_ARENA_LIGHT_PALETTE: BaseLightPalette = {
  fixture: 0xffcf9a,
  cone: 0xff6a3c,
  glow: 0xff7a3a,
};

export type BaseLightZone = 'shelter' | 'workshop' | 'medical' | 'arena';

export interface BaseCeilingLightDef {
  readonly id: string;
  readonly wing: BaseWingId;
  readonly zone: BaseLightZone;
  readonly x: number;
  readonly y: number;
  readonly fixtureTint: number;
  readonly coneTint: number;
  readonly glowTint: number;
  readonly coneAlpha: number;
  readonly glowAlpha: number;
  /** `true` = pulso lento (portão da Arena, vermelho-âmbar). */
  readonly pulse: boolean;
}

export const BASE_CEILING_FIXTURE_Y = 104;

function ceilingLight(
  id: string,
  wing: BaseWingId,
  zone: BaseLightZone,
  x: number,
  pulse = false,
): BaseCeilingLightDef {
  const palette = zone === 'arena' ? BASE_ARENA_LIGHT_PALETTE : BASE_WING_LIGHT_PALETTES[wing];
  return {
    id,
    wing,
    zone,
    x,
    y: BASE_CEILING_FIXTURE_Y,
    fixtureTint: palette.fixture,
    coneTint: palette.cone,
    glowTint: palette.glow,
    coneAlpha: pulse ? 0.2 : zone === 'medical' ? 0.17 : 0.19,
    glowAlpha: pulse ? 0.22 : 0.18,
    pulse,
  };
}

export const BASE_CEILING_LIGHTS: readonly BaseCeilingLightDef[] = [
  // Ala 1 — âmbar quente e acolhedor.
  ceilingLight('w1-a', 1, 'shelter', 170),
  ceilingLight('w1-b', 1, 'shelter', 450),
  ceilingLight('w1-c', 1, 'shelter', 730),
  ceilingLight('w1-d', 1, 'shelter', 1010),
  // Ala 2 — âmbar-ferrugem / solda industrial.
  ceilingLight('w2-a', 2, 'workshop', 1310),
  ceilingLight('w2-b', 2, 'workshop', 1540),
  ceilingLight('w2-c', 2, 'workshop', 1770),
  ceilingLight('w2-d', 2, 'workshop', 2000),
  // Ala 3 — ciano clínico no Médico/Drone.
  ceilingLight('w3-a', 3, 'medical', 2260),
  ceilingLight('w3-b', 3, 'medical', 2460),
  ceilingLight('w3-c', 3, 'medical', 2660),
  ceilingLight('w3-d', 3, 'medical', 2860),
  // Portão da Arena — pulso vermelho-âmbar.
  ceilingLight('w3-arena-a', 3, 'arena', 3120, true),
  ceilingLight('w3-arena-b', 3, 'arena', 3300, true),
];

/** Poeira flutuante determinística (posições/fases derivadas de seed fixa). */
export interface BaseDustMoteDef {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly phase: number;
  readonly speed: number;
  readonly alpha: number;
  readonly scale: number;
  readonly tint: number;
}

export const BASE_DUST_MOTE_COUNT = 44;

function glowTintForX(x: number): number {
  if (x < 1200) return BASE_WING_LIGHT_PALETTES[1].glow;
  if (x < 2160) return BASE_WING_LIGHT_PALETTES[2].glow;
  if (x < 3020) return BASE_WING_LIGHT_PALETTES[3].glow;
  return BASE_ARENA_LIGHT_PALETTE.glow;
}

export function buildBaseDustMotes(seed = 0x51de63): readonly BaseDustMoteDef[] {
  const rng = mulberry32(seed);
  const motes: BaseDustMoteDef[] = [];
  const xSpan = BASE_WORLD.width - 128;
  const ySpan = BASE_WORLD.floorTop - 240;
  for (let index = 0; index < BASE_DUST_MOTE_COUNT; index += 1) {
    const x = 64 + rng() * xSpan;
    const y = 150 + rng() * ySpan;
    motes.push({
      id: index,
      x,
      y,
      radius: 8 + rng() * 14,
      phase: rng() * Math.PI * 2,
      speed: 0.00045 + rng() * 0.0005,
      alpha: 0.16 + rng() * 0.22,
      scale: 0.24 + rng() * 0.3,
      tint: glowTintForX(x),
    });
  }
  return motes;
}

export const BASE_DUST_MOTES: readonly BaseDustMoteDef[] = buildBaseDustMotes();

/** Set dressing determinístico das 6 plataformas (sem colisão/interação). */
export type BasePlatformDressingKey =
  | 'prop_crate'
  | 'prop_base_ammo_crate'
  | 'prop_sign_industrial';

export interface BasePlatformDressingDef {
  readonly key: BasePlatformDressingKey;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly tint: number;
}

export const BASE_PLATFORM_DRESSING: readonly BasePlatformDressingDef[] = [
  // p1-a (320..800, y=768)
  { key: 'prop_crate', x: 372, y: 768, scale: 0.85, tint: 0xe6d5bb },
  { key: 'prop_sign_industrial', x: 520, y: 780, scale: 1, tint: 0xffe8c0 },
  { key: 'prop_base_ammo_crate', x: 748, y: 768, scale: 0.85, tint: 0xd9d4c4 },
  // p1-b (760..1144, y=600)
  { key: 'prop_base_ammo_crate', x: 796, y: 600, scale: 0.8, tint: 0xd9d4c4 },
  { key: 'prop_sign_industrial', x: 850, y: 612, scale: 1, tint: 0xffe8c0 },
  { key: 'prop_crate', x: 1096, y: 600, scale: 0.8, tint: 0xe6d5bb },
  // p2-a (1280..1760, y=768)
  { key: 'prop_crate', x: 1332, y: 768, scale: 0.85, tint: 0xe6d5bb },
  { key: 'prop_sign_industrial', x: 1500, y: 780, scale: 1, tint: 0xffe8c0 },
  { key: 'prop_base_ammo_crate', x: 1708, y: 768, scale: 0.85, tint: 0xd9d4c4 },
  // p2-b (1720..2104, y=600)
  { key: 'prop_crate', x: 1768, y: 600, scale: 0.8, tint: 0xe6d5bb },
  { key: 'prop_sign_industrial', x: 1830, y: 612, scale: 1, tint: 0xffe8c0 },
  { key: 'prop_base_ammo_crate', x: 2048, y: 600, scale: 0.8, tint: 0xd9d4c4 },
  // p3-a (2240..2720, y=768)
  { key: 'prop_crate', x: 2292, y: 768, scale: 0.85, tint: 0xe6d5bb },
  { key: 'prop_sign_industrial', x: 2460, y: 780, scale: 1, tint: 0xffe8c0 },
  { key: 'prop_base_ammo_crate', x: 2668, y: 768, scale: 0.85, tint: 0xd9d4c4 },
  // p3-b (2680..3064, y=600)
  { key: 'prop_crate', x: 2730, y: 600, scale: 0.8, tint: 0xe6d5bb },
  { key: 'prop_sign_industrial', x: 2790, y: 612, scale: 1, tint: 0xffe8c0 },
  { key: 'prop_base_ammo_crate', x: 3008, y: 600, scale: 0.8, tint: 0xd9d4c4 },
];

/**
 * Dados dos assets P3 (contrato do plano). Usados apenas como fallback
 * geométrico e para origem/escala quando o catálogo ainda não tem a chave;
 * quando a entrada existe no catálogo, `catalogPivotOrigin` e
 * `getCatalogDisplayScale` são a fonte da verdade.
 */
export interface BaseAssetSpec {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly pivot: Point;
  readonly kind: 'tile' | 'platform' | 'bg' | 'prop' | 'npc';
  readonly color: number;
  readonly accent: number;
}

function spec(
  key: string,
  width: number,
  height: number,
  pivot: Point,
  kind: BaseAssetSpec['kind'],
  color: number,
  accent: number,
): BaseAssetSpec {
  return { key, width, height, pivot, kind, color, accent };
}

export const BASE_SCENE_ASSET_SPECS: Readonly<Record<string, BaseAssetSpec>> = {
  tile_base_floor: spec('tile_base_floor', 48, 48, { x: 0, y: 0 }, 'tile', 0x4a3a2a, 0xd9a441),
  tile_base_wall: spec('tile_base_wall', 48, 48, { x: 0, y: 0 }, 'tile', 0x2e241b, 0x8a6a3f),
  tile_base_platform: spec('tile_base_platform', 48, 48, { x: 0, y: 0 }, 'platform', 0x5c4630, 0xd9a441),
  bg_base_bunker: spec('bg_base_bunker', 216, 96, { x: 108, y: 96 }, 'bg', 0x1c1510, 0xd9a441),
  // WP3.3: fundo da Arena de Sobrevivência (fallback local se ausente no catálogo).
  bg_arena_pit: spec('bg_arena_pit', 216, 96, { x: 108, y: 96 }, 'bg', 0x1c1110, 0xe07040),
  prop_base_elevator: spec('prop_base_elevator', 56, 68, { x: 28, y: 68 }, 'prop', 0x3a3026, 0xf2c14e),
  prop_base_weapon_rack: spec('prop_base_weapon_rack', 44, 48, { x: 22, y: 48 }, 'prop', 0x3d3227, 0xd9a441),
  prop_base_med_cabinet: spec('prop_base_med_cabinet', 36, 48, { x: 18, y: 48 }, 'prop', 0x2f3a35, 0x7fd6c2),
  prop_base_ammo_crate: spec('prop_base_ammo_crate', 40, 32, { x: 20, y: 32 }, 'prop', 0x4a3b27, 0xd9a441),
  prop_base_workbench: spec('prop_base_workbench', 52, 40, { x: 26, y: 40 }, 'prop', 0x423327, 0xd9a441),
  prop_base_pet_station: spec('prop_base_pet_station', 40, 42, { x: 20, y: 42 }, 'prop', 0x2b3a3d, 0x4fd1c5),
  prop_arena_gate: spec('prop_arena_gate', 56, 64, { x: 28, y: 64 }, 'prop', 0x3a2b24, 0xe07040),
  npc_trader_idle: spec('npc_trader_idle', 36, 44, { x: 18, y: 44 }, 'npc', 0x4b3d2a, 0xd9a441),
  npc_mechanic_idle: spec('npc_mechanic_idle', 36, 44, { x: 18, y: 44 }, 'npc', 0x3c3e33, 0x9fbf6a),
  npc_medic_idle: spec('npc_medic_idle', 36, 44, { x: 18, y: 44 }, 'npc', 0x34433f, 0x7fd6c2),
  npc_pet_handler_idle: spec('npc_pet_handler_idle', 36, 44, { x: 18, y: 44 }, 'npc', 0x2f3c44, 0x4fd1c5),
  prop_locker: spec('prop_locker', 48, 64, { x: 24, y: 64 }, 'prop', 0x40342a, 0xd9a441),
  // P6.3 — cenário/parallax, iluminação, portas e decoração da Base 2D.
  bg_industrial_arches: spec('bg_industrial_arches', 216, 96, { x: 108, y: 96 }, 'bg', 0x19201f, 0x6b5a44),
  bg_industrial_pipes: spec('bg_industrial_pipes', 216, 96, { x: 108, y: 96 }, 'bg', 0x18201e, 0x5c5244),
  bg_industrial_machinery: spec('bg_industrial_machinery', 216, 96, { x: 108, y: 96 }, 'bg', 0x1a2220, 0x6e5a44),
  prop_terminal: spec('prop_terminal', 36, 40, { x: 18, y: 40 }, 'prop', 0x3d4642, 0x4fd1c5),
  prop_vault_door: spec('prop_vault_door', 48, 96, { x: 24, y: 96 }, 'prop', 0x4a524d, 0x7fd6c2),
  prop_keycard_reader: spec('prop_keycard_reader', 12, 16, { x: 6, y: 16 }, 'prop', 0x49565a, 0x5fe0c0),
  light_fixture_cone: spec('light_fixture_cone', 192, 160, { x: 96, y: 0 }, 'prop', 0xffb347, 0xffe2a8),
  light_glow_soft: spec('light_glow_soft', 128, 128, { x: 64, y: 64 }, 'prop', 0xffd27a, 0xffffff),
  fx_atmosphere_vignette: spec('fx_atmosphere_vignette', 640, 360, { x: 0, y: 0 }, 'bg', 0x040907, 0x14201c),
  fx_dust_mote: spec('fx_dust_mote', 16, 16, { x: 8, y: 8 }, 'prop', 0xd8f5ea, 0xffffff),
  fx_fog_wisp: spec('fx_fog_wisp', 256, 96, { x: 128, y: 48 }, 'prop', 0x8fb8aa, 0xffffff),
  tile_platform_endcap_l: spec('tile_platform_endcap_l', 6, 12, { x: 6, y: 0 }, 'platform', 0x46504a, 0xd9a441),
  tile_platform_endcap_r: spec('tile_platform_endcap_r', 6, 12, { x: 0, y: 0 }, 'platform', 0x46504a, 0xd9a441),
  prop_crate: spec('prop_crate', 48, 48, { x: 24, y: 48 }, 'prop', 0x6b583c, 0xd9a441),
  prop_sign_industrial: spec('prop_sign_industrial', 24, 16, { x: 12, y: 8 }, 'prop', 0x7b6538, 0xf2c14e),
  prop_pipes: spec('prop_pipes', 48, 24, { x: 24, y: 24 }, 'prop', 0x4f433a, 0xd9a441),
  prop_vent_duct: spec('prop_vent_duct', 48, 24, { x: 24, y: 0 }, 'prop', 0x49524e, 0x9fb4ac),
  prop_cables: spec('prop_cables', 48, 24, { x: 24, y: 0 }, 'prop', 0x2f3532, 0xd9a441),
  prop_light_fixture: spec('prop_light_fixture', 48, 12, { x: 24, y: 0 }, 'prop', 0x8eb4a6, 0xf2d08a),
};

export function baseAssetOrigin(specValue: BaseAssetSpec): Point {
  return {
    x: specValue.pivot.x / specValue.width,
    y: specValue.pivot.y / specValue.height,
  };
}

export const BASE_STATIONS: readonly BaseStationDef[] = [
  // Ala 1 — Abrigo Inicial simétrico (x = 48..1190, passo 170 px, spawn x=620):
  // esquerda: elevador esq (120), bancada (290), comerciante (460);
  // direita: stash (780), terminal (950), elevador dir (1120).
  {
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
  },
  {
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
  },
  {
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
  },
  {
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
  },
  {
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
  },
  {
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
  },
  // Ala 2 — Oficina & Arsenal
  {
    id: 'npc_mechanic',
    wing: 2,
    kind: 'npc',
    spriteKey: 'npc_mechanic_idle',
    label: 'MECÂNICO',
    prompt: '[E] MECÂNICO — BANCADA',
    x: 1370,
    y: BASE_WORLD.floorTop,
    action: 'panel',
    panel: 'craft',
  },
  {
    id: 'workbench',
    wing: 2,
    kind: 'prop',
    spriteKey: 'prop_base_workbench',
    label: 'BANCADA',
    prompt: '[E] BANCADA — FABRICAR',
    x: 1600,
    y: BASE_WORLD.floorTop,
    action: 'panel',
    panel: 'craft',
  },
  {
    id: 'weapon_rack',
    wing: 2,
    kind: 'prop',
    spriteKey: 'prop_base_weapon_rack',
    label: 'RACK DE ARMAS',
    prompt: '[E] RACK DE ARMAS — EQUIPAR',
    x: 1840,
    y: BASE_WORLD.floorTop,
    action: 'panel',
    panel: 'stash',
  },
  // Ala 3 — Ala Médica, Doca do Drone & Portão da Arena
  {
    id: 'npc_medic',
    wing: 3,
    kind: 'npc',
    spriteKey: 'npc_medic_idle',
    label: 'MÉDICO',
    prompt: '[E] MÉDICO — ATENDIMENTO',
    x: 2320,
    y: BASE_WORLD.floorTop,
    action: 'panel',
    panel: 'infirmary',
  },
  {
    id: 'med_cabinet',
    wing: 3,
    kind: 'prop',
    spriteKey: 'prop_base_med_cabinet',
    label: 'ARMÁRIO MÉDICO',
    prompt: '[E] ARMÁRIO MÉDICO — ALA MÉDICA',
    x: 2540,
    y: BASE_WORLD.floorTop,
    action: 'panel',
    panel: 'infirmary',
  },
  {
    id: 'npc_pet_handler',
    wing: 3,
    kind: 'npc',
    spriteKey: 'npc_pet_handler_idle',
    label: 'ESPECIALISTA EM DRONES',
    prompt: '[E] ESPECIALISTA — DRONE E ALAS',
    x: 2750,
    y: BASE_WORLD.floorTop,
    action: 'panel',
    panel: 'expansion',
  },
  {
    id: 'pet_station',
    wing: 3,
    kind: 'prop',
    spriteKey: 'prop_base_pet_station',
    label: 'DOCA DO DRONE',
    prompt: '[E] DOCA DO DRONE — COFRE 3×2',
    x: 2950,
    y: BASE_WORLD.floorTop,
    action: 'panel',
    panel: 'expansion',
  },
  {
    id: 'arena_gate',
    wing: 3,
    kind: 'prop',
    spriteKey: 'prop_arena_gate',
    label: 'PORTÃO DA ARENA',
    prompt: '[E] PORTÃO DA ARENA — ACESSAR',
    x: 3170,
    y: BASE_WORLD.floorTop,
    action: 'arenaGate',
    panel: null,
  },
];

/** Estações/NPCs visíveis para as alas atualmente desbloqueadas. */
export function resolveBaseStations(
  wings: BaseWings | null | undefined,
): readonly BaseStationDef[] {
  return BASE_STATIONS.filter((station) => isWingUnlocked(wings, station.wing));
}

export interface BaseNearestStation {
  readonly station: BaseStationDef;
  readonly distance: number;
}

/**
 * Estação mais próxima dentro do alcance. Recebe a posição dos pés/centro do
 * operador e devolve `null` quando nenhuma está no raio.
 */
export function findNearestStation(
  player: Point,
  stations: readonly BaseStationDef[],
  rangePx: number = BASE_INTERACTION_RANGE_PX,
): BaseStationDef | null {
  const limit = Number.isFinite(rangePx) && rangePx > 0 ? rangePx : BASE_INTERACTION_RANGE_PX;
  let nearest: BaseNearestStation | null = null;

  for (const station of stations) {
    // A base do sprite fica no piso; mede-se a partir do centro do sprite para
    // que o jogador possa interagir em pé ao lado (mesma altura do piso).
    const centerY = station.y - 24;
    const dx = player.x - station.x;
    const dy = player.y - centerY;
    const distance = Math.hypot(dx, dy);
    if (distance > limit) {
      continue;
    }
    if (!nearest || distance < nearest.distance) {
      nearest = { station, distance };
    }
  }

  return nearest?.station ?? null;
}

/* -------------------------------------------------------------------------- */
/* Atalhos rápidos do HUD/BaseScene                                           */
/* -------------------------------------------------------------------------- */

export type BaseShortcutKey = 'T';

export type BaseShortcutIntent =
  | { readonly type: 'panel'; readonly panel: BasePanelId }
  | { readonly type: 'skillTree' };

export interface BaseShortcutDef {
  readonly key: BaseShortcutKey;
  readonly label: string;
  readonly description: string;
  readonly intent: BaseShortcutIntent;
}

/**
 * Atalho global restante na Base 2D. Painéis de totem são acessados apenas
 * caminhando até a estação e pressionando `E`; `Esc` fecha o topo aberto.
 */
export const BASE_SHORTCUTS: readonly BaseShortcutDef[] = [
  {
    key: 'T',
    label: 'TALENTOS',
    description: 'Abrir a Árvore de Talentos.',
    intent: { type: 'skillTree' },
  },
];

export function resolveBaseShortcut(key: string): BaseShortcutDef | null {
  const normalized = key.trim().toUpperCase();
  return BASE_SHORTCUTS.find((shortcut) => shortcut.key === normalized) ?? null;
}

/** Painel/estado resultante de um atalho de teclado (testável sem Phaser). */
export function applyShortcutIntent(
  key: string,
  currentPanel: BasePanelId | null = null,
): { readonly kind: 'panel'; readonly panel: BasePanelId } | { readonly kind: 'skillTree' } | null {
  const shortcut = resolveBaseShortcut(key);
  if (!shortcut) {
    return null;
  }
  void currentPanel;
  if (shortcut.intent.type === 'skillTree') {
    return { kind: 'skillTree' };
  }
  return { kind: 'panel', panel: shortcut.intent.panel };
}
