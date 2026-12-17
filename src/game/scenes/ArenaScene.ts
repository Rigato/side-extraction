/**
 * WP3.3 — Arena de Sobrevivência/Ondas.
 *
 * Cena fechada de uma sala multi-plataforma (`bg_arena_pit` como fundo,
 * holofotes industriais, spawns laterais telegrafados) que reutiliza os
 * sistemas da raid: `Player`, `LocomotionSystem`, `GrappleSystem`,
 * `CombatSystem`, `ProjectileSystem`, `WeaponSystem`, `EnemyAiSystem`,
 * `NoiseSystem`, `InventorySystem` e `StatePublisher`.
 *
 * Regras da sessão:
 * - onda determinística pela seed (`waveComposition`), 1..5 + loop escalado;
 * - ao vencer a onda: drops instantâneos (cura + munição), modal de perk
 *   1-de-3 (`phase: 'perk'`) e, após escolher, escolha extrair/continuar
 *   (`phase: 'choice'`);
 * - extração: `cmd:extractArena` → `InventorySystem` credita CR + itens na
 *   Stash (fallback Mochila/conversão em CR), XP via `xpForRun(arenaWaves)` e
 *   emite `arena:ended` — SEM tocar `biomeProgress`;
 * - morte: XP parcial, sem `handleDeath`: equipamento/mochila/stash intactos;
 *   apenas o passe (já consumido na entrada) e os prêmios não extraídos se
 *   perdem;
 * - reload/abandono: `raidWasActive=true` durante a sessão; no próximo boot
 *   `applyAbandonedRun` aplica a penalidade de morte P5.10 (mochila/cinto e
 *   conteúdos perdidos; armadura/capacete com 45% de perda e dano de 20%–60%
 *   nos sobreviventes; armas nunca perdidas, mas com 20%–60% de dano),
 *   preservando stash/cofre/credits/progressão (regra D14).
 */
import Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import {
  ARENA_AMMO_ITEM_IDS,
  ARENA_BACKDROP_KEY,
  ARENA_PLATFORMS,
  ARENA_SPAWN,
  ARENA_WORLD,
  advanceArenaBurn,
  applyArenaPerk,
  arenaInterWaveDrop,
  createArenaBurnState,
  arenaModifiers,
  arenaReward,
  createInactiveArenaState,
  getArenaPerk,
  isArenaPerkId,
  normalizeArenaPerkCounts,
  rollArenaPerkChoices,
  waveComposition,
  type ArenaBurnTickState,
  type ArenaEndedPayload,
  type ArenaHudState,
  type ArenaOutcome,
  type ArenaPerkCounts,
  type ArenaPerkId,
  type ArenaPhase,
  type ArenaSpawnPlan,
} from '../../shared/arenaMath';
import { gameBus } from '../../shared/gameBus';
import type { SaveData, SaveV3 } from '../../shared/persistence';
import { createDefaultBackpack } from '../../shared/persistence';
import {
  MAX_TICK_DELTA_MS,
  applyAbandonedRun,
} from '../../shared/raid';
import { SceneKeys } from '../../shared/routes';
import type { RunStatus, UiMode } from '../../shared/state';
import { getConsumableDef, getWeaponDef } from '../../shared/weapons';
import { getGameBootContext } from '../assets/bootstrap';
import { Player } from '../entities/Player';
import type { EnemySpawnConfig } from '../entities/enemies/enemyArchetypes';
import { AimSystem } from '../systems/AimSystem';
import { CombatSystem } from '../systems/CombatSystem';
import { EnemyAiSystem } from '../systems/EnemyAiSystem';
import { GamepadSystem } from '../systems/GamepadSystem';
import { GrappleSystem } from '../systems/GrappleSystem';
import { InventorySystem } from '../systems/InventorySystem';
import { LocomotionSystem } from '../systems/LocomotionSystem';
import { NoiseSystem } from '../systems/NoiseSystem';
import {
  ProjectileSystem,
  makeProjectileTarget,
  type ProjectileTarget,
} from '../systems/ProjectileSystem';
import { ReticleSystem } from '../systems/ReticleSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { StatePublisher } from '../systems/StatePublisher';
import { WeaponSystem } from '../systems/WeaponSystem';
import { addBaseSprite, addBaseTileSprite } from './baseAssets';
import { GAMEPLAY_CAMERA_ZOOM } from './cameraTuning';

export const DEFAULT_ARENA_SEED = 42;

export interface ArenaSceneInit {
  readonly seed?: number;
  /** `?arena=1`: QA direto sem exigir passe/Ala 3 (nenhum passe é consumido). */
  readonly direct?: boolean;
}

interface TelegraphEntry {
  readonly plan: ArenaSpawnPlan;
  remainingMs: number;
  marker: Phaser.GameObjects.Container | null;
}

const COLORS = {
  far: 0x0b0706,
  pit: 0x1b100d,
  amber: 0xf2a24e,
  hazard: 0xe07040,
  cyan: '#4fd1c5',
  ink: '#e0d6c8',
} as const;

