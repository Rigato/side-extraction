import type Phaser from 'phaser';
import type { ArenaHudState } from '../../shared/arenaMath';
import type { BiomeId } from '../../shared/biomes';
import { gameBus } from '../../shared/gameBus';
import {
  normalizeDangerPhase,
  type DangerPhase,
} from '../../shared/dangerPhase';
import {
  BACKPACK_GRID,
  NO_BACKPACK_CARRY_CAPACITY_KG,
} from '../../shared/items';
import type {
  BossHudState,
  GameState,
  InventorySummary,
  PlayerState,
  RunExtractionState,
  RunState,
  RunStatus,
  WeaponHudState,
} from '../../shared/state';
import type { Player } from '../entities/Player';
import { weightRatioToKg } from './WeightSystem';

const PUBLISH_INTERVAL_MS = 100;

/** Cópia profunda do HUD de arma (snapshots não compartilham objetos mutáveis). */
function cloneWeaponHud(weapon: WeaponHudState): WeaponHudState {
  return {
    ...weapon,
    attachedMods: { ...weapon.attachedMods },
    slots: [
      { ...weapon.slots[0], attachedMods: { ...weapon.slots[0].attachedMods } },
      { ...weapon.slots[1], attachedMods: { ...weapon.slots[1].attachedMods } },
    ],
  };
}

/**
 * Providers opcionais do snapshot. Cada função é lida uma vez por publicação;
 * o `StatePublisher` não guarda referências aos sistemas (só o player).
 */
export interface StatePublisherOptions {
  /** HP atual; padrão = `maxHp`. */
  readonly hp?: () => number;
  readonly maxHp?: () => number;
  readonly stamina?: () => number;
  readonly maxStamina?: () => number;
  readonly status?: () => RunStatus;
  /** Resumo real da mochila (peso/slots/itens). */
  readonly inventory?: () => InventorySummary | null;
  /** HUD da arma (munição/recarga/dispersão/mods); `null` sem arma. */
  readonly weapon?: () => WeaponHudState | null;
  readonly interactPrompt?: () => string | null;
  readonly enemiesAlive?: () => number;
  /** Seed da raid; `null` fora de uma raid (sala de teste). */
  readonly raidSeed?: () => number | null;
  /** WP2.3/C1b: bioma da raid; ausente fora de uma raid. */
  readonly biome?: () => BiomeId | null;
  /** Tempo restante do relógio da raid; `null` fora de uma raid. */
  readonly raidClockMs?: () => number | null;
  /** Distância ao ponto de extração mais próximo; `null` sem raid/sem alvo. */
  readonly extractionProximity?: () => number | null;
  /** `heldMs` do canal de extração, ou `null` quando inativo. */
  readonly extractionChannelMs?: () => number | null;
  /** WP1.1: estado da extração sob pressão publicado no snapshot. */
  readonly extraction?: () => RunExtractionState | null;
  /** WP1.2: fase de perigo da raid (default 1). */
  readonly dangerPhase?: () => DangerPhase | null;
  /** WP2.2: estado do chefe de setor (HUD dedicado) ou `null`. */
  readonly boss?: () => BossHudState | null;
  /** WP3.3: estado opcional da sessão da Arena (HUD dedicado). */
  readonly arena?: () => ArenaHudState | null;
}

const DEFAULT_HP = 100;
const DEFAULT_STAMINA = 100;

/** Cópia defensiva do estado do boss (snapshots não compartilham objetos). */
function resolveBossHud(boss: BossHudState | null): BossHudState | null {
  return boss ? { ...boss } : null;
}

/**
 * Publica `GameState` a 10 Hz no Event Bus.
 *
 * Cada snapshot é um objeto novo (incluindo `player`, `run`, `inventory` e
 * `weapon`), porque o React usa `useSyncExternalStore` e compara a referência.
 */
export class StatePublisher {
  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  private readonly getGrapplePhase: () => GameState['player']['grapple'];
  private readonly options: StatePublisherOptions;

  private tick = 0;
  private elapsedMs = 0;

