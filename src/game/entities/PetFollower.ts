/**
 * Pet/Drone "Mula-01" — presença visual do cofre seguro (WP1.4).
 *
 * Um mini-drone industrial que acompanha o operador com suavização. Regras:
 * - SEM collider/física: não empurra o jogador, projéteis e IA o ignoram;
 * - invulnerável (não registra `Damageable` no `CombatSystem`);
 * - sprite `pet_companion_move` enquanto há deslocamento e
 *   `pet_companion_idle` em repouso, com `flipX` pelo facing do operador;
 * - escala/origem lidas do catálogo (`getCatalogDisplayScale` /
 *   `catalogPivotOrigin`, pivot central 12,12 em 24×24 lógicos);
 * - fallback geométrico (drone triangular com LED ciano) quando o PNG não
 *   existe ou a chave está indisponível.
 *
 * A matemática (alvo, hover, suavização, histerese, flip, clamp) vive em
 * `shared/petMath.ts`; esta classe só aplica o resultado no GameObject.
 */
import type Phaser from 'phaser';
import type { AssetCatalog, AssetEntry } from '../../shared/assets';
import {
  PET_MATH,
  PET_SPRITE_KEYS,
  hoverOffsetPx,
  petFlipX,
  petFollowTarget,
  stepPetFollow,
  type PetMotion,
  type PetPoint,
} from '../../shared/petMath';
import type { Facing } from '../../shared/state';
import { catalogPivotOrigin, getCatalogDisplayScale } from '../assets/catalogDisplay';

/** Fonte mínima do jogador (evita acoplar a entidade `Player`). */
export interface PetFollowTargetSource {
  readonly x: number;
  readonly y: number;
  readonly facing: Facing;
}

export interface PetFollowerOptions {
  readonly x: number;
  readonly y: number;
  /** Depth do container; o rig do operador fica em 10. */
  readonly depth?: number;
  readonly facing?: Facing;
}

/** Depth padrão: atrás do operador (rig em 10), à frente do cenário. */
export const PET_FOLLOWER_DEPTH = 9;

function usableEntry(
  scene: Pick<Phaser.Scene, 'textures'>,
  catalog: AssetCatalog | null,
  key: string,
): AssetEntry | null {
  const entry = catalog?.assets[key] ?? null;
  if (!entry || entry.available === false) {
    return null;
  }

  return scene.textures.exists(entry.key) ? entry : null;
}

/**
 * Drone companheiro. Sem corpo físico: apenas um `Container` de leitura.
 */
export class PetFollower {
  private readonly scene: Phaser.Scene;
  private readonly container: Phaser.GameObjects.Container;
  private readonly idleSprite: Phaser.GameObjects.Image | null;
  private readonly moveSprite: Phaser.GameObjects.Image | null;
  private readonly fallback: Phaser.GameObjects.Graphics | null;

  private position: PetPoint;
  private motion: PetMotion = 'idle';
  private elapsedMs = 0;
  private facing: Facing;
  private destroyed = false;

  constructor(
    scene: Phaser.Scene,
    catalog: AssetCatalog | null,
    options: PetFollowerOptions,
  ) {
    this.scene = scene;
    this.position = { x: options.x, y: options.y };
    this.facing = options.facing ?? 1;

    this.container = scene.add
      .container(options.x, options.y)
      .setDepth(options.depth ?? PET_FOLLOWER_DEPTH);

    const idleEntry = usableEntry(scene, catalog, PET_SPRITE_KEYS.idle);
    const moveEntry = usableEntry(scene, catalog, PET_SPRITE_KEYS.move);

    this.idleSprite = idleEntry ? this.createSprite(idleEntry) : null;
    this.moveSprite = moveEntry ? this.createSprite(moveEntry) : null;

    // Fallback geométrico só quando NENHUM frame do catálogo está utilizável.
    this.fallback =
      this.idleSprite || this.moveSprite ? null : this.createFallbackGlyph();

    if (this.idleSprite) {
      this.idleSprite.setVisible(true);
    }
    if (this.moveSprite) {
      this.moveSprite.setVisible(false);
    }

    this.applyFacing();
  }

  /** Posição lógica do drone (centro), sem o offset de hover. */
  getPosition(): PetPoint {
    return { x: this.position.x, y: this.position.y };
  }

