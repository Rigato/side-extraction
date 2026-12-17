import Phaser from 'phaser';
import type { SfxKey } from '../../shared/audio';
import {
  WEAPON_DURABILITY_WEAR_PER_SHOT,
  canFireWithDurability,
  getItemDurability,
  getItemMaxDurability,
  type WeaponDurabilityPort,
} from '../../shared/durability';
import { gameBus } from '../../shared/gameBus';
import type { EquipSlot, ItemInstance } from '../../shared/items';
import { getItemDef } from '../../shared/items';
import type {
  InventoryPort,
  ProjectileSpawner,
  UiModePort,
} from '../../shared/ports';
import { mulberry32, type Rng } from '../../shared/rng';
import {
  NEUTRAL_SKILL_MODIFIERS,
  type SkillModifiers,
} from '../../shared/skills';
import type { WeaponHudState, WeaponSlotHud } from '../../shared/state';
import type {
  EffectiveWeaponStats,
  ModDef,
  WeaponDef,
  WeaponRuntimeState,
} from '../../shared/weapons';
import { getModDef, getWeaponDef } from '../../shared/weapons';
import { modCatalogKey } from '../entities/weapons/weaponMountResolution';
import {
  canFire,
  effectiveWeaponStats,
  finishReload as applyFinishReload,
  pelletAngles,
  recoilAimOffsetDeg,
  registerShot,
  shakeDurationMs,
  shakeIntensity,
  startReload,
  updateRecoil,
  updateSpread,
  type WeaponCombatModifiers,
} from '../../shared/weaponMath';
import type { Player } from '../entities/Player';
import type { NoiseSystem } from './NoiseSystem';
import type { GamepadInputReader } from './GamepadSystem';

const MOD_SLOTS: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
  'stock',
];

const MAX_RECOVERY_STEP_MS = 250;
/** Intervalo mínimo entre cliques secos (auto vazio não vira metralhadora). */
const DRY_FIRE_INTERVAL_MS = 240;

/** Porta estrutural opcional para espelhar a munição no ItemInstance (P5.12). */
interface WeaponAmmoWritePort {
  setWeaponAmmoInMagazine?: (
    instanceId: string,
    ammoInMagazine: number,
  ) => boolean;
}

/** Normaliza a munição persistida: ausente = cheia; 0 é preservado. */
function sanitizeMagazineAmmo(
  raw: number | undefined,
  capacity: number,
): number {
  const cap = Number.isFinite(capacity) ? Math.max(1, Math.floor(capacity)) : 1;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return cap;
  }
  return Math.min(cap, Math.max(0, Math.floor(raw)));
}

/** Mapa defId → chave procedural normal/silenciada. */
const WEAPON_SHOT_SFX: Readonly<
  Record<string, { readonly normal: SfxKey; readonly suppressed: SfxKey }>
> = {
  weapon_pistol: {
    normal: 'pistol_shot',
    suppressed: 'pistol_shot_suppressed',
  },
  weapon_smg: { normal: 'smg_shot', suppressed: 'smg_shot_suppressed' },
  weapon_shotgun: {
    normal: 'shotgun_shot',
    suppressed: 'shotgun_shot_suppressed',
  },
  // Novas classes reutilizam as famílias de SFX existentes (som fechado por
  // `SfxKey`); o calibre define o peso do coice no shake/recuo.
  weapon_carbine: {
    normal: 'smg_shot',
    suppressed: 'smg_shot_suppressed',
  },
  weapon_rifle: {
    normal: 'smg_shot',
    suppressed: 'smg_shot_suppressed',
  },
  weapon_sniper: {
    normal: 'shotgun_shot',
    suppressed: 'shotgun_shot_suppressed',
  },
  weapon_grenade_launcher: {
    normal: 'shotgun_shot',
    suppressed: 'shotgun_shot_suppressed',
  },
};

