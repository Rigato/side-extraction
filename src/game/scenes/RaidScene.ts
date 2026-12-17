/**
 * Cena da raid procedural (v0.3, WP4 + wiring WP7).
 *
 * Segue o **padrão** da `TestRoomScene` (mesma ordem de criação/update, mesma
 * pausa de UI e mesmo cleanup), mas é orientada a dados: o cenário vem de
 * `buildSector(seed)` e é montado por `raidLevelAssembly`.
 *
 * O ciclo real de run vive aqui (WP7):
 * - população via `derivePopulation` (WP6), extração/relógio via WP5;
 * - `run:started` + `raidWasActive=true` no boot de cada run;
 * - extração preserva a mochila; morte/timeout aplicam a penalidade P5.10
 *   (mochila/cinto e conteúdos perdidos, armadura/capacete 45% de perda,
 *   armas danificadas) e publicam `run:ended` com `lost[]`;
 * - `result` → `base` (`cmd:goToBase`), `base` → nova run (`cmd:startRun`);
 * - boot com `raidWasActive=true` aplica a política de abandono (D14).
 *
 * A seed exibida/publicada é sempre a DA RUN (`getRunSeed()`), nunca
 * `layout.seed`: após retry o gerador devolve uma seed derivada diferente.
 */
import Phaser from 'phaser';
import { resolvePreRaidBuffEffect } from '../../shared/baseExpansion';
import {
  DEFAULT_BIOME,
  getBiomeDefinition,
  isBiomeId,
  type BiomeId,
} from '../../shared/biomes';
import { gameBus } from '../../shared/gameBus';
import type { GameEventMap } from '../../shared/events';
import {
  KEYCARD_ITEM_ID,
  type ContainerId,
  type ItemInstance,
} from '../../shared/items';
import type { Damageable } from '../../shared/ports';
import type { SaveData, SaveSlotId, SaveV3 } from '../../shared/persistence';
import { createDefaultBackpack } from '../../shared/persistence';
import { areAnomaliesEnabled } from '../../shared/features';
import {
  MAX_TICK_DELTA_MS,
  applyAbandonedRun,
  computeCarried,
  computeLost,
  type RunStats,
} from '../../shared/raid';
import {
  normalizeDangerPhase,
  type DangerPhase,
} from '../../shared/dangerPhase';
import { getActiveSlot } from '../../shared/saveSlots';
import { EXTRACTION_ALARM_CONFIG } from '../../shared/extractionAlarm';
import {
  SILENT_EXTRACTION_UNLOCKED_TOAST,
  SILENT_HACKER_COST_CR,
  SILENT_OVERRIDE_ITEM_IDS,
  SILENT_TRIGGER_CUE_MAX_DISTANCE_PX,
  deriveSilentTrigger,
  silentTriggerConfirmSfx,
  silentTriggerDeniedSfx,
  type SilentTriggerKind,
  type SilentTriggerPlan,
} from '../../shared/silentExtractionMath';
import { REINFORCEMENT_MIN_DISTANCE_PX } from '../../shared/reinforcementPlacementMath';
import { circleIntersectsRect } from '../../shared/explosionMath';
import {
  BREACH_CHARGE_ITEM_ID,
  type BreachTarget,
} from '../../shared/breachMath';
import { solidTileKind, type SectorExtractionPoint, type SectorLayout } from '../../shared/sector';
import { buildSector } from '../../shared/procgen/sectorBuilder';
import { resolveRaidBiome, sceneForCommand, SceneKeys } from '../../shared/routes';
import type {
  RunExtractionState,
  RunStatus,
  UiMode,
  Vec2,
} from '../../shared/state';
import { GRENADE_DEF, getConsumableDef } from '../../shared/weapons';
import { resolveQuickUse } from '../../shared/gamepadMath';
import { degToRad } from '../../shared/math';
import type { AssetCatalog } from '../../shared/assets';
import { getGameBootContext } from '../assets/bootstrap';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
} from '../assets/catalogDisplay';
import { createFallbackTexture } from '../assets/fallbackFactory';
import { Container } from '../entities/Container';
import { AnomalyView } from '../entities/fx/anomalyView';
import { BiomeHazardView } from '../entities/fx/biomeHazardView';
import { createBreachChargeVisual } from '../entities/fx/breachChargeView';
import { FireHazardView } from '../entities/fx/fireHazardView';
import { spawnDustPuff, spawnExplosionBurst } from '../entities/fx/fxSprites';
import type { ContainerDefinition } from '../entities/Container';
import type { Enemy } from '../entities/Enemy';
import type { EnemySpawnConfig } from '../entities/enemies/enemyArchetypes';
import { Player } from '../entities/Player';
import { SilentTrigger } from '../entities/SilentTrigger';
import { PetFollower } from '../entities/PetFollower';
import { AimSystem } from '../systems/AimSystem';
import { generateAnomalyZones } from '../../shared/anomalyMath';
import { generateBiomeHazardZones } from '../../shared/biomeHazardMath';
import { AnomalySystem } from '../systems/AnomalySystem';
import { BiomeHazardSystem } from '../systems/BiomeHazardSystem';
import {
  BREACH_PLANT_FAILURE_MESSAGES,
  BreachChargeSystem,
  type BreachDetonation,
} from '../systems/BreachChargeSystem';
import {
  CombatSystem,
  resolvePlayerGasResistance,
} from '../systems/CombatSystem';
import {
  EnemyAiSystem,
  type BossTelegraphMarker,
  type RadioAlertEvent,
} from '../systems/EnemyAiSystem';
import type { AiLootSource } from '../systems/enemyAiMath';
import {
  ExplosionSystem,
  publishTacticalHud,
  type ExplosionRenderObject,
} from '../systems/ExplosionSystem';
import { ExtractionSystem } from '../systems/ExtractionSystem';
import type {
  ExtractionStatePayload,
  ExtractionWavePayload,
  SilentLockedInteractPayload,
} from '../systems/ExtractionSystem';
import { FireHazardSystem } from '../systems/FireHazardSystem';
import {
  FogOfWarSystem,
  visionBlockersFromSector,
  type FogBlocker,
  type FogTarget,
} from '../systems/FogOfWarSystem';
import { GamepadSystem } from '../systems/GamepadSystem';
import { GrappleSystem } from '../systems/GrappleSystem';
import { InteractionSystem, type Interactable } from '../systems/InteractionSystem';
import { InventorySystem } from '../systems/InventorySystem';
import { LightingSystem, type LightingPoint } from '../systems/LightingSystem';
import {
  EMISSIVE_COLORS,
  LIGHTING_TUNING,
  alarmColorForProgress,
} from '../systems/lightingTuning';
import { LocomotionSystem } from '../systems/LocomotionSystem';
import { LootSystem } from '../systems/LootSystem';
import { NoiseSystem } from '../systems/NoiseSystem';
import {
  ProjectileSystem,
  makeProjectileTarget,
  type ProjectileTarget,
} from '../systems/ProjectileSystem';
import { RaidClockSystem } from '../systems/RaidClockSystem';
import {
  deriveExtractionReinforcements,
  derivePopulation,
  deriveWanderingPatrols,
} from '../systems/raidPopulation';
import { ReticleSystem } from '../systems/ReticleSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { StatePublisher } from '../systems/StatePublisher';
import { WeaponSystem } from '../systems/WeaponSystem';
import {
  CAMERA_LERP,
  assembleLevel,
  planLevelAssembly,
  type AssembledLevel,
  type PlannedLevel,
  type RaycastSolidBounds,
  removeRaycastSolidRefs,
} from './raidLevelAssembly';
import { GAMEPLAY_CAMERA_ZOOM } from './cameraTuning';
import { createRaidBackdrop } from './raidBackdrop';
import { planHazardProps, planRoomProps } from './roomProps';

/**
 * Seed de desenvolvimento quando nada é passado ao iniciar a cena.
 *
 * O WP7 decide a seed real (URL `?seed=N` ou aleatória por run) e passa em
 * `scene.start(SceneKeys.Raid, { seed })`.
 */
export const DEFAULT_RAID_SEED = 42;

/** Dados aceitos por `init`/`scene.start`. */
export interface RaidSceneInit {
  readonly seed?: number;
  /** WP2.3/C1b: bioma pedido por `cmd:startRun`/boot (`?biome=`). */
  readonly biome?: BiomeId | string;
  /** WP4.1: slot do Menu Principal; ausente ⇒ save legado/QA. */
  readonly slot?: SaveSlotId;
}

/** Spawns/containers derivados do layout pelo plug de população (WP6/WP7). */
export interface RaidPopulationData {
  readonly enemySpawns: readonly EnemySpawnConfig[];
  readonly containers: readonly ContainerDefinition[];
}

/**
 * Estado de fade do FoW v2 por alvo. O `setVisible` do FogOfWarSystem só
 * dispara na transição; este estado interpola o alpha todo frame.
 */
interface FogFade {
  readonly kind: 'enemy' | 'container';
  readonly id: string;
  alpha: number;
  targetAlpha: number;
  discovered: boolean;
  readonly apply: (alpha: number) => void;
}

/** Fade-in rápido ao entrar no cone; fade-out suave ao sair (FoW v2). */
const FOG_FADE_IN_MS = 120;
const FOG_FADE_OUT_MS = 350;
/** Memória tática de containers já descobertos (sob a escuridão). */
const FOG_CONTAINER_MEMORY_ALPHA = 0.35;

/** Dependências entregues ao plug de extração (WP5/WP7/WP1.1). */
export interface RaidExtractionDeps {
  /** Cena dona dos beacons (`ExtractionPoint`). */
  readonly scene: Phaser.Scene;
  /** Centro do corpo do jogador; o raio de 64 px é medido a partir dele. */
  readonly getPlayerCenter: () => Vec2;
  /** `true` só em `uiMode === 'game'` (pausa de UI não acumula canal). */
  readonly isGameplayActive: () => boolean;
  /** `E` fisicamente mantido (o canal silencioso exige segurar 3 s). */
  readonly isHoldingInteract: () => boolean;
  /** Porta de conclusão; o WP7 liga ao fim de run `extracted`. */
  readonly onComplete: (extractionId: string) => void;
  /** Distância até o ponto mais próximo; o WP7 guarda para o HUD. */
  readonly onProximityChange?: (distancePx: number | null) => void;
  /** Registro no `InteractionSystem` para prompt/`E` nos terminais. */
  readonly register?: (target: Interactable) => void;
  /** WP1.1: spawn da raid; o ponto mais distante vira extração silenciosa. */
  readonly spawnPoint?: Vec2 | null;
  /** WP1.1: ruído de grande alcance ao ativar o sinalizador/cada onda. */
  readonly noise?: NoiseSystem | null;
  /** WP1.1: libera uma onda determinística de reforço. */
  readonly onReinforcementWave?: (payload: ExtractionWavePayload) => void;
  /** WP1.1: alarme recém-ativado (toast/luz). */
  readonly onAlarmStart?: (payload: ExtractionWavePayload) => void;
  /** WP4.11: tipo do gatilho secreto sorteado para a raia silenciosa. */
  readonly silentTriggerKind?: SilentTriggerKind | null;
  /** WP4.11: interação na saída silenciosa trancada (dica/som). */
  readonly onSilentLockedInteract?: (payload: SilentLockedInteractPayload) => void;
}

/**
 * Contrato estrutural mínimo do `ExtractionSystem` (WP5).
 *
 * O WP7 pode substituir por classes concretas; a cena só chama `update` no
 * gameplay e `destroy` no cleanup.
 */
export interface RaidExtractionHandle {
  update(deltaMs: number): void;
  destroy?: () => void;
  /** WP4.11: destrava a saída silenciosa (gatilho secreto ativado). */
  unlockSilent?: (kind?: SilentTriggerKind) => boolean;
  getSilentLockState?: () => 'locked' | 'ready' | null;
  getSilentHint?: () => string | null;
  getSilentTriggerKind?: () => SilentTriggerKind | null;
  getSilentPointId?: () => string | null;
}

/**
 * Contrato estrutural mínimo do `RaidClockSystem` (WP5).
 *
 * O WP7 lê o restante via `getRemainingMs` para o snapshot/HUD.
 */
export interface RaidClockHandle {
  update(deltaMs: number): void;
  destroy?: () => void;
  getRemainingMs?(): number;
  /** WP1.2: fase de perigo atual (1..3). */
  getDangerPhase?(): DangerPhase;
}

const COLORS = {
  far: 0x0b100e,
  grid: 0x1b2822,
  gridStrong: 0x22312a,
  cyan: '#4fd1c5',
  ink: '#c8d0c4',
  muted: '#7d8a80',
} as const;

/** WP1.4: posição inicial do drone relativa aos pés do operador. */
const PET_SPAWN_OFFSET_X = 26;
const PET_SPAWN_OFFSET_Y = 46;

/** Normaliza a seed de entrada; inválida/ausente cai no default de dev. */
function normalizeSeed(seed: number | undefined): number {
  if (typeof seed !== 'number' || !Number.isFinite(seed)) {
    return DEFAULT_RAID_SEED;
  }

  return Math.trunc(seed) >>> 0;
}

/**
 * Seed de uma nova run quando `cmd:startRun` não informa uma.
 *
 * `Math.random` restrito à borda de UI/boot; o procgen em si só recebe a seed
 * e é determinístico (mesma seed ⇒ mesmo setor).
 */
function randomRunSeed(): number {
  return Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
}

/** `SaveSystem.load()` devolve `SaveData`; o save v3 completo tem os campos. */
function isCompleteSave(save: SaveData): save is SaveV3 {
  return save.backpack !== undefined && save.raidWasActive !== undefined;
}

/**
 * Completa um `SaveData` legado para a política de abandono (`applyAbandonedRun`
 * exige `SaveV3`). Só é usado quando `raidWasActive === true`; nesse caminho a
 * penalidade de morte P5.10 esvazia a mochila/cinto (perdendo o equipamento
 * equipado) e clona o loadout, então o fallback de grade só satisfaz o tipo.
 */
function toCompleteSave(
  save: SaveData,
): SaveV3 & { readonly petUnlocked?: boolean } {
  if (isCompleteSave(save)) {
    return save;
  }

  return {
    // Shell v3 exigido por `applyAbandonedRun` (SaveV3) — só para a política de
    // abandono; a gravação real (`SaveSystem`/`serializeSave`) usa SAVE_VERSION.
    version: 3,
    savedAt: save.savedAt,
    stash: save.stash,
    backpack: save.backpack ?? createDefaultBackpack(),
    loadout: save.loadout,
    raidWasActive: save.raidWasActive ?? false,
    ...(save.safeGrid === undefined ? {} : { safeGrid: save.safeGrid }),
    ...(save.credits === undefined ? {} : { credits: save.credits }),
    ...(save.biomeProgress === undefined
      ? {}
      : { biomeProgress: save.biomeProgress }),
    ...(save.progression === undefined
      ? {}
      : { progression: save.progression }),
    ...(save.baseWings === undefined ? {} : { baseWings: save.baseWings }),
    ...(save.preRaidBuff === undefined
      ? {}
      : { preRaidBuff: save.preRaidBuff }),
    // P5.3: preserva o desbloqueio do Pet também no shell legado.
    ...(save.petUnlocked === undefined
      ? {}
      : { petUnlocked: save.petUnlocked }),
  };
}