  getMotion(): PetMotion {
    return this.motion;
  }

  /**
   * Passo do loop. `deltaMs` é o delta do frame; o alvo deriva do operador
   * (posição + facing). Não altera física, FoW, IA nem RNG.
   */
  update(deltaMs: number, player: PetFollowTargetSource): void {
    if (this.destroyed) {
      return;
    }

    this.elapsedMs += Math.max(0, Number.isFinite(deltaMs) ? deltaMs : 0);
    this.facing = player.facing;

    const target = petFollowTarget(
      { x: player.x, y: player.y },
      player.facing,
    );
    const step = stepPetFollow(this.position, target, deltaMs, {
      previousMotion: this.motion,
    });

    this.position = { x: step.x, y: step.y };
    this.motion = step.motion;

    const hover = hoverOffsetPx(this.elapsedMs);
    this.container.setPosition(this.position.x, this.position.y + hover);
    this.applyFacing();
    this.applyMotion();
  }

  /** Remove o container e os sprites do catálogo (idempotente). */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.container.destroy(true);
  }

  private createSprite(entry: AssetEntry): Phaser.GameObjects.Image {
    const display = getCatalogDisplayScale(this.scene, entry);
    const origin = catalogPivotOrigin(entry);
    const sprite = this.scene.add
      .image(0, 0, entry.key)
      .setOrigin(origin.x, origin.y)
      // O catálogo declara 24×24 lógicos; o PNG 3× entra com escala 1/3.
      .setScale(display.x, display.y)
      .setDepth(0);
    this.container.add(sprite);
    return sprite;
  }

  /**
   * Drone triangular mínimo legível na escuridão: casco, braços e LED ciano.
   * Desenhado em coordenadas locais (centro do pivot) para herdar o container.
   */
  private createFallbackGlyph(): Phaser.GameObjects.Graphics {
    const glyph = this.scene.add.graphics();
    glyph.fillStyle(0x1b2822, 0.95);
    glyph.lineStyle(1, 0x4fd1c5, 0.85);
    glyph.beginPath();
    glyph.moveTo(0, -8);
    glyph.lineTo(9, 2);
    glyph.lineTo(4, 7);
    glyph.lineTo(-4, 7);
    glyph.lineTo(-9, 2);
    glyph.closePath();
    glyph.fillPath();
    glyph.strokePath();

    // LED ciano (assinatura visual do cofre seguro).
    glyph.fillStyle(0x2dd4bf, 1);
    glyph.fillCircle(0, 0, 2);
    glyph.lineStyle(1, 0x2dd4bf, 0.55);
    glyph.strokeCircle(0, 0, 4.5);

    // Braços/ propulsores curtos.
    glyph.lineStyle(1, 0x4fd1c5, 0.5);
    glyph.strokeRect(-11, -1, 3, 4);
    glyph.strokeRect(8, -1, 3, 4);

    this.container.add(glyph);
    return glyph;
  }

  private applyFacing(): void {
    const flip = petFlipX(this.facing);
    // Sprites nativos olham para a direita: `flipX` acompanha o facing.
    this.idleSprite?.setFlipX(flip);
    this.moveSprite?.setFlipX(flip);
    // O fallback é um Graphics sem flipX próprio; espelha pela escala.
    this.fallback?.setScale(flip ? -1 : 1, 1);
  }

  private applyMotion(): void {
    if (this.idleSprite) {
      // Com apenas UM frame utilizável, ele fica sempre visível (o drone nunca
      // some por falta da arte de movimento).
      this.idleSprite.setVisible(
        this.moveSprite ? this.motion === 'idle' : true,
      );
    }
    if (this.moveSprite) {
      this.moveSprite.setVisible(
        this.idleSprite ? this.motion === 'move' : true,
      );
    }
    if (this.fallback) {
      // Leve inclinação no movimento para diferenciar do repouso sem trocar
      // a arte do fallback (que é estática por design).
      this.fallback.setRotation(this.motion === 'move' ? -0.12 : 0);
    }
  }
}

/** Nome canônico para HUD/lab ("Mula-01"). */
export const PET_COMPANION_NAME = 'MULA-01';

/** Reexporta constantes úteis para QA visual sem duplicar números. */
export const PET_FOLLOWER_MATH = PET_MATH;
