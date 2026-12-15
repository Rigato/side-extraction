/**
 * Medidas e regras puras do collider do operador (px). Módulo sem Phaser, para
 * que a geometria do agachamento e as regras do bloco plataforma sejam cobertas
 * por testes de Node.
 *
 * O collider em pé (24×50) é o mesmo volume físico dos inimigos humanoides
 * (`HUMANOID_COLLIDER` em `enemies/enemyProportions.ts`); só o operador
 * agacha, por isso o `crouchHeight` vive aqui e não no esquema compartilhado
 * dos humanoides.
 *
 * `crouchHeight = 34` (1 bloco de 48 px com 14 px de folga). Numa passagem
 * real de 1 bloco — degrau de 48 px sob teto a 96 px do piso — a faixa de pés
 * que atravessa sem encostar no teto nem no degrau tem largura
 * `gap - crouchHeight` = 14 px. Nos túneis de 96 px sobram 62 px.
 *
 * Nota de diagnóstico (v0.3.1): a "quina" da seed 42 NÃO é um degrau. O tile de
 * parede #22 (sala main-5) ocupa x=144..624, y=1056..1104 e sua base é o mesmo
 * y do topo do "degrau" (1104); o vão é zero para qualquer crouchHeight. O
 * "teto" #76 (base 1056) só cobre x≥624. Ver o relatório do WP-B.
 *
 * v0.4/D1: a parte "bloco plataforma" também vive aqui, ainda sem Phaser. As
 * decisões vêm de `shared/platformMath` (contrato congelado pela Onda 1); este
 * módulo só as traduz para parâmetros do Arcade e para o registro por cena dos
 * corpos one-way usados pelo drop-through.
 */
import {
  PLATFORM_THICKNESS_PX,
  canDropThrough,
  canPassFromBelow,
  collidesVertically,
  isPlatformTile,
} from '../../shared/platformMath';
import type { SectorTileKind } from '../../shared/sector';

export const PLAYER_PHYSICS = {
  width: 24,
  height: 50,
  crouchHeight: 34,
} as const;

/**
 * Altura da faixa visual do bloco plataforma, alinhada ao topo da célula.
 * Alias de `PLATFORM_THICKNESS_PX` (constante canônica em `shared/platformMath`)
 * para manter o nome histórico usado pela montagem e pelos testes.
 */
export const PLATFORM_VISUAL_HEIGHT = PLATFORM_THICKNESS_PX;

/**
 * Janela em que a face superior da plataforma fica desligada para o
 * drop-through (`S` em cima). ~220 ms bastam para cair 48 px a 2200 px/s²;
 * 260 px cobrem a travessia com folga sem liberar a colisão com o piso.
 *
 * O efeito é sempre limitado à plataforma pisada — nunca ao corpo do player
 * inteiro —, então caixas/pisos sólidos não são atravessados acidentalmente.
 */
export const DROP_THROUGH_MS = 260;

/** AABB de um sólido já em coordenadas de mundo. */
export interface PlatformFootprint {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Referência one-way registrada pela montagem da raid. `setTopCollision`
 * desliga/religa somente a face superior do corpo Arcade da plataforma; o
 * tipo efetivo (`kind`) é o que `platformMath` usa para autorizar o drop.
 */
export interface OneWayPlatform {
  readonly kind: SectorTileKind;
  readonly bounds: PlatformFootprint;
  readonly setTopCollision: (enabled: boolean) => void;
}

/** Flags `checkCollision` aplicáveis a um corpo Arcade (sem Phaser). */
export interface ArcadeCollisionFlags {
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

/**
 * Traduz o contrato `platformMath` para as flags do corpo Arcade.
 *
 * - `up`: a superfície de topo sempre colide (é a superfície de caminhada,
 *   que NÃO muda de altura — a laje fina é só visual);
 * - `down`: desligado só no bloco plataforma, permitindo a subida;
 * - `left`/`right`: desligados na plataforma fina, para não bloquear a
 *   passagem lateral (e para o pêndulo não prender no "lado" da laje).
 *
 * `floor`, `wall`, `fragile` e `vault_door` mantêm as quatro faces ativas.
 */
export function solidCollisionFlags(kind: SectorTileKind): ArcadeCollisionFlags {
  const platform = isPlatformTile(kind);
  return {
    up: collidesVertically(kind, 1),
    down: !canPassFromBelow(kind, -1),
    left: !platform,
    right: !platform,
  };
}

const NO_PLATFORMS: readonly OneWayPlatform[] = [];
const platformsByScene = new WeakMap<object, readonly OneWayPlatform[]>();

/** Registra (ou substitui) as plataformas one-way de uma cena. */
export function registerOneWayPlatforms(
  scene: object,
  platforms: readonly OneWayPlatform[],
): void {
  platformsByScene.set(scene, platforms);
}

/** Plataformas one-way da cena; lista vazia quando a cena não montou nenhuma. */
export function getOneWayPlatforms(scene: object): readonly OneWayPlatform[] {
  return platformsByScene.get(scene) ?? NO_PLATFORMS;
}

/**
 * Encontra a plataforma cuja face superior está sob os pés. `x` é o centro do
 * collider e `feetY` a base; `epsilon` absorte a correção do Arcade no frame
 * da aterrissagem. Só plataformas com `canDropThrough(kind)` são candidatas.
 */
export function findPlatformUnderFeet(
  platforms: readonly OneWayPlatform[],
  x: number,
  feetY: number,
  halfWidth: number,
  epsilon = 3,
): OneWayPlatform | null {
  for (const platform of platforms) {
    if (!canDropThrough(platform.kind)) {
      continue;
    }
    if (x + halfWidth < platform.bounds.left || x - halfWidth > platform.bounds.right) {
      continue;
    }
    if (Math.abs(feetY - platform.bounds.top) <= epsilon) {
      return platform;
    }
  }
  return null;
}
