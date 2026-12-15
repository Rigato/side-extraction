/**
 * Iluminação atmosférica v2 da raid — camada de Phaser, SEM importar a cena.
 *
 * Arquitetura (plano `docs/plano-iluminacao-fow-v2.md`, Onda 2):
 * - `darknessRT` e `coneRT` vivem em **1/2 resolução** (`rtScale = 0.5`) e são
 *   exibidos com `setScale(2)`: 4× menos fill-rate e bordas naturalmente
 *   suaves;
 * - o raycast do cone é híbrido (`computeVisibilityConeRays`: raios-base +
 *   vértices dos blockers) e roda a cada 45 ms/4 px/0.8°; a projeção
 *   `worldToRT` acontece TODO frame, então o cone acompanha a câmera sem lag;
 * - `coneRT` estampa `light_mask_cone` e apaga **shadow quads** com
 *   `WALL_PENETRATION_PX = 6` — a face frontal das paredes pega luz;
 * - `coneRT` compõe `light_mask_cone` + `light_beam_volumetric` (ou fallback)
 *   e é exibido em `BlendModes.ADD` acima da escuridão;
 * - `light_mask_radial` abre halo do operador, luminárias, beacons, terminais,
 *   leitores, visores e clarões de tiro/explosão no mesmo batch de erase;
 * - luminárias de teto usam `light_fixture_cone` + `light_glow_soft` com
 *   flicker determinístico; visores usam `light_visor_glow` tingido por facção;
 * - vinheta, névoa rasteira e poeira são pools leves; a poeira fica ABAIXO da
 *   escuridão para só brilhar quando atravessa um facho de luz;
 * - WP4.2: `ambientVisibility` (0..100) ajusta SOMENTE o piso de escuridão e
 *   a lavagem ambiente; cone/feixes/halos/visores mantêm o contraste. O valor
 *   vem de `settingsStore` (ou de `getAmbientVisibility`) e é relido a cada
 *   `update()`, sem recriar RTs/cena.
 *
 * Toda textura `light_*`/`fx_*` tem fallback seguro em `Graphics`: se o PNG
 * faltar, o sistema degrada sem lançar exceção.
 *
 * API para a cena:
 * ```ts
 * this.lighting = new LightingSystem(this, {
 *   getOrigin: () => this.getLanternOrigin(),
 *   getAimAngleDeg: () => this.player.aimAngle,
 *   getBlockers: () => this.visionBlockers,
 *   getBeaconPoints: () => this.beaconPoints,
 *   getVisorPoints: () => this.updateVisorPoints(),
 *   getFixturePoints: () => this.fixturePoints,
 *   getTerminalPoints: () => this.terminalPoints,
 *   getReaderPoints: () => this.readerPoints,
 *   getWispPoints: () => this.wispPoints,
 *   getAnomalyPoints: () => this.anomalies?.getLightPoints() ?? [],
 * });
 * this.lighting.init();
 * // update(delta) no loop de gameplay; shutdown() no SHUTDOWN/DESTROY.
 * ```
 */
import Phaser from 'phaser';
import {
  AMBIENT_VISIBILITY_DEFAULT,
  ambientLightFactor,
  clampAmbientVisibility,
} from '../../shared/ambientLightingMath';
import { gameBus } from '../../shared/gameBus';
import { settingsStore } from '../../shared/settings';
import type { Vec2 } from '../../shared/state';
import {
  computeVisibilityConeRays,
  createConeRayBuffer,
  degreesToRadians,
  isPointVisible,
  type ConeRayBuffer,
  type VisionCone,
} from '../../shared/visibilityMath';
import {
  EMISSIVE_COLORS,
  LIGHT_ATMOSPHERE_ASSET_KEYS,
  LIGHTING_TUNING,
  effectiveDarknessAlpha,
  fixtureFlicker,
  hashLightId,
  visorColorForFaction,
  type VisorFaction,
} from './lightingTuning';
import {
  emergencyPulseAlpha,
  normalizeDangerPhase,
  type DangerPhase,
} from '../../shared/dangerPhase';
import { alarmPulseAlpha } from '../../shared/extractionAlarm';
import { silentTriggerPulseAlpha } from '../../shared/silentExtractionMath';
import { raycastDistance, type FogBlocker } from './FogOfWarSystem';

/** Ponto emissivo simples; a cena decide o que representa cada id. */
export interface LightingPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Cor explícita (opcional); sem ela, `faction` decide o visor. */
  readonly color?: number;
  /** Facção do visor: Scavenger âmbar, Corporate vermelho. */
  readonly faction?: VisorFaction;
  /** Multiplicador de intensidade (acompanha o fade do FoW; default 1). */
  readonly alpha?: number;
}

