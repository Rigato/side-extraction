/**
 * Iluminação da raid (v0.4/D2) — camada de Phaser, SEM importar a cena.
 *
 * A cena é injetada no construtor; este sistema só a usa para criar objetos e
 * ler a câmera. Não há PNG novo: o overlay é um `RenderTexture` de tela cheia,
 * preenchido com escuridão e com "furos" apagados por um `Graphics` temporário
 * (cone da lanterna + halos). Os emissivos funcionais são desenhados em uma
 * camada acima do overlay (ciano = extração, vermelho = visor, âmbar = tiro/
 * explosão) para não serem escurecidos por ele.
 *
 * API para a Onda 3 (RaidScene):
 *
 * ```ts
 * this.lighting = new LightingSystem(this, {
 *   getOrigin: () => this.player.center,
 *   getAimAngleDeg: () => this.player.aimAngle,
 *   getBlockers: () => this.visionBlockers,
 *   getBeaconPoints: () => this.extractionBeacons,
 *   getVisorPoints: () => this.visibleEnemyEyes,
 * });
 * this.lighting.init();
 * // update(delta) no loop de gameplay; shutdown() no SHUTDOWN/DESTROY.
 * ```
 *
 * `init()` é idempotente e `update()` o chama de forma preguiçosa; `shutdown()`
 * é null-safe e pode ser chamado duas vezes no restart.
 */
import Phaser from 'phaser';
import { gameBus } from '../../shared/gameBus';
import type { Vec2 } from '../../shared/state';
import {
  degreesToRadians,
  isPointVisible,
  type VisionCone,
} from '../../shared/visibilityMath';
import { EMISSIVE_COLORS, LIGHTING_TUNING } from './lightingTuning';
import { raycastDistance, type FogBlocker } from './FogOfWarSystem';

/** Ponto emissivo simples; a cena decide o que representa cada id. */
export interface LightingPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export interface LightingSystemOptions {
  /** Origem da lanterna (centro do jogador). `null` desliga o cone. */
  readonly getOrigin: () => Vec2 | null;
  /** Ângulo da mira em graus (já atualizado pelo AimSystem). */
  readonly getAimAngleDeg: () => number;
  /** Retângulos opacos com tipo efetivo (`visionBlockersFromSector`). */
  readonly getBlockers: () => readonly FogBlocker[];
  /** Beacons ciano de extração. */
  readonly getBeaconPoints?: () => readonly LightingPoint[];
  /** Visores vermelhos (somente inimigos visíveis, se a cena filtrar). */
  readonly getVisorPoints?: () => readonly LightingPoint[];
  /** Viewport em unidades do jogo; default = câmera principal. */
  readonly viewport?: { readonly width: number; readonly height: number };
  readonly depth?: number;
  /** Assina `combat:shot`/`combat:explosion` no barramento (default: sim). */
  readonly subscribeBus?: boolean;
}

interface Flash {
  active: boolean;
  x: number;
  y: number;
  color: number;
  radiusPx: number;
  remainingMs: number;
  totalMs: number;
}

/** Buffer mutável do cone (evita alocação por frame); estrutural = VisionCone. */
interface MutableCone {
  angleDeg: number;
  halfAngleDeg: number;
  rangePx: number;
}

const EMPTY_POINTS: readonly LightingPoint[] = [];

function clampMs(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(value, 100)) : 0;
}

/**
 * Sistema de luz: construtor apenas guarda providers; `init()` cria os
 * objetos Phaser. Nenhuma cena é importada e nenhum módulo de `src/ui` é
 * referenciado.
 */
export class LightingSystem {
  private readonly scene: Phaser.Scene;
  private readonly options: LightingSystemOptions;
  private readonly depth: number;
  private readonly width: number;
  private readonly height: number;
  private readonly subscribeBus: boolean;

  private overlay: Phaser.GameObjects.RenderTexture | null = null;
  private lightGraphics: Phaser.GameObjects.Graphics | null = null;
  /** Logo frio/esverdeado abaixo do overlay (25% da paleta 70/25/5). */
  private ambientTint: Phaser.GameObjects.Graphics | null = null;
  private emissiveGraphics: Phaser.GameObjects.Graphics | null = null;
  private readonly eraseTargets: Phaser.GameObjects.Graphics[] = [];