function normalizeSeed(seed: number | undefined): number {
  if (typeof seed !== 'number' || !Number.isFinite(seed)) {
    return DEFAULT_ARENA_SEED;
  }
  return Math.trunc(seed) >>> 0;
}

function isCompleteSave(save: SaveData): save is SaveV3 {
  return save.backpack !== undefined && save.raidWasActive !== undefined;
}

function toCompleteSave(save: SaveData): SaveV3 {
  if (isCompleteSave(save)) {
    return save;
  }
  return {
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
  };
}

export class ArenaScene extends Phaser.Scene {
  private catalog!: AssetCatalog;
  private saveSystem!: SaveSystem;
  private inventory!: InventorySystem;

  private player!: Player;
  private locomotion!: LocomotionSystem;
  private aim!: AimSystem;
  private grapple!: GrappleSystem;
  private combat!: CombatSystem;
  private projectiles!: ProjectileSystem;
  private noise!: NoiseSystem;
  private enemyAi!: EnemyAiSystem;
  private weapon!: WeaponSystem;
  private reticle!: ReticleSystem;
  private statePublisher!: StatePublisher;

  private solids: Phaser.Geom.Rectangle[] = [];
  private platformObjects: Phaser.GameObjects.TileSprite[] = [];
  private unsubscribers: Array<() => void> = [];
  private cleanedUp = false;

  private seed = DEFAULT_ARENA_SEED;
  private phase: ArenaPhase = 'idle';
  private outcome: ArenaOutcome | null = null;
  private wave = 0;
  private wavesCleared = 0;
  private kills = 0;
  private sessionElapsedMs = 0;
  private perkCounts: ArenaPerkCounts = {};
  private perkChoices: ArenaPerkId[] = [];
  private telegraphs: TelegraphEntry[] = [];
  private burnStates = new Map<string, ArenaBurnTickState>();
  private endRequested = false;
  private arenaEndHandled = false;

  private keyTab!: Phaser.Input.Keyboard.Key;
  private keyEscape!: Phaser.Input.Keyboard.Key;
  private keySlot1!: Phaser.Input.Keyboard.Key;
  private keySlot2!: Phaser.Input.Keyboard.Key;
  private gamepad: GamepadSystem | null = null;

  private wasPaused = false;
  private pausedAt: number | null = null;
  private hudPublishAccumulator = 0;
  private onPageHide: (() => void) | null = null;

  constructor() {
    super({ key: SceneKeys.Arena });
  }

  init(data: ArenaSceneInit = {}): void {
    this.seed = normalizeSeed(data.seed);
  }