export interface LightingSystemOptions {
  /** Origem da lanterna (muzzle da arma com fallback para `player.eye`). */
  readonly getOrigin: () => Vec2 | null;
  /** Ângulo da mira em graus (já atualizado pelo AimSystem). */
  readonly getAimAngleDeg: () => number;
  /** Retângulos opacos com tipo efetivo (`visionBlockersFromSector`). */
  readonly getBlockers: () => readonly FogBlocker[];
  /** Beacons ciano de extração. */
  readonly getBeaconPoints?: () => readonly LightingPoint[];
  /** Visores dos inimigos visíveis (cor por facção). */
  readonly getVisorPoints?: () => readonly LightingPoint[];
  /** Luminárias fluorescentes de teto (`prop_light_fixture`). */
  readonly getFixturePoints?: () => readonly LightingPoint[];
  /** Terminais (`prop_terminal`). */
  readonly getTerminalPoints?: () => readonly LightingPoint[];
  /** Leitores de keycard (`prop_keycard_reader`). */
  readonly getReaderPoints?: () => readonly LightingPoint[];
  /**
   * WP1.1: pontos de alarme da extração sob pressão. Cada ponto vira uma poça
   * pulsante ciano/âmbar; a cor vem do `color` do ponto (progresso) e a
   * intensidade do `alpha` (fase). Sem provider, nada muda.
   */
  readonly getAlarmPoints?: () => readonly LightingPoint[];
  /**
   * WP4.11: pulso luminoso discreto dos gatilhos secretos da extração
   * silenciosa. Baixo alpha/raio para dar pista sem afetar contraste/FoW.
   */
  readonly getSilentTriggerPoints?: () => readonly LightingPoint[];
  /** Pontos de névoa rasteira (piso de salas/poços). */
  readonly getWispPoints?: () => readonly LightingPoint[];
  /**
   * WP0.3: focos de fogo (barris/óleo). Cada ponto vira uma poça âmbar no
   * `holesRT` e um glow aditivo ACIMA da escuridão. O `alpha` já carrega o
   * pulso oscilante/fade de vida calculado por `fireMath`.
   */
  readonly getFirePoints?: () => readonly LightingPoint[];
  /**
   * WP2.2: pontos das anomalias elétrica/térmica. Cada ponto traz `color`
   * (azul/laranja) e `alpha` já com telegrafia/pulso; sem provider nada muda.
   */
  readonly getAnomalyPoints?: () => readonly LightingPoint[];
  /**
   * WP2.2: brilho tóxico discreto dos Brutões Mutantes. Sem provider nada muda.
   */
  readonly getToxicPoints?: () => readonly LightingPoint[];
  /**
   * WP2.3/C2: pontos dos hazards exclusivos de bioma (água eletrificada ciano,
   * gás tóxico esverdeado, cacos neutro) com `color`/`alpha` já resolvidos.
   */
  readonly getBiomeHazardPoints?: () => readonly LightingPoint[];
  /** Viewport em unidades do jogo; default = câmera principal. */
  readonly viewport?: { readonly width: number; readonly height: number };
  readonly depth?: number;
  /** Assina `combat:shot`/`combat:explosion` no barramento (default: sim). */
  readonly subscribeBus?: boolean;
  /**
   * WP1.2: fase de perigo da raid (1..3). Default 1. A cena entrega um getter
   * para o sistema reagir a flicker/emergência sem conhecer o relógio.
   */
  readonly getDangerPhase?: () => DangerPhase;
  /**
   * WP4.2: visibilidade ambiente (0..100, padrão 40). Default = valor global
   * persistido em `settingsStore`. Lido a cada `update()`, então mudanças em
   * runtime (slider de Configurações) aplicam-se SEM recriar a cena.
   */
  readonly getAmbientVisibility?: () => number;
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

interface DustMote {
  x: number;
  y: number;
  phase: number;
  speed: number;
  alpha: number;
  initialized: boolean;
}

/** Cone mutável reaproveitado (estruturalmente compatível com `VisionCone`). */
interface MutableCone {
  angleDeg: number;
  halfAngleDeg: number;
  rangePx: number;
}

const EMPTY_POINTS: readonly LightingPoint[] = [];
const RADIAL_STAMP_POOL = 72;
const GLOW_POOL = 96;
const VISOR_POOL = 24;
const FIXTURE_CONE_POOL = 24;
const WISP_POOL = 12;
const DUST_POOL = LIGHTING_TUNING.dustMoteCount;

function clampMs(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(value, 100)) : 0;
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function hash01(id: string): number {
  return (hashLightId(id) & 0xffff) / 0xffff;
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
  private readonly rtWidth: number;
  private readonly rtHeight: number;
  private readonly viewScale: number;
  private readonly subscribeBus: boolean;
  private readonly getAmbientVisibility: () => number;

  private darknessRT: Phaser.GameObjects.RenderTexture | null = null;
  /**
   * Máscara cônica composta (light_mask_cone + light_beam_volumetric) com os
   * shadow quads apagados. É exibida em ADD acima da escuridão — o "feixe".
   */
  private coneRT: Phaser.GameObjects.RenderTexture | null = null;
  /** Poças radiais (light_mask_radial) que abrem a escuridão. */
  private holesRT: Phaser.GameObjects.RenderTexture | null = null;
  /**
   * Proxies invisíveis que referenciam a textura das RTs.
   *
   * Nota técnica (Phaser 3.90/WebGL): `darknessRT.erase([outraRT])` é aceito
   * pela API mas NÃO apaga pixels (o capture+blit ignora a RT). Um `Image`
   * apontando para `coneRT.texture`/`holesRT.texture` É desenhado e amostra o
   * conteúdo vivo da RT — então o erase usa os proxies e mantém a composição
   * exata cone − sombras + poças.
   */
  private coneEraseImage: Phaser.GameObjects.Image | null = null;
  private holesEraseImage: Phaser.GameObjects.Image | null = null;

  private coneMaskStamp: Phaser.GameObjects.Image | null = null;
  private beamStamp: Phaser.GameObjects.Image | null = null;
  private radialStamps: Phaser.GameObjects.Image[] = [];
  private readonly activeRadialStamps: Phaser.GameObjects.Image[] = [];
  private radialFallback: Phaser.GameObjects.Graphics | null = null;
  private shadowGraphics: Phaser.GameObjects.Graphics | null = null;
  private coneFallback: Phaser.GameObjects.Graphics | null = null;

  private ambientTint: Phaser.GameObjects.Graphics | null = null;
  private emissiveGraphics: Phaser.GameObjects.Graphics | null = null;
  private glowPool: Phaser.GameObjects.Image[] = [];
  private visorPool: Phaser.GameObjects.Image[] = [];
  private fixtureConePool: Phaser.GameObjects.Image[] = [];
  private fixtureFallback: Phaser.GameObjects.Graphics | null = null;
  private wispPool: Phaser.GameObjects.Image[] = [];
  private wispFallback: Phaser.GameObjects.Graphics | null = null;
  private dustPool: Phaser.GameObjects.Image[] = [];
  private dustFallback: Phaser.GameObjects.Graphics | null = null;
  private vignette: Phaser.GameObjects.Image | null = null;
  private vignetteFallback: Phaser.GameObjects.Graphics | null = null;
  /** WP1.2: lavagem de emergência vermelho/âmbar acima da escuridão. */
  private emergencyOverlay: Phaser.GameObjects.Graphics | null = null;

  private readonly rayBuffer: ConeRayBuffer = createConeRayBuffer(
    LIGHTING_TUNING.maxConeRays,
  );
  private readonly originRT = new Phaser.Geom.Point(0, 0);
  private readonly scratchRT = new Phaser.Geom.Point(0, 0);
  private readonly cone: MutableCone = {
    angleDeg: 0,
    halfAngleDeg: LIGHTING_TUNING.coneHalfAngleDeg,
    rangePx: LIGHTING_TUNING.coneRangePx,
  };

  private readonly flashes: Flash[] = [];
  private readonly dust: DustMote[] = [];
  private readonly unsubscribers: Array<() => void> = [];

  private elapsedMs = 0;
  private pulseMs = 0;
  /**
   * Relógio monotônico do sistema (flicker e emergência). Diferente de
   * `elapsedMs`, NÃO é zerado pelo orçamento do raycast do cone.
   */
  private clockMs = 0;
  private dangerPhase: DangerPhase = 1;
  /** WP4.2: visibilidade ambiente já clampada, relida a cada frame. */
  private ambientVisibility: number = AMBIENT_VISIBILITY_DEFAULT;
  /** Cursor compartilhado entre luminárias e emissivos (pool ADD). */
  private glowCursor = 0;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private lastAimDeg = Number.NaN;
  private dirty = true;
  private origin: Vec2 | null = null;
  private beacons: readonly LightingPoint[] = EMPTY_POINTS;
  private visors: readonly LightingPoint[] = EMPTY_POINTS;
  private fixtures: readonly LightingPoint[] = EMPTY_POINTS;
  private terminals: readonly LightingPoint[] = EMPTY_POINTS;
  private readers: readonly LightingPoint[] = EMPTY_POINTS;
  private alarms: readonly LightingPoint[] = EMPTY_POINTS;
  private silentTriggers: readonly LightingPoint[] = EMPTY_POINTS;
  private wisps: readonly LightingPoint[] = EMPTY_POINTS;
  private fires: readonly LightingPoint[] = EMPTY_POINTS;
  private anomalies: readonly LightingPoint[] = EMPTY_POINTS;
  private toxics: readonly LightingPoint[] = EMPTY_POINTS;
  private biomeHazards: readonly LightingPoint[] = EMPTY_POINTS;
  private initialized = false;
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: LightingSystemOptions) {
    this.scene = scene;
    this.options = options;
    this.depth = options.depth ?? LIGHTING_TUNING.depth;
    this.width = Math.max(1, options.viewport?.width ?? scene.cameras.main.width);
    this.height = Math.max(1, options.viewport?.height ?? scene.cameras.main.height);
    this.viewScale = 1 / LIGHTING_TUNING.rtScale;
    this.rtWidth = Math.max(1, Math.ceil(this.width * LIGHTING_TUNING.rtScale));
    this.rtHeight = Math.max(1, Math.ceil(this.height * LIGHTING_TUNING.rtScale));
    this.subscribeBus = options.subscribeBus ?? true;
    this.getAmbientVisibility =
      options.getAmbientVisibility ??
      (() => settingsStore.getSnapshot().ambientVisibility);
  }