function shotSfxKey(defId: string, suppressed: boolean): SfxKey | null {
  const entry = WEAPON_SHOT_SFX[defId];
  if (!entry) {
    return null;
  }
  return suppressed ? entry.suppressed : entry.normal;
}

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
  /**
   * P5.12: último valor persistido observado por instância. Evita que uma
   * porta mock com escritor espião (que não muta a instância) faça o runtime
   * voltar ao valor antigo após um tiro/recarga.
   */
  private readonly lastPersistedAmmo = new Map<string, number>();
  private readonly recoilProvider: () => number;
  private readonly getSkillModifiers: () => SkillModifiers;
  private readonly getCombatModifiers: () => WeaponCombatModifiers;

  private active: ActiveWeapon | null = null;
  private visualDefId: string | null | undefined = undefined;
  private recoilTarget: RecoilProviderTarget | null = null;
  private gamepad: GamepadInputReader | null = null;
  private semiShotQueued = false;
  private nextDryFireAt = 0;
  private destroyed = false;

  constructor(
    scene: Phaser.Scene,
    player: Player,
    inventoryPort: InventoryPort,
    projectileSpawner: ProjectileSpawner,
    uiModePort: UiModePort,
    noiseSystem: NoiseSystem,
    recoilTarget: RecoilProviderTarget | null = null,
    skillModifierProvider: (() => SkillModifiers) | null = null,
    combatModifierProvider: (() => WeaponCombatModifiers) | null = null,
  ) {
    this.scene = scene;
    this.player = player;
    this.inventoryPort = inventoryPort;
    this.projectileSpawner = projectileSpawner;
    this.uiModePort = uiModePort;
    this.noiseSystem = noiseSystem;
    this.getSkillModifiers =
      skillModifierProvider ?? (() => NEUTRAL_SKILL_MODIFIERS);
    this.getCombatModifiers = combatModifierProvider ?? (() => ({}));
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

  /** WP3.4: RT/R2 held + borda para semi-auto + X recarrega. */
  setGamepadInput(gamepad: GamepadInputReader | null): void {
    this.gamepad = gamepad;
  }

  /** Chamado na ordem 4.4, depois do AimSystem e antes do Grapple. */
  update(delta: number): void {
    if (this.destroyed) {
      return;
    }

    const now = this.scene.time.now;
    const reloadPressed =
      (this.reloadKey
        ? Phaser.Input.Keyboard.JustDown(this.reloadKey)
        : false) || (this.gamepad?.wasPressed('reload') ?? false);
    const uiActive = this.uiModePort.isGameplayActive();
    const pointer = this.scene.input.activePointer;
    const pad = this.gamepad?.getSnapshot() ?? null;
    const held =
      pointer.leftButtonDown() || (pad?.connected === true && pad.fire);
    const semiQueued =
      this.semiShotQueued || (this.gamepad?.wasPressed('fire') ?? false);
    this.semiShotQueued = false;

    const active = this.syncActiveWeapon();
    if (!active) {
      return;
    }

    const stats = active.stats;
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
    state.recoil = updateRecoil(state.recoil, dtSec, stats);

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

    const wantsFire = active.def.fireMode === 'auto' ? held : semiQueued;
    const equipped = this.inventoryPort.getEquippedWeapon();
    const jammed = !canFireWithDurability(equipped);
    if (wantsFire && jammed) {
      // Durabilidade 0: arma travada — clique seco, sem projétil/consumo.
      if (now >= this.nextDryFireAt) {
        this.nextDryFireAt = now + DRY_FIRE_INTERVAL_MS;
        gameBus.emit('audio:sfx', { key: 'dry_fire', volume: 0.6 });
      }
    } else if (wantsFire && canFire(state, now, stats)) {
      this.fire(active, now);
    } else if (
      wantsFire &&
      state.ammoInMagazine <= 0 &&
      state.reloadingUntil <= now &&
      now >= this.nextDryFireAt
    ) {
      this.nextDryFireAt = now + DRY_FIRE_INTERVAL_MS;
      gameBus.emit('audio:sfx', { key: 'dry_fire', volume: 0.6 });
    }
  }

  /**
   * Sincroniza arma equipada, stats e visual sem avançar timers. Diferente de
   * `update(0)`, não conclui recarga nem libera cadência; a cena chama ao
   * retomar a UI para refletir troca/equipamento feitos no overlay.
   */
  refreshEquipment(): void {
    if (this.destroyed) {
      return;
    }

    this.syncActiveWeapon();
  }

  /**
   * Desloca os deadlines de recarga/cadência por uma pausa de UI.
   *
   * No Phaser 3.90 `Phaser.Time.Clock.update` grava `now = time` ANTES de
   * checar `paused`, então `time.paused = true` pausa TimerEvents mas NÃO
   * congela `scene.time.now` (verificado em `node_modules/phaser/src/time/
   * Clock.js`). A cena mede a duração real da pausa e chama este método ao
   * retomar; nenhum timer é concluído artificialmente por `update(0)`.
   *
   * Todos os runtimes conhecidos são deslocados: a arma pode ser trocada
   * durante o inventário aberto e depois reequipada.
   */
  shiftTimers(pausedMs: number): void {
    if (!Number.isFinite(pausedMs) || pausedMs <= 0) {
      return;
    }

    for (const state of this.states.values()) {
      if (state.reloadingUntil > 0) {
        state.reloadingUntil += pausedMs;
      }
      if (state.nextShotAt > 0) {
        state.nextShotAt += pausedMs;
      }
    }
  }

  /**
   * RESET SAVE: descarta munição, cadência e recarga acumuladas.
   *
   * `createDefaultSave` reutiliza instanceIds determinísticos; sem limpar o
   * Map de runtimes, a arma "nova" herdaria o runtime da sessão anterior.
   */
  resetRuntimeStates(): void {
    this.states.clear();
    this.lastPersistedAmmo.clear();
    this.active = null;
    this.visualDefId = null;
    this.semiShotQueued = false;
    this.nextDryFireAt = 0;
    this.player.rig.setWeaponVisual(null);
  }

  /**
   * Estado consumido pelo StatePublisher/HUD do WP9.
   *
   * Os dois slots do loadout são publicados de verdade. O slot ativo usa o
   * runtime da sessão (munição, recarga, dispersão e capacidade efetiva com
   * mods); o inativo exibe nome, capacidade base da definição, reserva e mods,
   * sem inventar munição de carregador que não está em uso.
   */
  getHudState(): WeaponHudState | null {
    const weapons = this.inventoryPort.getWeaponSlots();
    const activeIndex = this.inventoryPort.getActiveWeaponSlot();
    const activeWeapon = weapons[activeIndex];

    if (!activeWeapon) {
      return null;
    }

    const now = this.scene.time.now;
    const activeSlot = this.buildSlotHud(activeWeapon, true);
    const slots: [WeaponSlotHud, WeaponSlotHud] = [
      activeIndex === 0 ? activeSlot : this.buildSlotHud(weapons[0], false),
      activeIndex === 1 ? activeSlot : this.buildSlotHud(weapons[1], false),
    ];
    const activeState = this.states.get(activeWeapon.instanceId);
    const activeDef = getWeaponDef(activeWeapon.defId);

    return {
      activeIndex,
      ...activeSlot,
      name: activeSlot.name ?? activeWeapon.defId,
      reloading: activeState !== undefined && activeState.reloadingUntil > now,
      spreadDeg:
        activeState?.spreadDeg ?? activeDef?.spreadBaseDeg ?? 0,
      slots,
    };
  }

  private buildSlotHud(weapon: ItemInstance | null, active: boolean): WeaponSlotHud {
    if (!weapon) {
      return {
        name: null,
        ammoType: null,
        ammoInMagazine: 0,
        magazineSize: 0,
        reserveAmmo: 0,
        attachedMods: {
          muzzle: null,
          optic: null,
          underbarrel: null,
          magazine: null,
          stock: null,
        },
      };
    }

    const def = getItemDef(weapon.defId);
    const weaponDef = getWeaponDef(weapon.defId);
    const attachedMods: Record<EquipSlot, string | null> = {
      muzzle: null,
      optic: null,
      underbarrel: null,
      magazine: null,
      stock: null,
    };

    for (const slot of MOD_SLOTS) {
      const mod = weapon.mods?.[slot];
      if (mod) {
        attachedMods[slot] = getItemDef(mod.defId)?.name ?? mod.defId;
      }
    }

    const state = this.states.get(weapon.instanceId);
    const maxDurability = getItemMaxDurability(weapon.defId);
    const durabilityStats =
      maxDurability > 0
        ? { current: getItemDurability(weapon), max: maxDurability }
        : undefined;
    const stats =
      active && weaponDef
        ? effectiveWeaponStats(
            weaponDef,
            this.readMods(weapon),
            durabilityStats,
            this.getSkillModifiers(),
            this.getCombatModifiers(),
          )
        : null;
    const magazineSize = stats?.magazineSize ?? weaponDef?.magazineSize ?? 0;
    const ammoInMagazine = active
      ? Math.min(
          magazineSize,
          Math.max(
            0,
            Math.floor(
              state?.ammoInMagazine ?? weapon.ammoInMagazine ?? magazineSize,
            ),
          ),
        )
      : 0;

    return {
      name: def?.name ?? weapon.defId,
      ammoType: weaponDef?.ammoType ?? null,
      ammoInMagazine,
      magazineSize,
      reserveAmmo: weaponDef ? this.inventoryPort.countAmmo(weaponDef.ammoType) : 0,
      attachedMods,
      ...(durabilityStats
        ? {
            durability: getItemDurability(weapon),
            maxDurability,
          }
        : {}),
    };
  }

  /** Recuo visual atual (graus), lido pelo provider do AimSystem. */
  getRecoilOffsetDeg(): number {
    const weapon = this.inventoryPort.getEquippedWeapon();
    const state = weapon ? this.states.get(weapon.instanceId) : undefined;
    if (!state) {
      return 0;
    }

    return recoilAimOffsetDeg(state.recoil, this.player.aimAngle);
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
    initialAmmoInMagazine?: number,
  ): WeaponRuntimeState {
    return {
      instanceId,
      ammoInMagazine: sanitizeMagazineAmmo(
        initialAmmoInMagazine,
        stats.magazineSize,
      ),
      reloadingUntil: 0,
      nextShotAt: 0,
      spreadDeg: stats.spreadBaseDeg,
      recoil: { verticalDeg: 0, lateralDeg: 0 },
    };
  }

  private hasAmmoWriteBack(): boolean {
    const port = this.inventoryPort as InventoryPort & WeaponAmmoWritePort;
    return typeof port.setWeaponAmmoInMagazine === 'function';
  }

  private writeAmmoInMagazine(
    instanceId: string,
    ammoInMagazine: number,
  ): void {
    const port = this.inventoryPort as InventoryPort & WeaponAmmoWritePort;
    if (typeof port.setWeaponAmmoInMagazine !== 'function') {
      return;
    }
    port.setWeaponAmmoInMagazine(instanceId, ammoInMagazine);
  }

  /**
   * P5.12: quando a instância equipada muda externamente (ex.: DESCARREGAR
   * com o inventário aberto), reconcilia o runtime com o valor persistido e
   * cancela recarga pendente. Portas mock sem o escritor mantêm só o runtime.
   */
  private reconcileRuntimeAmmo(
    state: WeaponRuntimeState,
    equipped: ItemInstance,
    stats: EffectiveWeaponStats,
  ): void {
    if (!this.hasAmmoWriteBack()) {
      return;
    }
    const persisted = equipped.ammoInMagazine;
    if (typeof persisted !== 'number' || !Number.isFinite(persisted)) {
      return;
    }
    const clamped = sanitizeMagazineAmmo(persisted, stats.magazineSize);
    const previousObserved = this.lastPersistedAmmo.get(equipped.instanceId);
    this.lastPersistedAmmo.set(equipped.instanceId, clamped);
    if (previousObserved === clamped) {
      return;
    }
    if (clamped !== state.ammoInMagazine) {
      state.ammoInMagazine = clamped;
      state.reloadingUntil = 0;
    }
  }

  /**
   * Lê o loadout e mantém `active`/visual alinhados. Não toca em timers; é
   * seguro chamar com a UI pausada. Ao trocar de slot, o runtime da arma
   * anterior permanece no Map por `instanceId`, preservando a munição dela.
   */
  private syncActiveWeapon(): ActiveWeapon | null {
    const equipped = this.inventoryPort.getEquippedWeapon();
    const def = equipped ? getWeaponDef(equipped.defId) : undefined;

    this.syncWeaponMods(equipped);

    if (!equipped || !def) {
      if (this.active || this.visualDefId !== null) {
        this.active = null;
        this.visualDefId = null;
        this.player.rig.setWeaponVisual(null);
      }
      return null;
    }

    const maxDurability = getItemMaxDurability(equipped.defId);
    const durabilityStats =
      maxDurability > 0
        ? { current: getItemDurability(equipped), max: maxDurability }
        : undefined;
    const stats = effectiveWeaponStats(
      def,
      this.readMods(equipped),
      durabilityStats,
      this.getSkillModifiers(),
      this.getCombatModifiers(),
    );
    let active = this.active;

    if (
      !active ||
      active.instanceId !== equipped.instanceId ||
      active.defId !== equipped.defId
    ) {
      const state =
        this.states.get(equipped.instanceId) ??
        this.createRuntime(
          equipped.instanceId,
          stats,
          equipped.ammoInMagazine,
        );
      this.states.set(equipped.instanceId, state);
      this.reconcileRuntimeAmmo(state, equipped, stats);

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
      this.reconcileRuntimeAmmo(active.state, equipped, stats);
    }

    return active;
  }

  private syncWeaponMods(weapon: ItemInstance | null): void {
    const mods: Partial<Record<EquipSlot, string>> = {};
    if (weapon?.mods) {
      for (const slot of MOD_SLOTS) {
        const instance = weapon.mods[slot];
        const key = instance ? modCatalogKey(instance.defId) : null;
        if (key) {
          mods[slot] = key;
        }
      }
    }
    this.player.rig.setWeaponMods(mods);
  }

  private readMods(
    weapon: ItemInstance | null,
  ): Partial<Record<EquipSlot, ModDef>> {
    const mods: Partial<Record<EquipSlot, ModDef>> = {};
    if (!weapon?.mods) {
      return mods;
    }

    for (const slot of MOD_SLOTS) {
      const instance = weapon.mods[slot];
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
    gameBus.emit('audio:sfx', { key: 'reload', volume: 0.75 });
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
      return;
    }

    // P5.12: recarga concluída com sucesso grava o carregador persistido.
    this.writeAmmoInMagazine(active.instanceId, state.ammoInMagazine);
  }

  private fire(active: ActiveWeapon, now: number): void {
    const muzzle = this.player.rig.getMuzzleWorldPoint();
    const stats = active.stats;
    const spread = active.state.spreadDeg;
    // O AimSystem já somou o offset de recuo a `player.aimAngle`; os pellets
    // saem no ponto de mira desviado, não no ângulo cru do cursor.
    const aimAngle = this.player.aimAngle;

    registerShot(active.state, now, stats, this.rng);

    // P5.12: após cada tiro grava a munição restante (inclusive 0) na instância.
    this.writeAmmoInMagazine(active.instanceId, active.state.ammoInMagazine);

    // WP2.1: cada disparo consome durabilidade da arma equipada (a instância
    // vive no InventorySystem, que persiste e publica o novo estado).
    const durabilityPort = this.inventoryPort as InventoryPort &
      WeaponDurabilityPort;
    durabilityPort.wearWeaponDurability?.(
      active.instanceId,
      WEAPON_DURABILITY_WEAR_PER_SHOT,
    );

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
        penetration: stats.penetration,
        ...(stats.explosion ? { explosion: stats.explosion } : {}),
      });
    }

    // Shake da câmera só em gameplay (fire só roda com a UI em `game`).
    // A intensidade nasce do coice do calibre e cresce com o recuo acumulado
    // da rajada, sempre abaixo do cap de `shakeIntensity`.
    const recoil = active.state.recoil;
    const accumulatedRecoil = Math.hypot(
      recoil.verticalDeg,
      recoil.lateralDeg,
    );
    const intensity = shakeIntensity(
      stats.recoilKickDeg,
      accumulatedRecoil,
    );

    if (intensity > 0) {
      this.scene.cameras.main.shake(
        shakeDurationMs(stats.recoilKickDeg),
        intensity,
        true,
      );
    }

    gameBus.emit('combat:shot', {
      x: muzzle.x,
      y: muzzle.y,
      faction: 'player',
    });

    // Variante silenciada lê o `mod_suppressor` do slot muzzle da arma ativa.
    const suppressed =
      this.inventoryPort.getEquippedWeapon()?.mods?.muzzle?.defId ===
      'mod_suppressor';
    const sfxKey = shotSfxKey(active.defId, suppressed);
    if (sfxKey) {
      gameBus.emit('audio:sfx', {
        key: sfxKey,
        volume: suppressed ? 0.8 : 0.9,
        x: muzzle.x,
        y: muzzle.y,
      });
    }

    this.noiseSystem.emitShot(muzzle.x, muzzle.y, stats.noiseRadius);
    this.player.rig.flashMuzzle();
  }
}
