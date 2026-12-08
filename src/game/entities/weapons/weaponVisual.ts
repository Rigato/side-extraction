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

export interface ProceduralWeaponSpec {
  readonly id: string;
  readonly muzzle: Point;
  readonly shapes: readonly WeaponShape[];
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
  },
} as const satisfies Readonly<Record<string, ProceduralWeaponSpec>>;

/** Resolve o desenho procedural de uma arma; `null` quando não há spec. */
export function getProceduralWeaponSpec(defId: string): ProceduralWeaponSpec | null {
  if (defId === 'weapon_pistol') {
    return PROCEDURAL_WEAPON_SPECS.weapon_pistol;
  }
  if (defId === 'weapon_shotgun') {
    return PROCEDURAL_WEAPON_SPECS.weapon_shotgun;
  }
  return null;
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