  /** Cria os objetos uma única vez; seguro chamar de novo após restart. */
  init(): void {
    if (this.initialized || this.destroyed) {
      return;
    }

    const add = this.scene.add;

    this.darknessRT = this.createRT(this.depth);
    this.coneRT = this.createRT(this.depth + LIGHTING_TUNING.beamDepthOffset)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(LIGHTING_TUNING.beamTint)
      .setAlpha(LIGHTING_TUNING.beamAlpha);
    this.holesRT = this.createRT(this.depth).setVisible(false);

    this.coneEraseImage = add
      .image(0, 0, this.coneRT.texture)
      .setOrigin(0, 0)
      .setVisible(false);
    this.holesEraseImage = add
      .image(0, 0, this.holesRT.texture)
      .setOrigin(0, 0)
      .setVisible(false);

    this.coneMaskStamp = this.createStamp(LIGHT_ATMOSPHERE_ASSET_KEYS.maskCone);
    this.beamStamp = this.createStamp(LIGHT_ATMOSPHERE_ASSET_KEYS.beamVolumetric);
    this.shadowGraphics = add.graphics().setVisible(false);
    this.coneFallback = add.graphics().setVisible(false);

    if (this.scene.textures.exists(LIGHT_ATMOSPHERE_ASSET_KEYS.maskRadial)) {
      for (let index = 0; index < RADIAL_STAMP_POOL; index += 1) {
        this.radialStamps.push(
          add
            .image(0, 0, LIGHT_ATMOSPHERE_ASSET_KEYS.maskRadial)
            .setOrigin(0.5, 0.5)
            .setVisible(false),
        );
      }
    } else {
      this.radialFallback = add.graphics().setVisible(false);
    }

    this.ambientTint = add.graphics().setDepth(this.depth - 1);
    this.emissiveGraphics = add.graphics().setDepth(this.depth + 1);
    this.fixtureFallback = add
      .graphics()
      .setDepth(this.depth + LIGHTING_TUNING.beamDepthOffset + 0.1);
    this.wispFallback = add.graphics().setDepth(this.depth - 0.6);
    this.dustFallback = add.graphics().setDepth(this.depth - 0.4);

    this.glowPool = this.createPool(
      LIGHT_ATMOSPHERE_ASSET_KEYS.glowSoft,
      GLOW_POOL,
      this.depth + 1.1,
    );
    this.visorPool = this.createPool(
      LIGHT_ATMOSPHERE_ASSET_KEYS.visorGlow,
      VISOR_POOL,
      this.depth + 1.2,
    );
    this.fixtureConePool = this.createPool(
      LIGHT_ATMOSPHERE_ASSET_KEYS.fixtureCone,
      FIXTURE_CONE_POOL,
      this.depth + LIGHTING_TUNING.beamDepthOffset + 0.1,
      (image) => image.setOrigin(0.5, 0),
    );
    this.wispPool = this.createPool(
      LIGHT_ATMOSPHERE_ASSET_KEYS.fogWisp,
      WISP_POOL,
      this.depth - 0.6,
      undefined,
      Phaser.BlendModes.ADD,
    );
    this.dustPool = this.createPool(
      LIGHT_ATMOSPHERE_ASSET_KEYS.dustMote,
      DUST_POOL,
      this.depth - 0.4,
      undefined,
      Phaser.BlendModes.ADD,
    );

    this.createVignette();

    // WP1.2: a lavagem de emergência fica ACIMA da escuridão e da vinheta,
    // mas abaixo dos overlays de UI (que vivem no DOM).
    this.emergencyOverlay = add
      .graphics()
      .setScrollFactor(0)
      .setDepth(this.depth + LIGHTING_TUNING.vignetteDepthOffset + 1);

    for (let index = 0; index < LIGHTING_TUNING.maxFlashes; index += 1) {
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

    for (let index = 0; index < DUST_POOL; index += 1) {
      const id = `dust-mote-${index}`;
      this.dust.push({
        x: 0,
        y: 0,
        phase: hash01(id) * Math.PI * 2,
        speed: 0.6 + hash01(`${id}-speed`) * 0.8,
        alpha:
          LIGHTING_TUNING.dustMoteAlphaMin +
          hash01(`${id}-alpha`) *
            (LIGHTING_TUNING.dustMoteAlphaMax - LIGHTING_TUNING.dustMoteAlphaMin),
        initialized: false,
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
   * cone é recomputada no máximo a cada `coneRecomputeIntervalMs`, mas a
   * projeção para o RT roda todo frame (câmera sem lag).
   */
  update(deltaMs: number): void {
    this.init();

    const darkness = this.darknessRT;
    const coneRT = this.coneRT;
    const holesRT = this.holesRT;
    const lights = this.emissiveGraphics;
    if (!darkness || !coneRT || !holesRT || !lights || this.destroyed) {
      return;
    }

    const delta = clampMs(deltaMs);
    this.elapsedMs += delta;
    this.clockMs += delta;
    this.pulseMs = (this.pulseMs + delta) % LIGHTING_TUNING.emissivePulseMs;
    this.dangerPhase = normalizeDangerPhase(this.options.getDangerPhase?.() ?? 1);
    // WP4.2: provider (default settingsStore) relido TODO frame — o slider de
    // Configurações altera o piso de escuridão sem recriar a cena/RenderTextures.
    this.ambientVisibility = clampAmbientVisibility(this.getAmbientVisibility());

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
    this.fixtures = this.options.getFixturePoints?.() ?? EMPTY_POINTS;
    this.terminals = this.options.getTerminalPoints?.() ?? EMPTY_POINTS;
    this.readers = this.options.getReaderPoints?.() ?? EMPTY_POINTS;
    this.alarms = this.options.getAlarmPoints?.() ?? EMPTY_POINTS;
    this.silentTriggers =
      this.options.getSilentTriggerPoints?.() ?? EMPTY_POINTS;
    this.wisps = this.options.getWispPoints?.() ?? EMPTY_POINTS;
    this.fires = this.options.getFirePoints?.() ?? EMPTY_POINTS;
    this.anomalies = this.options.getAnomalyPoints?.() ?? EMPTY_POINTS;
    this.toxics = this.options.getToxicPoints?.() ?? EMPTY_POINTS;
    this.biomeHazards = this.options.getBiomeHazardPoints?.() ?? EMPTY_POINTS;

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

    // Passthrough da escuridão + abertura por cone e poças radiais.
    darkness.clear();
    darkness.fill(
      LIGHTING_TUNING.darknessColor,
      effectiveDarknessAlpha(this.ambientVisibility, this.dangerPhase),
    );
    this.renderCone(origin, aimDeg);
    this.renderHoles(origin);
    this.eraseDarkness(darkness);

    // Emissivos e atmosfera ficam ACIMA da escuridão (exceto poeira/névoa,
    // que ficam abaixo para só aparecerem dentro dos fachos).
    lights.clear();
    this.renderFixtureLights();
    this.renderEmissives();
    this.renderAmbientTint(origin);
    this.renderWisps();
    this.renderDust(delta);
    this.renderEmergencyOverlay();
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
    return isPointVisible(origin, point, this.cone, this.options.getBlockers());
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

    this.darknessRT?.destroy();
    this.darknessRT = null;
    this.coneRT?.destroy();
    this.coneRT = null;
    this.holesRT?.destroy();
    this.holesRT = null;
    this.coneEraseImage?.destroy();
    this.coneEraseImage = null;
    this.holesEraseImage?.destroy();
    this.holesEraseImage = null;

    this.coneMaskStamp?.destroy();
    this.coneMaskStamp = null;
    this.beamStamp?.destroy();
    this.beamStamp = null;
    for (const stamp of this.radialStamps) {
      stamp.destroy();
    }
    this.radialStamps = [];
    this.activeRadialStamps.length = 0;
    this.radialFallback?.destroy();
    this.radialFallback = null;
    this.shadowGraphics?.destroy();
    this.shadowGraphics = null;
    this.coneFallback?.destroy();
    this.coneFallback = null;
    this.ambientTint?.destroy();
    this.ambientTint = null;
    this.emissiveGraphics?.destroy();
    this.emissiveGraphics = null;

    for (const image of [
      ...this.glowPool,
      ...this.visorPool,
      ...this.fixtureConePool,
      ...this.wispPool,
      ...this.dustPool,
    ]) {
      image.destroy();
    }
    this.glowPool = [];
    this.visorPool = [];
    this.fixtureConePool = [];
    this.wispPool = [];
    this.dustPool = [];
    this.fixtureFallback?.destroy();
    this.fixtureFallback = null;
    this.wispFallback?.destroy();
    this.wispFallback = null;
    this.dustFallback?.destroy();
    this.dustFallback = null;
    this.vignette?.destroy();
    this.vignette = null;
    this.vignetteFallback?.destroy();
    this.vignetteFallback = null;
    this.emergencyOverlay?.destroy();
    this.emergencyOverlay = null;

    this.flashes.length = 0;
    this.dust.length = 0;
    this.rayBuffer.angles.length = 0;
    this.rayBuffer.distances.length = 0;
    this.rayBuffer.count = 0;
    this.origin = null;
    this.beacons = EMPTY_POINTS;
    this.visors = EMPTY_POINTS;
    this.fixtures = EMPTY_POINTS;
    this.terminals = EMPTY_POINTS;
    this.readers = EMPTY_POINTS;
    this.alarms = EMPTY_POINTS;
    this.silentTriggers = EMPTY_POINTS;
    this.wisps = EMPTY_POINTS;
    this.fires = EMPTY_POINTS;
    this.anomalies = EMPTY_POINTS;
    this.toxics = EMPTY_POINTS;
    this.biomeHazards = EMPTY_POINTS;
  }

  /* ---------------------------------------------------------------------- */

  private biomeHazardLightRadius(color: number | undefined): number {
    if (color === LIGHTING_TUNING.biomeHazardGasTint) {
      return LIGHTING_TUNING.biomeHazardGasLightRadiusPx;
    }
    if (color === LIGHTING_TUNING.biomeHazardGlassTint) {
      return LIGHTING_TUNING.biomeHazardGlassLightRadiusPx;
    }
    return LIGHTING_TUNING.biomeHazardWaterLightRadiusPx;
  }

  private createRT(depth: number): Phaser.GameObjects.RenderTexture {
    return this.scene.add
      .renderTexture(0, 0, this.rtWidth, this.rtHeight)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setScale(this.viewScale)
      .setDepth(depth);
  }

  private createStamp(key: string): Phaser.GameObjects.Image | null {
    if (!this.scene.textures.exists(key)) {
      return null;
    }
    return this.scene.add.image(0, 0, key).setOrigin(0, 0.5).setVisible(false);
  }

  private createPool(
    key: string,
    count: number,
    depth: number,
    configure?: (image: Phaser.GameObjects.Image) => void,
    blendMode: Phaser.BlendModes = Phaser.BlendModes.ADD,
  ): Phaser.GameObjects.Image[] {
    if (!this.scene.textures.exists(key)) {
      return [];
    }

    const pool: Phaser.GameObjects.Image[] = [];
    for (let index = 0; index < count; index += 1) {
      const image = this.scene.add
        .image(0, 0, key)
        .setOrigin(0.5, 0.5)
        .setBlendMode(blendMode)
        .setDepth(depth)
        .setVisible(false);
      configure?.(image);
      pool.push(image);
    }
    return pool;
  }

  private createVignette(): void {
    const key = LIGHT_ATMOSPHERE_ASSET_KEYS.vignette;
    const depth = this.depth + LIGHTING_TUNING.vignetteDepthOffset;

    if (this.scene.textures.exists(key)) {
      this.vignette = this.scene.add
        .image(0, 0, key)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDisplaySize(this.width, this.height)
        .setAlpha(LIGHTING_TUNING.vignetteAlpha)
        .setDepth(depth);
      return;
    }

    // Fallback seguro: bandas escuras nas bordas, sem textura.
    const graphics = this.scene.add.graphics().setScrollFactor(0).setDepth(depth);
    graphics.fillStyle(0x020403, 0.16);
    graphics.fillRect(0, 0, this.width, 32);
    graphics.fillRect(0, this.height - 32, this.width, 32);
    graphics.fillRect(0, 0, 32, this.height);
    graphics.fillRect(this.width - 32, 0, 32, this.height);
    this.vignetteFallback = graphics;
  }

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

  /** Raycast orçamentado: ângulos/distâncias reaproveitados no buffer. */
  private recomputeCone(
    origin: Vec2,
    aimDeg: number,
    blockers: readonly FogBlocker[],
  ): void {
    this.cone.angleDeg = aimDeg;
    this.cone.halfAngleDeg = LIGHTING_TUNING.coneHalfAngleDeg;
    this.cone.rangePx = LIGHTING_TUNING.coneRangePx;

    computeVisibilityConeRays(
      origin,
      this.cone,
      blockers,
      LIGHTING_TUNING.coneRayCount,
      this.rayBuffer,
    );
  }

  /**
   * `coneRT` = máscara cônica suave (`light_mask_cone`) + textura
   * volumétrica + erase dos shadow quads, em 1/2 resolução. A projeção usa a
   * câmera ATUAL todo frame, então o feixe não descola no scroll.
   *
   * A RT composta fica exibida em ADD e seu proxy invisível abre a escuridão
   * em `eraseDarkness` (cone já recortado pelas sombras).
   */
  private renderCone(origin: Vec2 | null, aimDeg: number): void {
    const coneRT = this.coneRT;
    const shadow = this.shadowGraphics;
    if (!coneRT || !shadow) {
      return;
    }

    coneRT.clear();
    shadow.clear();

    const camera = this.scene.cameras.main;
    const zoomX = camera.zoomX;
    const zoomY = camera.zoomY;
    const halfRad = degreesToRadians(LIGHTING_TUNING.coneHalfAngleDeg);
    const rangeX = LIGHTING_TUNING.coneRangePx * zoomX * LIGHTING_TUNING.rtScale;
    const rangeY = LIGHTING_TUNING.coneRangePx * zoomY * LIGHTING_TUNING.rtScale;

    if (!origin) {
      return;
    }

    this.worldToRT(origin.x, origin.y, this.originRT);
    const rotation = degreesToRadians(aimDeg);

    if (this.coneMaskStamp) {
      this.placeConeStamp(
        this.coneMaskStamp,
        this.originRT,
        rotation,
        rangeX,
        rangeY,
        halfRad,
      );
      coneRT.draw([this.coneMaskStamp]);
    } else if (this.coneFallback) {
      this.drawFallbackCone(this.coneFallback);
      coneRT.draw([this.coneFallback]);
    }

    if (this.beamStamp) {
      this.placeConeStamp(
        this.beamStamp,
        this.originRT,
        rotation,
        rangeX,
        rangeY,
        halfRad,
      );
      this.beamStamp.setAlpha(LIGHTING_TUNING.beamTextureAlpha);
      coneRT.draw([this.beamStamp]);
    }

    const rays = this.rayBuffer;
    if (rays.count < 2) {
      return;
    }

    const scaleX = zoomX * LIGHTING_TUNING.rtScale;
    const scaleY = zoomY * LIGHTING_TUNING.rtScale;
    const range = LIGHTING_TUNING.coneRangePx;
    const farDistance = range + 64;
    const penetration = LIGHTING_TUNING.wallPenetrationPx;
    let hasShadows = false;

    shadow.fillStyle(0xffffff, 1);
    for (let index = 0; index < rays.count - 1; index += 1) {
      const angleA = rays.angles[index];
      const angleB = rays.angles[index + 1];
      const distanceA = rays.distances[index];
      const distanceB = rays.distances[index + 1];
      if (
        angleA === undefined ||
        angleB === undefined ||
        distanceA === undefined ||
        distanceB === undefined
      ) {
        continue;
      }

      const hitA = distanceA < range - 0.5;
      const hitB = distanceB < range - 0.5;
      if (!hitA && !hitB) {
        continue;
      }

      // WALL_PENETRATION_PX: o quad começa 6 px ADENTRO da parede, então a
      // face frontal recebe luz em vez de ficar preta na borda exata.
      const litA = hitA ? Math.min(range, distanceA + penetration) : range;
      const litB = hitB ? Math.min(range, distanceB + penetration) : range;
      const dirAx = Math.cos(degreesToRadians(angleA));
      const dirAy = Math.sin(degreesToRadians(angleA));
      const dirBx = Math.cos(degreesToRadians(angleB));
      const dirBy = Math.sin(degreesToRadians(angleB));

      const ax = this.originRT.x + dirAx * litA * scaleX;
      const ay = this.originRT.y + dirAy * litA * scaleY;
      const bx = this.originRT.x + dirBx * litB * scaleX;
      const by = this.originRT.y + dirBy * litB * scaleY;
      const cx = this.originRT.x + dirBx * farDistance * scaleX;
      const cy = this.originRT.y + dirBy * farDistance * scaleY;
      const dx = this.originRT.x + dirAx * farDistance * scaleX;
      const dy = this.originRT.y + dirAy * farDistance * scaleY;

      shadow.beginPath();
      shadow.moveTo(ax, ay);
      shadow.lineTo(bx, by);
      shadow.lineTo(cx, cy);
      shadow.lineTo(dx, dy);
      shadow.closePath();
      shadow.fillPath();
      hasShadows = true;
    }

    if (hasShadows) {
      coneRT.erase([shadow]);
    }
  }

  private placeConeStamp(
    stamp: Phaser.GameObjects.Image,
    originRT: Phaser.Geom.Point,
    rotation: number,
    rangeX: number,
    rangeY: number,
    halfRad: number,
  ): void {
    const textureWidth = stamp.width;
    const textureHeight = stamp.height;
    stamp.setPosition(originRT.x, originRT.y);
    stamp.setRotation(rotation);
    stamp.setScale(
      rangeX / Math.max(1, textureWidth),
      (2 * rangeY * Math.tan(halfRad)) / Math.max(1, textureHeight),
    );
  }

  /** Fallback geométrico do cone (sem PNG): polígono dos raios atuais. */
  private drawFallbackCone(graphics: Phaser.GameObjects.Graphics): void {
    graphics.clear();
    const rays = this.rayBuffer;
    if (rays.count < 2) {
      return;
    }

    const camera = this.scene.cameras.main;
    const scaleX = camera.zoomX * LIGHTING_TUNING.rtScale;
    const scaleY = camera.zoomY * LIGHTING_TUNING.rtScale;
    const range = LIGHTING_TUNING.coneRangePx;

    graphics.fillStyle(0xffffff, 1);
    graphics.beginPath();
    graphics.moveTo(this.originRT.x, this.originRT.y);
    for (let index = 0; index < rays.count; index += 1) {
      const angle = rays.angles[index];
      const distance = rays.distances[index];
      if (angle === undefined || distance === undefined) {
        continue;
      }
      const lit = Math.min(range, distance);
      graphics.lineTo(
        this.originRT.x + Math.cos(degreesToRadians(angle)) * lit * scaleX,
        this.originRT.y + Math.sin(degreesToRadians(angle)) * lit * scaleY,
      );
    }
    graphics.closePath();
    graphics.fillPath();
  }

  /**
   * Posiciona os carimbos radiais suaves (halo, luminárias, beacons,
   * terminais/leitores, visores e clarões) no espaço do RT. Eles entram no
   * batch único de `eraseDarkness` junto com o cone e os shadow quads.
   */
  private renderHoles(origin: Vec2 | null): void {
    const holesRT = this.holesRT;
    if (!holesRT) {
      return;
    }

    holesRT.clear();
    this.activeRadialStamps.length = 0;
    let stampCursor = 0;
    const fallback = this.radialFallback;
    fallback?.clear();

    const stamp = (
      x: number,
      y: number,
      radiusPx: number,
      alpha: number,
      inViewPad = 220,
    ): void => {
      if (alpha <= 0 || radiusPx <= 0 || !this.isInView(x, y, inViewPad)) {
        return;
      }

      this.worldToRT(x, y, this.scratchRT);

      const image = this.radialStamps[stampCursor];
      if (image) {
        const camera = this.scene.cameras.main;
        const zoom = (camera.zoomX + camera.zoomY) / 2;
        const scale = (radiusPx * zoom * LIGHTING_TUNING.rtScale) / 128;
        image.setPosition(this.scratchRT.x, this.scratchRT.y);
        image.setScale(scale);
        image.setAlpha(clamp01(alpha));
        // Permanece invisível na cena; `erase` com array ignora `willRender`
        // e usa só o frame/alpha do GameObject como fonte.
        this.activeRadialStamps.push(image);
        stampCursor += 1;
      } else if (fallback) {
        const camera = this.scene.cameras.main;
        const zoom = (camera.zoomX + camera.zoomY) / 2;
        fallback.fillStyle(0xffffff, alpha);
        fallback.fillCircle(
          this.scratchRT.x,
          this.scratchRT.y,
          radiusPx * zoom * LIGHTING_TUNING.rtScale,
        );
      }
    };

    if (origin) {
      stamp(
        origin.x,
        origin.y,
        LIGHTING_TUNING.lanternHaloRadiusPx,
        LIGHTING_TUNING.lanternHaloAlpha,
        400,
      );
      stamp(
        origin.x,
        origin.y,
        LIGHTING_TUNING.lanternWideHaloRadiusPx,
        LIGHTING_TUNING.lanternWideHaloAlpha,
        400,
      );
    }

    const pulse = this.pulse();

    for (const fixture of this.fixtures) {
      const flicker = fixtureFlicker(
        fixture.id,
        this.clockMs,
        this.dangerPhase,
      );
      stamp(
        fixture.x,
        fixture.y + 24,
        LIGHTING_TUNING.fixtureLightRadiusPx,
        LIGHTING_TUNING.fixtureLightAlpha * flicker,
        260,
      );
    }

    for (const beacon of this.beacons) {
      stamp(
        beacon.x,
        beacon.y - 48,
        LIGHTING_TUNING.beaconLightRadiusPx,
        LIGHTING_TUNING.beaconHoleAlpha * pulse,
        180,
      );
    }

    for (const terminal of this.terminals) {
      stamp(
        terminal.x,
        terminal.y - 12,
        LIGHTING_TUNING.terminalLightRadiusPx,
        LIGHTING_TUNING.terminalLightAlpha,
        140,
      );
    }

    for (const reader of this.readers) {
      stamp(
        reader.x,
        reader.y - 8,
        LIGHTING_TUNING.readerLightRadiusPx,
        LIGHTING_TUNING.readerLightAlpha,
        140,
      );
    }

    // WP1.1: poça pulsante do terminal de extração (ciano → âmbar).
    const alarmPulse = alarmPulseAlpha(this.clockMs);
    for (const alarm of this.alarms) {
      stamp(
        alarm.x,
        alarm.y,
        LIGHTING_TUNING.alarmLightRadiusPx,
        LIGHTING_TUNING.alarmHoleAlpha * (alarm.alpha ?? 1) * alarmPulse,
        300,
      );
    }

    // WP4.11: pulso discreto e lento do gatilho secreto (pista sutil no escuro).
    const triggerPulse = silentTriggerPulseAlpha(this.clockMs);
    for (const trigger of this.silentTriggers) {
      const alpha = clamp01(trigger.alpha ?? 1);
      if (alpha <= 0) {
        continue;
      }
      stamp(
        trigger.x,
        trigger.y,
        LIGHTING_TUNING.silentTriggerLightRadiusPx,
        LIGHTING_TUNING.silentTriggerHoleAlpha * alpha * triggerPulse,
        140,
      );
    }

    // WP0.3: fogo abre a escuridão com pulso âmbar vindo do FireHazardSystem.
    for (const fire of this.fires) {
      const alpha = clamp01(fire.alpha ?? 1);
      if (alpha <= 0) {
        continue;
      }
      stamp(
        fire.x,
        fire.y,
        LIGHTING_TUNING.fireLightRadiusPx,
        LIGHTING_TUNING.fireHoleAlpha * alpha,
        200,
      );
    }

    // WP2.2: anomalias abrem a escuridão com pulso azul/laranja vindo do
    // `AnomalySystem` (alpha já carrega telegrafia + oscilação).
    for (const anomaly of this.anomalies) {
      const alpha = clamp01(anomaly.alpha ?? 1);
      if (alpha <= 0) {
        continue;
      }
      const electric = anomaly.color === EMISSIVE_COLORS.anomalyElectric;
      const radius = electric
        ? LIGHTING_TUNING.anomalyElectricLightRadiusPx
        : LIGHTING_TUNING.anomalyThermalLightRadiusPx;
      stamp(anomaly.x, anomaly.y, radius, LIGHTING_TUNING.anomalyHoleAlpha * alpha, 220);
    }

    // WP2.2: glow tóxico discreto do Bruto abre uma poça verde curta.
    for (const toxic of this.toxics) {
      const alpha = clamp01(toxic.alpha ?? 1);
      if (alpha <= 0) {
        continue;
      }
      stamp(
        toxic.x,
        toxic.y,
        LIGHTING_TUNING.toxicLightRadiusPx,
        LIGHTING_TUNING.toxicHoleAlpha * alpha,
        240,
      );
    }

    // WP2.3/C2: hazards de bioma (água ciano, gás esverdeado, cacos neutro).
    for (const hazard of this.biomeHazards) {
      const alpha = clamp01(hazard.alpha ?? 1);
      if (alpha <= 0) {
        continue;
      }
      const isGas = hazard.color === LIGHTING_TUNING.biomeHazardGasTint;
      const radius = this.biomeHazardLightRadius(hazard.color);
      const holeAlpha = isGas
        ? LIGHTING_TUNING.biomeHazardHoleAlpha * 0.7
        : LIGHTING_TUNING.biomeHazardHoleAlpha;
      stamp(hazard.x, hazard.y, radius, holeAlpha * alpha, radius + 120);
    }

    for (const visor of this.visors) {
      stamp(
        visor.x,
        visor.y,
        LIGHTING_TUNING.visorLightRadiusPx,
        LIGHTING_TUNING.visorHoleAlpha * (visor.alpha ?? 1),
        80,
      );
    }

    for (const flash of this.flashes) {
      if (!flash.active) {
        continue;
      }
      const ratio = clamp01(flash.remainingMs / flash.totalMs);
      stamp(
        flash.x,
        flash.y,
        flash.radiusPx * (0.45 + 0.55 * ratio),
        LIGHTING_TUNING.flashLightAlpha * ratio,
        flash.radiusPx + 120,
      );
    }

    if (this.activeRadialStamps.length > 0) {
      holesRT.draw(this.activeRadialStamps);
    } else if (fallback) {
      holesRT.draw([fallback]);
    }
  }

  /**
   * Um único `erase` abre cone (já recortado pelas sombras) + poças radiais.
   *
   * Os proxies `Image` referenciam as texturas vivas de `coneRT`/`holesRT`.
   * Em Phaser 3.90/WebGL, `erase([outraRT])` não escreve no framebuffer; o
   * `Image` com a mesma textura é desenhado corretamente e mantém a composição
   * exata (cone − sombras + poças) num único capture+blit.
   */
  private eraseDarkness(darkness: Phaser.GameObjects.RenderTexture): void {
    const cone = this.coneEraseImage;
    const holes = this.holesEraseImage;
    if (cone && holes) {
      darkness.erase([cone, holes]);
    }
  }

  /** Cone frio + bloom das luminárias, exibidos ACIMA da escuridão (ADD). */
  private renderFixtureLights(): void {
    let coneCursor = 0;
    this.glowCursor = 0;
    const fallback = this.fixtureFallback;
    fallback?.clear();

    for (const fixture of this.fixtures) {
      if (!this.isInView(fixture.x, fixture.y, 260)) {
        continue;
      }

      const flicker = fixtureFlicker(
        fixture.id,
        this.clockMs,
        this.dangerPhase,
      );
      const cone = this.fixtureConePool[coneCursor];
      if (cone) {
        cone.setPosition(fixture.x, fixture.y + 4);
        cone.setScale(
          LIGHTING_TUNING.fixtureConeScale,
          LIGHTING_TUNING.fixtureConeScale,
        );
        cone.setTint(LIGHTING_TUNING.fixtureConeTint);
        cone.setAlpha(LIGHTING_TUNING.fixtureConeAlpha * flicker);
        cone.setVisible(true);
        coneCursor += 1;
      } else if (fallback) {
        fallback.fillStyle(
          LIGHTING_TUNING.fixtureConeTint,
          LIGHTING_TUNING.fixtureConeAlpha * flicker * 0.5,
        );
        fallback.fillTriangle(
          fixture.x - 54,
          fixture.y,
          fixture.x + 54,
          fixture.y,
          fixture.x,
          fixture.y + 170,
        );
      }

      const glow = this.glowPool[this.glowCursor];
      if (glow) {
        glow.setPosition(fixture.x, fixture.y + 2);
        glow.setScale(
          LIGHTING_TUNING.fixtureGlowScale,
          LIGHTING_TUNING.fixtureGlowScale * LIGHTING_TUNING.fixtureGlowScaleY,
        );
        glow.setTint(LIGHTING_TUNING.fixtureConeTint);
        glow.setAlpha(LIGHTING_TUNING.fixtureGlowAlpha * flicker);
        glow.setVisible(true);
        this.glowCursor += 1;
      }
    }

    for (let index = coneCursor; index < this.fixtureConePool.length; index += 1) {
      this.fixtureConePool[index]?.setVisible(false);
    }
  }

  /** Emissivos com bloom HD: beacons, terminais, visores e clarões. */
  private renderEmissives(): void {
    const graphics = this.emissiveGraphics;
    if (!graphics) {
      return;
    }

    const pulse = this.pulse();
    let visorCursor = 0;
    const hasGlow = this.glowPool.length > 0;

    const glow = (
      x: number,
      y: number,
      radiusPx: number,
      tint: number,
      alpha: number,
    ): void => {
      const image = this.glowPool[this.glowCursor];
      if (!image) {
        return;
      }
      const diameter = Math.max(8, radiusPx * 2);
      image.setPosition(x, y);
      image.setDisplaySize(diameter, diameter);
      image.setTint(tint);
      image.setAlpha(clamp01(alpha));
      image.setVisible(true);
      this.glowCursor += 1;
    };

    for (const beacon of this.beacons) {
      const y = beacon.y - 48;
      const radius = LIGHTING_TUNING.beaconGlowRadiusPx * pulse;
      glow(
        beacon.x,
        y,
        radius * 2.1,
        EMISSIVE_COLORS.cyan,
        LIGHTING_TUNING.beaconGlowOuterAlpha,
      );
      glow(
        beacon.x,
        y,
        radius * 1.1,
        EMISSIVE_COLORS.cyanCore,
        LIGHTING_TUNING.beaconGlowCoreAlpha,
      );
      if (!hasGlow) {
        graphics.fillStyle(EMISSIVE_COLORS.cyan, 0.2);
        graphics.fillCircle(beacon.x, y, radius);
      }
      graphics.fillStyle(EMISSIVE_COLORS.cyanCore, 0.9);
      graphics.fillCircle(beacon.x, y, 4);
    }

    for (const terminal of this.terminals) {
      glow(
        terminal.x,
        terminal.y - 12,
        34,
        EMISSIVE_COLORS.cyan,
        LIGHTING_TUNING.terminalGlowAlpha,
      );
      if (!hasGlow) {
        graphics.fillStyle(EMISSIVE_COLORS.cyan, 0.14);
        graphics.fillCircle(terminal.x, terminal.y - 12, 22);
      }
    }

    for (const reader of this.readers) {
      glow(
        reader.x,
        reader.y - 8,
        28,
        EMISSIVE_COLORS.cyan,
        LIGHTING_TUNING.terminalGlowAlpha,
      );
      if (!hasGlow) {
        graphics.fillStyle(EMISSIVE_COLORS.cyan, 0.14);
        graphics.fillCircle(reader.x, reader.y - 8, 18);
      }
    }

    // WP1.1: bloom do alarme de extração, pulsando na cadência da sirene.
    const alarmPulse = alarmPulseAlpha(this.clockMs);
    const triggerPulse = silentTriggerPulseAlpha(this.clockMs);
    for (const alarm of this.alarms) {
      const tint = alarm.color ?? EMISSIVE_COLORS.amber;
      const alpha = (alarm.alpha ?? 1) * alarmPulse;
      glow(
        alarm.x,
        alarm.y,
        LIGHTING_TUNING.alarmGlowRadiusPx,
        tint,
        LIGHTING_TUNING.alarmGlowAlpha * alpha,
      );
      if (!hasGlow) {
        graphics.fillStyle(tint, 0.18 * alpha);
        graphics.fillCircle(
          alarm.x,
          alarm.y,
          LIGHTING_TUNING.alarmGlowRadiusPx,
        );
      }
      graphics.fillStyle(tint, 0.9 * alpha);
      graphics.fillCircle(alarm.x, alarm.y - 8, 4);
    }

    // WP4.11: glow baixo do gatilho secreto; confirmado fica quase apagado.
    for (const trigger of this.silentTriggers) {
      const alpha = clamp01(trigger.alpha ?? 1);
      if (alpha <= 0) {
        continue;
      }
      const tint = trigger.color ?? LIGHTING_TUNING.silentTriggerTint;
      const strength = alpha * triggerPulse;
      glow(
        trigger.x,
        trigger.y,
        LIGHTING_TUNING.silentTriggerGlowRadiusPx,
        tint,
        LIGHTING_TUNING.silentTriggerGlowAlpha * strength,
      );
      if (!hasGlow) {
        graphics.fillStyle(tint, 0.12 * strength);
        graphics.fillCircle(
          trigger.x,
          trigger.y,
          LIGHTING_TUNING.silentTriggerGlowRadiusPx,
        );
      }
      graphics.fillStyle(tint, 0.6 * strength);
      graphics.fillCircle(trigger.x, trigger.y, 2);
    }

    // WP0.3: bloom âmbar dos focos de fogo, acima da escuridão (ADD).
    for (const fire of this.fires) {
      const alpha = clamp01(fire.alpha ?? 1);
      if (alpha <= 0) {
        continue;
      }
      glow(
        fire.x,
        fire.y,
        LIGHTING_TUNING.fireGlowRadiusPx,
        LIGHTING_TUNING.fireTint,
        LIGHTING_TUNING.fireGlowAlpha * alpha,
      );
      if (!hasGlow) {
        graphics.fillStyle(LIGHTING_TUNING.fireTint, 0.18 * alpha);
        graphics.fillCircle(fire.x, fire.y, LIGHTING_TUNING.fireGlowRadiusPx);
      }
      graphics.fillStyle(LIGHTING_TUNING.fireTint, 0.5 * alpha);
      graphics.fillCircle(fire.x, fire.y - 8, 3);
    }

    // WP2.2: bloom das anomalias acima da escuridão (ADD), cor por família.
    for (const anomaly of this.anomalies) {
      const alpha = clamp01(anomaly.alpha ?? 1);
      if (alpha <= 0) {
        continue;
      }
      const electric = anomaly.color === EMISSIVE_COLORS.anomalyElectric;
      const tint =
        anomaly.color ??
        (electric ? EMISSIVE_COLORS.anomalyElectric : EMISSIVE_COLORS.anomalyThermal);
      const radius = electric
        ? LIGHTING_TUNING.anomalyGlowRadiusPx
        : LIGHTING_TUNING.anomalyGlowRadiusPx * 1.2;
      glow(anomaly.x, anomaly.y, radius, tint, LIGHTING_TUNING.anomalyGlowAlpha * alpha);
      if (!hasGlow) {
        graphics.fillStyle(tint, 0.18 * alpha);
        graphics.fillCircle(anomaly.x, anomaly.y, radius);
      }
    }

    // WP2.2: bloom tóxico discreto (ADD) do Bruto Mutante.
    for (const toxic of this.toxics) {
      const alpha = clamp01(toxic.alpha ?? 1);
      if (alpha <= 0) {
        continue;
      }
      glow(
        toxic.x,
        toxic.y,
        LIGHTING_TUNING.toxicGlowRadiusPx,
        LIGHTING_TUNING.toxicTint,
        LIGHTING_TUNING.toxicGlowAlpha * alpha,
      );
      if (!hasGlow) {
        graphics.fillStyle(LIGHTING_TUNING.toxicTint, 0.14 * alpha);
        graphics.fillCircle(toxic.x, toxic.y, LIGHTING_TUNING.toxicGlowRadiusPx);
      }
    }

    // WP2.3/C2: bloom dos hazards de bioma acima da escuridão (ADD).
    for (const hazard of this.biomeHazards) {
      const alpha = clamp01(hazard.alpha ?? 1);
      if (alpha <= 0) {
        continue;
      }
      const tint = hazard.color ?? LIGHTING_TUNING.biomeHazardGlassTint;
      const isGlass = tint === LIGHTING_TUNING.biomeHazardGlassTint;
      const isGas = tint === LIGHTING_TUNING.biomeHazardGasTint;
      const glowAlpha = isGlass
        ? LIGHTING_TUNING.biomeHazardGlassGlowAlpha
        : isGas
          ? LIGHTING_TUNING.biomeHazardGasGlowAlpha
          : LIGHTING_TUNING.biomeHazardGlowAlpha;
      glow(
        hazard.x,
        hazard.y,
        LIGHTING_TUNING.biomeHazardGlowRadiusPx,
        tint,
        glowAlpha * alpha,
      );
      if (!hasGlow) {
        graphics.fillStyle(tint, 0.14 * alpha);
        graphics.fillCircle(
          hazard.x,
          hazard.y,
          LIGHTING_TUNING.biomeHazardGlowRadiusPx,
        );
      }
    }

    for (const visor of this.visors) {
      const tint = visor.color ?? visorColorForFaction(visor.faction);
      const alpha = visor.alpha ?? 1;
      const image = this.visorPool[visorCursor];
      if (image) {
        image.setPosition(visor.x, visor.y);
        image.setScale(
          LIGHTING_TUNING.visorGlowScale,
          LIGHTING_TUNING.visorGlowScale,
        );
        image.setTint(tint);
        image.setAlpha(LIGHTING_TUNING.visorGlowAlpha * alpha);
        image.setVisible(true);
        visorCursor += 1;
      } else {
        graphics.fillStyle(tint, 0.22 * alpha);
        graphics.fillCircle(visor.x, visor.y, LIGHTING_TUNING.visorRadiusPx * 2);
        graphics.fillStyle(tint, 0.95 * alpha);
        graphics.fillCircle(visor.x, visor.y, LIGHTING_TUNING.visorRadiusPx);
      }
    }

    for (const flash of this.flashes) {
      if (!flash.active) {
        continue;
      }
      const ratio = clamp01(flash.remainingMs / flash.totalMs);
      const cubic = ratio * ratio * ratio;
      const radius = flash.radiusPx * (0.4 + 0.6 * ratio);
      glow(flash.x, flash.y, radius * 1.5, flash.color, 0.35 * cubic + 0.1 * ratio);
      if (!hasGlow) {
        graphics.fillStyle(flash.color, 0.25 * ratio);
        graphics.fillCircle(flash.x, flash.y, radius);
      }
      graphics.fillStyle(EMISSIVE_COLORS.cyanCore, 0.6 * ratio);
      graphics.fillCircle(flash.x, flash.y, radius * 0.22);
    }

    for (let index = this.glowCursor; index < this.glowPool.length; index += 1) {
      this.glowPool[index]?.setVisible(false);
    }
    for (let index = visorCursor; index < this.visorPool.length; index += 1) {
      this.visorPool[index]?.setVisible(false);
    }
  }

  /** Lavagem verde-fria abaixo do overlay (só aparece dentro dos furos). */
  private renderAmbientTint(origin: Vec2 | null): void {
    const tint = this.ambientTint;
    if (!tint) {
      return;
    }

    tint.clear();
    if (!origin) {
      return;
    }
    // WP4.2: SÓ a lavagem ambiente acompanha o slider (0.7×..1.3×); os alfas
    // de cone/feixe/halo/visor permanecem os do tuning original.
    tint.fillStyle(
      EMISSIVE_COLORS.cold,
      LIGHTING_TUNING.ambientTintAlpha * ambientLightFactor(this.ambientVisibility),
    );
    tint.fillCircle(
      origin.x,
      origin.y,
      LIGHTING_TUNING.ambientGlowRadiusPx * 1.4,
    );
  }

  /** Névoa rasteira determinística abaixo da escuridão (aparece na luz). */
  private renderWisps(): void {
    let cursor = 0;
    const fallback = this.wispFallback;
    fallback?.clear();

    const count = Math.min(this.wisps.length, this.wispPool.length);
    for (let index = 0; index < count; index += 1) {
      const point = this.wisps[index];
      const image = this.wispPool[index];
      if (!point || !image) {
        continue;
      }
      const drift =
        Math.sin(this.elapsedMs * 0.0002 + index * 1.7) *
        LIGHTING_TUNING.fogWispDriftPx;
      image.setPosition(point.x + drift, point.y);
      image.setScale(1.4, 0.9);
      image.setTint(LIGHTING_TUNING.fogWispTint);
      image.setAlpha(LIGHTING_TUNING.fogWispAlpha);
      image.setVisible(true);
      cursor += 1;
    }

    if (this.isWispPoolEmpty()) {
      for (let index = 0; index < this.wisps.length; index += 1) {
        const point = this.wisps[index];
        if (!point) {
          continue;
        }
        fallback?.fillStyle(LIGHTING_TUNING.fogWispTint, 0.055);
        fallback?.fillEllipse(point.x, point.y, 200, 54);
      }
    }

    for (let index = cursor; index < this.wispPool.length; index += 1) {
      this.wispPool[index]?.setVisible(false);
    }
  }

  private isWispPoolEmpty(): boolean {
    return this.wispPool.length === 0;
  }

  /** Poeira suspensa em coordenadas de mundo, com wrap no viewport. */
  private renderDust(deltaMs: number): void {
    const camera = this.scene.cameras.main;
    const view = camera.worldView;
    const dt = Math.max(0, deltaMs) / 1000;
    const fallback = this.dustFallback;
    fallback?.clear();

    for (let index = 0; index < this.dust.length; index += 1) {
      const mote = this.dust[index];
      if (!mote) {
        continue;
      }

      if (!mote.initialized) {
        mote.x = view.centerX + (hash01(`dust-x-${index}`) - 0.5) * view.width;
        mote.y = view.centerY + (hash01(`dust-y-${index}`) - 0.5) * view.height;
        mote.initialized = true;
      }

      mote.x +=
        Math.sin(this.elapsedMs * 0.00035 + mote.phase) *
        mote.speed *
        LIGHTING_TUNING.dustMoteDriftPxPerSec *
        dt;
      mote.y +=
        Math.cos(this.elapsedMs * 0.00022 + mote.phase * 1.6) *
        mote.speed *
        LIGHTING_TUNING.dustMoteDriftPxPerSec *
        0.35 *
        dt;

      const margin = 72;
      if (mote.x < view.x - margin) {
        mote.x = view.right + margin;
      } else if (mote.x > view.right + margin) {
        mote.x = view.x - margin;
      }
      if (mote.y < view.y - margin) {
        mote.y = view.bottom + margin;
      } else if (mote.y > view.bottom + margin) {
        mote.y = view.y - margin;
      }

      const image = this.dustPool[index];
      if (image) {
        image.setPosition(mote.x, mote.y);
        image.setScale(0.9 + mote.speed * 0.25);
        image.setTint(0xd8f5ea);
        image.setAlpha(mote.alpha);
        image.setVisible(true);
      } else if (fallback) {
        fallback.fillStyle(0xd8f5ea, mote.alpha);
        fallback.fillCircle(mote.x, mote.y, 1.4);
      }
    }
  }

  private pulse(): number {
    return (
      0.85 +
      0.15 * Math.sin((this.pulseMs / LIGHTING_TUNING.emissivePulseMs) * Math.PI * 2)
    );
  }

  /**
   * WP1.2: piscadas de emergência (fase 3). O alpha vem da curva pura
   * `emergencyPulseAlpha`; a cor alterna vermelho ↔ âmbar por um ciclo lento
   * para lembrar giroflex industrial. Fases 1/2 limpam o overlay (custo zero).
   */
  private renderEmergencyOverlay(): void {
    const graphics = this.emergencyOverlay;
    if (!graphics) {
      return;
    }

    graphics.clear();
    const alpha = emergencyPulseAlpha(this.clockMs, this.dangerPhase);
    if (alpha <= 0) {
      return;
    }

    const cycleRadians =
      (this.clockMs / LIGHTING_TUNING.emergencyTintCycleMs) * Math.PI * 2;
    const tint =
      Math.sin(cycleRadians) >= 0
        ? EMISSIVE_COLORS.red
        : EMISSIVE_COLORS.amber;

    graphics.fillStyle(tint, alpha * LIGHTING_TUNING.emergencyOverlayAlpha);
    graphics.fillRect(0, 0, this.width, this.height);
  }

  private isInView(x: number, y: number, pad: number): boolean {
    const view = this.scene.cameras.main.worldView;
    return (
      x >= view.x - pad &&
      x <= view.right + pad &&
      y >= view.y - pad &&
      y <= view.bottom + pad
    );
  }

  /** Converte coordenada de mundo para a textura 1/2-res, sem alocação. */
  private worldToRT(worldX: number, worldY: number, out: Phaser.Geom.Point): void {
    const camera = this.scene.cameras.main;
    const halfWidth = camera.width / 2;
    const halfHeight = camera.height / 2;
    out.x =
      ((worldX - camera.scrollX - halfWidth) * camera.zoomX +
        halfWidth +
        camera.x) *
      LIGHTING_TUNING.rtScale;
    out.y =
      ((worldY - camera.scrollY - halfHeight) * camera.zoomY +
        halfHeight +
        camera.y) *
      LIGHTING_TUNING.rtScale;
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
