import type Phaser from 'phaser';
import type { Point } from '../../../shared/assets';

/**
 * Visuais procedurais das armas que ainda não têm chave de catálogo.
 *
 * Convenções (espaço local da mão, em px de mundo):
 * - a empunhadura (`grip`) fica em `(0, 0)`;
 * - `+X` aponta para o cano/muzzle;
 * - `−Y` aponta para cima;
 * - a mira (`muzzle`) é o ponto de origem dos projéteis e do muzzle flash.
 *
 * Dimensões proporcionais ao operador de 114 px. Quando o Antigravity entregar
 * os PNGs, estes desenhos são substituídos sem mudar os contratos do jogo.
 */
export interface WeaponShape {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: number;
}

/** Sockets locais dos placeholders procedurais (grip na origem). */
export interface ProceduralWeaponSockets {
  readonly foregrip?: Point;
  readonly stock?: Point;
  readonly optic?: Point;
  readonly underbarrel?: Point;
  readonly magazine?: Point;
}

export interface ProceduralWeaponSpec {
  readonly id: string;
  readonly muzzle: Point;
  readonly shapes: readonly WeaponShape[];
  readonly sockets?: ProceduralWeaponSockets;
}

const BODY = 0x7b8274;
const BODY_DARK = 0x565d51;
const METAL = 0x9aa08f;
const OUTLINE = 0x2c332c;

/** Duração do flash em ms; curto o bastante para leitura em 60 FPS. */
export const MUZZLE_FLASH_DURATION_MS = 60;

export const PROCEDURAL_WEAPON_SPECS = {
  weapon_pistol: {
    id: 'weapon_pistol',
    muzzle: { x: 25, y: -10.5 },
    shapes: [
      { x: -3, y: -3, width: 5, height: 12, color: BODY_DARK },
      { x: -4, y: -10, width: 23, height: 8, color: BODY },
      { x: -4, y: -15, width: 26, height: 5, color: METAL },
      { x: 19, y: -12, width: 6, height: 3, color: METAL },
      { x: 2, y: -3, width: 6, height: 2, color: BODY_DARK },
    ],
    sockets: {
      optic: { x: 2, y: -15 },
      magazine: { x: 1, y: -3 },
    },
  },
  weapon_smg: {
    id: 'weapon_smg',
    muzzle: { x: 27, y: -6 },
    shapes: [
      { x: -14, y: -10, width: 6, height: 4, color: BODY_DARK },
      { x: -10, y: -11, width: 22, height: 8, color: BODY },
      { x: -10, y: -14, width: 16, height: 3, color: METAL },
      { x: 12, y: -9, width: 15, height: 4, color: METAL },
      { x: 2, y: -3, width: 5, height: 10, color: BODY_DARK },
      { x: 7, y: -4, width: 5, height: 11, color: BODY_DARK },
      { x: 10, y: -3, width: 10, height: 3, color: BODY_DARK },
    ],
    sockets: {
      foregrip: { x: 16, y: -4 },
      underbarrel: { x: 16, y: -4 },
      stock: { x: -13, y: -8 },
      optic: { x: 0, y: -14 },
      magazine: { x: 9, y: -4 },
    },
  },
  weapon_shotgun: {
    id: 'weapon_shotgun',
    muzzle: { x: 51, y: -10.5 },
    shapes: [
      { x: -14, y: -10, width: 12, height: 7, color: BODY_DARK },
      { x: -3, y: -11, width: 14, height: 9, color: BODY },
      { x: 10, y: -13, width: 41, height: 5, color: METAL },
      { x: 20, y: -6, width: 13, height: 5, color: BODY_DARK },
      { x: -2, y: -2, width: 5, height: 11, color: BODY_DARK },
    ],
    sockets: {
      foregrip: { x: 21, y: -5 },
      underbarrel: { x: 21, y: -5 },
      stock: { x: -13, y: -7 },
      optic: { x: 0, y: -15 },
      magazine: { x: 4, y: -4 },
    },
  },
  weapon_carbine: {
    id: 'weapon_carbine',
    muzzle: { x: 39, y: -7 },
    shapes: [
      { x: -15, y: -9, width: 10, height: 6, color: BODY_DARK },
      { x: -5, y: -10, width: 16, height: 8, color: BODY },
      { x: 11, y: -10, width: 25, height: 4, color: METAL },
      { x: 28, y: -11, width: 10, height: 6, color: BODY_DARK },
      { x: -2, y: -2, width: 5, height: 11, color: BODY_DARK },
      { x: 4, y: -3, width: 6, height: 11, color: BODY_DARK },
    ],
    sockets: {
      foregrip: { x: 22, y: -6 },
      underbarrel: { x: 22, y: -6 },
      stock: { x: -14, y: -6 },
      optic: { x: 3, y: -10 },
      magazine: { x: 7, y: -3 },
    },
  },
  weapon_rifle: {
    id: 'weapon_rifle',
    muzzle: { x: 45, y: -7 },
    shapes: [
      { x: -16, y: -10, width: 11, height: 7, color: BODY_DARK },
      { x: -5, y: -11, width: 18, height: 9, color: BODY },
      { x: 13, y: -11, width: 30, height: 4, color: METAL },
      { x: 32, y: -12, width: 11, height: 6, color: BODY_DARK },
      { x: -2, y: -2, width: 5, height: 11, color: BODY_DARK },
      { x: 5, y: -2, width: 7, height: 14, color: BODY_DARK },
      { x: 18, y: -7, width: 12, height: 4, color: BODY_DARK },
    ],
    sockets: {
      foregrip: { x: 24, y: -6 },
      underbarrel: { x: 24, y: -6 },
      stock: { x: -15, y: -6 },
      optic: { x: 4, y: -11 },
      magazine: { x: 8, y: -2 },
    },
  },
  weapon_sniper: {
    id: 'weapon_sniper',
    muzzle: { x: 55, y: -6 },
    shapes: [
      { x: -17, y: -10, width: 13, height: 7, color: BODY_DARK },
      { x: -4, y: -11, width: 18, height: 8, color: BODY },
      { x: 14, y: -9, width: 40, height: 3, color: METAL },
      { x: 6, y: -16, width: 12, height: 4, color: BODY_DARK },
      { x: 18, y: -17, width: 18, height: 3, color: METAL },
      { x: -1, y: -3, width: 5, height: 11, color: BODY_DARK },
      { x: 6, y: -3, width: 7, height: 12, color: BODY_DARK },
    ],
    sockets: {
      foregrip: { x: 30, y: -5 },
      underbarrel: { x: 30, y: -5 },
      stock: { x: -16, y: -6 },
      optic: { x: 8, y: -16 },
      magazine: { x: 9, y: -3 },
    },
  },
  weapon_grenade_launcher: {
    id: 'weapon_grenade_launcher',
    muzzle: { x: 37, y: -8 },
    shapes: [
      { x: -15, y: -9, width: 10, height: 8, color: BODY_DARK },
      { x: -6, y: -12, width: 14, height: 12, color: BODY },
      { x: 8, y: -12, width: 29, height: 10, color: BODY_DARK },
      { x: 10, y: -14, width: 22, height: 3, color: METAL },
      { x: -2, y: 0, width: 5, height: 11, color: BODY_DARK },
      { x: 14, y: 0, width: 6, height: 10, color: BODY_DARK },
      { x: 5, y: -7, width: 10, height: 6, color: METAL },
    ],
    sockets: {
      foregrip: { x: 18, y: 0 },
      underbarrel: { x: 18, y: 0 },
      stock: { x: -14, y: -5 },
      optic: { x: 4, y: -14 },
      magazine: { x: 5, y: 0 },
    },
  },
} as const satisfies Readonly<Record<string, ProceduralWeaponSpec>>;

