import Phaser from 'phaser';
import { gameBus } from '../../shared/gameBus';
import type { EquipSlot } from '../../shared/items';
import { getItemDef } from '../../shared/items';
import type {
  InventoryPort,
  ProjectileSpawner,
  UiModePort,
} from '../../shared/ports';
import { mulberry32, type Rng } from '../../shared/rng';
import type { WeaponHudState } from '../../shared/state';
import type {
  EffectiveWeaponStats,
  ModDef,
  WeaponDef,
  WeaponRuntimeState,
} from '../../shared/weapons';
import { getModDef, getWeaponDef } from '../../shared/weapons';
import {
  canFire,
  effectiveWeaponStats,
  finishReload as applyFinishReload,
  pelletAngles,
  registerShot,
  startReload,
  updateRecoil,
  updateSpread,
} from '../../shared/weaponMath';
import type { Player } from '../entities/Player';
import type { NoiseSystem } from './NoiseSystem';

const MOD_SLOTS: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
];

const MAX_RECOVERY_STEP_MS = 250;

/** Alvo do provider de recuo visual (AimSystem implementa estruturalmente). */
export interface RecoilProviderTarget {
  setRecoilProvider(provider: (() => number) | null): void;
}

interface ActiveWeapon {
  readonly instanceId: string;
  readonly defId: string;
  def: WeaponDef;
  stats: EffectiveWeaponStats;
  readonly state: WeaponRuntimeState;
}

/**
 * Armas do jogador: leitura do loadout, cadência semi/auto, munição, recarga,
 * dispersão, recuo, pellets, ruído e muzzle flash.
 *
 * O sistema não conhece a cena além de tempo/input; a arma vem do
 * `InventoryPort` e os projéteis saem pelo `ProjectileSpawner`. O recuo é
 * publicado ao AimSystem via provider opcional (7º argumento ou
 * `bindRecoilProvider`), sempre somado à mira sem alterar o ângulo base.
 */
export class WeaponSystem {
  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  private readonly inventoryPort: InventoryPort;
  private readonly projectileSpawner: ProjectileSpawner;
  private readonly uiModePort: UiModePort;
  private readonly noiseSystem: NoiseSystem;
  private readonly reloadKey: Phaser.Input.Keyboard.Key | null;
  private readonly rng: Rng;
  private readonly states = new Map<string, WeaponRuntimeState>();
  private readonly recoilProvider: () => number;

  private active: ActiveWeapon | null = null;
  private visualDefId: string | null | undefined = undefined;
  private recoilTarget: RecoilProviderTarget | null = null;
  private semiShotQueued = false;
  private destroyed = false;

  constructor(
    scene: Phaser.Scene,
    player: Player,
    inventoryPort: InventoryPort,
    projectileSpawner: ProjectileSpawner,
    uiModePort: UiModePort,
    noiseSystem: NoiseSystem,
    recoilTarget: RecoilProviderTarget | null = null,
  ) {
    this.scene = scene;
    this.player = player;
    this.inventoryPort = inventoryPort;
    this.projectileSpawner = projectileSpawner;
    this.uiModePort = uiModePort;
    this.noiseSystem = noiseSystem;
    this.reloadKey =
      scene.input.keyboard?.addKey(Phaser.Input.Keyboard.KeyCodes.R) ?? null;
    this.rng = mulberry32(Date.now() >>> 0);
    this.recoilProvider = () => this.getRecoilOffsetDeg();
    this.bindRecoilProvider(recoilTarget);

    scene.input.on('pointerdown', this.onPointerDown, this);
  }

  /** Liga/desliga o offset de recuo no AimSystem (sem provider = mira base). */
  bindRecoilProvider(target: RecoilProviderTarget | null): void {
    this.recoilTarget?.setRecoilProvider(null);
    this.recoilTarget = target;
    target?.setRecoilProvider(this.recoilProvider);
  }

  /** Chamado na ordem 4.4, depois do AimSystem e antes do Grapple. */
  update(delta: number): void {
    if (this.destroyed) {
      return;
    }

    const now = this.scene.time.now;
    const reloadPressed = this.reloadKey
      ? Phaser.Input.Keyboard.JustDown(this.reloadKey)
      : false;
    const uiActive = this.uiModePort.isGameplayActive();
    const pointer = this.scene.input.activePointer;
    const held = pointer.leftButtonDown();
    const semiQueued = this.semiShotQueued;
    this.semiShotQueued = false;

    const equipped = this.inventoryPort.getEquippedWeapon();
    const def = equipped ? getWeaponDef(equipped.defId) : undefined;

    if (!equipped || !def) {
      if (this.active || this.visualDefId !== null) {
        this.active = null;
        this.visualDefId = null;
        this.player.rig.setWeaponVisual(null);
      }
      return;
    }

    const stats = effectiveWeaponStats(def, this.readMods());
    let active = this.active;

    if (
      !active ||
      active.instanceId !== equipped.instanceId ||
      active.defId !== equipped.defId
    ) {
      const state =
        this.states.get(equipped.instanceId) ??
        this.createRuntime(equipped.instanceId, stats);
      this.states.set(equipped.instanceId, state);

      active = {
        instanceId: equipped.instanceId,
        defId: equipped.defId,
        def,
        stats,
        state,
      };
      this.active = active;

      if (this.visualDefId !== equipped.defId) {
        this.visualDefId = equipped.defId;
        this.player.rig.setWeaponVisual(equipped.defId);
      }
    } else {
      active.def = def;
      active.stats = stats;
    }

    const state = active.state;

    // Mods podem mudar a capacidade (carregador estendido) e o teto de
    // dispersão; nunca deixe a munição acima da capacidade efetiva.
    if (state.ammoInMagazine > stats.magazineSize) {
      state.ammoInMagazine = stats.magazineSize;
    }

    const dtSec =
      Math.min(Math.max(Number.isFinite(delta) ? delta : 0, 0), MAX_RECOVERY_STEP_MS) /
      1000;
    state.spreadDeg = updateSpread(state.spreadDeg, dtSec, stats);
    state.recoilOffsetDeg = updateRecoil(state.recoilOffsetDeg, dtSec, stats);

    // Recarga vence o tiro: completa primeiro e só então deixa `canFire`
    // liberar o próximo disparo.
    if (state.reloadingUntil > 0 && now >= state.reloadingUntil) {
      this.completeReload(active);
    }

    if (!uiActive) {
      return;
    }

    if (reloadPressed) {
      this.tryStartReload(active, now);
    }

    const wantsFire = def.fireMode === 'auto' ? held : semiQueued;
    if (wantsFire && canFire(state, now, stats)) {
      this.fire(active, now);
    }
  }