  create(): void {
    const { data } = getGameBootContext(this);
    this.catalog = data.catalog;
    this.solids = [];
    this.platformObjects = [];
    this.unsubscribers = [];
    this.cleanedUp = false;
    this.phase = 'idle';
    this.outcome = null;
    this.wave = 0;
    this.wavesCleared = 0;
    this.kills = 0;
    this.sessionElapsedMs = 0;
    this.perkCounts = {};
    this.perkChoices = [];
    this.telegraphs = [];
    this.burnStates.clear();
    this.endRequested = false;
    this.arenaEndHandled = false;
    this.wasPaused = false;
    this.pausedAt = null;
    this.hudPublishAccumulator = 0;
    this.time.paused = false;

    this.cameras.main.setBackgroundColor('#0b0706');
    this.cameras.main.setBounds(0, 0, ARENA_WORLD.width, ARENA_WORLD.height);
    this.cameras.main.setZoom(GAMEPLAY_CAMERA_ZOOM);
    this.cameras.main.centerOn(ARENA_WORLD.width / 2, ARENA_WORLD.height / 2);
    this.physics.world.setBounds(0, 0, ARENA_WORLD.width, ARENA_WORLD.height);
    this.input.mouse?.disableContextMenu();

    this.drawBackdrop();
    this.createTerrain();

    this.player = new Player(this, this.catalog, ARENA_SPAWN.x, ARENA_SPAWN.y);
    this.physics.add.collider(this.player, this.platformObjects);

    this.grapple = new GrappleSystem(this, this.player, this.solids, this.catalog);
    this.locomotion = new LocomotionSystem(this, this.player, {
      solids: this.solids,
      isAnchored: () => this.grapple.isAttached(),
      onAnchoredJump: () => this.grapple.release(),
      getSpeedMultiplier: () => arenaModifiers(this.perkCounts).moveSpeedMultiplier,
      onReset: () => undefined,
    });
    this.aim = new AimSystem(this, this.player);

    this.saveSystem = new SaveSystem({ bus: gameBus });
    let initialSave = this.saveSystem.load();
    if (initialSave.raidWasActive === true) {
      const recovered = applyAbandonedRun(
        toCompleteSave(initialSave),
      ) as unknown as SaveData;
      this.saveSystem.saveNow(recovered);
      initialSave = recovered;
      gameBus.emit('ui:toast', {
        tone: 'warning',
        message:
          'ARENA INTERROMPIDA — MOCHILA E CINTO PERDIDOS; EQUIPAMENTO DANIFICADO; PRÊMIOS NÃO EXTRAÍDOS PERDIDOS.',
      });
    }

    this.inventory = new InventorySystem({
      bus: gameBus,
      initialSave,
      saveSink: this.saveSystem,
      onWeightRatioChanged: (ratio) => {
        this.player?.setWeightRatio(ratio);
        this.locomotion?.setWeightRatio(ratio);
        this.grapple?.setWeightRatio(ratio);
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
        return false;
      },
    });
    this.inventory.setStashAvailable(false);
    this.locomotion.setWeightRatio(this.inventory.getWeightRatio());
    this.grapple.setWeightRatio(this.inventory.getWeightRatio());
    this.grapple.setSkillModifiersProvider(() =>
      this.inventory.getSkillModifiers(),
    );

    this.combat = new CombatSystem();
    this.combat.register(this.player);

    this.projectiles = new ProjectileSystem(this, {
      getSolids: () => this.solids,
      getTargets: () => this.getProjectileTargets(),
      onTargetHit: (hit) => {
        this.combat.applyDamageById(
          hit.targetId,
          hit.damage,
          hit.faction,
          hit.penetration ?? 0,
        );
        if (hit.faction === 'player') {
          this.maybeIgniteTarget(hit.targetId);
        }
      },
    });

    this.noise = new NoiseSystem(gameBus);
    this.noise.setFootstepNoiseMultiplierProvider(
      () => this.inventory.getSkillModifiers().footstepNoiseMultiplier,
    );

    this.enemyAi = new EnemyAiSystem(this, {
      solids: this.solids,
      projectileSpawner: this.projectiles,
      getPlayerTarget: () => this.player,
      combat: this.combat,
      platforms: [...this.platformObjects],
      catalog: this.catalog,
      spawns: [],
      getLanternOrigin: () => this.player.eye,
      getLanternAimDeg: () => this.player.aimAngle,
      applyKnockback: (targetId, vx, vy) => {
        this.applyMeleeKnockback(targetId, vx, vy);
      },
    });

    this.weapon = new WeaponSystem(
      this,
      this.player,
      this.inventory,
      this.projectiles,
      { isGameplayActive: () => this.isCombatActive() },
      this.noise,
      this.aim,
      () => this.inventory.getSkillModifiers(),
      () => {
        const mods = arenaModifiers(this.perkCounts);
        return {
          fireRateMultiplier: mods.fireRateMultiplier,
          reloadMultiplier: mods.reloadTimeMultiplier,
          damageMultiplier: mods.damageMultiplier,
        };
      },
    );

    this.reticle = new ReticleSystem(
      this,
      this.player,
      () => gameBus.getUiMode(),
      () => this.weapon.getSpreadDeg(),
    );

    // WP3.4: mesma camada de gamepad da raid (no-op sem controle/API).
    this.gamepad = new GamepadSystem();
    this.locomotion.setGamepadInput(this.gamepad);
    this.aim.setGamepadInput(this.gamepad);
    this.weapon.setGamepadInput(this.gamepad);
    this.grapple.setGamepadInput(this.gamepad);
    this.grapple.setAimTargetProvider(() => this.getGamepadAimPoint());
    this.reticle.setGamepadInput(this.gamepad);

    this.statePublisher = new StatePublisher(
      this,
      this.player,
      () => this.grapple.phase,
      {
        hp: () => this.player.hp,
        maxHp: () => this.player.maxHp,
        status: () => this.runStatus(),
        inventory: () => this.inventory.getInventorySummary(),
        weapon: () => {
          if (!this.inventory.getEquippedWeapon()) {
            return null;
          }
          return this.weapon.getHudState() ?? this.inventory.getWeaponHudState();
        },
        interactPrompt: () => null,
        enemiesAlive: () => this.enemyAi.getAliveCount(),
        raidSeed: () => this.seed,
        arena: () => this.buildHudState(),
      },
    );

    this.setupInput();
    this.bindEvents();

    this.onPageHide = () => {
      this.inventory?.saveNow();
    };
    window.addEventListener('pagehide', this.onPageHide);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);