  private readonly coneWorld: Phaser.Geom.Point[] = [];
  private readonly coneScreen: Phaser.Geom.Point[] = [];
  private readonly coneCoreScreen: Phaser.Geom.Point[] = [];
  private readonly screenScratch = new Phaser.Geom.Point(0, 0);
  private readonly originScratch = new Phaser.Geom.Point(0, 0);
  private readonly cone: MutableCone = {
    angleDeg: 0,
    halfAngleDeg: LIGHTING_TUNING.coneHalfAngleDeg,
    rangePx: LIGHTING_TUNING.coneRangePx,
  };

  private readonly flashes: Flash[] = [];
  private readonly unsubscribers: Array<() => void> = [];

  private elapsedMs = 0;
  private pulseMs = 0;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private lastAimDeg = Number.NaN;
  private dirty = true;
  private origin: Vec2 | null = null;
  /** Providers são lidos uma vez por frame (evita arrays novos por desenho). */
  private beacons: readonly LightingPoint[] = EMPTY_POINTS;
  private visors: readonly LightingPoint[] = EMPTY_POINTS;
  private initialized = false;
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: LightingSystemOptions) {
    this.scene = scene;
    this.options = options;
    this.depth = options.depth ?? LIGHTING_TUNING.depth;
    this.width = Math.max(1, options.viewport?.width ?? scene.cameras.main.width);
    this.height = Math.max(1, options.viewport?.height ?? scene.cameras.main.height);
    this.subscribeBus = options.subscribeBus ?? true;
  }

  /** Cria os objetos uma única vez; seguro chamar de novo após restart. */
  init(): void {
    if (this.initialized || this.destroyed) {
      return;
    }

    this.overlay = this.scene.add
      .renderTexture(0, 0, this.width, this.height)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(this.depth);

    // O Graphics é apagado da tela normal, mas `erase([graphics])` desenha
    // objetos mesmo com `visible=false` (o array ignora `willRender`).
    this.lightGraphics = this.scene.add.graphics().setVisible(false);
    this.ambientTint = this.scene.add.graphics().setDepth(this.depth - 1);
    this.emissiveGraphics = this.scene.add.graphics().setDepth(this.depth + 1);
    this.eraseTargets.push(this.lightGraphics);

    const length = LIGHTING_TUNING.coneRayCount + 2;
    for (let i = 0; i < length; i += 1) {
      this.coneWorld.push(new Phaser.Geom.Point(0, 0));
      this.coneScreen.push(new Phaser.Geom.Point(0, 0));
      this.coneCoreScreen.push(new Phaser.Geom.Point(0, 0));
    }

    for (let i = 0; i < LIGHTING_TUNING.maxFlashes; i += 1) {
      this.flashes.push({
        active: false,
        x: 0,
        y: 0,
        color: EMISSIVE_COLORS.amber,
        radiusPx: 0,
        remainingMs: 0,
        totalMs: 1,
      });
    }

    if (this.subscribeBus) {
      this.unsubscribers.push(
        gameBus.on('combat:shot', (shot) => {
          this.flashShot(
            shot.x,
            shot.y,
            shot.faction === 'player' ? EMISSIVE_COLORS.amber : EMISSIVE_COLORS.red,
          );
        }),
        gameBus.on('combat:explosion', (explosion) => {
          this.flashExplosion(explosion.x, explosion.y, explosion.radiusPx);
        }),
      );
    }

    this.initialized = true;
  }

  /**
   * Redesenha o overlay. `deltaMs` também move os pulsos/flash; a geometria do
   * cone é recomputada no máximo a cada `coneRecomputeIntervalMs`.
   */
  update(deltaMs: number): void {
    this.init();

    const overlay = this.overlay;
    const lights = this.lightGraphics;
    const tint = this.ambientTint;
    const emissives = this.emissiveGraphics;
    if (!overlay || !lights || !tint || !emissives || this.destroyed) {
      return;
    }

    const delta = clampMs(deltaMs);
    this.elapsedMs += delta;
    this.pulseMs = (this.pulseMs + delta) % LIGHTING_TUNING.emissivePulseMs;

    for (const flash of this.flashes) {
      if (!flash.active) {
        continue;
      }
      flash.remainingMs -= delta;
      if (flash.remainingMs <= 0) {
        flash.active = false;
      }
    }

    const origin = this.options.getOrigin();
    const aimDeg = this.options.getAimAngleDeg();
    this.origin = origin;
    this.beacons = this.options.getBeaconPoints?.() ?? EMPTY_POINTS;
    this.visors = this.options.getVisorPoints?.() ?? EMPTY_POINTS;

    const hasOrigin = origin !== null && Number.isFinite(aimDeg);
    if (hasOrigin) {
      const moved =
        !Number.isFinite(this.lastX) ||
        Math.hypot(origin.x - this.lastX, origin.y - this.lastY) >
          LIGHTING_TUNING.coneMoveEpsilonPx;
      const turned =
        !Number.isFinite(this.lastAimDeg) ||
        Math.abs(shortAngle(aimDeg, this.lastAimDeg)) >
          LIGHTING_TUNING.coneAimEpsilonDeg;

      if (
        this.dirty ||
        moved ||
        turned ||
        this.elapsedMs >= LIGHTING_TUNING.coneRecomputeIntervalMs
      ) {
        this.recomputeCone(origin, aimDeg, this.options.getBlockers());
        this.elapsedMs = 0;
        this.dirty = false;
        this.lastX = origin.x;
        this.lastY = origin.y;
        this.lastAimDeg = aimDeg;
      }
    }

    // Lavagem fria mínima: fica ABAIXO do overlay, então só aparece de fato
    // dentro dos furos de luz (o restante do cenário permanece escuro).
    tint.clear();
    if (hasOrigin) {
      tint.fillStyle(EMISSIVE_COLORS.cold, LIGHTING_TUNING.ambientTintAlpha);
      tint.fillCircle(
        origin.x,
        origin.y,
        LIGHTING_TUNING.ambientGlowRadiusPx * 1.4,
      );
    }

    overlay.clear();
    overlay.fill(LIGHTING_TUNING.darknessColor, LIGHTING_TUNING.darknessAlpha);

    lights.clear();
    if (hasOrigin) {
      this.drawConeHoles(lights, origin);
    }
    this.drawEmitterHoles(lights);
    overlay.erase(this.eraseTargets);

    emissives.clear();
    this.drawEmissives(emissives);
  }

  /** Clarão curto do disparo (âmbar do jogador, vermelho do inimigo). */
  flashShot(x: number, y: number, color: number = EMISSIVE_COLORS.amber): void {
    this.addFlash(
      x,
      y,
      color,
      LIGHTING_TUNING.muzzleFlashRadiusPx,
      LIGHTING_TUNING.muzzleFlashMs,
    );
  }

  /** Clarão âmbar da explosão (consome o evento `combat:explosion`). */
  flashExplosion(x: number, y: number, radiusPx: number): void {
    const radius = Number.isFinite(radiusPx)
      ? Math.max(LIGHTING_TUNING.explosionFlashRadiusPx, radiusPx)
      : LIGHTING_TUNING.explosionFlashRadiusPx;
    this.addFlash(x, y, EMISSIVE_COLORS.amber, radius, LIGHTING_TUNING.explosionFlashMs);
  }

  /** Cone efetivo da lanterna (para testes/ferramentas de depuração). */
  getCone(): VisionCone {
    return { ...this.cone };
  }

  /** Um ponto está iluminado agora? Usa o mesmo cone do `update`. */
  isPointLit(point: Vec2): boolean {
    const origin = this.origin;
    if (!origin || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      return false;
    }
    return isPointVisible(origin, point, this.cone as VisionCone, this.options.getBlockers());
  }

  /** Idempotente e null-safe no SHUTDOWN/DESTROY do restart. */
  shutdown(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers.length = 0;

    this.overlay?.destroy();
    this.overlay = null;
    this.lightGraphics?.destroy();
    this.lightGraphics = null;
    this.ambientTint?.destroy();
    this.ambientTint = null;
    this.emissiveGraphics?.destroy();
    this.emissiveGraphics = null;
    this.eraseTargets.length = 0;
    this.coneWorld.length = 0;
    this.coneScreen.length = 0;
    this.coneCoreScreen.length = 0;
    this.flashes.length = 0;
    this.origin = null;
    this.beacons = EMPTY_POINTS;
    this.visors = EMPTY_POINTS;
  }

  /* ---------------------------------------------------------------------- */

  private addFlash(
    x: number,
    y: number,
    color: number,
    radiusPx: number,
    durationMs: number,
  ): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }

    let slot: Flash | null = null;
    let leastRemaining = Number.POSITIVE_INFINITY;
    for (const flash of this.flashes) {
      if (!flash.active) {
        slot = flash;
        break;
      }
      if (flash.remainingMs < leastRemaining) {
        leastRemaining = flash.remainingMs;
        slot = flash;
      }
    }

    if (!slot) {
      return;
    }

    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.color = color;
    slot.radiusPx = radiusPx;
    slot.totalMs = Math.max(1, durationMs);
    slot.remainingMs = slot.totalMs;
  }

  /** Raycast orçamentado: um polígono por recompute, pontos reaproveitados. */
  private recomputeCone(
    origin: Vec2,
    aimDeg: number,
    blockers: readonly FogBlocker[],
  ): void {
    this.cone.angleDeg = aimDeg;
    this.cone.halfAngleDeg = LIGHTING_TUNING.coneHalfAngleDeg;
    this.cone.rangePx = LIGHTING_TUNING.coneRangePx;

    const count = LIGHTING_TUNING.coneRayCount;
    const half = LIGHTING_TUNING.coneHalfAngleDeg;
    const step = (half * 2) / (count - 1);

    const root = this.coneScreen[0];
    const rootCore = this.coneCoreScreen[0];
    if (root && rootCore) {
      this.worldToScreen(origin.x, origin.y, this.screenScratch);
      root.x = this.screenScratch.x;
      root.y = this.screenScratch.y;
      rootCore.x = root.x;
      rootCore.y = root.y;
    }

    for (let i = 0; i < count; i += 1) {
      const angle = aimDeg - half + i * step;
      const distance = raycastDistance(origin, angle, this.cone.rangePx, blockers);
      const radians = degreesToRadians(angle);
      const world = this.coneWorld[i + 1];
      const screen = this.coneScreen[i + 1];
      const core = this.coneCoreScreen[i + 1];
      if (!world || !screen || !core) {
        continue;
      }

      world.x = origin.x + Math.cos(radians) * distance;
      world.y = origin.y + Math.sin(radians) * distance;
      this.worldToScreen(world.x, world.y, this.screenScratch);
      screen.x = this.screenScratch.x;
      screen.y = this.screenScratch.y;

      const scale = LIGHTING_TUNING.coneCoreScale;
      core.x = root ? root.x + (screen.x - root.x) * scale : screen.x;
      core.y = root ? root.y + (screen.y - root.y) * scale : screen.y;
    }
  }

  /** Furos do cone: polygon externo + núcleo + halo ambiente do operador. */
  private drawConeHoles(
    graphics: Phaser.GameObjects.Graphics,
    origin: Vec2,
  ): void {
    const endIndex = LIGHTING_TUNING.coneRayCount + 1;
    graphics.fillStyle(0xffffff, LIGHTING_TUNING.coneEdgeAlpha);
    graphics.fillPoints(this.coneScreen, true, false, endIndex);
    graphics.fillStyle(0xffffff, LIGHTING_TUNING.coneCoreAlpha);
    graphics.fillPoints(this.coneCoreScreen, true, false, endIndex);

    this.worldToScreen(origin.x, origin.y, this.originScratch);
    const zoom = this.scene.cameras.main.zoomY;

    graphics.fillStyle(0xffffff, LIGHTING_TUNING.ambientGlowAlpha);
    graphics.fillCircle(
      this.originScratch.x,
      this.originScratch.y,
      LIGHTING_TUNING.ambientGlowRadiusPx * zoom,
    );
    graphics.fillStyle(0xffffff, LIGHTING_TUNING.lanternCoreAlpha);
    graphics.fillCircle(
      this.originScratch.x,
      this.originScratch.y,
      LIGHTING_TUNING.lanternCoreRadiusPx * zoom,
    );
  }

  /** Furos pequenos para emissivos — a luz "vaza" mesmo no escuro total. */
  private drawEmitterHoles(graphics: Phaser.GameObjects.Graphics): void {
    const camera = this.scene.cameras.main;
    const zoom = camera.zoomY;

    for (const beacon of this.beacons) {
      this.worldToScreen(beacon.x, beacon.y, this.screenScratch);
      graphics.fillStyle(0xffffff, LIGHTING_TUNING.beaconHoleAlpha);
      graphics.fillCircle(
        this.screenScratch.x,
        this.screenScratch.y - 48 * zoom,
        LIGHTING_TUNING.beaconGlowRadiusPx * zoom * 0.5,
      );
    }

    for (const visor of this.visors) {
      this.worldToScreen(visor.x, visor.y, this.screenScratch);
      graphics.fillStyle(0xffffff, LIGHTING_TUNING.visorHoleAlpha);
      graphics.fillCircle(
        this.screenScratch.x,
        this.screenScratch.y,
        LIGHTING_TUNING.visorRadiusPx * zoom * 2,
      );
    }

    for (const flash of this.flashes) {
      if (!flash.active) {
        continue;
      }
      this.worldToScreen(flash.x, flash.y, this.screenScratch);
      const ratio = Math.max(0, Math.min(1, flash.remainingMs / flash.totalMs));
      graphics.fillStyle(0xffffff, ratio * 0.85);
      graphics.fillCircle(
        this.screenScratch.x,
        this.screenScratch.y,
        flash.radiusPx * zoom * ratio,
      );
    }
  }

  /** Camada acima do overlay: emissivos não sofrem escurecimento. */
  private drawEmissives(graphics: Phaser.GameObjects.Graphics): void {
    const pulse =
      0.85 +
      0.15 * Math.sin((this.pulseMs / LIGHTING_TUNING.emissivePulseMs) * Math.PI * 2);

    for (const beacon of this.beacons) {
      const x = beacon.x;
      const y = beacon.y - 48;
      const radius = LIGHTING_TUNING.beaconGlowRadiusPx * pulse;
      graphics.fillStyle(EMISSIVE_COLORS.cyan, 0.08);
      graphics.fillCircle(x, y, radius * 1.6);
      graphics.fillStyle(EMISSIVE_COLORS.cyan, 0.22);
      graphics.fillCircle(x, y, radius);
      graphics.fillStyle(EMISSIVE_COLORS.cyanCore, 0.9);
      graphics.fillCircle(x, y, 4);
    }

    for (const visor of this.visors) {
      graphics.fillStyle(EMISSIVE_COLORS.red, 0.2);
      graphics.fillCircle(visor.x, visor.y, LIGHTING_TUNING.visorRadiusPx * 2);
      graphics.fillStyle(EMISSIVE_COLORS.red, 0.95);
      graphics.fillCircle(visor.x, visor.y, LIGHTING_TUNING.visorRadiusPx);
    }

    for (const flash of this.flashes) {
      if (!flash.active) {
        continue;
      }
      const ratio = Math.max(0, Math.min(1, flash.remainingMs / flash.totalMs));
      const radius = flash.radiusPx * (0.4 + 0.6 * ratio);
      graphics.fillStyle(flash.color, 0.08 * ratio);
      graphics.fillCircle(flash.x, flash.y, radius * 1.5);
      graphics.fillStyle(flash.color, 0.25 * ratio);
      graphics.fillCircle(flash.x, flash.y, radius);
      graphics.fillStyle(EMISSIVE_COLORS.cyanCore, 0.6 * ratio);
      graphics.fillCircle(flash.x, flash.y, radius * 0.22);
    }
  }

  /** Converte coordenada de mundo para a textura da tela, sem alocação. */
  private worldToScreen(worldX: number, worldY: number, out: Phaser.Geom.Point): void {
    const camera = this.scene.cameras.main;
    const halfWidth = camera.width / 2;
    const halfHeight = camera.height / 2;
    out.x = (worldX - camera.scrollX - halfWidth) * camera.zoomX + halfWidth + camera.x;
    out.y = (worldY - camera.scrollY - halfHeight) * camera.zoomY + halfHeight + camera.y;
  }
}

/** Diferença angular normalizada em [-180, 180]. */
function shortAngle(a: number, b: number): number {
  let delta = (a - b) % 360;
  if (delta > 180) {
    delta -= 360;
  }
  if (delta < -180) {
    delta += 360;
  }
  return delta;
}