  /** Estado consumido pelo StatePublisher/HUD do WP9. */
  getHudState(): WeaponHudState | null {
    const active = this.active;
    if (!active) {
      return null;
    }

    const mods = this.inventoryPort.getAttachedMods();
    const now = this.scene.time.now;
    const modName = (slot: EquipSlot): string | null => {
      const instance = mods[slot];
      if (!instance) {
        return null;
      }
      return getItemDef(instance.defId)?.name ?? instance.defId;
    };

    return {
      name: getItemDef(active.defId)?.name ?? active.defId,
      ammoInMagazine: Math.max(0, Math.floor(active.state.ammoInMagazine)),
      magazineSize: active.stats.magazineSize,
      reserveAmmo: this.inventoryPort.countAmmo(active.def.ammoType),
      reloading: active.state.reloadingUntil > now,
      spreadDeg: active.state.spreadDeg,
      attachedMods: {
        muzzle: modName('muzzle'),
        optic: modName('optic'),
        underbarrel: modName('underbarrel'),
        magazine: modName('magazine'),
      },
    };
  }

  /** Recuo visual atual (graus), lido pelo provider do AimSystem. */
  getRecoilOffsetDeg(): number {
    return this.active?.state.recoilOffsetDeg ?? 0;
  }

  /** Dispersão atual (cone total, em graus). */
  getSpreadDeg(): number {
    return this.active?.state.spreadDeg ?? 0;
  }

  getEquippedDefId(): string | null {
    return this.active?.defId ?? null;
  }

  isReloading(): boolean {
    return (
      this.active !== null &&
      this.active.state.reloadingUntil > this.scene.time.now
    );
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.bindRecoilProvider(null);
    this.scene.input.off('pointerdown', this.onPointerDown, this);

    if (this.reloadKey) {
      this.scene.input.keyboard?.removeKey(this.reloadKey);
    }
  }

  /** Semi-auto dispara uma vez por clique; o evento não se perde entre frames. */
  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    if (!pointer.leftButtonDown()) {
      return;
    }

    if (!this.uiModePort.isGameplayActive()) {
      return;
    }

    this.semiShotQueued = true;
  }

  private createRuntime(
    instanceId: string,
    stats: EffectiveWeaponStats,
  ): WeaponRuntimeState {
    return {
      instanceId,
      ammoInMagazine: stats.magazineSize,
      reloadingUntil: 0,
      nextShotAt: 0,
      spreadDeg: stats.spreadBaseDeg,
      recoilOffsetDeg: 0,
    };
  }

  private readMods(): Partial<Record<EquipSlot, ModDef>> {
    const attached = this.inventoryPort.getAttachedMods();
    const mods: Partial<Record<EquipSlot, ModDef>> = {};

    for (const slot of MOD_SLOTS) {
      const instance = attached[slot];
      if (!instance) {
        continue;
      }

      const def = getModDef(instance.defId);
      if (def) {
        mods[slot] = def;
      }
    }

    return mods;
  }

  private tryStartReload(active: ActiveWeapon, now: number): void {
    if (active.state.reloadingUntil > now) {
      return;
    }

    if (this.inventoryPort.countAmmo(active.def.ammoType) <= 0) {
      return;
    }

    startReload(active.state, now, active.stats);
  }

  private completeReload(active: ActiveWeapon): void {
    const state = active.state;
    const before = state.ammoInMagazine;
    const reserve = this.inventoryPort.countAmmo(active.def.ammoType);
    const result = applyFinishReload(state, active.stats, reserve);
    const loaded = result.ammoInMagazine - before;

    if (loaded <= 0) {
      return;
    }

    // O `finishReload` só carrega o que a reserva informada permite; se o
    // inventário recusar o consumo, desfaz para não criar munição.
    if (!this.inventoryPort.consumeAmmo(active.def.ammoType, loaded)) {
      state.ammoInMagazine = before;
    }
  }

  private fire(active: ActiveWeapon, now: number): void {
    const muzzle = this.player.rig.getMuzzleWorldPoint();
    const stats = active.stats;
    const spread = active.state.spreadDeg;
    const aimAngle = this.player.aimAngle;

    registerShot(active.state, now, stats);

    const angles = pelletAngles(aimAngle, spread, stats.pellets, this.rng);

    for (const angle of angles) {
      this.projectileSpawner.spawn({
        x: muzzle.x,
        y: muzzle.y,
        angleDeg: angle,
        speed: stats.projectileSpeed,
        damage: stats.damage,
        faction: 'player',
        ownerId: 'player',
        ttlMs: stats.ttlMs,
      });
    }

    gameBus.emit('combat:shot', {
      x: muzzle.x,
      y: muzzle.y,
      faction: 'player',
    });

    this.noiseSystem.emitShot(muzzle.x, muzzle.y, stats.noiseRadius);
    this.player.rig.flashMuzzle();
  }
}