  constructor(
    scene: Phaser.Scene,
    player: Player,
    getGrapplePhase: () => GameState['player']['grapple'],
    options: StatePublisherOptions = {},
  ) {
    this.scene = scene;
    this.player = player;
    this.getGrapplePhase = getGrapplePhase;
    this.options = options;
  }

  update(delta: number): void {
    this.elapsedMs += Math.min(delta, 250);
    if (this.elapsedMs < PUBLISH_INTERVAL_MS) {
      return;
    }

    this.elapsedMs %= PUBLISH_INTERVAL_MS;
    this.publish();
  }

  /** Publica imediatamente (reset, boot, evento de debug). */
  publish(): void {
    const state = this.createState();
    this.tick += 1;
    gameBus.publishState(state);
  }

  private createState(): GameState {
    const body = this.player.arcadeBody;
    const weightRatio = this.player.weightRatio;
    const maxHp = this.options.maxHp?.() ?? DEFAULT_HP;
    const hp = this.options.hp?.() ?? maxHp;
    const summary = this.resolveInventory(weightRatio);
    const weapon = this.resolveWeapon();

    const player: PlayerState = {
      position: { x: this.player.x, y: this.player.y },
      velocity: { x: body.velocity.x, y: body.velocity.y },
      grounded: this.player.grounded,
      crouching: this.player.crouching,
      facing: this.player.facing,
      aimAngle: this.player.aimAngle,
      weightRatio,
      grapple: this.getGrapplePhase(),
    };

    const biome = this.options.biome?.() ?? null;
    const run: RunState = {
      hp,
      maxHp,
      stamina: this.options.stamina?.() ?? DEFAULT_STAMINA,
      maxStamina: this.options.maxStamina?.() ?? DEFAULT_STAMINA,
      ammo: weapon?.ammoInMagazine ?? 0,
      reserveAmmo: weapon?.reserveAmmo ?? 0,
      backpackWeightKg: summary.weightKg,
      maxBackpackWeightKg: summary.maxWeightKg,
      extractionProximity: this.options.extractionProximity?.() ?? null,
      raidSeed: this.options.raidSeed?.() ?? null,
      ...(biome !== null ? { biome } : {}),
      raidClockMs: this.options.raidClockMs?.() ?? null,
      extractionChannelMs: this.options.extractionChannelMs?.() ?? null,
      extraction: this.options.extraction?.() ?? null,
      dangerPhase: normalizeDangerPhase(
        this.options.dangerPhase?.() ?? 1,
      ),
      boss: resolveBossHud(this.options.boss?.() ?? null),
      arena: this.options.arena?.() ?? null,
      status: this.options.status?.() ?? 'idle',
      inventory: {
        weightKg: summary.weightKg,
        maxWeightKg: summary.maxWeightKg,
        usedSlots: summary.usedSlots,
        totalSlots: summary.totalSlots,
        itemCount: summary.itemCount,
      },
      weapon: weapon ? cloneWeaponHud(weapon) : null,
      interactPrompt: this.options.interactPrompt?.() ?? null,
      enemiesAlive: this.options.enemiesAlive?.() ?? 0,
    };

    return {
      tick: this.tick,
      player,
      run,
      fps: Math.round(this.scene.game.loop.actualFps),
    };
  }

  private resolveInventory(weightRatio: number): InventorySummary {
    const provided = this.options.inventory?.();
    if (provided) {
      return provided;
    }

    // Fallback de compatibilidade: sem inventário injetado, deriva do ratio
    // e usa a capacidade base do operador sem cinto/mochila (P5.5: 14 kg).
    return {
      weightKg: weightRatioToKg(weightRatio),
      maxWeightKg: NO_BACKPACK_CARRY_CAPACITY_KG,
      usedSlots: 0,
      totalSlots: BACKPACK_GRID.w * BACKPACK_GRID.h,
      itemCount: 0,
    };
  }

  private resolveWeapon(): WeaponHudState | null {
    return this.options.weapon?.() ?? null;
  }
}