    gameBus.publishUiMode('game');
    this.startArena();
  }

  override update(time: number, delta: number): void {
    const uiModeBefore = gameBus.getUiMode();
    const settingsWasOpen = gameBus.getSettingsOpen();
    this.gamepad?.update(delta);
    this.handleUiInput();

    const uiMode = gameBus.getUiMode();
    const settingsOpen = gameBus.getSettingsOpen();
    const closedByNav =
      (uiModeBefore !== 'game' && uiMode === 'game') ||
      (settingsWasOpen && !settingsOpen);
    const shouldPause =
      uiMode !== 'game' ||
      settingsOpen ||
      closedByNav ||
      this.phase !== 'combat' ||
      this.endRequested ||
      this.arenaEndHandled;
    if (shouldPause !== this.wasPaused) {
      this.wasPaused = shouldPause;
      if (shouldPause) {
        this.pausedAt = this.time.now;
        this.player.arcadeBody.setVelocity(0, 0);
        this.physics.world.pause();
        this.time.paused = true;
      } else {
        const pausedMs =
          this.pausedAt !== null ? Math.max(0, this.time.now - this.pausedAt) : 0;
        this.pausedAt = null;
        this.time.paused = false;
        this.physics.world.resume();
        this.weapon.shiftTimers(pausedMs);
        this.weapon.refreshEquipment();
      }
    }

    const combatActive =
      uiMode === 'game' &&
      !settingsOpen &&
      !closedByNav &&
      this.phase === 'combat' &&
      !this.endRequested &&
      !this.arenaEndHandled &&
      this.player.isAlive();

    if (combatActive) {
      this.locomotion.update(delta);
      this.player.rig.root.setPosition(this.player.x, this.player.y);
      this.aim.update();
      this.weapon.update(delta);
      this.grapple.update(time, delta);
      this.enemyAi.update(delta);
      this.projectiles.update(delta);
      this.updateTelegraphs(delta);
      this.updateBurns(delta);

      const dt = Math.min(Math.max(0, delta), MAX_TICK_DELTA_MS);
      this.sessionElapsedMs += dt;

      if (
        !this.endRequested &&
        !this.arenaEndHandled &&
        this.telegraphs.length === 0 &&
        this.enemyAi.getAliveCount() === 0 &&
        this.player.isAlive()
      ) {
        this.completeWave();
      }

      if (!this.player.isAlive() && !this.endRequested && !this.arenaEndHandled) {
        this.finishArena('dead');
      }
    }

    this.reticle.update(delta);
    this.player.syncRig(time, delta);
    this.grapple.render();

    this.hudPublishAccumulator += Math.min(Math.max(0, delta), MAX_TICK_DELTA_MS);
    if (this.hudPublishAccumulator >= 100) {
      this.hudPublishAccumulator %= 100;
      this.publishArenaState();
    }
    this.statePublisher?.update(delta);
  }

  /* ---------------------------------------------------------------------- */
  /* Ciclo da sessão                                                        */
  /* ---------------------------------------------------------------------- */

  private startArena(): void {
    this.phase = 'combat';
    this.outcome = null;
    this.wave = 0;
    this.wavesCleared = 0;
    this.kills = 0;
    this.sessionElapsedMs = 0;
    this.perkCounts = {};
    this.perkChoices = [];
    this.endRequested = false;
    this.arenaEndHandled = false;

    this.inventory.setStashAvailable(false);
    this.inventory.setRaidWasActive(true);
    this.inventory.saveNow();

    this.startWave(1);
    this.publishArenaState();
    this.statePublisher.publish();
  }

  private startWave(waveNumber: number): void {
    if (this.endRequested || this.arenaEndHandled) {
      return;
    }
    this.clearTelegraphs();
    this.wave = Math.max(1, Math.floor(waveNumber));
    this.phase = 'combat';
    this.perkChoices = [];

    const plan = waveComposition(this.wave, this.seed);
    this.telegraphs = plan.spawns.map((spawn) => ({
      plan: spawn,
      remainingMs: spawn.delayMs + spawn.telegraphMs,
      marker: null,
    }));

    gameBus.emit('ui:toast', {
      tone: 'warning',
      message: `ONDA ${this.wave} — ${plan.spawns.length} HOSTIS A CAMINHO.`,
    });
    this.publishArenaState();
  }

  private completeWave(): void {
    if (this.phase !== 'combat' || this.endRequested || this.arenaEndHandled) {
      return;
    }
    this.wavesCleared = this.wave;
    const wave = this.wave;

    const drop = arenaInterWaveDrop(wave);
    const healed = this.player.isAlive() ? this.player.heal(drop.heal) : 0;
    const ammoAdded = this.applyAmmoDrop(drop.ammo);

    const choices = rollArenaPerkChoices(
      this.seed,
      wave,
      this.perkCounts,
    );
    this.perkChoices = choices;
    this.phase = choices.length > 0 ? 'perk' : 'choice';

    const dropNotes: string[] = [];
    if (healed > 0) {
      dropNotes.push(`+${Math.round(healed)} HP`);
    }
    if (ammoAdded > 0) {
      dropNotes.push(`+${ammoAdded} MUNIÇÃO`);
    }
    if (dropNotes.length > 0) {
      gameBus.emit('ui:toast', {
        tone: 'success',
        message: `ONDA ${wave} VENCIDA — DROP INSTANTÂNEO: ${dropNotes.join(' · ')}.`,
      });
    } else {
      gameBus.emit('ui:toast', {
        tone: 'success',
        message: `ONDA ${wave} VENCIDA.`,
      });
    }

    this.publishArenaState();
    this.statePublisher.publish();
  }

  private applyAmmoDrop(ammo: Readonly<Record<string, number>>): number {
    const weapon = this.inventory.getEquippedWeapon();
    if (!weapon) {
      return 0;
    }
    const def = getWeaponDef(weapon.defId);
    if (!def) {
      return 0;
    }
    const quantity = ammo[def.ammoType] ?? 0;
    if (quantity <= 0) {
      return 0;
    }
    const itemId = ARENA_AMMO_ITEM_IDS[def.ammoType];
    if (!itemId) {
      return 0;
    }
    const before = this.inventory.countAmmo(def.ammoType);
    this.inventory.addLoot(itemId, quantity);
    return Math.max(0, this.inventory.countAmmo(def.ammoType) - before);
  }

  private handleChoosePerk(perkId: unknown): void {
    if (this.phase !== 'perk' || !isArenaPerkId(perkId)) {
      return;
    }
    if (!this.perkChoices.includes(perkId)) {
      return;
    }
    const def = getArenaPerk(perkId);
    if (!def) {
      return;
    }
    const current = normalizeArenaPerkCounts(this.perkCounts);
    if ((current[perkId] ?? 0) >= def.maxStacks) {
      return;
    }

    this.perkCounts = applyArenaPerk(current, perkId);
    if (perkId === 'max_hp') {
      this.player.increaseMaxHp(25);
    }
    this.perkChoices = [];
    this.phase = 'choice';

    gameBus.emit('ui:toast', {
      tone: 'success',
      message: `PERK ADQUIRIDO: ${def.name}.`,
    });
    this.publishArenaState();
    this.statePublisher.publish();
  }

  private handleNextWave(): void {
    if (this.phase !== 'choice' || this.endRequested || this.arenaEndHandled) {
      return;
    }
    this.startWave(this.wave + 1);
  }

  private finishArena(outcome: ArenaOutcome): void {
    if (this.endRequested || this.arenaEndHandled) {
      return;
    }
    this.endRequested = true;
    const result = this.inventory.endArenaSession({
      outcome,
      seed: this.seed,
      wavesCleared: this.wavesCleared,
      kills: this.kills,
      elapsedMs: this.sessionElapsedMs,
    });
    if (!result) {
      this.endRequested = false;
      return;
    }
    // O listener de `arena:ended` finaliza a cena de forma síncrona.
  }

  private handleArenaEnded(payload: ArenaEndedPayload): void {
    if (this.cleanedUp || this.arenaEndHandled) {
      return;
    }
    if (payload.seed !== this.seed) {
      return;
    }
    this.arenaEndHandled = true;
    this.endRequested = false;
    this.phase = 'ended';
    this.outcome = payload.outcome;
    this.wavesCleared = Math.max(this.wavesCleared, payload.wavesCleared);
    this.kills = Math.max(this.kills, payload.kills);
    this.perkChoices = [];
    this.clearTelegraphs();
    this.burnStates.clear();

    if (this.player) {
      this.player.arcadeBody.setVelocity(0, 0);
    }
    if (this.inventory) {
      this.inventory.setRaidWasActive(false);
      this.inventory.saveNow();
    }
    this.publishArenaState();
    this.statePublisher?.publish();
  }

  private runStatus(): RunStatus {
    if (this.phase === 'idle') {
      return 'idle';
    }
    if (this.phase === 'ended') {
      return this.outcome === 'extracted' ? 'extracted' : 'dead';
    }
    return 'active';
  }

  private isCombatActive(): boolean {
    return (
      !this.cleanedUp &&
      gameBus.getUiMode() === 'game' &&
      !gameBus.getSettingsOpen() &&
      this.phase === 'combat' &&
      !this.endRequested &&
      !this.arenaEndHandled &&
      this.player.isAlive()
    );
  }

  /** Ponto de mira assistida do gamepad (null ⇒ mouse). */
  private getGamepadAimPoint(): { x: number; y: number } | null {
    const gamepad = this.gamepad;
    if (!gamepad?.usesGamepadAim()) {
      return null;
    }
    const shoulder = this.player.rig.getShoulderWorldPoint();
    const aim = gamepad.getAimState();
    const angle = (this.player.aimAngle * Math.PI) / 180;
    return {
      x: shoulder.x + Math.cos(angle) * aim.distancePx,
      y: shoulder.y + Math.sin(angle) * aim.distancePx,
    };
  }

  private isMedkitDefId(defId: string): boolean {
    return defId === 'item_medkit' || defId === 'item_medkit_large';
  }

  private findMedkit(): {
    container: 'backpack' | 'belt';
    instanceId: string;
    defId: string;
  } | null {
    const grids: Array<{
      container: 'backpack' | 'belt';
      items: readonly { instance: { defId: string; instanceId: string } }[];
    }> = [
      { container: 'backpack', items: this.inventory.getBackpack().items },
      { container: 'belt', items: this.inventory.getBeltGrid()?.items ?? [] },
    ];
    for (const grid of grids) {
      for (const cell of grid.items) {
        if (this.isMedkitDefId(cell.instance.defId)) {
          return {
            container: grid.container,
            instanceId: cell.instance.instanceId,
            defId: cell.instance.defId,
          };
        }
      }
    }
    return null;
  }

  /** LB/L1 na Arena: usa medkit da mochila/cinto (não há granadas aqui). */
  private handleQuickUse(): void {
    if (!this.isCombatActive()) {
      return;
    }
    const medkit = this.findMedkit();
    if (!medkit) {
      gameBus.emit('ui:toast', {
        tone: 'warning',
        message: 'SEM MEDKIT — SOBREVIVA ATÉ O PRÓXIMO DROP.',
      });
      return;
    }
    let instanceId = medkit.instanceId;
    if (medkit.container === 'belt') {
      if (!this.inventory.moveItem('belt', 'backpack', instanceId)) {
        gameBus.emit('ui:toast', {
          tone: 'warning',
          message:
            medkit.defId === 'item_medkit_large'
              ? 'MOCHILA CHEIA — SEM ESPAÇO PARA O MEDKIT TÁTICO DO CINTO.'
              : 'MOCHILA CHEIA — SEM ESPAÇO PARA O MEDKIT DO CINTO.',
        });
        return;
      }
    }
    this.inventory.useItem(instanceId);
  }

  private switchWeaponFromGamepad(): void {
    const active = this.inventory.getActiveWeaponSlot();
    const next = active === 0 ? 1 : 0;
    if (this.inventory.getWeaponSlots()[next]) {
      gameBus.emit('cmd:switchWeapon', { index: next });
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Combate auxiliar                                                        */
  /* ---------------------------------------------------------------------- */

  private maybeIgniteTarget(targetId: string): void {
    const mods = arenaModifiers(this.perkCounts);
    const burn = createArenaBurnState(mods);
    if (!burn) {
      return;
    }
    const target = this.combat.getTarget(targetId);
    if (!target || !target.isAlive() || target.faction === 'player') {
      return;
    }
    this.burnStates.set(targetId, burn);
  }

  private updateBurns(deltaMs: number): void {
    if (this.burnStates.size === 0) {
      return;
    }
    const mods = arenaModifiers(this.perkCounts);
    const dt = Math.min(Math.max(0, deltaMs), MAX_TICK_DELTA_MS);

    for (const [targetId, state] of [...this.burnStates.entries()]) {
      const target = this.combat.getTarget(targetId);
      if (!target || !target.isAlive()) {
        this.burnStates.delete(targetId);
        continue;
      }

      const advance = advanceArenaBurn(state, dt, mods.burnIntervalMs);
      for (let tick = 0; tick < advance.ticks && target.isAlive(); tick += 1) {
        this.combat.applyDamageById(targetId, advance.damage, 'player');
      }

      if (advance.next === null || !target.isAlive()) {
        this.burnStates.delete(targetId);
      } else {
        this.burnStates.set(targetId, advance.next);
      }
    }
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
    return targets;
  }

  /* ---------------------------------------------------------------------- */
  /* Telegrafos / spawns laterais                                            */
  /* ---------------------------------------------------------------------- */

  private toSpawnConfig(plan: ArenaSpawnPlan): EnemySpawnConfig {
    return {
      id: plan.id,
      archetypeId: plan.archetypeId,
      x: plan.x,
      y: plan.y,
      facing: plan.facing,
      patrolMinX: plan.patrolMinX,
      patrolMaxX: plan.patrolMaxX,
      deathSeed: plan.deathSeed,
    };
  }

  private createTelegraphMarker(
    plan: ArenaSpawnPlan,
  ): Phaser.GameObjects.Container {
    const y = plan.y - 26;
    const container = this.add.container(plan.x, y).setDepth(8);
    const ring = this.add
      .ellipse(0, 26, 56, 16, COLORS.hazard, 0.16)
      .setStrokeStyle(2, COLORS.hazard, 0.85);
    const core = this.add
      .circle(0, 0, 12, COLORS.hazard, 0.28)
      .setStrokeStyle(1, 0xf2d08a, 0.9);
    const glyph = this.add
      .text(0, 0, '!', {
        fontFamily: 'monospace',
        fontStyle: 'bold',
        fontSize: '16px',
        color: '#ffd9a0',
      })
      .setOrigin(0.5, 0.5);
    const sideLabel = this.add
      .text(0, -24, plan.side === 'left' ? 'L' : 'R', {
        fontFamily: 'monospace',
        fontSize: '9px',
        color: '#ffb37a',
      })
      .setOrigin(0.5, 0.5);
    container.add([ring, core, glyph, sideLabel]);
    return container;
  }

  private updateTelegraphs(deltaMs: number): void {
    if (this.telegraphs.length === 0) {
      return;
    }
    const dt = Math.min(Math.max(0, deltaMs), MAX_TICK_DELTA_MS);
    const remaining: TelegraphEntry[] = [];

    for (const entry of this.telegraphs) {
      if (!entry.marker && entry.remainingMs <= entry.plan.telegraphMs) {
        entry.marker = this.createTelegraphMarker(entry.plan);
      }
      entry.remainingMs -= dt;
      if (entry.remainingMs <= 0) {
        entry.marker?.destroy(true);
        entry.marker = null;
        this.enemyAi.spawnReinforcements([this.toSpawnConfig(entry.plan)]);
        this.spawnSpawnFlash(entry.plan.x, entry.plan.y);
      } else {
        remaining.push(entry);
      }
    }
    this.telegraphs = remaining;
  }

  private spawnSpawnFlash(x: number, y: number): void {
    const flash = this.add
      .circle(x, y - 22, 18, COLORS.hazard, 0.45)
      .setDepth(7);
    this.tweens.add({
      targets: flash,
      scaleX: 2.4,
      scaleY: 2.4,
      alpha: 0,
      duration: 220,
      ease: 'Quad.easeOut',
      onComplete: () => flash.destroy(),
    });
  }

  private clearTelegraphs(): void {
    for (const entry of this.telegraphs) {
      entry.marker?.destroy(true);
      entry.marker = null;
    }
    this.telegraphs = [];
  }

  /* ---------------------------------------------------------------------- */
  /* Cenário                                                                 */
  /* ---------------------------------------------------------------------- */

  private drawBackdrop(): void {
    const { width, height, floorTop } = ARENA_WORLD;
    const g = this.add.graphics().setDepth(-30);
    g.fillStyle(COLORS.far, 1);
    g.fillRect(0, 0, width, height);
    g.fillStyle(COLORS.pit, 0.92);
    g.fillRect(0, 0, width, floorTop);

    // Painéis bg_arena_pit repetidos ao longo do piso (pivot base-centro).
    const spacing = 216;
    for (let x = 108; x < width; x += spacing) {
      const panel = addBaseSprite(this, this.catalog, ARENA_BACKDROP_KEY, x, floorTop);
      panel.setDepth(-22).setAlpha(0.86);
    }

    // Grades/estruturas industriais escuras.
    g.lineStyle(1, 0x4a2a20, 0.35);
    for (let x = 0; x <= width; x += 96) {
      g.lineBetween(x, 120, x, floorTop);
    }
    g.lineStyle(2, COLORS.hazard, 0.2);
    g.lineBetween(0, 250, width, 250);
    g.lineBetween(0, 640, width, 640);

    // Holofotes industriais com feixes triangulares pulsantes.
    const spotlightXs = [320, 960, 1600];
    spotlightXs.forEach((x, index) => {
      const beam = this.add.graphics().setDepth(-20);
      beam.fillStyle(0xffb15c, 0.055);
      beam.fillTriangle(x, 112, x - 220, floorTop, x + 220, floorTop);
      beam.fillStyle(0xffd08a, 0.08);
      beam.fillTriangle(x, 112, x - 70, floorTop, x + 70, floorTop);
      this.tweens.add({
        targets: beam,
        alpha: { from: 0.7, to: 1 },
        duration: 1300 + index * 240,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
      const lamp = this.add
        .rectangle(x, 104, 46, 10, COLORS.amber, 0.9)
        .setDepth(-14)
        .setStrokeStyle(1, 0x6a3a1e, 0.9);
      this.add.circle(x, 112, 34, COLORS.amber, 0.08).setDepth(-15);
      lamp.setData('spotlight', true);
    });

    // Faixas de alerta nas paredes laterais.
    for (const sideX of [ARENA_WORLD.wallWidth, width - ARENA_WORLD.wallWidth]) {
      g.fillStyle(COLORS.hazard, 0.28);
      for (let y = 140; y < floorTop - 40; y += 56) {
        g.fillRect(sideX - 6, y, 12, 24);
      }
    }
  }

  private createTerrain(): void {
    const { width, height, floorTop, ceilingY, wallWidth } = ARENA_WORLD;
    const floorHeight = height - floorTop;
    const floor = addBaseTileSprite(
      this,
      this.catalog,
      'tile_base_floor',
      0,
      floorTop,
      width,
      floorHeight,
    ).setDepth(0);
    this.registerSolid(floor, 0, floorTop, width, floorHeight);

    const leftWall = addBaseTileSprite(
      this,
      this.catalog,
      'tile_base_wall',
      0,
      0,
      wallWidth,
      floorTop,
    ).setDepth(0);
    this.registerSolid(leftWall, 0, 0, wallWidth, floorTop);

    const rightWall = addBaseTileSprite(
      this,
      this.catalog,
      'tile_base_wall',
      width - wallWidth,
      0,
      wallWidth,
      floorTop,
    ).setDepth(0);
    this.registerSolid(rightWall, width - wallWidth, 0, wallWidth, floorTop);

    const ceiling = addBaseTileSprite(
      this,
      this.catalog,
      'tile_base_wall',
      0,
      0,
      width,
      ceilingY,
    ).setDepth(0);
    this.registerSolid(ceiling, 0, 0, width, ceilingY);

    for (const platform of ARENA_PLATFORMS) {
      const tile = addBaseTileSprite(
        this,
        this.catalog,
        'tile_base_platform',
        platform.x,
        platform.y,
        platform.width,
        platform.height,
      ).setDepth(1);
      this.registerSolid(
        tile,
        platform.x,
        platform.y,
        platform.width,
        platform.height,
      );
    }
  }

  private registerSolid(
    tile: Phaser.GameObjects.TileSprite,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    this.platformObjects.push(tile);
    this.physics.add.existing(tile, true);
    this.solids.push(new Phaser.Geom.Rectangle(x, y, width, height));
  }

  /* ---------------------------------------------------------------------- */
  /* Input, UI e eventos                                                    */
  /* ---------------------------------------------------------------------- */

  private setupInput(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('Teclado indisponível na ArenaScene.');
    }
    keyboard.addCapture([
      Phaser.Input.Keyboard.KeyCodes.TAB,
      Phaser.Input.Keyboard.KeyCodes.ESC,
      Phaser.Input.Keyboard.KeyCodes.ONE,
      Phaser.Input.Keyboard.KeyCodes.TWO,
    ]);
    this.keyTab = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.TAB);
    this.keyEscape = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
    this.keySlot1 = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ONE);
    this.keySlot2 = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.TWO);
  }

  private handleUiInput(): void {
    if (this.gamepad?.wasPressed('select')) {
      gameBus.publishSettingsOpen(!gameBus.getSettingsOpen());
    }
    if (!gameBus.getSettingsOpen()) {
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
    if (
      !gameBus.getSettingsOpen() &&
      gameBus.getUiMode() === 'game' &&
      this.phase === 'combat'
    ) {
      if (Phaser.Input.Keyboard.JustDown(this.keySlot1)) {
        gameBus.emit('cmd:switchWeapon', { index: 0 });
      }
      if (Phaser.Input.Keyboard.JustDown(this.keySlot2)) {
        gameBus.emit('cmd:switchWeapon', { index: 1 });
      }
      if (this.gamepad?.wasPressed('swap')) {
        this.switchWeaponFromGamepad();
      }
      if (this.gamepad?.wasPressed('quickUse')) {
        this.handleQuickUse();
      }
    }
  }

  private toggleInventory(): void {
    if (this.phase !== 'combat') {
      return;
    }
    const mode = gameBus.getUiMode();
    if (mode === 'game') {
      this.inventory.publishInventory();
      gameBus.publishUiMode('inventory');
    } else if (mode === 'inventory') {
      gameBus.publishUiMode('game');
    }
  }

  private closeUi(): void {
    if (gameBus.getUiMode() === 'inventory') {
      gameBus.publishUiMode('game');
    }
  }

  private bindEvents(): void {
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
      gameBus.on('cmd:chooseArenaPerk', (payload) => {
        this.handleChoosePerk(payload?.perkId);
      }),
      gameBus.on('cmd:nextArenaWave', () => {
        this.handleNextWave();
      }),
      gameBus.on('arena:ended', (payload) => {
        this.handleArenaEnded(payload);
      }),
      gameBus.on('cmd:goToBase', () => {
        if (this.phase !== 'ended') {
          return;
        }
        this.inventory.setStashAvailable(true);
        this.inventory.saveNow();
        this.scene.start(SceneKeys.Base);
      }),
      gameBus.on('cmd:extractArena', () => {
        // O `InventorySystem` é quem liquida e emite `arena:ended`; nada a
        // duplicar aqui (a cena apenas ouve o relatório final).
      }),
      gameBus.on('enemy:died', () => {
        this.kills += 1;
      }),
    );
  }

  /* ---------------------------------------------------------------------- */
  /* Publicação HUD                                                         */
  /* ---------------------------------------------------------------------- */

  private buildHudState(): ArenaHudState {
    return {
      active: !this.cleanedUp && this.phase !== 'idle',
      seed: this.seed,
      wave: this.wave,
      wavesCleared: this.wavesCleared,
      phase: this.phase,
      hp: this.player ? Math.max(0, Math.ceil(this.player.hp)) : 0,
      maxHp: this.player ? Math.max(0, Math.floor(this.player.maxHp)) : 0,
      enemiesAlive:
        this.phase === 'combat'
          ? (this.enemyAi?.getAliveCount() ?? 0) + this.telegraphs.length
          : 0,
      kills: this.kills,
      elapsedMs: Math.round(this.sessionElapsedMs),
      reward: arenaReward(this.wavesCleared),
      perkCounts: { ...this.perkCounts },
      perkChoices: [...this.perkChoices],
      outcome: this.outcome,
    };
  }

  private publishArenaState(): void {
    if (this.cleanedUp) {
      return;
    }
    gameBus.publishArenaState(this.buildHudState());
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

    this.clearTelegraphs();
    this.burnStates.clear();

    if (this.inventory) {
      this.inventory.saveNow();
      this.inventory.dispose();
    }
    this.saveSystem?.dispose();

    this.gamepad?.destroy();
    this.gamepad = null;
    this.weapon?.destroy();
    this.reticle?.destroy();
    this.projectiles?.destroy();
    this.enemyAi?.destroy();
    this.grapple?.destroy();

    if (gameBus.getUiMode() === 'inventory') {
      gameBus.publishUiMode('game');
    }
    gameBus.publishArenaState(createInactiveArenaState());

    if (this.physics?.world) {
      this.physics.world.resume();
    }
    if (this.time) {
      this.time.paused = false;
    }
    this.wasPaused = false;
    this.pausedAt = null;
  }
}