/** Resolve o desenho procedural de uma arma; `null` quando não há spec. */
export function getProceduralWeaponSpec(defId: string): ProceduralWeaponSpec | null {
  return Object.hasOwn(PROCEDURAL_WEAPON_SPECS, defId)
    ? PROCEDURAL_WEAPON_SPECS[defId as keyof typeof PROCEDURAL_WEAPON_SPECS]
    : null;
}

/** Desenha o placeholder da arma; a origem local é a empunhadura. */
export function drawProceduralWeapon(
  graphics: Phaser.GameObjects.Graphics,
  spec: ProceduralWeaponSpec,
): void {
  graphics.clear();
  graphics.lineStyle(1, OUTLINE, 0.9);

  for (const shape of spec.shapes) {
    graphics.fillStyle(shape.color, 1);
    graphics.fillRect(shape.x, shape.y, shape.width, shape.height);
    graphics.strokeRect(shape.x, shape.y, shape.width, shape.height);
  }
}

/**
 * Desenha o muzzle flash na origem local do Graphics. O chamador posiciona o
 * Graphics no ponto do muzzle e controla alpha/visibilidade.
 */
export function drawMuzzleFlash(graphics: Phaser.GameObjects.Graphics): void {
  graphics.clear();
  graphics.fillStyle(0xffd27a, 0.92);
  graphics.fillTriangle(0, -3, 15, 0, 0, 3);
  graphics.fillStyle(0xfff3c4, 0.98);
  graphics.fillCircle(3, 0, 2.5);
}