/** Formata um marco do relógio (ex.: 180000 → "3:00") para o toast. */
function formatClockMark(markMs: number): string {
  const totalSeconds = Math.max(0, Math.round(markMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/**
 * Raid de um setor procedural. A cena é dona da composição: monta o nível,
 * cria os sistemas na ordem validada da Etapa 2, pausa com a UI e expõe os
 * plugs do WP5/WP6/WP7.
 */
export class RaidScene extends Phaser.Scene {
  private catalog!: AssetCatalog;
  private layout!: SectorLayout;
  private plan!: PlannedLevel;
  private runSeed = DEFAULT_RAID_SEED;
  private runBiome: BiomeId = DEFAULT_BIOME;
  /** `true` quando `init` trouxe um bioma válido (cmd:startRun/boot). */
  private requestedBiome: unknown = undefined;

  private player!: Player;
  private locomotion!: LocomotionSystem;
  private aim!: AimSystem;
  private grapple!: GrappleSystem;
  private statePublisher!: StatePublisher;
  /** WP1.4: drone "Mula-01" (cofre seguro) — visual, sem física. */
  private pet: PetFollower | null = null;

  private saveSystem!: SaveSystem;
  /** WP4.1: slot ativo herdado do Abrigo (`null` = save legado/QA). */
  private activeSlot: SaveSlotId | null = null;
  private inventory!: InventorySystem;
  private combat!: CombatSystem;
  private projectiles!: ProjectileSystem;
  private noise!: NoiseSystem;
  private enemyAi!: EnemyAiSystem;
  private weapon!: WeaponSystem;
  private reticle!: ReticleSystem;
  private interaction!: InteractionSystem;
  private loot!: LootSystem;

  /** v0.4/D2: luz, escuridão e névoa de visão (FoW). */
  private lighting: LightingSystem | null = null;
  private fog: FogOfWarSystem | null = null;
  /** Array mutável e com referência ESTÁVEL: luz, FoW e IA leem o mesmo. */
  private visionBlockers: FogBlocker[] = [];
  private beaconPoints: LightingPoint[] = [];
  private fixturePoints: LightingPoint[] = [];
  private terminalPoints: LightingPoint[] = [];
  private readerPoints: LightingPoint[] = [];
  private wispPoints: LightingPoint[] = [];
  private visorPoints: Array<{
    id: string;
    x: number;
    y: number;
    faction?: 'scavenger' | 'corporate';
    alpha?: number;
  }> = [];
  private toxicPoints: Array<{
    id: string;
    x: number;
    y: number;
    color?: number;
    alpha?: number;
  }> = [];
  private anomalies: AnomalySystem | null = null;
  private anomalyView: AnomalyView | null = null;
  private bossTelegraphMarker: Phaser.GameObjects.Container | null = null;
  /**
   * WP4.10: marcadores de rádio transitórios. O valor é o tween que os remove,
   * para que o SHUTDOWN possa parar o tween antes de destruir o container.
   */
  private readonly radioMarkers = new Map<
    Phaser.GameObjects.Container,
    Phaser.Tweens.Tween
  >();
  /**
   * P5.5: VFX transitórios de dano (números flutuantes + faíscas). Guardados
   * para o cleanup parar tweens e destruir objetos sem vazar entre raids.
   */
  private readonly combatVfxObjects = new Set<
    Phaser.GameObjects.Text | Phaser.GameObjects.Rectangle
  >();
  private readonly combatVfxTweens = new Set<Phaser.Tweens.Tween>();
  private combatVfxSequence = 0;
  private fogTargets: FogTarget[] = [];
  private fogFades: FogFade[] = [];
  /** Origem da lanterna (muzzle recuado); reaproveitada por frame. */
  private readonly lanternOriginScratch: Vec2 = { x: 0, y: 0 };

  /** v0.4/D3: granadas + explosões; `world` aponta os arrays compartilhados. */
  private explosions: ExplosionSystem | null = null;
  /** WP0.3: barris explosivos, óleo, DoT, luz âmbar e cadeia. */
  private fireHazards: FireHazardSystem | null = null;
  private fireView: FireHazardView | null = null;
  /** WP2.3/C2: cacos (mall), água eletrificada (metro) e gás tóxico (labs). */
  private biomeHazards: BiomeHazardSystem | null = null;
  private biomeHazardView: BiomeHazardView | null = null;
  /** Lentidão causada pela água eletrificada (decai só em gameplay). */
  private slowRemainingMs = 0;
  private slowFactor = 1;
  /** WP2.1: cargas de demolição plantáveis com detonação temporizada. */
  private breachCharges: BreachChargeSystem | null = null;
  private fragileEntries: Array<{
    readonly id: string;
    readonly index: number;
    readonly rect: Phaser.Geom.Rectangle;
    readonly render: ExplosionRenderObject;
  }> = [];
  private destroyedFragileIndexes = new Set<number>();
  private fragileRenderObjects: ExplosionRenderObject[] = [];
  /** Preenchido só durante `useItem` (o callback decide se a granada é gasta). */
  private pendingGrenadeThrow: { x: number; y: number } | null = null;

  /** v0.4/D5: porta do cofre volátil da run. */
  private vaultDoorOpen = false;
  private vaultDoorSprite: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle | null = null;
  private vaultDoorRect: Phaser.Geom.Rectangle | null = null;
  private vaultDoorLabel: Phaser.GameObjects.Text | null = null;
  private vaultDoorCollider: Phaser.Physics.Arcade.Collider | null = null;
  private vaultDoorInteractable: Interactable | null = null;

  private extraction: RaidExtractionHandle | null = null;
  private raidClock: RaidClockHandle | null = null;
  /** WP1.2: fase de perigo corrente do relógio (1 = estável). */
  private dangerPhase: DangerPhase = 1;
  /** Patrulhas errantes pré-derivadas por fase (determinísticas pela seed). */
  private extraPatrols: ReadonlyMap<DangerPhase, readonly EnemySpawnConfig[]> =
    new Map();
  /** Fases cuja onda de reforços já foi liberada (idempotência). */
  private releasedPatrolPhases = new Set<DangerPhase>();
  /** Distância ao ponto de extração mais próximo (WP5 → WP7 publica no HUD). */
  private extractionProximityPx: number | null = null;
  /** `heldMs` do último `extraction:state`; `null` quando o canal está inativo. */
  private extractionChannelMs: number | null = null;
  /** WP1.1: último payload de extração (alarme/embarque/silencioso) para HUD/luz. */
  private extractionState: ExtractionStatePayload | null = null;
  /** WP4.11: gatilho secreto determinístico e entidade interativa da raid. */
  private silentTriggerPlan: SilentTriggerPlan | null = null;
  private silentTrigger: SilentTrigger | null = null;

  /** FSM de run: `active` durante o gameplay, `extracted`/`dead` após `run:ended`. */
  private runStatus: RunStatus = 'idle';
  /** Tempo jogado (soma de `delta` apenas em `uiMode === 'game'`). */
  private runElapsedMs = 0;
  /** Baixas confirmadas na run (contador de `enemy:died`). */
  private kills = 0;
  /** Evita `scene.restart` duplicado por clique duplo no abrigo. */
  private restartQueued = false;

  private containers: Container[] = [];

  private keyTab!: Phaser.Input.Keyboard.Key;
  private keyE!: Phaser.Input.Keyboard.Key;
  private keyG!: Phaser.Input.Keyboard.Key;
  private keyEscape!: Phaser.Input.Keyboard.Key;
  private keySlot1!: Phaser.Input.Keyboard.Key;
  private keySlot2!: Phaser.Input.Keyboard.Key;
  /** WP3.4: runtime de gamepad (null-safe; no-op sem controle/API). */
  private gamepad: GamepadSystem | null = null;
  private settingsPaused = false;
  private onPageHide: (() => void) | null = null;
  /** Instante da entrada na pausa de UI; `null` quando o gameplay está ativo. */
  private uiPausedAt: number | null = null;

  private solids: Phaser.Geom.Rectangle[] = [];
  /** WP4.5: AABBs finas para grapple/projétil; `solids` segue cheio. */
  private raycastSolids: RaycastSolidBounds[] = [];
  /**
   * Sólidos que a IA enxerga (sonda de patrulha e corpos de colisão): o
   * terreno do setor SEM os containers (que nunca entram em `solids` também).
   * Caixas são passáveis para personagens e projéteis; se entrassem aqui, a
   * sonda trataria a caixa como parede/borda.
   */
  private aiSolids: Phaser.Geom.Rectangle[] = [];
  private platformObjects: Phaser.GameObjects.TileSprite[] = [];
  private unsubscribers: Array<() => void> = [];
  private cleanedUp = false;
  private runEndHandled = false;

  constructor() {
    super({ key: SceneKeys.Raid });
  }

  init(data: RaidSceneInit = {}): void {
    this.runSeed = normalizeSeed(data.seed);
    this.requestedBiome = data.biome;
    this.activeSlot = data.slot ?? getActiveSlot() ?? null;
  }

  create(): void {
    const { data } = getGameBootContext(this);
    this.catalog = data.catalog;
    this.solids = [];
    this.raycastSolids = [];
    this.aiSolids = [];
    this.platformObjects = [];
    this.containers = [];
    this.unsubscribers = [];
    this.cleanedUp = false;
    this.runEndHandled = false;
    this.pet = null;
    this.uiPausedAt = null;
    this.extraction = null;
    this.raidClock = null;
    this.dangerPhase = 1;
    this.extraPatrols = new Map();
    this.releasedPatrolPhases = new Set();
    this.extractionProximityPx = null;
    this.extractionChannelMs = null;
    this.extractionState = null;
    this.silentTriggerPlan = null;
    this.silentTrigger = null;
    this.lighting = null;
    this.fog = null;
    this.visionBlockers = [];
    this.beaconPoints = [];
    this.fixturePoints = [];
    this.terminalPoints = [];
    this.readerPoints = [];
    this.wispPoints = [];
    this.visorPoints = [];
    this.toxicPoints = [];
    this.anomalies = null;
    this.anomalyView = null;
    this.bossTelegraphMarker = null;
    this.radioMarkers.clear();
    this.clearCombatVfx();
    this.combatVfxSequence = 0;
    this.fogTargets = [];
    this.fogFades = [];
    this.explosions = null;
    this.fireHazards = null;
    this.fireView = null;
    this.biomeHazards = null;
    this.biomeHazardView = null;
    this.slowRemainingMs = 0;
    this.slowFactor = 1;
    this.breachCharges = null;
    this.fragileEntries = [];
    this.destroyedFragileIndexes = new Set<number>();
    this.fragileRenderObjects = [];
    this.pendingGrenadeThrow = null;
    this.vaultDoorOpen = false;
    this.vaultDoorSprite = null;
    this.vaultDoorRect = null;
    this.vaultDoorLabel = null;
    this.vaultDoorCollider = null;
    this.vaultDoorInteractable = null;
    this.runStatus = 'idle';
    this.runElapsedMs = 0;
    this.kills = 0;
    this.restartQueued = false;
    this.time.paused = false;

    this.cameras.main.setBackgroundColor('#0b100e');
    this.input.mouse?.disableContextMenu();

    // WP2.3/C1b: bioma efetivo na ordem cmd:startRun.biome → ?biome= → industrial.
    const search =
      typeof window !== 'undefined' ? window.location.search : '';
    this.runBiome = resolveRaidBiome(this.requestedBiome, search);

    // Seed da RUN fixada no `init`; `layout.seed` pode mudar após retry do
    // gerador e não deve ser usada como identidade da run.
    this.layout = buildSector(this.runSeed, this.runBiome);
    // WP4.11: 1 gatilho secreto determinístico por raid, em outra sala/ala.
    this.silentTriggerPlan = deriveSilentTrigger(this.layout);
    this.plan = planLevelAssembly(this.layout);
    this.drawBackdrop();
    this.createBackgroundLayers();

    // Sólidos/tiles ANTES de qualquer sistema: `this.solids` é o array
    // compartilhado que Grapple/Locomotion/Projectile consomem e contém só
    // terreno/paredes/portas (barricadas e porta do cofre entram depois).
    // Caixas de loot NÃO entram em nenhum dos dois arrays: são atravessáveis
    // para balas e personagens (ver `createContainers`).
    const level = assembleLevel(this, this.layout, this.catalog);
    this.platformObjects = level.platformObjects;
    this.solids = level.solids;
    // WP4.5: referência estável — GrappleSystem/ProjectileSystem leem este
    // array; mutamos com push/splice (nunca reatribuímos) ao longo da run.
    this.raycastSolids = level.raycastSolids;
    this.aiSolids = [...level.solids];

    this.player = new Player(this, this.catalog, level.spawn.x, level.spawn.y);
    this.physics.add.collider(this.player, this.platformObjects);

    // v0.4: a porta do cofre e as barricadas entram nos MESMOS arrays de
    // colisão/IA usados por Grapple/Locomotion/Projectile. A porta também é
    // opaca para luz/FoW/IA enquanto fechada.
    this.createVaultDoor();
    this.registerFragileVisuals(level);
    this.createRoomProps();
    this.rebuildVisionBlockers();
    this.beaconPoints = this.layout.extractionPoints.map((point) => ({
      id: point.id,
      x: point.x,
      y: point.y,
    }));
    this.wispPoints = this.buildWispPoints();

    this.setupCamera();

    this.grapple = new GrappleSystem(
      this,
      this.player,
      this.raycastSolids,
      this.catalog,
    );

    this.locomotion = new LocomotionSystem(this, this.player, {
      solids: this.solids,
      isAnchored: () => this.grapple.isAttached(),
      onAnchoredJump: () => this.grapple.release(),
      onLand: (speed) =>
        this.spawnDust(
          this.player.x,
          this.player.y,
          Math.min(1.6, 0.6 + speed / 1600),
        ),
      // WP3.2: passos emitem ruído investigável; o NoiseSystem aplica o
      // multiplicador de furtividade do talento `survival_stealth`.
      onFootstepNoise: (x, y, radiusPx) => {
        this.noise?.emitFootstep(x, y, radiusPx, 'player');
      },
      // Backspace: registramos um no-op explícito. Sem `onReset`, o
      // LocomotionSystem chamaria o `reset()` interno e limparia
      // coyote/jump buffer; em raid a tecla é literalmente inerte.
      // `debug:resetRoom` vem pelo Event Bus e regenera a MESMA seed.
      onReset: () => undefined,
    });

    this.aim = new AimSystem(this, this.player);

    this.saveSystem = new SaveSystem({ bus: gameBus, slot: this.activeSlot });
    let initialSave = this.saveSystem.load();

    // Política D14 + P5.10: reload no meio de uma raid = run abandonada
    // (penalidade de morte determinística: mochila/cinto e conteúdos
    // perdidos, armadura/capacete com chance de perda, armas danificadas;
    // stash/cofre/progressão preservados). O save corrigido é gravado
    // imediatamente e o jogador é avisado.
    if (initialSave.raidWasActive === true) {
      const recovered = applyAbandonedRun(toCompleteSave(initialSave));
      this.saveSystem.saveNow(recovered);
      initialSave = recovered;
      gameBus.emit('ui:toast', {
        tone: 'warning',
        message:
          'INCURSÃO INTERROMPIDA — MOCHILA E CINTO PERDIDOS; EQUIPAMENTO DANIFICADO',
      });
    }

    this.inventory = new InventorySystem({
      bus: gameBus,
      initialSave,
      saveSink: this.saveSystem,
      onWeightRatioChanged: (ratio) => {
        this.player.setWeightRatio(ratio);
        this.locomotion.setWeightRatio(ratio);
        this.grapple.setWeightRatio(ratio);
      },
      onUseItem: (_item, def) => {
        const healAmount = getConsumableDef(def.id)?.healAmount;
        if (healAmount !== undefined && healAmount > 0) {
          if (!this.player.isAlive()) {
            return false;
          }

          const healMultiplier =
            this.inventory.getSkillModifiers().medkitHealMultiplier;
          const healed = this.player.heal(healAmount * healMultiplier);
          if (healed <= 0) {
            gameBus.emit('ui:toast', {
              tone: 'warning',
              message: `${def.name.toUpperCase()} — HP já está cheio.`,
            });
            return false;
          }

          return true;
        }

        if (def.id === GRENADE_DEF.id) {
          // Consumo autorizado SOMENTE pelo caminho do arremesso (`G` /
          // `cmd:throwGrenade`), que prepara `pendingGrenadeThrow` antes de
          // chamar `useItem`. O uso direto no inventário continua recusado.
          if (this.pendingGrenadeThrow !== null) {
            return true;
          }
          gameBus.emit('ui:toast', {
            tone: 'info',
            message: 'Use G para arremessar a granada.',
          });
          return false;
        }

        if (def.id === BREACH_CHARGE_ITEM_ID) {
          if (!this.player.isAlive()) {
            return false;
          }
          const result = this.breachCharges?.tryPlant() ?? {
            ok: false as const,
            reason: 'disabled' as const,
          };
          if (!result.ok) {
            gameBus.emit('ui:toast', {
              tone: 'warning',
              message: BREACH_PLANT_FAILURE_MESSAGES[result.reason],
            });
            return false;
          }
          return true;
        }

        return false;
      },
    });

    // P5.3: o Mini-Drone ("Mula-01") só existe depois de fabricado na Bancada
    // (`petUnlocked`). Saves antigos com cofre usado/3×2 são inferidos como
    // desbloqueados no parse e continuam exibindo o Pet. Sem collider: não
    // interfere em física, FoW, IA nem determinismo.
    if (this.inventory.isPetUnlocked()) {
      this.pet = new PetFollower(this, this.catalog, {
        x: level.spawn.x - PET_SPAWN_OFFSET_X,
        y: level.spawn.y - PET_SPAWN_OFFSET_Y,
        facing: 1,
      });
    } else {
      this.pet = null;
    }

    // WP3.1: consome e aplica o buff pré-raid do Médico (se houver) somente
    // nesta raid; o save é atualizado para `null` no mesmo commit.
    const preRaidBuff = this.inventory.consumePreRaidBuff();
    if (preRaidBuff) {
      const effect = resolvePreRaidBuffEffect(preRaidBuff);
      this.player.applyPreRaidBuff(effect);
      gameBus.emit('ui:toast', {
        tone: 'info',
        message:
          preRaidBuff.kind === 'max_hp'
            ? 'BUFF PRÉ-RAID ATIVO: +15 HP MÁXIMO.'
            : 'BUFF PRÉ-RAID ATIVO: +10% RESISTÊNCIA.',
      });
    }

    // WP3.2: liga os providers de talentos aos sistemas reais (default
    // neutro quando nada está alocado).
    this.grapple.setSkillModifiersProvider(() =>
      this.inventory.getSkillModifiers(),
    );

    this.combat = new CombatSystem();
    this.combat.register(this.player);

    this.projectiles = new ProjectileSystem(this, {
      getSolids: () => this.raycastSolids,
      getTargets: () => this.getProjectileTargets(),
      onTargetHit: (hit) => {
        // WP0.3: barril explosivo absorve o projétil de qualquer facção.
        if (this.fireHazards?.hitBarrel(hit.targetId, hit.damage)) {
          return;
        }
        this.combat.applyDamageById(
          hit.targetId,
          hit.damage,
          hit.faction,
          hit.penetration ?? 0,
        );
      },
      // WP2.1: lança-granadas 40mm — projétil explosivo ao impactar usa o
      // mesmo pipeline de dano radial/frágeis/ruído da granada. O callback só
      // executa em gameplay, depois de `createExplosions()`.
      onExplosion: (center, spec, faction) => {
        this.explosions?.detonatePoint(center, spec, { faction });
      },
    });

    this.noise = new NoiseSystem(gameBus);
    this.noise.setFootstepNoiseMultiplierProvider(
      () => this.inventory.getSkillModifiers().footstepNoiseMultiplier,
    );

    // PLUG WP7: substituir por derivePopulation(layout) (WP6).
    const population = this.createPopulation(this.layout);
    this.createContainers(population.containers);

    // WP1.2: reforços errantes por fase, derivados UMA vez da seed da raid.
    // A liberação acontece só quando o relógio cruza a faixa correspondente.
    this.extraPatrols = new Map<DangerPhase, readonly EnemySpawnConfig[]>([
      [2, deriveWanderingPatrols(this.layout, 2)],
      [3, deriveWanderingPatrols(this.layout, 3)],
    ]);
    this.releasedPatrolPhases = new Set();

    this.enemyAi = new EnemyAiSystem(this, {
      // `aiSolids` = terreno sem caixas; `platforms` = só os TileSprites do
      // setor. Inimigos atravessam corredores com caixas e não ganham collider
      // com containers (v0.3.1) — a passagem vale para todo personagem.
      solids: this.aiSolids,
      projectileSpawner: this.projectiles,
      getPlayerTarget: () => this.player,
      combat: this.combat,
      platforms: [...this.platformObjects],
      catalog: this.catalog,
      spawns: population.enemySpawns,
      // v0.4/D2: a IA reage à luz da lanterna (visão, não ruído). O array de
      // blockers é o MESMO mutável de Lighting/FoW: ao abrir a porta ou
      // destruir uma frágil ele é regenerado in-place e a IA vê a mudança.
      getLanternOrigin: () => this.player.eye,
      getLanternAimDeg: () => this.player.aimAngle,
      lanternBlockers: this.visionBlockers,
      // WP1.2: o relógio dita o raio de detecção e a agressão.
      getDangerPhase: () => this.dangerPhase,
      // WP2.2: looting autônomo de facções humanas em containers/pickups.
      lootWorld: {
        getSources: () => this.getEnemyLootSources(),
        takeContainerLoot: (containerId, maxItems) => {
          const container = this.containers.find(
            (candidate) => candidate.id === containerId,
          );
          if (!container) {
            return { taken: [], remaining: 0 };
          }
          return container.takeLootForFaction(maxItems);
        },
        takePickupLoot: (pickupId) =>
          this.loot?.takePickupForAi(pickupId) ?? null,
      },
      applyKnockback: (targetId, vx, vy) => {
        this.applyMeleeKnockback(targetId, vx, vy);
      },
      onBossTelegraph: (marker) => {
        this.showBossTelegraph(marker);
      },
      // WP4.10: getter LAZY — `this.layout` já existe aqui (buildSector no
      // início de `create`), e o getter acompanha o layout de cada restart.
      getLayout: () => this.layout,
      onRadioAlert: (event) => this.handleRadioAlert(event),
    });

    this.weapon = new WeaponSystem(
      this,
      this.player,
      this.inventory,
      this.projectiles,
      { isGameplayActive: () => this.isGameplayActive() },
      this.noise,
      this.aim,
      () => this.inventory.getSkillModifiers(),
    );

    this.reticle = new ReticleSystem(
      this,
      this.player,
      () => gameBus.getUiMode(),
      () => this.weapon.getSpreadDeg(),
    );

    // WP3.4: gamepad polling + mira 360°/reticular assistida. Sem controle,
    // `usesGamepadAim()` é false e todos os sistemas seguem 100% teclado/mouse.
    this.gamepad = new GamepadSystem();
    this.locomotion.setGamepadInput(this.gamepad);
    this.aim.setGamepadInput(this.gamepad);
    this.weapon.setGamepadInput(this.gamepad);
    this.grapple.setGamepadInput(this.gamepad);
    this.grapple.setAimTargetProvider(() => this.getGamepadAimPoint());
    this.reticle.setGamepadInput(this.gamepad);

    this.interaction = new InteractionSystem({
      getPlayerPosition: () => ({ x: this.player.x, y: this.player.y }),
      isGameplayActive: () => this.isGameplayActive(),
    });
    for (const container of this.containers) {
      this.interaction.register(container);
    }

    this.loot = new LootSystem({
      scene: this,
      inventory: this.inventory,
      interaction: this.interaction,
      catalog: this.catalog,
      // WP4.4: usa os sólidos REAIS do setor para assentar os drops no piso.
      getSolids: () => this.layout.solids,
    });

    // v0.4/D5: a porta é um alvo de `E` como os containers/pickups.
    this.vaultDoorInteractable = this.createVaultDoorInteractable();
    if (this.vaultDoorInteractable) {
      this.interaction.register(this.vaultDoorInteractable);
    }

    this.createExplosions();
    this.createFireHazards();
    this.createBreachCharges();
    // WP2.2: anomalias nascem ANTES da luz (provider getAnomalyPoints).
    this.createAnomalies();
    // WP2.3/C2: hazards de bioma nascem ANTES da luz (getBiomeHazardPoints).
    this.createBiomeHazards();
    this.createLightingAndFog();

    // PLUG WP7: ExtractionSystem (WP5) e RaidClockSystem (WP5).
    this.extraction = this.createExtractionSystem(this.layout, {
      scene: this,
      getPlayerCenter: () => this.player.center,
      isGameplayActive: () => this.isGameplayActive(),
      isHoldingInteract: () =>
        this.keyE.isDown || (this.gamepad?.isDown('interact') ?? false),
      onComplete: (extractionId) => this.handleExtractionComplete(extractionId),
      onProximityChange: (distancePx) => {
        this.extractionProximityPx = distancePx;
      },
      register: (target) => this.interaction.register(target),
      // WP1.1: variantes determinísticas + ondas de reforço do sinalizador.
      spawnPoint: this.layout.spawn,
      noise: this.noise,
      onAlarmStart: (payload) => this.handleAlarmStarted(payload),
      onReinforcementWave: (payload) =>
        this.handleExtractionReinforcementWave(payload),
      silentTriggerKind: this.silentTriggerPlan?.kind ?? null,
      onSilentLockedInteract: (payload) =>
        this.handleSilentLockedInteract(payload),
    });
    // WP4.11: entidade do gatilho secreto (interage via E como os demais).
    this.createSilentTrigger();
    this.raidClock = this.createRaidClock();

    this.grapple.setInteractionGuard(
      () => this.interaction.hasTarget() || gameBus.getContainer() !== null,
    );

    this.statePublisher = new StatePublisher(
      this,
      this.player,
      () => this.grapple.phase,
      {
        hp: () => this.player.hp,
        maxHp: () => this.player.maxHp,
        // Fim do stub 100/100: a estamina real vive no LocomotionSystem, que
        // é construído antes deste publisher (ver `create`). Getters públicos
        // adicionados pelo WP de movimento; sem eles o typecheck falha até a
        // integração daquela frente.
        stamina: () => this.locomotion.getStamina(),
        maxStamina: () => this.locomotion.getMaxStamina(),
        status: () => this.runStatus,
        inventory: () => this.inventory.getInventorySummary(),
        weapon: () => {
          if (!this.inventory.getEquippedWeapon()) {
            return null;
          }
          return this.weapon.getHudState() ?? this.inventory.getWeaponHudState();
        },
        interactPrompt: () => this.interaction.getPrompt(),
        enemiesAlive: () => this.enemyAi.getAliveCount(),
        raidSeed: () => this.runSeed,
        biome: () => this.runBiome,
        raidClockMs: () => this.getRaidClockRemainingMs(),
        extractionProximity: () => this.extractionProximityPx,
        extractionChannelMs: () => this.extractionChannelMs,
        extraction: () => this.toRunExtractionState(),
        dangerPhase: () => this.dangerPhase,
        boss: () => this.enemyAi?.getBossStatus() ?? null,
      },
    );

    this.setupInput();

    this.unsubscribers.push(
      gameBus.on('cmd:toggleInventory', () => {
        this.toggleInventory();
      }),
      gameBus.on('cmd:closeUi', () => {
        this.closeUi();
      }),
      gameBus.on('cmd:simulateDeath', () => {
        this.player.debugKill();
      }),
      // Mesmo cuidado da sala de teste: `createDefaultSave` repete os
      // instanceIds ao resetar o save; descartar o runtime antigo evita
      // descompasso no HUD. O RESET GERAL também emite `debug:resetRoom`,
      // que reinicia a cena com a MESMA seed.
      gameBus.on('cmd:resetSave', () => {
        this.weapon.resetRuntimeStates();
        this.statePublisher.publish();
      }),
      gameBus.on('container:state', (state) => {
        if (state !== null) {
          const mode = gameBus.getUiMode();
          if (
            mode !== 'dead' &&
            mode !== 'result' &&
            mode !== 'base' &&
            mode !== 'container'
          ) {
            this.setUiMode('container');
          }
          return;
        }

        if (gameBus.getUiMode() === 'container') {
          this.setUiMode('game');
        }
      }),
      // Resultado → BaseScene 2D (WP3.1). Só vale depois de uma run encerrada.
      gameBus.on('cmd:goToBase', () => {
        if (!this.runEndHandled) {
          return;
        }

        // A stash volta a ficar disponível e o save é gravado antes de a
        // BaseScene recarregar o perfil do storage. O cleanup da cena também
        // faz save/dispose, mas o flush explícito garante o estado mais novo.
        this.inventory.setStashAvailable(true);
        this.inventory.saveNow();
        // BUG #8: herda o slot ativo da raid para a BaseScene. Sem isso o
        // abrigo cai no slot legado/global e pode exibir/esvaziar a mochila
        // extraída de um slot diferente após o rollback de abandono.
        this.scene.start(sceneForCommand('cmd:goToBase'), {
          slot: this.activeSlot,
        });
      }),
      // Raid → nova incursão (restart com nova seed/bioma). A partir da
      // BaseScene, quem escuta `cmd:startRun` é a própria BaseScene, que
      // transiciona para a RaidScene.
      gameBus.on('cmd:startRun', (payload) => {
        const seed =
          typeof payload?.seed === 'number' && Number.isFinite(payload.seed)
            ? normalizeSeed(payload.seed)
            : randomRunSeed();
        const rawBiome = payload?.biome;
        const requested = isBiomeId(rawBiome) ? rawBiome : undefined;
        this.restartRun(seed, requested);
      }),
      // `debug:resetRoom` em raid regenera o setor com a MESMA seed e bioma.
      gameBus.on('debug:resetRoom', () => {
        this.restartRun(this.runSeed, this.runBiome);
      }),
      // Extração (WP5/WP1.1): canal/alarme → snapshot + luz + toasts de fase.
      gameBus.on('extraction:state', (state) => {
        const previousPhase = this.extractionState?.phase ?? null;
        this.extractionState = state;
        this.extractionChannelMs = state ? state.heldMs : null;

        if (
          state !== null &&
          state.variant === 'alarm' &&
          previousPhase !== state.phase &&
          state.phase === 'ready'
        ) {
          gameBus.emit('ui:toast', {
            tone: 'success',
            message: 'EXTRAÇÃO LIBERADA — ENTRE NA ZONA PARA EMBARCAR.',
          });
        }
      }),
      // Baixas da run; o contador é zerado no início de cada run.
      gameBus.on('enemy:died', () => {
        this.kills += 1;
      }),
      // v0.4: teclado/UI/smoke usam o MESMO caminho de arremesso.
      gameBus.on('cmd:throwGrenade', (point) => {
        this.handleThrowGrenade(point.x, point.y);
      }),
      gameBus.on('cmd:openVaultDoor', ({ doorId }) => {
        this.handleOpenVaultDoor(doorId);
      }),
      // Toda mutação de mochila/cinto (loot, caixa, granada, keycard) já
      // publica `inventory:state`; o HUD tático acompanha sem polling.
      gameBus.on('inventory:state', () => {
        this.publishTactical();
      }),
      // P5.5 (#9/#10): dano no jogador (micro shake) e VFX no inimigo
      // (números flutuantes + faíscas); hit-flash/tint ficam nos visuais.
      gameBus.on('combat:hit', (payload) => {
        this.handleCombatHitVfx(payload);
      }),
      // P5.6: itens/armas/equipamentos largados na raid viram pickups no chão
      // aos pés do jogador (preservando durability/mods), coletáveis com `E`.
      gameBus.on('inventory:itemDropped', (payload) => {
        this.loot.spawnDroppedInstance(
          payload.instance,
          this.player.x,
          this.player.y,
        );
      }),
    );

    this.onPageHide = () => {
      this.inventory.saveNow();
    };
    window.addEventListener('pagehide', this.onPageHide);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);

    gameBus.publishUiMode('game');
    this.startRun();
  }

  override update(time: number, delta: number): void {
    const settingsWasOpen = gameBus.getSettingsOpen();
    const uiModeBefore = gameBus.getUiMode();
    this.gamepad?.update(delta);
    this.handleUiInput();
    this.syncSettingsPause();

    const uiMode = gameBus.getUiMode();
    const settingsOpen = gameBus.getSettingsOpen();
    // B/Cancel de menu fechou um overlay neste frame: evita que a mesma borda
    // vire "interagir" no gameplay recém-retomado.
    const closedByNav =
      (uiModeBefore !== 'game' && uiMode === 'game') ||
      (settingsWasOpen && !settingsOpen);
    const gameplayActive = uiMode === 'game' && !settingsOpen && !closedByNav;

    // Pausa de UI (qualquer modo != game) congela temporizadores das cargas.
    this.breachCharges?.setPaused(!gameplayActive);

    if (gameplayActive) {
      this.locomotion.update(delta);
      this.applyActiveSlow(delta);
      this.player.rig.root.setPosition(this.player.x, this.player.y);
      this.aim.update();
      this.fog?.update(delta, this.player.eye, this.player.aimAngle);
      this.updateFogFades(delta);
      this.updateAnomalies(delta);
      this.updateBiomeHazards(delta);
      this.lighting?.update(delta);
      this.updateSilentTriggerCue();
      this.weapon.update(delta);
      // Interação antes do grapple para o guard do `E` enxergar o alvo do
      // frame corrente (mesma correção F4 da sala de teste).
      this.interaction.update();
      this.grapple.update(time, delta);
      this.enemyAi.update(delta);
      this.projectiles.update(delta);
      this.updateExplosions(delta);
      this.updateFireHazards(delta);
      this.updateBreachCharges(delta);
      this.handleInteractionInput();

      // Tempo de run: só gameplay acumula (pausa de UI congela o relógio).
      this.runElapsedMs += Math.min(Math.max(0, delta), MAX_TICK_DELTA_MS);

      // Ordem 4.4: extração antes do relógio.
      if (this.extraction) {
        this.extraction.update(delta);
      }
      // A extração pode ter encerrado a run neste frame; nesse caso o clock
      // não deve dar um último tick (o relógio já está pausado no resultado).
      if (this.raidClock && !this.runEndHandled) {
        this.raidClock.update(delta);
      }
    } else if (uiMode === 'container' && !settingsOpen && !closedByNav) {
      this.handleContainerCloseInput();
    }

    // Roda em todos os modos: retícula desenha só em 'game' e some na UI.
    this.reticle.update(delta);

    this.loot.update();
    this.player.syncRig(time, delta);
    this.pet?.update(delta, this.player);
    this.grapple.render();

    if (!this.player.isAlive() && !this.runEndHandled) {
      this.handleRunEnd('killed');
    }

    this.statePublisher.update(delta);
  }

  /** Seed da run (identidade da raid; pode diferir de `layout.seed`). */
  getRunSeed(): number {
    return this.runSeed;
  }

  /** WP2.3/C1b: bioma efetivo da run atual. */
  getRunBiome(): BiomeId {
    return this.runBiome;
  }

  /** Layout montado; exposto para depuração e para o wiring do WP7. */
  getLayout(): SectorLayout {
    return this.layout;
  }

  /** WP4.11: definição do ponto de extração (topologia/entryDirections). */
  getExtractionPointDefinition(
    extractionId: string,
  ): SectorExtractionPoint | null {
    return (
      this.layout.extractionPoints.find(
        (point) => point.id === extractionId,
      ) ?? null
    );
  }

  /** WP4.11: gatilho secreto da raid (debug/testes de integração). */
  getSilentTrigger(): SilentTrigger | null {
    return this.silentTrigger;
  }

  /** Distância (px) ao ponto de extração mais próximo, ou `null`. */
  getExtractionProximityPx(): number | null {
    return this.extractionProximityPx;
  }

  /** Restante do relógio em ms (0 após expirar; `null` sem relógio). */
  getRaidClockRemainingMs(): number | null {
    return this.raidClock?.getRemainingMs?.() ?? null;
  }

  /* ------------------------------------------------------------------------ */
  /* Ciclo de run e plugs                                                     */
  /* ------------------------------------------------------------------------ */

  /** População do setor: tradução pura do layout para spawns/containers (WP6). */
  protected createPopulation(layout: SectorLayout): RaidPopulationData {
    return derivePopulation(layout);
  }

  /**
   * Sistema de extração (beacons, canal de 3 s, `extraction:state`).
   * As `deps` da cena já batem com as options do WP5; os pontos vêm do layout.
   */
  protected createExtractionSystem(
    layout: SectorLayout,
    deps: RaidExtractionDeps,
  ): RaidExtractionHandle | null {
    return new ExtractionSystem({
      ...deps,
      extractionPoints: layout.extractionPoints,
    });
  }

  /**
   * Relógio da raid (countdown por delta; imune ao Clock do Phaser 3.90).
   * Expiração = fim de run como morte (`timeout`), regra D10.
   */
  protected createRaidClock(): RaidClockHandle | null {
    return new RaidClockSystem({
      onExpire: () => this.handleRunEnd('timeout'),
      onWarn: (markMs) => {
        gameBus.emit('ui:toast', {
          tone: 'warning',
          message: `TEMPO DE INCURSÃO RESTANTE: ${formatClockMark(markMs)}`,
        });
      },
      onDangerPhaseChange: (phase) => this.handleDangerPhaseChange(phase),
    });
  }

  /** Fase de perigo corrente (1 estável, 2 alerta, 3 colapso). */
  getDangerPhase(): DangerPhase {
    return this.dangerPhase;
  }

  /**
   * WP1.2: reação à troca de faixa do relógio. A cena é o único ponto de
   * wiring: iluminação, áudio e IA leem `getDangerPhase` nos próprios updates;
   * aqui liberamos as patrulhas errantes e publicamos o HUD imediatamente.
   */
  private handleDangerPhaseChange(phase: DangerPhase): void {
    const next = normalizeDangerPhase(phase);
    if (next === this.dangerPhase) {
      return;
    }
    this.dangerPhase = next;

    this.releaseWanderingPatrols(next);
    this.statePublisher?.publish();

    if (next === 2) {
      gameBus.emit('ui:toast', {
        tone: 'warning',
        message: 'ALERTA DE SETOR — O COMPLEXO DETECTOU A INCURSÃO.',
      });
    } else if (next === 3) {
      gameBus.emit('ui:toast', {
        tone: 'error',
        message: 'COLAPSO CRÍTICO — EXTRAIA AGORA. PATRULHAS DE PRESSÃO A CAMINHO.',
      });
      gameBus.emit('audio:sfx', { key: 'ui_denied', volume: 0.85, pitch: 0.8 });
    }
  }

  /**
   * Libera as patrulhas errantes até a fase corrente, uma vez por fase. Os
   * configs já vieram determinísticos de `deriveWanderingPatrols(this.layout,
   * fase)` no `create`; aqui só entram no `EnemyAiSystem` e no FoW.
   */
  private releaseWanderingPatrols(phase: DangerPhase): void {
    for (const target of [2, 3] as const) {
      if (target > phase || this.releasedPatrolPhases.has(target)) {
        continue;
      }
      this.releasedPatrolPhases.add(target);

      const spawns = this.extraPatrols.get(target) ?? [];
      if (spawns.length === 0 || !this.enemyAi) {
        continue;
      }

      const spawned = this.enemyAi.spawnReinforcements(spawns);
      this.registerEnemyFogTargets(spawned);
      this.fog?.setTargets(this.fogTargets);
    }
  }

  /**
   * Início de run: FSM `active`, contadores zerados, `raidWasActive = true` no
   * save v3 (gravação imediata) e `run:started` (não retido, só emit).
   * Extração/relógio nascem zerados junto com a cena; num restart o `create`
   * inteiro é re-executado.
   */
  private startRun(): void {
    this.runStatus = 'active';
    this.runElapsedMs = 0;
    this.kills = 0;
    this.extractionChannelMs = null;
    this.extractionState = null;
    // WP1.2: relógio recém-criado já pode estar em fase avançada (QA/override).
    this.dangerPhase = normalizeDangerPhase(
      this.raidClock?.getDangerPhase?.() ?? 1,
    );

    // v0.3.1: incursão = stash travada. Cobre todos os caminhos de início de
    // run (boot, `cmd:startRun` após o abrigo e `debug:resetRoom`), pois o
    // restart recria a cena e passa por aqui. Publica `inventory:state` só na
    // transição (o método ignora chamadas redundantes).
    this.inventory.setStashAvailable(false);

    this.inventory.setRaidWasActive(true);
    this.inventory.saveNow();

    gameBus.emit('run:started', { seed: this.runSeed, biome: this.runBiome });
    this.statePublisher.publish();
    this.publishTactical();
  }

  /**
   * Reinicia a cena (nova seed em `cmd:startRun`, mesma em `debug:resetRoom`).
   *
   * Se a run ainda estiver ativa, fecha a bookkeeping antes do restart: o
   * `cleanup` do shutdown grava o save e um `raidWasActive=true` remanescente
   * faria a política de abandono disparar no `create` seguinte.
   */
  private restartRun(seed: number, biome?: BiomeId): void {
    if (this.restartQueued) {
      return;
    }
    this.restartQueued = true;

    if (!this.runEndHandled) {
      this.runEndHandled = true;
      this.runStatus = 'dead';
      this.inventory.setRaidWasActive(false);
    }

    // Flush síncrono sempre antes do restart — inclusive saindo do Abrigo
    // (`runEndHandled === true`, onde antes só o cleanup do SHUTDOWN gravava):
    // garante que loadout (ambos os slots), activeIndex, mods, durabilidade e
    // equipamento equipados no Abrigo estejam no storage antes de o novo
    // `create` reler o save.
    this.inventory.saveNow();
    this.scene.restart({
      seed,
      ...(biome !== undefined ? { biome } : {}),
      ...(this.activeSlot !== null ? { slot: this.activeSlot } : {}),
    });
  }

  /**
   * Fim de run por morte (`killed`) ou expiração do relógio (`timeout`).
   *
   * Morte em raid NÃO abre respawn: captura o conteúdo da mochila/cinto ANTES
   * de `handleDeath(runSeed)` (que aplica a penalidade P5.10 determinística),
   * combina essas perdas com `penalty.lostEquipped` (mochila/cinto equipados
   * e armadura/capacete perdidos) em `lost[]`, publica `run:ended`, zera
   * `raidWasActive` no save e pausa em 'result'.
   */
  protected handleRunEnd(cause: 'killed' | 'timeout'): void {
    if (this.runEndHandled) {
      return;
    }
    this.runEndHandled = true;
    this.runStatus = 'dead';
    this.extractionChannelMs = null;
    this.extractionState = null;
    this.player.arcadeBody.setVelocity(0, 0);

    if (cause === 'killed') {
      gameBus.emit('audio:sfx', { key: 'player_death', volume: 0.9 });
    }

    // Política P5.10: captura os conteúdos das grades antes de `handleDeath`
    // (a mochila é esvaziada e equipamento equipado pode ser perdido). O
    // `lost[]` final combina conteúdos + `penalty.lostEquipped` e usa
    // `computeLost`, que agrega por `defId` e ordena de forma determinística.
    const belt = this.inventory.getBeltGrid();
    const contentLosses = [
      ...this.inventory.getBackpack().items,
      ...(belt ? belt.items : []),
    ];
    const penalty = this.inventory.handleDeath(this.runSeed);
    const equippedLosses = penalty.lostEquipped.map((entry) => ({
      instance: {
        instanceId: '',
        defId: entry.defId,
        quantity: entry.quantity,
      },
      x: 0,
      y: 0,
    }));
    const lost = computeLost([...contentLosses, ...equippedLosses]);

    const stats: RunStats = {
      outcome: 'dead',
      cause,
      seed: this.runSeed,
      elapsedMs: Math.round(this.runElapsedMs),
      kills: this.kills,
      carried: null,
      lost,
    };

    gameBus.publishRunEnded({ outcome: 'dead', cause, stats });
    this.inventory.setRaidWasActive(false);
    this.inventory.saveNow();
    this.setUiMode('result');
  }

  /**
   * Porta de conclusão do canal de extração: mochila INTACTA, stats `carried`,
   * `run:ended` e pausa em 'result' (sem `handleDeath`).
   */
  protected handleExtractionComplete(extractionId: string): void {
    void extractionId;

    if (this.runEndHandled) {
      return;
    }
    this.runEndHandled = true;
    this.runStatus = 'extracted';
    this.extractionChannelMs = null;
    this.extractionState = null;
    this.player.arcadeBody.setVelocity(0, 0);

    const stats: RunStats = {
      outcome: 'extracted',
      cause: 'extraction',
      seed: this.runSeed,
      elapsedMs: Math.round(this.runElapsedMs),
      kills: this.kills,
      carried: computeCarried(this.inventory.getBackpack().items),
      lost: null,
    };

    gameBus.publishRunEnded({ outcome: 'extracted', cause: 'extraction', stats });
    this.inventory.setRaidWasActive(false);
    this.inventory.saveNow();
    this.setUiMode('result');
  }

  /* ------------------------------------------------------------------------ */
  /* WP1.1 — extração sob pressão                                             */
  /* ------------------------------------------------------------------------ */

  /** Alarme recém-ativado: feedback textual imediato (o som vem do AudioSystem). */
  private handleAlarmStarted(payload: ExtractionWavePayload): void {
    void payload;
    const seconds = Math.round(EXTRACTION_ALARM_CONFIG.alarmDurationMs / 1000);
    gameBus.emit('ui:toast', {
      tone: 'warning',
      message: `SINALIZADOR ATIVADO — DEFENDA A ZONA POR ${seconds}s.`,
    });
  }

  /* ------------------------------------------------------------------------ */
  /* WP4.11 — extração silenciosa, gatilho secreto e pistas sutis              */
  /* ------------------------------------------------------------------------ */

  /** Interação com a saída silenciosa trancada: dica exata + som negado. */
  private handleSilentLockedInteract(payload: SilentLockedInteractPayload): void {
    gameBus.emit('ui:toast', {
      tone: 'warning',
      message: payload.hint,
    });
    gameBus.emit('audio:sfx', silentTriggerDeniedSfx());
  }

  /**
   * Resolve a ativação do gatilho secreto: `lever` é gratuito, `hacker` debita
   * 150 CR do saldo persistente e `override` consome 1× `loot_electronics` OU
   * 1× `item_keycard` (eletrônico primeiro) da Mochila/Cinto/safeGrid.
   * Falha mantém o gatilho inativo e a saída trancada.
   */
  private handleSilentTriggerActivate(trigger: SilentTrigger): boolean {
    if (
      !this.extraction ||
      this.extraction.unlockSilent === undefined ||
      this.extraction.getSilentPointId?.() === null
    ) {
      return false;
    }
    const kind = trigger.kind;
    if (kind === 'hacker') {
      if (
        !this.inventory.canAfford(SILENT_HACKER_COST_CR) ||
        !this.inventory.spendCredits(SILENT_HACKER_COST_CR)
      ) {
        gameBus.emit('ui:toast', {
          tone: 'error',
          message: `CR INSUFICIENTE: O TERMINAL CLANDESTINO EXIGE ${SILENT_HACKER_COST_CR} CR.`,
        });
        gameBus.emit('audio:sfx', silentTriggerDeniedSfx());
        return false;
      }
      gameBus.emit('ui:toast', {
        tone: 'info',
        message: `TAXA PAGA: -${SILENT_HACKER_COST_CR} CR — CONTATO ANÔNIMO ACIONADO.`,
      });
    } else if (kind === 'override') {
      const used = this.inventory.consumeItemFromAnyGrid(
        SILENT_OVERRIDE_ITEM_IDS,
        1,
      );
      if (!used) {
        gameBus.emit('ui:toast', {
          tone: 'error',
          message: 'OVERRIDE FALHOU — REQUER 1× ELETRÔNICO OU KEYCARD.',
        });
        gameBus.emit('audio:sfx', silentTriggerDeniedSfx());
        return false;
      }
      gameBus.emit('ui:toast', {
        tone: 'info',
        message: 'OVERRIDE APLICADO — 1× ELETRÔNICO/KEYCARD CONSUMIDO.',
      });
    }

    if (!this.extraction.unlockSilent?.(kind)) {
      return false;
    }
    gameBus.emit('ui:toast', {
      tone: 'success',
      message: SILENT_EXTRACTION_UNLOCKED_TOAST,
    });
    gameBus.emit('audio:sfx', silentTriggerConfirmSfx(kind));
    return true;
  }

  /** Cria o gatilho secreto determinístico e registra no InteractionSystem. */
  private createSilentTrigger(): void {
    const plan = this.silentTriggerPlan;
    if (!plan || !this.interaction) {
      return;
    }
    const trigger = new SilentTrigger(this, {
      id: plan.id,
      kind: plan.kind,
      roomId: plan.roomId,
      x: plan.x,
      y: plan.y,
      catalog: this.catalog,
      onActivate: (target) => this.handleSilentTriggerActivate(target),
    });
    this.silentTrigger = trigger;
    this.interaction.register(trigger);
  }

  /** Ponto de luz discreto do gatilho (pista visual sutil). */
  private getSilentTriggerLightPoints(): readonly LightingPoint[] {
    const trigger = this.silentTrigger;
    if (!trigger) {
      return [];
    }
    return [trigger.getLightPoint()];
  }

  /** Pista sonora de proximidade: o AudioSystem faz throttle/atenuação. */
  private updateSilentTriggerCue(): void {
    const trigger = this.silentTrigger;
    if (!trigger || trigger.isActivated()) {
      return;
    }
    const center = this.player.center;
    const distancePx = Math.hypot(trigger.x - center.x, trigger.y - center.y);
    if (distancePx > SILENT_TRIGGER_CUE_MAX_DISTANCE_PX) {
      return;
    }
    gameBus.emit('audio:silent-trigger', {
      kind: trigger.kind,
      x: trigger.x,
      y: trigger.y,
      distancePx,
    });
  }

  /**
   * Onda do alarme: deriva spawns determinísticos das salas vizinhas, registra
   * no `EnemyAiSystem` e no FoW (mesmo caminho das patrulhas do WP1.2).
   */
  private handleExtractionReinforcementWave(payload: ExtractionWavePayload): void {
    if (!this.enemyAi) {
      return;
    }

    // WP4.11: contexto real da câmera/LoS para spawns fora da tela e
    // multidirecionais. `visionBlockers` é a mesma referência de luz/FoW/IA.
    const view = this.cameras.main.worldView;
    const spawns = deriveExtractionReinforcements(
      this.layout,
      payload.extractionId,
      payload.wave,
      EXTRACTION_ALARM_CONFIG,
      {
        player: this.player.center,
        viewport: {
          x: view.x,
          y: view.y,
          width: view.width,
          height: view.height,
        },
        visionBlockers: this.visionBlockers,
        minDistancePx: REINFORCEMENT_MIN_DISTANCE_PX,
      },
    );
    if (spawns.length === 0) {
      return;
    }

    // INTEGRAÇÃO WP4.10: a base da extração é o alvo de todos os reforços e
    // as direções reais da câmara são distribuídas por índice dentro da onda.
    // Ordem por onda: 1 = pressão direta (`engage`), 2 = flanco
    // (`reposition_flank`) — ambas aparecem ao longo do alarme.
    const point = this.getExtractionPointDefinition(payload.extractionId);
    const initialMode = payload.wave % 2 === 1 ? 'engage' : 'reposition_flank';
    const spawned = this.enemyAi.spawnReinforcements(spawns, {
      initialMode,
      targetPoint: point ? { x: point.x, y: point.y } : null,
      entryDirections: point?.entryDirections,
    });
    this.registerEnemyFogTargets(spawned);
    this.fog?.setTargets(this.fogTargets);

    gameBus.emit('ui:toast', {
      tone: 'error',
      message: `ONDA ${payload.wave} — REFORÇOS HOSTIS NA ZONA.`,
    });
  }

  /** Payload do Event Bus → campo opcional do snapshot de 10 Hz. */
  private toRunExtractionState(): RunExtractionState | null {
    const state = this.extractionState;
    if (!state) {
      return null;
    }
    const phase = state.phase;
    if (phase === 'idle') {
      return null;
    }

    return {
      id: state.extractionId,
      variant: state.variant,
      phase,
      heldMs: state.heldMs,
      totalMs: state.totalMs,
      remainingMs: state.remainingMs,
      progress: state.progress,
      hostileWarning: state.hostileWarning,
      reinforcementWave: state.reinforcementWave,
      ...(state.variant === 'silent'
        ? {
            lockState:
              state.lockState ??
              this.extraction?.getSilentLockState?.() ??
              'ready',
            hint:
              state.hint ?? this.extraction?.getSilentHint?.() ?? null,
            triggerKind:
              state.triggerKind ??
              this.extraction?.getSilentTriggerKind?.() ??
              null,
          }
        : {}),
    };
  }

  /**
   * Pontos de luz do alarme (WP1.1). O `LightingSystem` aplica o pulso na
   * cadência da sirene; aqui só entram a posição, a cor por progresso e a força
   * da fase. `ready`/`boarding` mantêm um brilho de confirmação.
   */
  private getAlarmLightPoints(): readonly LightingPoint[] {
    const state = this.extractionState;
    if (!state) {
      return [];
    }

    const point = this.layout.extractionPoints.find(
      (candidate) => candidate.id === state.extractionId,
    );
    if (!point) {
      return [];
    }

    const alpha =
      state.phase === 'alarm' ? 1 : state.phase === 'boarding' ? 0.5 : 0.72;
    const color =
      state.phase === 'alarm'
        ? alarmColorForProgress(state.progress)
        : EMISSIVE_COLORS.cyan;

    return [
      {
        id: `extraction-alarm-${state.extractionId}`,
        x: point.x,
        y: point.y - 30,
        color,
        alpha,
      },
    ];
  }

  /* ------------------------------------------------------------------------ */
  /* Input, UI e ciclo de vida                                                */
  /* ------------------------------------------------------------------------ */

  private setupInput(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('Teclado indisponível para a raid.');
    }

    // Backspace DELIBERADAMENTE fora: a run não tem reset de sala. O
    // LocomotionSystem já registra `addCapture(BACKSPACE)` e impede a
    // navegação do navegador; o WP7 liga `debug:resetRoom` à regeneração da
    // MESMA seed.
    keyboard.addCapture([
      Phaser.Input.Keyboard.KeyCodes.TAB,
      Phaser.Input.Keyboard.KeyCodes.ESC,
      Phaser.Input.Keyboard.KeyCodes.E,
      Phaser.Input.Keyboard.KeyCodes.G,
    ]);

    this.keyTab = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.TAB);
    this.keyE = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.keyG = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.G);
    this.keyEscape = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
    this.keySlot1 = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ONE);
    this.keySlot2 = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.TWO);
  }

  /** Input de UI roda mesmo pausado: Tab/Escape/slots/gamepad. */
  private handleUiInput(): void {
    if (this.gamepad?.wasPressed('select')) {
      gameBus.publishSettingsOpen(!gameBus.getSettingsOpen());
    }

    const settingsOpen = gameBus.getSettingsOpen();
    if (!settingsOpen) {
      if (Phaser.Input.Keyboard.JustDown(this.keyTab)) {
        this.toggleInventory();
      }

      if (Phaser.Input.Keyboard.JustDown(this.keyEscape)) {
        this.closeUi();
      }

      if (this.gamepad?.wasPressed('menu')) {
        const mode = gameBus.getUiMode();
        if (mode === 'game') {
          this.toggleInventory();
        } else if (mode === 'inventory') {
          this.closeUi();
        }
      }
    }

    if (!gameBus.getSettingsOpen() && gameBus.getUiMode() === 'game') {
      if (Phaser.Input.Keyboard.JustDown(this.keySlot1)) {
        gameBus.emit('cmd:switchWeapon', { index: 0 });
      }
      if (Phaser.Input.Keyboard.JustDown(this.keySlot2)) {
        gameBus.emit('cmd:switchWeapon', { index: 1 });
      }
      if (Phaser.Input.Keyboard.JustDown(this.keyG)) {
        gameBus.emit('cmd:throwGrenade', this.getAimWorldPoint());
      }
      if (this.gamepad?.wasPressed('swap')) {
        this.switchWeaponFromGamepad();
      }
      if (this.gamepad?.wasPressed('quickUse')) {
        this.handleQuickUse();
      }
    }

    // Sem branch de Backspace: em raid a morte encerra a run (WP7); não há
    // respawn nem reset de sala.
  }

  /** `E`/B depois do update da interação, para ter prioridade sobre o grapple. */
  private handleInteractionInput(): void {
    const pressed =
      Phaser.Input.Keyboard.JustDown(this.keyE) ||
      (this.gamepad?.wasPressed('interact') ?? false);
    if (!pressed) {
      return;
    }

    if (this.interaction.hasTarget()) {
      this.interaction.interact();
    }
  }

  /** Com container aberto, `E` fecha o painel (sem reabrir). */
  private handleContainerCloseInput(): void {
    if (!Phaser.Input.Keyboard.JustDown(this.keyE)) {
      return;
    }

    this.interaction.interact();
  }

  private toggleInventory(): void {
    const mode = gameBus.getUiMode();

    if (mode === 'game') {
      this.inventory.publishInventory();
      this.setUiMode('inventory');
    } else if (mode === 'inventory') {
      this.setUiMode('game');
    }
  }

  private closeUi(): void {
    const mode = gameBus.getUiMode();

    if (mode === 'inventory') {
      this.setUiMode('game');
    } else if (mode === 'container') {
      this.interaction.closeContainer();
    }
  }

  /**
   * Entra/sai do modo de UI, pausando física E relógio da cena.
   *
   * `result` e `base` usam a mesma pausa total do `dead` (nenhum gameplay
   * acumula): velocidade zerada, física pausada, `time.paused` e
   * `uiPausedAt`. A retomada desloca os timers do WeaponSystem por
   * `shiftTimers` — necessário porque, no Phaser 3.90, `scene.time.now` não
   * congela com `time.paused` (o Clock grava `now` antes de checar `paused`).
   */
  private setUiMode(mode: UiMode): void {
    if (mode === 'game') {
      this.time.paused = false;
      this.physics.world.resume();

      if (this.uiPausedAt !== null) {
        const pausedMs = Math.max(0, this.time.now - this.uiPausedAt);
        this.uiPausedAt = null;
        this.weapon?.shiftTimers(pausedMs);
      }

      // Reflete troca/equipamento feito na UI parada sem avançar timers.
      this.weapon?.refreshEquipment();
    } else {
      if (this.uiPausedAt === null) {
        this.uiPausedAt = this.time.now;
      }
      this.player.arcadeBody.setVelocity(0, 0);
      this.physics.world.pause();
      this.time.paused = true;
    }

    gameBus.publishUiMode(mode);

    if (this.statePublisher) {
      this.statePublisher.publish();
    }
  }

  private isGameplayActive(): boolean {
    return gameBus.getUiMode() === 'game' && !gameBus.getSettingsOpen();
  }

  /* ------------------------------------------------------------------------ */
  /* Montagem do mundo                                                        */
  /* ------------------------------------------------------------------------ */

  private drawBackdrop(): void {
    const { width, height } = this.layout.world;

    this.add
      .graphics()
      .setDepth(-30)
      .fillStyle(COLORS.far, 1)
      .fillRect(0, 0, width, height);

    const grid = this.add.graphics().setDepth(-10);
    grid.lineStyle(1, COLORS.grid, 0.55);
    for (let x = 0; x <= width; x += 96) {
      grid.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += 96) {
      grid.lineBetween(0, y, width, y);
    }
    grid.lineStyle(2, COLORS.gridStrong, 0.75);
    for (let x = 0; x <= width; x += 480) {
      grid.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += 480) {
      grid.lineBetween(0, y, width, y);
    }

    this.add
      .text(
        72,
        72,
        `RAID // SEED ${this.runSeed} // ${getBiomeDefinition(this.runBiome).name.toUpperCase()}`,
        {
          fontFamily: 'monospace',
          fontSize: '20px',
          color: COLORS.ink,
        },
      )
      .setDepth(1);
    this.add
      .text(
        72,
        100,
        `${this.layout.rooms.length} SALAS · ${width}×${height} · ${this.layout.solids.length} SÓLIDOS`,
        {
          fontFamily: 'monospace',
          fontSize: '11px',
          color: COLORS.muted,
        },
      )
      .setDepth(1);

    const spawn = this.layout.spawn;
    this.add
      .text(spawn.x, spawn.y - 112, `SPAWN // SEED ${this.runSeed}`, {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: COLORS.cyan,
      })
      .setOrigin(0.5, 1)
      .setAlpha(0.72)
      .setDepth(1);
  }

  /**
   * WP0.3: camadas de fundo industrial em parallax sutil (abaixo do piso e
   * dos props, sem colisão). Camada sem textura disponível é omitida.
   */
  private createBackgroundLayers(): void {
    createRaidBackdrop(this, this.layout, this.catalog);
  }

  /**
   * Props decorativos determinísticos por sala (lote v4, F2). Só visual: nada
   * entra em `solids`/`aiSolids`, então colisão, visão e IA não mudam.
   */
  private createRoomProps(): void {
    for (const prop of planRoomProps(this.layout)) {
      const entry = this.catalog.assets[prop.key];
      if (!entry) {
        continue;
      }

      if (!this.textures.exists(prop.key)) {
        createFallbackTexture(this, entry);
      }

      const origin = catalogPivotOrigin(entry);
      const display = getCatalogDisplayScale(this, entry);
      const image = this.add
        .image(prop.x, prop.y, prop.key)
        .setOrigin(origin.x, origin.y)
        .setScale(display.x, display.y)
        .setDepth(prop.depth);
      if (prop.tint !== undefined) {
        image.setTint(prop.tint);
      }

      // v2: luminárias de teto e terminais viram fontes de luz locais.
      if (prop.key === 'prop_light_fixture' || prop.light === 'fixture') {
        this.fixturePoints.push({
          id: `fixture-${this.fixturePoints.length}-${prop.roomId}`,
          x: prop.x,
          y: prop.y,
        });
      } else if (prop.key === 'prop_terminal' || prop.light === 'terminal') {
        this.terminalPoints.push({
          id: `terminal-${this.terminalPoints.length}-${prop.roomId}`,
          x: prop.x,
          y: prop.y,
        });
      }
    }
  }

  /**
   * Pontos de névoa rasteira: piso das salas grandes/poços, determinístico pelo
   * layout. O LightingSystem limita ao pool e faz o drift horizontal.
   */
  private buildWispPoints(): LightingPoint[] {
    const points: LightingPoint[] = [];
    for (const room of this.layout.rooms) {
      if (points.length >= 10) {
        break;
      }
      if (
        room.kind !== 'vault' &&
        room.kind !== 'extraction' &&
        room.kind !== 'shaft' &&
        room.kind !== 'hall'
      ) {
        continue;
      }
      points.push({
        id: `wisp-${room.id}`,
        x: room.bounds.x + room.bounds.width / 2,
        y: room.bounds.y + room.bounds.height - 34,
      });
    }
    return points;
  }

  /** Frame-a-frame da explosão do lote v4 (F4). Sem arte, não faz nada. */
  private spawnExplosionFx(x: number, y: number, radius: number): void {
    spawnExplosionBurst(this, this.catalog, x, y, radius);
  }

  /** Poeira de aterrissagem (F4); pequena, sem impacto de gameplay. */
  private spawnDust(x: number, y: number, strength = 1): void {
    spawnDustPuff(this, this.catalog, x, y, strength);
  }

  private createContainers(definitions: readonly ContainerDefinition[]): void {
    for (const definition of definitions) {
      // v0.3.1/v0.5: caixa de loot inteiramente atravessável — sem corpo
      // Arcade, sem collider e sem AABB em `solids`/`aiSolids`. Balas e
      // granadas usam só terreno/paredes/portas; o grapple não ancora nela;
      // a interação `E` e o FoW leem `container.bounds` diretamente.
      const container = new Container(definition, {
        scene: this,
        inventory: this.inventory,
      });

      this.containers.push(container);
    }
  }

  /* ------------------------------------------------------------------------ */
  /* v0.4: porta do cofre, explosivos, luz e FoW                              */
  /* ------------------------------------------------------------------------ */

  /** Corpo físico + visual da porta; a AABB entra em `solids`/`aiSolids`. */
  private createVaultDoor(): void {
    const door = this.layout.vaultDoor;
    if (!door) {
      return;
    }

    const doorEntry = this.catalog.assets['prop_vault_door'];
    let sprite: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle;

    if (doorEntry) {
      // A arte tem 48×96 e pivot na base; o AABB da porta é 1×2 tiles.
      if (!this.textures.exists(doorEntry.key)) {
        createFallbackTexture(this, doorEntry);
      }
      const image = this.add
        .image(door.x + door.width / 2, door.y + door.height, doorEntry.key)
        .setOrigin(
          doorEntry.pivot.x / doorEntry.width,
          doorEntry.pivot.y / doorEntry.height,
        )
        .setScale(
          getCatalogDisplayScale(this, doorEntry).x * (door.width / doorEntry.width),
          getCatalogDisplayScale(this, doorEntry).y * (door.height / doorEntry.height),
        )
        .setDepth(1);
      sprite = image;
    } else {
      sprite = this.add
        .rectangle(
          door.x + door.width / 2,
          door.y + door.height / 2,
          door.width,
          door.height,
          0x4a4033,
          0.98,
        )
        .setStrokeStyle(2, 0xd9a441, 0.95)
        .setDepth(1);
    }

    this.physics.add.existing(sprite, true);
    (sprite.body as Phaser.Physics.Arcade.StaticBody).updateFromGameObject();

    this.vaultDoorSprite = sprite;
    this.vaultDoorCollider = this.physics.add.collider(this.player, sprite);

    // Leitor de keycard ao lado da porta (socket `reader` da arte, na base).
    const readerX = door.x + door.width - 2;
    const readerY = door.y + door.height / 2 + 8;
    this.readerPoints.push({
      id: `reader-${door.id}`,
      x: readerX,
      y: readerY,
    });

    const readerEntry = this.catalog.assets['prop_keycard_reader'];
    if (readerEntry) {
      if (!this.textures.exists(readerEntry.key)) {
        createFallbackTexture(this, readerEntry);
      }
      this.add
        .image(readerX, readerY, readerEntry.key)
        .setOrigin(
          readerEntry.pivot.x / readerEntry.width,
          readerEntry.pivot.y / readerEntry.height,
        )
        .setScale(
          getCatalogDisplayScale(this, readerEntry).x,
          getCatalogDisplayScale(this, readerEntry).y,
        )
        .setDepth(1.2);
    }

    this.vaultDoorLabel = this.add
      .text(door.x + door.width / 2, door.y + door.height / 2, 'COFRE // TRAVADO', {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: '#d9a441',
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(2);

    const rect = new Phaser.Geom.Rectangle(door.x, door.y, door.width, door.height);
    this.vaultDoorRect = rect;
    this.solids.push(rect);
    this.raycastSolids.push(rect);
    // A IA también precisa enxergar a porta como obstáculo (sonda de patrulha).
    this.aiSolids.push(rect);
  }

  /**
   * Registra cada barricada com a referência exata do retângulo que vive em
   * `solids`/`aiSolids`. O wrapper de render esconde o sprite e o marcador; o
   * GameObject não é destruído para não invalidar os colliders da IA.
   */
  private registerFragileVisuals(level: AssembledLevel): void {
    this.layout.solids.forEach((solid, index) => {
      if (solidTileKind(solid) !== 'fragile') {
        return;
      }
      const rect = level.solids[index];
      if (!rect) {
        return;
      }
      const marker = level.fragileMarkerBySolid.get(rect) ?? null;
      const sprite = level.platformObjects[index] ?? null;
      const render: ExplosionRenderObject = {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        destroy: () => {
          marker?.destroy();
          if (sprite?.body) {
            (sprite.body as Phaser.Physics.Arcade.StaticBody).enable = false;
          }
          sprite?.setVisible(false);
        },
      };
      const id = `fragile-${index}`;
      this.fragileEntries.push({ id, index, rect, render });
      this.fragileRenderObjects.push(render);
    });
  }

  /**
   * Reconstrói os retângulos opacos preservando a REFERÊNCIA do array: Light,
   * FoW e IA leem o mesmo objeto. A porta aberta e as frágeis abatidas saem.
   */
  private rebuildVisionBlockers(): void {
    const aliveSolids = this.layout.solids.filter(
      (_solid, index) => !this.destroyedFragileIndexes.has(index),
    );
    const blockers = visionBlockersFromSector(
      aliveSolids,
      this.vaultDoorOpen ? null : this.layout.vaultDoor ?? null,
    );
    this.visionBlockers.length = 0;
    this.visionBlockers.push(...blockers);
    this.fog?.setBlockers(this.visionBlockers);
  }

  /** Alvo `E` da porta; prompt muda conforme o keycard está na mochila/cinto. */
  private createVaultDoorInteractable(): Interactable | null {
    const door = this.layout.vaultDoor;
    if (!door) {
      return null;
    }

    const point = {
      x: door.x + door.width / 2,
      // Base do vão: um operador em pé no piso, colado à face da porta, fica
      // a ~42 px daqui (dentro do alcance de 72 px) sem precisar pular.
      y: door.y + door.height - 24,
    };
    const scene = this;

    return {
      interactionId: `vault-door:${door.id}`,
      interactionKind: 'vaultDoor',
      interactionPoint: point,
      get interactionPrompt() {
        return scene.hasKeycard()
          ? 'E // ABRIR COFRE (KEYCARD)'
          : 'E // COFRE TRAVADO — KEYCARD NECESSÁRIO';
      },
      get interactionEnabled() {
        return !scene.vaultDoorOpen && scene.isGameplayActive();
      },
      interact() {
        gameBus.emit('cmd:openVaultDoor', { doorId: door.id });
      },
    };
  }

  private createExplosions(): void {
    this.explosions = new ExplosionSystem({
      combat: this.combat,
      noise: this.noise,
      getTargets: () => this.getExplosionTargets(),
      getSolids: () => this.solids,
      world: {
        solids: this.solids,
        aiSolids: this.aiSolids,
        renderObjects: this.fragileRenderObjects,
      },
      createVisual: () =>
        this.add.circle(0, 0, 7, 0xb9c2b4, 1).setStrokeStyle(1, 0xd9a441, 0.95).setDepth(6),
    });
    for (const entry of this.fragileEntries) {
      this.explosions.registerFragile(entry.rect, entry.id);
    }
  }

  /**
   * WP0.3: instancia o estado dos hazards a partir do planejamento puro e
   * conecta as portas de dano/explosão já existentes. A view só desenha.
   */
  private createFireHazards(): void {
    this.fireHazards = new FireHazardSystem({
      getActors: () => this.getAliveActors(),
      targetDamageMultiplier: (target: Damageable) =>
        target.id === 'player'
          ? this.inventory.getSkillModifiers().hazardDamageMultiplier
          : 1,
      damage: {
        applyFireDamage: (target: Damageable, amount: number) =>
          this.combat.applyExplosionDamage(target, amount),
      },
      explode: (center, spec, faction) =>
        this.explosions?.detonatePoint(center, spec, {
          faction,
          damageMultiplier: (target: Damageable) =>
            target.id === 'player'
              ? this.inventory.getSkillModifiers().hazardDamageMultiplier
              : 1,
        })?.destroyedSolidIds ?? [],
      shake: (intensity, durationMs) => {
        this.cameras.main.shake(durationMs, intensity);
      },
    });

    for (const prop of planHazardProps(this.layout)) {
      if (prop.kind === 'barrel') {
        this.fireHazards.addBarrel({
          id: prop.id,
          roomId: prop.roomId,
          x: prop.x,
          y: prop.y,
          width: prop.width,
          height: prop.height,
          seed: prop.seed,
        });
      } else {
        this.fireHazards.addOilPool({
          id: prop.id,
          roomId: prop.roomId,
          x: prop.x,
          y: prop.y,
          width: prop.width,
          height: prop.height,
          seed: prop.seed,
        });
      }
    }

    this.fireView = new FireHazardView(this, this.catalog);
    this.fireView.sync(this.fireHazards);
  }

  /** Avança fogo/cadeia e sincroniza visuais; emite o burst da detonação. */
  private updateFireHazards(deltaMs: number): void {
    if (!this.fireHazards) {
      return;
    }

    this.fireHazards.update(deltaMs);
    this.fireView?.sync(this.fireHazards);

    // Crepitar procedural: a cena publica a intensidade e o AudioSystem faz o
    // throttle/sorteio (nenhum timer extra no sistema de fogo).
    const fireIntensity = this.fireHazards.getFireIntensity();
    if (fireIntensity > 0) {
      gameBus.emit('audio:fire', { intensity: fireIntensity });
    }

    let changed = false;
    for (const event of this.fireHazards.drainEvents()) {
      if (event.type !== 'barrelExploded') {
        continue;
      }
      this.spawnExplosionFx(event.x, event.y, event.radiusPx);
      for (const id of event.destroyedSolidIds) {
        if (this.markFragileDestroyed(id)) {
          changed = true;
        }
      }
    }
    if (changed) {
      this.rebuildVisionBlockers();
    }
  }

  /**
   * WP2.1: cargas de demolição reutilizam o pipeline da granada
   * (`ExplosionSystem.detonatePoint`), o mesmo `markFragileDestroyed` +
   * `rebuildVisionBlockers` e o `FireHazardSystem.handleExplosion` para óleo.
   */
  private createBreachCharges(): void {
    this.breachCharges = new BreachChargeSystem({
      getPlayer: () =>
        this.player && this.player.isAlive()
          ? { center: this.player.center, facing: this.player.facing }
          : null,
      getTargets: () => this.getBreachTargets(),
      explode: (center, spec, faction) =>
        this.explosions?.detonatePoint(center, spec, { faction }) ?? null,
      onFragileDestroyed: (id) => this.markFragileDestroyed(id),
      onVisionBlockersDirty: () => this.rebuildVisionBlockers(),
      onDetonation: (detonation) => this.handleBreachDetonation(detonation),
      createVisual: (charge) =>
        createBreachChargeVisual(this, this.catalog, charge),
      shake: (intensity, durationMs) => {
        this.cameras.main.shake(durationMs, intensity);
      },
    });
  }

  /** Alvos plantáveis vivos: frágeis ainda em `solids` + porta reforçada. */
  private getBreachTargets(): readonly BreachTarget[] {
    const targets: BreachTarget[] = [];
    for (const entry of this.fragileEntries) {
      if (this.destroyedFragileIndexes.has(entry.index)) {
        continue;
      }
      if (!this.solids.includes(entry.rect)) {
        continue;
      }
      targets.push({
        id: entry.id,
        kind: 'fragile',
        x: entry.rect.x,
        y: entry.rect.y,
        width: entry.rect.width,
        height: entry.rect.height,
      });
    }

    const door = this.layout.vaultDoor;
    if (door && !this.vaultDoorOpen && this.vaultDoorRect) {
      targets.push({
        id: door.id,
        kind: 'vault_door',
        x: door.x,
        y: door.y,
        width: door.width,
        height: door.height,
      });
    }
    return targets;
  }

  private updateBreachCharges(deltaMs: number): void {
    this.breachCharges?.update(deltaMs);
  }

  /** FX, fogo reativo e porta reforçada rompida após a explosão da carga. */
  private handleBreachDetonation(detonation: BreachDetonation): void {
    this.spawnExplosionFx(detonation.x, detonation.y, detonation.radiusPx);
    this.fireHazards?.handleExplosion(
      { x: detonation.x, y: detonation.y },
      detonation.radiusPx,
    );
    this.breachVaultDoorIfHit(
      detonation.x,
      detonation.y,
      detonation.radiusPx,
    );
  }

  /** Carga detonada no raio da porta reforçada abre o cofre sem keycard. */
  private breachVaultDoorIfHit(x: number, y: number, radiusPx: number): void {
    const door = this.layout.vaultDoor;
    if (!door || this.vaultDoorOpen || !this.vaultDoorRect) {
      return;
    }
    if (!circleIntersectsRect({ x, y }, radiusPx, door)) {
      return;
    }
    this.openVaultDoor();
    gameBus.emit('audio:sfx', { key: 'vault_open', volume: 0.85 });
    gameBus.emit('ui:toast', {
      tone: 'success',
      message: 'PORTA REFORÇADA ROMPIDA — CARGA DE DEMOLIÇÃO.',
    });
    this.publishTactical();
  }

  /* ------------------------------------------------------------------------ */
  /* WP2.2 — anomalias, looting autônomo e chefe                              */
  /* ------------------------------------------------------------------------ */

  private createAnomalies(): void {
    // WP4.3: flag desligada ⇒ nenhuma zona/view/dano/áudio/luz de anomalia
    // nas raids normais. O sistema e seus testes permanecem intactos;
    // `?anomalies=1` religa exatamente este caminho.
    if (!areAnomaliesEnabled()) {
      return;
    }

    this.anomalies = new AnomalySystem({
      getActors: () => this.getAliveActors(),
      targetDamageMultiplier: (target: Damageable) =>
        target.id === 'player'
          ? this.inventory.getSkillModifiers().hazardDamageMultiplier
          : 1,
      damage: {
        applyAnomalyDamage: (target, amount) =>
          this.combat.applyExplosionDamage(target, amount),
      },
      isGameplayActive: () => this.isGameplayActive(),
      shake: (intensity, durationMs) => {
        this.cameras.main.shake(durationMs, intensity);
      },
    });

    for (const zone of generateAnomalyZones(this.layout)) {
      this.anomalies.addZone(zone);
    }
    this.anomalyView = new AnomalyView(this, this.catalog);
    this.anomalyView.sync(this.anomalies);
  }

  /** Avança anomalias, sincroniza a view e emite áudio telegrafia/descarga. */
  private updateAnomalies(deltaMs: number): void {
    const system = this.anomalies;
    if (!system) {
      return;
    }
    system.update(deltaMs);
    this.anomalyView?.sync(system);

    for (const event of system.drainEvents()) {
      if (event.type === 'anomalyArmed') {
        gameBus.emit('audio:anomaly', {
          kind: event.kind,
          phase: 'telegraph',
          intensity: 0.55,
          x: event.x,
          y: event.y,
        });
      } else if (event.type === 'anomalyDischarged') {
        gameBus.emit('audio:anomaly', {
          kind: event.kind,
          phase: 'active',
          intensity: 1,
          x: event.x,
          y: event.y,
        });
      }
    }

    // Zumbido/crepitar contínuo durante a telegrafia (gate fica no AudioSystem).
    for (const zone of system.getZones()) {
      if (zone.phase === 'telegraph') {
        gameBus.emit('audio:anomaly', {
          kind: zone.kind,
          phase: 'telegraph',
          intensity: 0.25 + 0.5 * zone.progress,
          x: zone.x,
          y: zone.y,
        });
      }
    }
  }

  /* ------------------------------------------------------------------------ */
  /* WP2.3/C2 — hazards exclusivos de bioma                                    */
  /* ------------------------------------------------------------------------ */

  /** Instancia o sistema headless + view a partir do layout do bioma. */
  private createBiomeHazards(): void {
    this.biomeHazards = new BiomeHazardSystem({
      getActors: () => this.getAliveActors(),
      targetDamageMultiplier: (target: Damageable) =>
        target.id === 'player'
          ? this.inventory.getSkillModifiers().hazardDamageMultiplier
          : 1,
      applyDamage: (target, amount) =>
        this.combat.applyExplosionDamage(target, amount),
      // Máscara de Gás: lê o capacete equipado pelo inventário publicado
      // (durabilidade inclusa via `resolvePlayerGasResistance`).
      getGasResistance: (target) =>
        target.id === 'player'
          ? resolvePlayerGasResistance(gameBus.getInventory())
          : 0,
      emitNoise: (x, y, radiusPx, faction) => {
        this.noise?.emit(x, y, radiusPx, faction);
      },
      shake: (intensity, durationMs) => {
        this.cameras.main.shake(durationMs, intensity);
      },
      isGameplayActive: () => this.isGameplayActive(),
      getMotion: (target) => {
        if (target.id !== 'player' || !this.player) {
          return null;
        }
        const body = this.player.arcadeBody;
        const grounded =
          body.blocked.down || body.touching.down || this.player.grounded;
        return {
          grounded,
          speedPx: Math.abs(body.velocity.x),
          crouching: this.player.crouching,
        };
      },
      applySlow: (target, durationMs, factor) => {
        if (target.id !== 'player') {
          return;
        }
        this.applyPlayerSlow(durationMs, factor);
      },
    });

    for (const zone of generateBiomeHazardZones(this.layout)) {
      this.biomeHazards.addZone(zone);
    }
    this.biomeHazardView = new BiomeHazardView(this, this.catalog);
    this.biomeHazardView.sync(this.biomeHazards);
  }

  /** Avança ciclos/DoT, sincroniza a view e emite áudio/FX pontuais. */
  private updateBiomeHazards(deltaMs: number): void {
    const system = this.biomeHazards;
    if (!system) {
      return;
    }
    system.update(deltaMs);
    this.biomeHazardView?.sync(system);

    for (const event of system.drainEvents()) {
      if (event.type === 'glassShattered') {
        this.biomeHazardView?.triggerShatter(event, system.getElapsedMs());
        gameBus.emit('audio:sfx', {
          key: 'glass_break',
          volume: 0.85,
          x: event.x,
          y: event.y,
        });
      } else if (event.type === 'glassStepped') {
        gameBus.emit('audio:sfx', {
          key: 'glass_break',
          volume: event.running ? 0.42 : 0.26,
          pitch: 1.22,
          x: event.x,
          y: event.y,
        });
      } else if (event.type === 'waterShock') {
        gameBus.emit('audio:sfx', {
          key: 'water_shock',
          volume: 0.72,
          x: event.x,
          y: event.y,
        });
      } else if (event.type === 'gasHiss') {
        gameBus.emit('audio:sfx', {
          key: 'gas_hiss',
          volume: 0.38 + event.intensity * 0.26,
          x: event.x,
          y: event.y,
        });
      }
    }
  }

  /** Aplica a lentidão elétrica ao corpo do operador durante alguns frames. */
  private applyPlayerSlow(durationMs: number, factor: number): void {
    const safeFactor = Number.isFinite(factor)
      ? Math.min(1, Math.max(0.2, factor))
      : 1;
    const safeDuration = Number.isFinite(durationMs)
      ? Math.max(0, durationMs)
      : 0;
    this.slowFactor = Math.min(this.slowFactor, safeFactor);
    this.slowRemainingMs = Math.max(this.slowRemainingMs, safeDuration);
  }

  /** Reduz a velocidade horizontal enquanto a lentidão estiver ativa. */
  private applyActiveSlow(deltaMs: number): void {
    if (this.slowRemainingMs <= 0) {
      this.slowFactor = 1;
      return;
    }
    this.slowRemainingMs = Math.max(
      0,
      this.slowRemainingMs - Math.min(Math.max(0, deltaMs), MAX_TICK_DELTA_MS),
    );
    if (this.slowRemainingMs <= 0) {
      this.slowFactor = 1;
      return;
    }
    const body = this.player.arcadeBody;
    if (body.velocity.x !== 0) {
      body.velocity.x *= this.slowFactor;
    }
  }

  /** Fontes de loot visíveis para a IA humana (containers + pickups). */
  private getEnemyLootSources(): AiLootSource[] {
    const sources: AiLootSource[] = [];

    // Item #7: a sala do cofre é selada por keycard — guardas que nascem lá
    // desde t=0 não podem saquear as caixas trancadas antes do jogador abrir a
    // porta. Identificamos os containers pelo id declarado no layout (robusto
    // a reordenação/renomeação de instâncias em runtime) e os excluímos
    // SEMPRE do looting autônomo, não apenas enquanto a porta está fechada.
    // Pickups de drop continuam disponíveis normalmente.
    const vaultContainerIds = new Set(
      this.layout.containers
        .filter((def) => def.roomId === this.layout.vaultRoomId)
        .map((def) => def.id),
    );

    for (const container of this.containers) {
      if (vaultContainerIds.has(container.id)) {
        continue;
      }
      if (container.getRemainingLootCount() <= 0) {
        continue;
      }
      const point = container.interactionPoint;
      sources.push({
        id: container.id,
        kind: 'container',
        x: point.x,
        y: point.y,
        available: true,
      });
    }
    if (this.loot) {
      for (const pickup of this.loot.getPickups()) {
        sources.push({
          id: pickup.interactionId,
          kind: 'pickup',
          x: pickup.interactionPoint.x,
          y: pickup.interactionPoint.y,
          available: true,
        });
      }
    }
    return sources;
  }

  private applyMeleeKnockback(
    targetId: string,
    vx: number,
    vy: number,
  ): void {
    if (this.player.id === targetId && this.player.isAlive()) {
      this.player.arcadeBody.setVelocity(vx, Math.min(0, vy));
      return;
    }
    for (const enemy of this.enemyAi?.getEnemies() ?? []) {
      if (enemy.id === targetId && enemy.isAlive()) {
        enemy.applyKnockback(vx, vy);
        return;
      }
    }
  }

  /** Marcador visual do morteiro 40mm telegrafado do chefe. */
  private showBossTelegraph(marker: BossTelegraphMarker | null): void {
    this.bossTelegraphMarker?.destroy(true);
    this.bossTelegraphMarker = null;
    if (!marker) {
      return;
    }

    const container = this.add
      .container(marker.targetX, marker.targetY)
      .setDepth(6);
    const ring = this.add
      .circle(0, 0, marker.radiusPx, EMISSIVE_COLORS.red, 0.14)
      .setStrokeStyle(2, EMISSIVE_COLORS.red, 0.9);
    const core = this.add.circle(
      0,
      0,
      Math.max(4, marker.radiusPx * 0.32),
      EMISSIVE_COLORS.red,
      0.22,
    );
    const cross = this.add.graphics();
    cross.lineStyle(1, EMISSIVE_COLORS.red, 0.75);
    cross.lineBetween(-marker.radiusPx, 0, marker.radiusPx, 0);
    cross.lineBetween(0, -marker.radiusPx, 0, marker.radiusPx);
    container.add([ring, core, cross]);
    ring.setScale(0.25, 0.25);
    this.tweens.add({
      targets: ring,
      scaleX: 1,
      scaleY: 1,
      duration: Math.max(1, marker.durationMs),
      ease: 'Linear',
    });
    this.bossTelegraphMarker = container;
  }

  /**
   * WP4.10: feedback DISCRETO do rádio corporativo. O sistema já aplica o
   * cooldown de 5 s por emissor; aqui só um SFX espacial de volume baixo e um
   * marcador transitório — sem toast e sem asset novo. O container entra na
   * lista de limpeza para não vazar num restart com o tween ainda correndo.
   */
  private handleRadioAlert(event: RadioAlertEvent): void {
    gameBus.emit('audio:sfx', {
      key: 'anomaly_electric_hum',
      volume: 0.26,
      pitch: 0.86,
      x: event.x,
      y: event.y,
    });

    const container = this.add.container(event.x, event.y - 40).setDepth(6);
    const ring = this.add
      .circle(0, 0, 11, EMISSIVE_COLORS.red, 0.06)
      .setStrokeStyle(1.5, EMISSIVE_COLORS.red, 0.85);
    const label = this.add
      .text(0, -4, 'RÁDIO', {
        fontFamily: 'monospace',
        fontSize: '9px',
        color: '#ffb1aa',
      })
      .setOrigin(0.5, 0.5);
    container.add([ring, label]);

    const tween = this.tweens.add({
      targets: container,
      alpha: 0,
      scaleX: 1.35,
      scaleY: 1.35,
      duration: 620,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.radioMarkers.delete(container);
        container.destroy(true);
      },
    });
    this.radioMarkers.set(container, tween);
  }

  private createLightingAndFog(): void {
    this.fog = new FogOfWarSystem();
    this.fog.setBlockers(this.visionBlockers);

    this.fogFades = [];
    // Lista ÚNICA e estável: inimigos (inclusive reforços) + containers.
    this.fogTargets = [];

    this.registerEnemyFogTargets(this.enemyAi.getEnemies());

    for (const container of this.containers) {
      const fade = this.createFogFade('container', container.definition.id, (alpha) =>
        container.setFogAlpha(alpha),
      );
      fade.apply(0);
      this.fogTargets.push({
        id: container.definition.id,
        x: container.bounds.x + container.bounds.width / 2,
        y: container.bounds.y + container.bounds.height / 2,
        radiusPx: 24,
        setVisible: (visible) => this.setFogTargetVisible(fade, visible),
      });
    }

    this.fog.setTargets(this.fogTargets);

    this.lighting = new LightingSystem(this, {
      getOrigin: () => this.getLanternOrigin(),
      getAimAngleDeg: () => this.player.aimAngle,
      getBlockers: () => this.visionBlockers,
      getBeaconPoints: () => this.beaconPoints,
      getVisorPoints: () => this.updateVisorPoints(),
      getFixturePoints: () => this.fixturePoints,
      getTerminalPoints: () => this.terminalPoints,
      getReaderPoints: () => this.readerPoints,
      getWispPoints: () => this.wispPoints,
      getAlarmPoints: () => this.getAlarmLightPoints(),
      getSilentTriggerPoints: () => this.getSilentTriggerLightPoints(),
      getFirePoints: () => this.fireHazards?.getLightPoints() ?? [],
      getAnomalyPoints: () => this.anomalies?.getLightPoints() ?? [],
      getBiomeHazardPoints: () => this.biomeHazards?.getLightPoints() ?? [],
      getToxicPoints: () => this.updateToxicPoints(),
      getDangerPhase: () => this.dangerPhase,
    });
    this.lighting.init();
  }

  /**
   * Registra no FoW os inimigos recebidos (os iniciais no `create` e os
   * reforços errantes do WP1.2). Cria o fade e o alvo; quem chama atualiza a
   * lista do sistema com `fog.setTargets(this.fogTargets)`.
   */
  private registerEnemyFogTargets(enemies: readonly Enemy[]): void {
    for (const enemy of enemies) {
      const fade = this.createFogFade('enemy', enemy.id, (alpha) =>
        enemy.setFogAlpha(alpha),
      );
      fade.apply(0);
      this.fogTargets.push({
        id: enemy.id,
        get x() {
          return enemy.center.x;
        },
        get y() {
          return enemy.center.y;
        },
        radiusPx: 22,
        isActive: () => enemy.isAlive(),
        setVisible: (visible) => this.setFogTargetVisible(fade, visible),
      });
    }
  }

  /** Cria e registra o estado de fade de um alvo do FoW. */
  private createFogFade(
    kind: FogFade['kind'],
    id: string,
    apply: (alpha: number) => void,
  ): FogFade {
    const fade: FogFade = {
      kind,
      id,
      alpha: 0,
      targetAlpha: 0,
      discovered: false,
      apply,
    };
    this.fogFades.push(fade);
    return fade;
  }

  /** Callback do FoW: só transições; a interpolação roda em `updateFogFades`. */
  private setFogTargetVisible(fade: FogFade, visible: boolean): void {
    if (visible) {
      fade.discovered = true;
      fade.targetAlpha = 1;
      return;
    }
    fade.targetAlpha =
      fade.kind === 'container' && fade.discovered
        ? FOG_CONTAINER_MEMORY_ALPHA
        : 0;
  }

  /** Interpola o alpha dos alvos do FoW: rápido para entrar, lento para sair. */
  private updateFogFades(deltaMs: number): void {
    const delta = Math.min(Math.max(0, deltaMs), MAX_TICK_DELTA_MS);
    for (const fade of this.fogFades) {
      if (fade.alpha === fade.targetAlpha) {
        continue;
      }

      const duration =
        fade.targetAlpha > fade.alpha ? FOG_FADE_IN_MS : FOG_FADE_OUT_MS;
      const step = delta / Math.max(1, duration);
      fade.alpha =
        fade.targetAlpha > fade.alpha
          ? Math.min(fade.targetAlpha, fade.alpha + step)
          : Math.max(fade.targetAlpha, fade.alpha - step);
      fade.apply(fade.alpha);
    }
  }

  /** Alpha atual de um alvo do FoW (para o visor acompanhar o fade). */
  private fogAlphaFor(id: string): number {
    for (const fade of this.fogFades) {
      if (fade.id === id) {
        return fade.alpha;
      }
    }
    return 1;
  }

  /**
   * Origem visual da lanterna: muzzle da arma, recuado 6 px em direção ao
   * peito. Se o rig não expuser um muzzle válido, cai no olho do operador.
   */
  private getLanternOrigin(): Vec2 {
    const eye = this.player.eye;
    const muzzle = this.player.rig.getMuzzleWorldPoint();
    if (!Number.isFinite(muzzle.x) || !Number.isFinite(muzzle.y)) {
      return eye;
    }

    const dx = eye.x - muzzle.x;
    const dy = eye.y - muzzle.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.001) {
      return muzzle;
    }

    const pullback = LIGHTING_TUNING.lanternMuzzlePullbackPx;
    const origin = this.lanternOriginScratch;
    origin.x = muzzle.x + (dx / distance) * pullback;
    origin.y = muzzle.y + (dy / distance) * pullback;
    return origin;
  }

  /** Pool mutável de visores; nenhum objeto novo é alocado por frame. */
  private updateVisorPoints(): readonly LightingPoint[] {
    let count = 0;
    for (const enemy of this.enemyAi.getEnemies()) {
      if (!enemy.isAlive()) {
        continue;
      }

      // O visor acompanha o MESMO alpha do fade do corpo: continua visível
      // enquanto o inimigo desvanece (0.35 s), em vez de sumir no frame em
      // que o FoW marca a saída do cone.
      const alpha = this.fogAlphaFor(enemy.id);
      if (alpha <= 0.15) {
        continue;
      }

      let point = this.visorPoints[count];
      if (!point) {
        point = { id: '', x: 0, y: 0 };
        this.visorPoints.push(point);
      }
      if (enemy.faction === 'mutant') {
        continue;
      }
      point.id = enemy.id;
      // Altura real do olho chibi e deslocamento de 4 px no facing.
      point.x = enemy.x + enemy.facing * 4;
      point.y = enemy.y - 34;
      point.faction = enemy.faction === 'scavenger' ? 'scavenger' : 'corporate';
      point.alpha = alpha;
      count += 1;
    }
    this.visorPoints.length = count;
    return this.visorPoints;
  }

  /** WP2.2: glow tóxico discreto dos Brutões vivos (pool mutável). */
  private updateToxicPoints(): readonly LightingPoint[] {
    let count = 0;
    for (const enemy of this.enemyAi?.getEnemies() ?? []) {
      if (!enemy.isAlive() || enemy.archetype.id !== 'mutant_brute') {
        continue;
      }
      const alpha = this.fogAlphaFor(enemy.id);
      if (alpha <= 0.15) {
        continue;
      }
      let point = this.toxicPoints[count];
      if (!point) {
        point = { id: '', x: 0, y: 0 };
        this.toxicPoints.push(point);
      }
      point.id = `toxic-${enemy.id}`;
      point.x = enemy.x;
      point.y = enemy.y - 30;
      point.color = EMISSIVE_COLORS.toxic;
      point.alpha = alpha * 0.85;
      count += 1;
    }
    this.toxicPoints.length = count;
    return this.toxicPoints;
  }

  private getExplosionTargets(): readonly Damageable[] {
    const targets: Damageable[] = [...this.getAliveActors()];
    // WP0.3: barris entram como alvos de explosão (adaptadores Damageable).
    if (this.fireHazards) {
      targets.push(...this.fireHazards.getExplosionTargets());
    }
    return targets;
  }

  /** Jogador + inimigos vivos (sem os barris, que são cenário). */
  private getAliveActors(): Damageable[] {
    const targets: Damageable[] = [];
    if (this.player.isAlive()) {
      targets.push(this.player);
    }
    for (const enemy of this.enemyAi.getEnemies()) {
      if (enemy.isAlive()) {
        targets.push(enemy);
      }
    }
    return targets;
  }

  private updateExplosions(deltaMs: number): void {
    if (!this.explosions) {
      return;
    }
    const detonations = this.explosions.update(deltaMs);
    let changed = false;
    for (const detonation of detonations) {
      this.spawnExplosionFx(detonation.x, detonation.y, detonation.radiusPx);
      // WP0.3: explosão de granada incendeia poças de óleo no raio.
      this.fireHazards?.handleExplosion(
        { x: detonation.x, y: detonation.y },
        detonation.radiusPx,
      );
      for (const id of detonation.destroyedSolidIds) {
        if (this.markFragileDestroyed(id)) {
          changed = true;
        }
      }
    }
    if (changed) {
      this.rebuildVisionBlockers();
    }
  }

  /** Marca uma barricada frágil abatida (uma única vez) para os blockers. */
  private markFragileDestroyed(id: string): boolean {
    const entry = this.fragileEntries.find((candidate) => candidate.id === id);
    if (!entry || this.destroyedFragileIndexes.has(entry.index)) {
      return false;
    }
    this.destroyedFragileIndexes.add(entry.index);
    // WP4.5: espelha a remoção da referência no array de raycast, sem
    // reatribuí-lo (Grapple/Projectile mantêm a referência).
    removeRaycastSolidRefs(this.raycastSolids, [entry.rect]);
    return true;
  }

  private publishTactical(): void {
    if (!this.inventory) {
      return;
    }
    publishTacticalHud(
      this.inventory.getBackpack(),
      this.inventory.getBeltGrid(),
      this.vaultDoorOpen,
    );
  }

  private findCarried(
    defId: string,
  ): { container: ContainerId; instance: ItemInstance } | null {
    const inBackpack = this.inventory
      .getBackpack()
      .items.find((cell) => cell.instance.defId === defId);
    if (inBackpack) {
      return { container: 'backpack', instance: inBackpack.instance };
    }

    const inBelt = this.inventory
      .getBeltGrid()
      ?.items.find((cell) => cell.instance.defId === defId);
    if (inBelt) {
      return { container: 'belt', instance: inBelt.instance };
    }
    return null;
  }

  private isMedkitDefId(defId: string): boolean {
    return defId === 'item_medkit' || defId === 'item_medkit_large';
  }

  /** Medkit leve ou tático: mochila primeiro (sem mover), depois cinto. */
  private findCarriedMedkit(): {
    container: ContainerId;
    instance: ItemInstance;
  } | null {
    const grids: Array<{
      container: ContainerId;
      items: ReturnType<InventorySystem['getBackpack']>['items'];
    }> = [
      { container: 'backpack', items: this.inventory.getBackpack().items },
      { container: 'belt', items: this.inventory.getBeltGrid()?.items ?? [] },
    ];
    for (const grid of grids) {
      for (const cell of grid.items) {
        if (this.isMedkitDefId(cell.instance.defId)) {
          return { container: grid.container, instance: cell.instance };
        }
      }
    }
    return null;
  }

  private hasKeycard(): boolean {
    return this.inventory !== undefined && this.findCarried(KEYCARD_ITEM_ID) !== null;
  }

  /** Alvo de mira atual em mundo: ponto assistido do gamepad ou cursor. */
  private getAimWorldPoint(): { x: number; y: number } {
    const gamepadPoint = this.getGamepadAimPoint();
    if (gamepadPoint) {
      return gamepadPoint;
    }
    const pointer = this.input.activePointer;
    pointer.updateWorldPoint(this.cameras.main);
    return { x: pointer.worldX, y: pointer.worldY };
  }

  /** Ponto da retícula assistida quando o último input é gamepad (`null` no mouse). */
  private getGamepadAimPoint(): { x: number; y: number } | null {
    const gamepad = this.gamepad;
    if (!gamepad?.usesGamepadAim()) {
      return null;
    }
    const shoulder = this.player.rig.getShoulderWorldPoint();
    const aim = gamepad.getAimState();
    const angle = degToRad(this.player.aimAngle);
    return {
      x: shoulder.x + Math.cos(angle) * aim.distancePx,
      y: shoulder.y + Math.sin(angle) * aim.distancePx,
    };
  }

  /** Y/Triangle: alterna para o outro slot apenas se houver arma equipada nele. */
  private switchWeaponFromGamepad(): void {
    if (!this.inventory) {
      return;
    }
    const active = this.inventory.getActiveWeaponSlot();
    const next = active === 0 ? 1 : 0;
    if (this.inventory.getWeaponSlots()[next]) {
      gameBus.emit('cmd:switchWeapon', { index: next });
    }
  }

  /**
   * LB/L1 — item rápido por contexto: medkit se HP < 60% e houver medkit;
   * senão granada; senão medkit; senão toast.
   */
  private handleQuickUse(): void {
    if (!this.isGameplayActive() || this.runEndHandled) {
      return;
    }
    const hpRatio =
      this.player.maxHp > 0 ? this.player.hp / this.player.maxHp : 1;
    const medkit = this.findCarriedMedkit();
    const grenade = this.findCarried(GRENADE_DEF.id);
    const kind = resolveQuickUse({
      hpRatio,
      hasMedkit: medkit !== null,
      hasGrenade: grenade !== null,
    });

    if (kind === 'medkit' && medkit) {
      let instanceId = medkit.instance.instanceId;
      if (medkit.container === 'belt') {
        if (!this.inventory.moveItem('belt', 'backpack', instanceId)) {
          gameBus.emit('ui:toast', {
            tone: 'warning',
            message:
              medkit.instance.defId === 'item_medkit_large'
                ? 'MOCHILA CHEIA — SEM ESPAÇO PARA O MEDKIT TÁTICO DO CINTO.'
                : 'MOCHILA CHEIA — SEM ESPAÇO PARA O MEDKIT DO CINTO.',
          });
          return;
        }
      }
      this.inventory.useItem(instanceId);
      return;
    }

    if (kind === 'grenade') {
      const target = this.getAimWorldPoint();
      this.handleThrowGrenade(target.x, target.y);
      return;
    }

    gameBus.emit('ui:toast', {
      tone: 'warning',
      message: 'SEM ITENS RÁPIDOS — PROCURE MEDKIT OU GRANADA.',
    });
  }

  /** Pausa/retoma a cena quando o `SettingsOverlay` abre/fecha em gameplay. */
  private syncSettingsPause(): void {
    const open = gameBus.getSettingsOpen();
    if (open === this.settingsPaused) {
      return;
    }
    this.settingsPaused = open;
    if (gameBus.getUiMode() !== 'game') {
      return;
    }
    if (open) {
      if (this.uiPausedAt === null) {
        this.uiPausedAt = this.time.now;
      }
      this.player?.arcadeBody.setVelocity(0, 0);
      this.physics?.world?.pause();
      if (this.time) {
        this.time.paused = true;
      }
    } else {
      if (this.time) {
        this.time.paused = false;
      }
      this.physics?.world?.resume();
      if (this.uiPausedAt !== null) {
        const pausedMs = Math.max(0, this.time.now - this.uiPausedAt);
        this.uiPausedAt = null;
        this.weapon?.shiftTimers(pausedMs);
      }
      this.weapon?.refreshEquipment();
    }
  }

  /** `G` / `cmd:throwGrenade`: consome 1 unidade e cria a granada em voo. */
  private handleThrowGrenade(x: number, y: number): void {
    if (!this.isGameplayActive() || this.runEndHandled || !this.explosions) {
      return;
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }

    const found = this.findCarried(GRENADE_DEF.id);
    let instanceId: string | null = null;

    if (found?.container === 'belt') {
      // `useItem` lê mochila/stash; trazer o item do cinto não altera o peso
      // carregado (mochila + cinto, mesma fórmula do handoff).
      if (!this.inventory.moveItem('belt', 'backpack', found.instance.instanceId)) {
        gameBus.emit('ui:toast', {
          tone: 'warning',
          message: 'MOCHILA CHEIA — SEM ESPAÇO PARA A GRANADA DO CINTO.',
        });
        return;
      }
      instanceId = found.instance.instanceId;
    } else if (found) {
      instanceId = found.instance.instanceId;
    }

    if (instanceId === null) {
      gameBus.emit('ui:toast', {
        tone: 'warning',
        message: 'SEM GRANADAS — PROCURE UMA CAIXA DE SUPRIMENTOS.',
      });
      return;
    }

    this.pendingGrenadeThrow = { x, y };
    const consumed = this.inventory.useItem(instanceId);
    this.pendingGrenadeThrow = null;
    if (!consumed) {
      return;
    }

    const origin = this.player.center;
    this.explosions.throwGrenade({
      x: origin.x,
      y: origin.y,
      aimX: x,
      aimY: y,
      faction: this.player.faction,
      ownerId: this.player.id,
    });
    this.publishTactical();
  }

  /** `E` perto da porta com keycard: consome a chave, abre e libera a visão. */
  private handleOpenVaultDoor(doorId: string): void {
    const door = this.layout.vaultDoor;
    if (!door || doorId !== door.id || this.vaultDoorOpen) {
      return;
    }
    if (!this.isGameplayActive() || this.runEndHandled) {
      return;
    }

    const keycard = this.findCarried(KEYCARD_ITEM_ID);
    if (!keycard) {
      gameBus.emit('audio:sfx', { key: 'ui_denied', volume: 0.7 });
      gameBus.emit('ui:toast', {
        tone: 'warning',
        message: 'COFRE TRAVADO — KEYCARD NECESSÁRIO.',
      });
      return;
    }

    // P5.6: keycard do cofre é CONSUMO, não descarte do jogador — nunca deve
    // cair no chão como pickup na raid (`dropOnGround: false`).
    if (
      !this.inventory.discardItem(
        keycard.container,
        keycard.instance.instanceId,
        { dropOnGround: false },
      )
    ) {
      return;
    }

    this.openVaultDoor();
    gameBus.emit('audio:sfx', { key: 'vault_open', volume: 0.85 });
    gameBus.emit('audio:sfx', { key: 'loot_pickup', volume: 0.6 });
    gameBus.emit('ui:toast', { tone: 'success', message: 'COFRE ABERTO — KEYCARD CONSUMIDO.' });
    this.publishTactical();
  }

  /** Remove colisão/render/interação da porta e regenera blockers de visão. */
  private openVaultDoor(): void {
    if (this.vaultDoorOpen) {
      return;
    }
    this.vaultDoorOpen = true;
    if (this.vaultDoorRect) {
      for (const list of [this.solids, this.raycastSolids, this.aiSolids]) {
        const index = list.indexOf(this.vaultDoorRect);
        if (index >= 0) {
          list.splice(index, 1);
        }
      }
    }
    this.vaultDoorCollider?.destroy();
    this.vaultDoorCollider = null;
    const body = this.vaultDoorSprite?.body as Phaser.Physics.Arcade.StaticBody | undefined;
    if (body) {
      body.enable = false;
    }
    this.vaultDoorSprite?.destroy();
    this.vaultDoorSprite = null;
    this.vaultDoorRect = null;
    this.vaultDoorLabel?.destroy();
    this.vaultDoorLabel = null;

    if (this.vaultDoorInteractable) {
      this.interaction.unregister(this.vaultDoorInteractable.interactionId);
      this.vaultDoorInteractable = null;
    }

    // Novo array de blockers (mesma referência) para luz, FoW e IA.
    this.rebuildVisionBlockers();
  }

  private setupCamera(): void {
    // Bounds/deadzone/centro inicial já foram aplicados por `assembleLevel`;
    // aqui só liga o follow no player, como a TestRoomScene.
    const camera = this.cameras.main;
    camera.setZoom(GAMEPLAY_CAMERA_ZOOM);
    camera.startFollow(this.player, true, CAMERA_LERP, CAMERA_LERP);
    camera.centerOn(this.plan.cameraCenter.x, this.plan.cameraCenter.y);
  }

  private getProjectileTargets(): readonly ProjectileTarget[] {
    const targets: ProjectileTarget[] = [];

    if (this.enemyAi) {
      for (const enemy of this.enemyAi.getEnemies()) {
        if (!enemy.isAlive()) {
          continue;
        }

        const body = enemy.arcadeBody;
        targets.push(
          makeProjectileTarget(enemy.id, enemy.faction, {
            x: body.x,
            y: body.y,
            width: body.width,
            height: body.height,
          }),
        );
      }
    }

    if (this.player.isAlive()) {
      const body = this.player.arcadeBody;
      targets.push(
        makeProjectileTarget(this.player.id, this.player.faction, {
          x: body.x,
          y: body.y,
          width: body.width,
          height: body.height,
        }),
      );
    }

    // WP0.3: barris explosivos são alvos neutros (qualquer facção os atinge).
    if (this.fireHazards) {
      targets.push(...this.fireHazards.getProjectileTargets());
    }

    return targets;
  }

  /** P5.5 (#9/#10): dispara VFX de dano conforme o alvo do `combat:hit`. */
  private handleCombatHitVfx(payload: GameEventMap['combat:hit']): void {
    if (!payload || typeof payload !== 'object') {
      return;
    }
    const damage = payload.damage;
    if (typeof damage !== 'number' || !Number.isFinite(damage) || damage <= 0) {
      return;
    }
    if (payload.targetId === 'player') {
      if (!this.player || !this.player.isAlive()) {
        return;
      }
      const scale = Math.max(0.45, Math.min(1.6, damage / 25));
      this.cameras.main.shake(110, 0.0045 * scale);
      return;
    }
    if (
      typeof payload.x !== 'number' ||
      typeof payload.y !== 'number' ||
      !Number.isFinite(payload.x) ||
      !Number.isFinite(payload.y)
    ) {
      return;
    }
    this.spawnEnemyDamageVfx(payload.x, payload.y, damage);
  }

  /** P5.5 (#10): número de dano flutuante + 5 faíscas procedurais determinísticas. */
  private spawnEnemyDamageVfx(x: number, y: number, damage: number): void {
    const amount = Math.max(1, Math.round(damage));
    const text = this.add
      .text(x, y - 6, `-${amount}`, {
        fontFamily: 'monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffe6a8',
        stroke: '#080a09',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 0.5)
      .setDepth(2000);
    this.combatVfxObjects.add(text);
    let textTween: Phaser.Tweens.Tween | null = null;
    textTween = this.tweens.add({
      targets: text,
      y: y - 32,
      alpha: 0,
      duration: 550,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (textTween) {
          this.combatVfxTweens.delete(textTween);
        }
        this.combatVfxObjects.delete(text);
        text.destroy();
      },
    });
    this.combatVfxTweens.add(textTween);

    const sequence = this.combatVfxSequence;
    this.combatVfxSequence += 1;
    const colors = [0xf2c14e, 0xe06c5a, 0x8a857c] as const;
    for (let index = 0; index < 5; index += 1) {
      const angleDeg = (sequence * 53 + index * 72 + 11) % 360;
      const angle = (angleDeg * Math.PI) / 180;
      const distance = 12 + ((sequence * 7 + index * 5) % 12);
      const rise = 4 + ((sequence + index * 3) % 6);
      const color = colors[(sequence + index) % colors.length] ?? 0xf2c14e;
      const particle = this.add
        .rectangle(x, y, 3, 3, color)
        .setDepth(1999);
      this.combatVfxObjects.add(particle);
      let particleTween: Phaser.Tweens.Tween | null = null;
      particleTween = this.tweens.add({
        targets: particle,
        x: x + Math.cos(angle) * distance,
        y: y + Math.sin(angle) * distance - rise,
        alpha: 0,
        duration: 220,
        ease: 'Quad.easeOut',
        onComplete: () => {
          if (particleTween) {
            this.combatVfxTweens.delete(particleTween);
          }
          this.combatVfxObjects.delete(particle);
          particle.destroy();
        },
      });
      this.combatVfxTweens.add(particleTween);
    }
  }

  private clearCombatVfx(): void {
    for (const tween of this.combatVfxTweens) {
      tween.stop();
    }
    this.combatVfxTweens.clear();
    for (const object of this.combatVfxObjects) {
      object.destroy();
    }
    this.combatVfxObjects.clear();
  }

  private cleanup(): void {
    if (this.cleanedUp) {
      return;
    }
    this.cleanedUp = true;

    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];

    if (this.onPageHide) {
      window.removeEventListener('pagehide', this.onPageHide);
      this.onPageHide = null;
    }

    if (this.inventory) {
      this.inventory.saveNow();
      this.inventory.dispose();
    }
    this.saveSystem?.dispose();

    this.extraction?.destroy?.();
    this.extraction = null;
    this.silentTrigger?.destroy();
    this.silentTrigger = null;
    this.silentTriggerPlan = null;
    this.raidClock?.destroy?.();
    this.raidClock = null;
    this.pet?.destroy();
    this.pet = null;
    this.dangerPhase = 1;
    this.extraPatrols = new Map();
    this.releasedPatrolPhases = new Set();
    this.extractionChannelMs = null;
    this.extractionState = null;

    // v0.4: tudo nullable/idempotente — no SHUTDOWN de restart o plugin
    // Arcade já pode ter descartado o world e os objetos de cena.
    this.lighting?.shutdown();
    this.lighting = null;
    this.fog?.shutdown();
    this.fog = null;
    this.anomalyView?.destroy();
    this.anomalyView = null;
    this.anomalies?.destroy();
    this.anomalies = null;
    this.bossTelegraphMarker?.destroy(true);
    this.bossTelegraphMarker = null;
    for (const [container, tween] of this.radioMarkers) {
      tween.stop();
      container.destroy(true);
    }
    this.radioMarkers.clear();
    this.clearCombatVfx();
    this.fireView?.destroy();
    this.fireView = null;
    this.fireHazards?.destroy();
    this.fireHazards = null;
    this.biomeHazardView?.destroy();
    this.biomeHazardView = null;
    this.biomeHazards?.destroy();
    this.biomeHazards = null;
    this.slowRemainingMs = 0;
    this.slowFactor = 1;
    this.breachCharges?.destroy();
    this.breachCharges = null;
    this.explosions?.destroy();
    this.explosions = null;
    this.vaultDoorCollider?.destroy();
    this.vaultDoorCollider = null;
    this.vaultDoorSprite?.destroy();
    this.vaultDoorSprite = null;
    this.vaultDoorRect = null;
    this.vaultDoorLabel?.destroy();
    this.vaultDoorLabel = null;
    this.vaultDoorInteractable = null;
    this.visionBlockers = [];
    this.beaconPoints = [];
    this.fixturePoints = [];
    this.terminalPoints = [];
    this.readerPoints = [];
    this.wispPoints = [];
    this.visorPoints = [];
    this.toxicPoints = [];
    this.fogTargets = [];
    this.fogFades = [];
    this.fragileEntries = [];
    this.destroyedFragileIndexes = new Set<number>();
    this.fragileRenderObjects = [];
    this.pendingGrenadeThrow = null;

    this.gamepad?.destroy();
    this.gamepad = null;
    this.settingsPaused = false;
    this.weapon?.destroy();
    this.reticle?.destroy();
    this.projectiles?.destroy();
    this.enemyAi?.destroy();
    this.loot?.destroy();
    this.interaction?.destroy();

    for (const container of this.containers) {
      container.destroy();
    }
    this.containers = [];

    this.grapple?.destroy();

    // No SHUTDOWN do scene.restart o plugin Arcade já destruiu o world antes
    // deste listener rodar; acessar `resume()` sem guarda lançava
    // "Cannot read properties of null (reading 'resume')" e matava o loop.
    // `time` também pode estar descartado; ambos os acessos são null-safe.
    if (this.physics?.world) {
      this.physics.world.resume();
    }
    if (this.time) {
      this.time.paused = false;
    }
  }
}
