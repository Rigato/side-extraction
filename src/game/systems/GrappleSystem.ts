import Phaser from 'phaser';
import type { AssetCatalog, Point } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import { clamp } from '../../shared/math';
import { NEUTRAL_SKILL_MODIFIERS } from '../../shared/skills';
import type { GrapplePhase } from '../../shared/state';
import { catalogPivotOrigin, getCatalogDisplayScale } from '../assets/catalogDisplay';
import { createFallbackTexture } from '../assets/fallbackFactory';
import { PLAYER_PHYSICS, type Player } from '../entities/Player';
import {
  GRAPPLE,
  attemptRopeChange,
  grapplePressAction,
  initialRopeLength,
  isRopeTaut,
  pathClearsSolids,
  pendulumPosition,
  pendulumReleaseVelocity,
  pendulumStateFromPosition,
  raycastInDirection,
  reelAngularVelocity,
  reelRopeLength,
  resolveGrappleHold,
  stepPendulum,
  swingInput,
  wheelRopeLength,
  type PendulumState,
  type SolidBounds,
  type SweptBox,
} from './grappleMath';
import { isGrappleAllowed } from './WeightSystem';
import type { GamepadInputReader } from './GamepadSystem';

export { GRAPPLE, raycastSolids } from './grappleMath';
export type { GrappleRayHit } from './grappleMath';

const STANDING_EPSILON = 0.02;
const MAX_STEP_MS = 50;
/** Subpasso máximo da integração angular (estabilidade em quedas de FPS). */
const MAX_SUBSTEP_SECONDS = 1 / 120;
/** Tolerância para considerar que a corda voltou a ter folga. */
const SLACK_EPSILON = 0.01;

/**
 * Grappling hook com corda rígida e pêndulo explícito.
 *
 * Com a corda taut o corpo Arcade tem a gravidade desligada e o movimento é
 * integrado em `theta`/`omega` (pêndulo). Isso evita o equilíbrio parado no ar
 * que acontecia quando só a componente radial da velocidade era removida: com
 * a âncora acima, a gravidade é radial e sumia. Em folga a gravidade normal
 * fica ligada e não há restrição; ao ficar taut, o estado angular é derivado
 * da posição/velocidade atuais.
 *
 * Input: RMB/E ancora em `idle` e recolhe continuamente enquanto mantido
 * preso. Uma nova borda com a corda presa nunca solta — apenas reinicia o
 * recolhimento. Soltar é o pulo (Espaço), que converte o pêndulo em velocidade
 * tangencial e religa a gravidade. A roda ajusta o comprimento e a âncora vem
 * de um raycast direcional da mão na direção do cursor.
 */
export class GrappleSystem {
  phase: GrapplePhase = 'idle';

  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  /**
   * Sólidos de raycast. aceita tanto `Phaser.Geom.Rectangle` quanto as AABBs
   * derivadas de `raidLevelAssembly.raycastSolids` (plataformas finas).
   */
  private readonly solids: readonly SolidBounds[];
  private readonly gravity: number;
  private readonly keyE: Phaser.Input.Keyboard.Key;
  private readonly keyA: Phaser.Input.Keyboard.Key;
  private readonly keyD: Phaser.Input.Keyboard.Key;
  private readonly ropeGraphics: Phaser.GameObjects.Graphics;
  private readonly feedbackText: Phaser.GameObjects.Text;
  /** Ponta do gancho do lote v4; `null` = desenho procedural. */
  private readonly hookImage: Phaser.GameObjects.Image | null;

  private anchor: Point | null = null;
  private ropeLength = 0;
  private pendulum: PendulumState | null = null;
  private cooldownUntil = 0;
  private weightRatio = 0.5;
  private wasHeld = false;
  private reelHeld = false;
  private interactionGuard: (() => boolean) | null = null;
  private feedbackUntil = 0;
  private reelVisualUntil = 0;
  private reelEngaged = false;
  private reelSfxAt = 0;
  private gamepad: GamepadInputReader | null = null;
  private aimTargetProvider: (() => Point | null) | null = null;
  private skillModifiersProvider: () => {
    readonly grappleRangeMultiplier: number;
    readonly grappleSpeedMultiplier: number;
  } = () => NEUTRAL_SKILL_MODIFIERS;

  constructor(
    scene: Phaser.Scene,
    player: Player,
    solids: readonly SolidBounds[],
    catalog?: AssetCatalog,
  ) {
    this.scene = scene;
    this.player = player;
    this.solids = solids;

    const worldGravity = scene.physics.world.gravity.y;
    this.gravity = worldGravity > 0 ? worldGravity : GRAPPLE.gravity;

    const keyboard = scene.input.keyboard;
    if (!keyboard) {
      throw new Error('Teclado indisponível para o grappling hook.');
    }
    this.keyE = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.keyA = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.keyD = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);

    scene.input.on('wheel', this.onWheel, this);

    this.ropeGraphics = scene.add.graphics().setDepth(9);

    const hookEntry = catalog?.assets['fx_grapple_hook'];
    if (hookEntry) {
      if (!scene.textures.exists(hookEntry.key)) {
        createFallbackTexture(scene, hookEntry);
      }
      // PNG HD 3×: o frame físico (30×30) ocupa 10×10 lógicos. Sem escala,
      // a ponta do gancho apareceria 3× maior que o cabo desenhado em Graphics.
      const hookScale = getCatalogDisplayScale(scene, hookEntry);
      const hookOrigin = catalogPivotOrigin(hookEntry);
      this.hookImage = scene.add
        .image(0, 0, hookEntry.key)
        .setOrigin(hookOrigin.x, hookOrigin.y)
        .setScale(hookScale.x, hookScale.y)
        .setDepth(9)
        .setVisible(false);
    } else {
      this.hookImage = null;
    }

    this.feedbackText = scene.add
      .text(0, 0, '', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#d9a441',
        backgroundColor: 'rgba(8, 10, 9, 0.82)',
        padding: { x: 3, y: 1 },
      })
      .setOrigin(0.5, 1)
      .setDepth(20)
      .setVisible(false);
  }

  setWeightRatio(ratio: number): void {
    this.weightRatio = ratio;
  }

  /** WP3.4: LT/L2/RB/R1 segurado ancora/recolhe; stick esquerdo balança. */
  setGamepadInput(gamepad: GamepadInputReader | null): void {
    this.gamepad = gamepad;
  }

  /**
   * Alvo de mira assistida (gamepad) em coordenadas de mundo. Devolver `null`
   * mantém o cursor do mouse — teclado/mouse ficam idênticos sem gamepad.
   */
  setAimTargetProvider(provider: (() => Point | null) | null): void {
    this.aimTargetProvider = provider;
  }

  /**
   * WP3.2: provider dos modificadores de talento do grapple (default neutro).
   * O RaidScene liga em `() => inventory.getSkillModifiers()`.
   */
  setSkillModifiersProvider(
    provider: (() => {
      readonly grappleRangeMultiplier: number;
      readonly grappleSpeedMultiplier: number;
    }) | null,
  ): void {
    this.skillModifiersProvider = provider ?? (() => NEUTRAL_SKILL_MODIFIERS);
  }

  private effectiveMaxRange(): number {
    const raw = this.skillModifiersProvider().grappleRangeMultiplier;
    const multiplier =
      typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1;
    return GRAPPLE.maxRange * multiplier;
  }

  private effectiveReelSpeedMultiplier(): number {
    const raw = this.skillModifiersProvider().grappleSpeedMultiplier;
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1;
  }

  /**
   * Prioridade do `E` para interação (WP9): enquanto o guard devolver `true`,
   * o `E` não INICIA a corda. Com a corda já ancorada o guard é ignorado e
   * `E` recolhe normalmente (o botão direito nunca é afetado).
   */
  setInteractionGuard(guard: (() => boolean) | null): void {
    this.interactionGuard = guard;
  }

  isAttached(): boolean {
    return this.phase === 'attached' || this.phase === 'reeling';
  }

  /**
   * `true` enquanto o recolhimento contínuo estiver ativo (corda presa e
   * RMB/E mantido). Exposto para o HUD; o pulso da roda continua na fase.
   */
  isReeling(): boolean {
    return this.isAttached() && this.reelHeld;
  }

  update(time: number, delta: number): void {
    const pointer = this.scene.input.activePointer;
    pointer.updateWorldPoint(this.scene.cameras.main);

    // O guard bloqueia a borda do `E` somente quando a corda NÃO está presa
    // (impede iniciar o hook sobre um interativo). Já ancorado, RMB/E valem
    // como `held` incondicionalmente: qualquer botão de hook recolhe e nunca
    // solta. A tecla bloqueada em `idle` continua contando como "held" para o
    // edge detector: soltar a interação com `E` ainda pressionado não ancora
    // a corda no frame seguinte.
    const attached = this.isAttached();
    const eDown = this.keyE.isDown;
    const guardActive = eDown && !attached && (this.interactionGuard?.() ?? false);
    const { held: keyboardHeld, eBlocked } = resolveGrappleHold(
      attached,
      pointer.rightButtonDown(),
      eDown,
      guardActive,
    );
    const gamepadHeld = this.gamepad?.isDown('grapple') ?? false;
    const held = keyboardHeld || gamepadHeld;

    if (this.phase === 'cooldown' && time >= this.cooldownUntil) {
      this.phase = 'idle';
    }

    const action = grapplePressAction(this.phase, held, this.wasHeld);
    this.wasHeld = held || eBlocked;

    if (action === 'attach') {
      const aimTarget = this.aimTargetProvider?.() ?? null;
      const target = aimTarget ?? { x: pointer.worldX, y: pointer.worldY };
      this.tryAttach(target.x, target.y, time);
    } else if (action === 'busy') {
      this.showFeedback('RECARREGANDO', time);
    }

    this.reelHeld = false;

    // Enquanto preso, A/D e a roda funcionam mesmo com o botão solto. RMB/E
    // mantido recolhe; a corda só sai pelo pulo ancorado (Espaço no teclado,
    // A/Cross no gamepad). Soltar o gatilho/bumper não desancora.
    if (this.isAttached()) {
      if (held) {
        this.reelHeld = true;
        if (!this.reelEngaged) {
          this.reelEngaged = true;
          gameBus.emit('audio:sfx', { key: 'grapple_attach', volume: 0.7 });
        }
        this.reelBy(delta, time);
      } else {
        this.reelEngaged = false;
      }

      this.updatePendulum(delta);

      this.phase =
        this.reelHeld || time < this.reelVisualUntil ? 'reeling' : 'attached';
    } else {
      this.reelEngaged = false;
    }

    this.updateFeedback(time);
  }

  /** Desenha a corda; chamado depois que o rig sincronizou com a física. */
  render(): void {
    this.drawRope();
  }

  /**
   * Solta a corda; usado pelo pulo ancorado (Espaço). Converte o estado
   * angular em velocidade tangencial e religa a gravidade do corpo, sem somar
   * gravidade duas vezes.
   */
  release(time = this.scene.time.now): void {
    if (!this.isAttached()) {
      return;
    }

    const body = this.player.arcadeBody;

    if (this.pendulum) {
      const velocity = pendulumReleaseVelocity(
        this.pendulum,
        this.ropeLength,
      );
      body.setVelocity(velocity.x, velocity.y);
    }

    body.setAllowGravity(true);
    this.pendulum = null;
    this.reelHeld = false;
    this.reelEngaged = false;
    this.reelVisualUntil = 0;
    this.phase = 'cooldown';
    this.cooldownUntil = time + GRAPPLE.cooldownMs;
    this.anchor = null;
    this.ropeLength = 0;
  }

  reset(): void {
    this.phase = 'idle';
    this.anchor = null;
    this.ropeLength = 0;
    this.pendulum = null;
    this.player.arcadeBody.setAllowGravity(true);
    this.cooldownUntil = 0;
    this.feedbackUntil = 0;
    this.reelVisualUntil = 0;
    this.reelHeld = false;
    this.reelEngaged = false;
    this.reelSfxAt = 0;
    this.wasHeld =
      this.scene.input.activePointer.rightButtonDown() || this.keyE.isDown;
    this.feedbackText.setVisible(false);
    this.ropeGraphics.clear();
  }

  destroy(): void {
    this.scene.input.off('wheel', this.onWheel, this);
    this.interactionGuard = null;
    this.ropeGraphics.destroy();
    this.feedbackText.destroy();
    this.hookImage?.destroy();
  }

  private tryAttach(targetX: number, targetY: number, time: number): void {
    if (!isGrappleAllowed(this.weightRatio)) {
      this.showFeedback('PESO CRÍTICO', time);
      return;
    }

    const origin = this.player.rig.getHandWorldPoint();
    // P4/WP4.5: o raycast é direcional e usa `raycastSolids` da montagem —
    // plataformas vêm como laje fina de 12 px alinhada ao topo, então a
    // aproximação por baixo ancora exatamente na face inferior VISUAL.
    // `canGrappleAnchor('metal')` continua true no contrato `platformMath`;
    // o array cheio de `solids` permanece só para locomoção/IA/containers.
    const maxRange = this.effectiveMaxRange();
    const hit = raycastInDirection(
      origin,
      { x: targetX, y: targetY },
      maxRange,
      this.solids,
    );

    if (!hit) {
      this.showFeedback('SEM ÂNCORA', time);
      return;
    }

    const feetDistance = Math.hypot(
      hit.x - this.player.x,
      hit.y - this.player.y,
    );
    this.anchor = { x: hit.x, y: hit.y };
    this.ropeLength = initialRopeLength(feetDistance, maxRange);
    this.pendulum = null;
    this.player.arcadeBody.setAllowGravity(true);
    this.reelVisualUntil = 0;
    this.phase = 'attached';
    gameBus.emit('audio:sfx', { key: 'grapple_fire', volume: 0.75 });
  }

  /**
   * Atualiza o pêndulo ou a queda livre.
   *
   * - Folga (`distância < L`): gravidade normal, sem restrição.
   * - Taut: desliga a gravidade do corpo, integra `theta`/`omega` em
   *   subpassos e aplica a posição no círculo + velocidade tangencial.
   * - Arco bloqueado por sólido: mantém a posição e zera `omega`.
   */
  private updatePendulum(delta: number): void {
    if (!this.anchor) {
      return;
    }

    const body = this.player.arcadeBody;
    const position = { x: this.player.x, y: this.player.y };
    const distance = Math.hypot(
      this.anchor.x - position.x,
      this.anchor.y - position.y,
    );

    if (this.pendulum === null) {
      if (!isRopeTaut(distance, this.ropeLength)) {
        body.setAllowGravity(true);
        this.applySlackControl(delta);
        return;
      }

      // Ficou taut: deriva theta/omega do estado atual preservando a
      // velocidade tangencial e descartando a radial.
      this.pendulum = pendulumStateFromPosition(
        this.anchor,
        position,
        body.velocity,
        this.ropeLength,
      );
    } else if (distance < this.ropeLength - SLACK_EPSILON) {
      // A corda ganhou folga (roda para baixo): volta à queda livre.
      this.pendulum = null;
      body.setAllowGravity(true);
      this.applySlackControl(delta);
      return;
    }

    body.setAllowGravity(false);

    const input = this.readSwingInput();
    if (input !== 0) {
      this.player.setFacing(input);
    }

    const deltaSeconds = Math.min(delta, MAX_STEP_MS) / 1000;
    const steps = Math.max(
      1,
      Math.ceil(deltaSeconds / MAX_SUBSTEP_SECONDS),
    );
    const stepSeconds = deltaSeconds / steps;
    let state = this.pendulum;

    for (let index = 0; index < steps; index += 1) {
      state = stepPendulum(state, this.ropeLength, input, stepSeconds, {
        gravity: this.gravity,
      });
    }
    this.pendulum = state;

    const target = pendulumPosition(
      this.anchor,
      state.theta,
      this.ropeLength,
    );

    if (!this.canReach(target.x, target.y)) {
      this.pendulum = { theta: state.theta, omega: 0 };
      body.setVelocity(0, 0);
      return;
    }

    this.player.setPosition(target.x, target.y);
    body.updateFromGameObject();
    // O reposicionamento manual acontece antes do postUpdate do Arcade. Sem
    // sincronizar os snapshots, o postUpdate aplicaria a correção duas vezes
    // no sprite (podendo empurrar o player para dentro de sólidos).
    body.prev.copy(body.position);
    body.prevFrame.copy(body.position);

    const tangentialSpeed = state.omega * this.ropeLength;
    body.velocity.x = Math.cos(state.theta) * tangentialSpeed;
    body.velocity.y = -Math.sin(state.theta) * tangentialSpeed;
  }

  /**
   * A/D em folga: controle aéreo horizontal normal. A corda não transmite
   * força enquanto não está taut; no chão o jogador precisa soltar a corda
   * (Espaço) para o Locomotion voltar a andar.
   */
  private readSwingInput(): -1 | 0 | 1 {
    const pad = this.gamepad?.getSnapshot() ?? null;
    const padLeft = pad?.connected === true && pad.moveX < -0.35;
    const padRight = pad?.connected === true && pad.moveX > 0.35;
    return swingInput(this.keyA.isDown || padLeft, this.keyD.isDown || padRight);
  }

  private applySlackControl(delta: number): void {
    const axis = this.readSwingInput();
    if (axis === 0) {
      return;
    }

    const body = this.player.arcadeBody;
    if (body.blocked.down || body.touching.down) {
      return;
    }

    const deltaSeconds = Math.min(delta, MAX_STEP_MS) / 1000;
    body.velocity.x += axis * GRAPPLE.swingAcceleration * deltaSeconds;
    this.player.setFacing(axis);
  }

  /**
   * Recolhimento contínuo de RMB/E: encurta a corda a `reelSpeed` até
   * `minRopeLength`, sem atravessar sólidos.
   */
  private reelBy(delta: number, time: number): void {
    if (!this.anchor) {
      return;
    }

    const deltaSeconds = Math.min(delta, MAX_STEP_MS) / 1000;
    this.applyRopeLength(
      reelRopeLength(
        this.ropeLength,
        deltaSeconds,
        this.effectiveReelSpeedMultiplier(),
        this.effectiveMaxRange(),
      ),
      time,
    );
    this.reelVisualUntil = time + GRAPPLE.reelVisualMs;

    // Catraca do guincho em ticks curtos; o Web Audio descarta cada um sozinho.
    if (time - this.reelSfxAt >= 190) {
      this.reelSfxAt = time;
      gameBus.emit('audio:sfx', { key: 'grapple_reel', volume: 0.5 });
    }
  }

  /**
   * Roda do mouse: scroll up (`deltaY < 0`) recolhe, scroll down solta.
   * Marca `reeling` por `reelVisualMs` apenas como feedback de HUD.
   */
  private onWheel(
    _pointer: Phaser.Input.Pointer,
    _currentlyOver: Phaser.GameObjects.GameObject[],
    _deltaX: number,
    deltaY: number,
    _deltaZ: number,
  ): void {
    if (!this.isAttached() || deltaY === 0) {
      return;
    }

    const now = this.scene.time.now;
    if (
      this.applyRopeLength(
        wheelRopeLength(this.ropeLength, deltaY, this.effectiveMaxRange()),
        now,
      )
    ) {
      this.phase = 'reeling';
      this.reelVisualUntil = now + GRAPPLE.reelVisualMs;
    }
  }

  /**
   * Aplica o novo comprimento somente se o destino do encurtamento estiver
   * livre. Devolve `false` quando um sólido bloqueia o recolhimento.
   *
   * Com o pêndulo ativo, valida o ponto exato do novo círculo a partir da
   * posição real do corpo e conserva a velocidade tangencial (`omega·L`) ao
   * mudar o comprimento.
   */
  private applyRopeLength(requested: number, time: number): boolean {
    if (!this.anchor) {
      return false;
    }

    if (this.pendulum) {
      const targetLength = clamp(
        requested,
        GRAPPLE.minRopeLength,
        this.effectiveMaxRange(),
      );

      if (targetLength < this.ropeLength) {
        const target = pendulumPosition(
          this.anchor,
          this.pendulum.theta,
          targetLength,
        );

        if (!this.canReach(target.x, target.y)) {
          this.showFeedback('CORDA BLOQUEADA', time);
          return false;
        }
      }

      if (Math.abs(targetLength - this.ropeLength) > 1e-9) {
        this.pendulum = {
          theta: this.pendulum.theta,
          omega: reelAngularVelocity(
            this.pendulum.omega,
            this.ropeLength,
            targetLength,
          ),
        };
        this.ropeLength = targetLength;
      }

      return true;
    }

    const change = attemptRopeChange(
      this.anchor,
      { x: this.player.x, y: this.player.y },
      this.ropeLength,
      requested,
      this.solids,
      this.playerBox(),
      STANDING_EPSILON,
    );

    if (change.blocked) {
      this.showFeedback('CORDA BLOQUEADA', time);
      return false;
    }

    this.ropeLength = change.length;
    return true;
  }

  private playerBox(): SweptBox {
    return {
      halfWidth: PLAYER_PHYSICS.width / 2,
      height: this.player.crouching
        ? PLAYER_PHYSICS.crouchHeight
        : PLAYER_PHYSICS.height,
    };
  }

  /**
   * Checa a correção com varredura contínua do collider contra os sólidos.
   * Um delta grande de roda não pode atravessar uma viga/parede fina.
   */
  private canReach(targetX: number, targetY: number): boolean {
    return pathClearsSolids(
      { x: this.player.x, y: this.player.y },
      { x: targetX, y: targetY },
      this.solids,
      this.playerBox(),
      STANDING_EPSILON,
    );
  }

  private showFeedback(message: string, time: number): void {
    this.feedbackText.setText(message);
    this.feedbackText.setAlpha(1);
    this.feedbackText.setVisible(true);
    this.feedbackUntil = time + 800;
  }

  private updateFeedback(time: number): void {
    if (this.feedbackUntil <= 0) {
      return;
    }

    const remaining = this.feedbackUntil - time;
    if (remaining <= 0) {
      this.feedbackUntil = 0;
      this.feedbackText.setVisible(false);
      return;
    }

    this.feedbackText.setPosition(this.player.x, this.player.y - 176);
    this.feedbackText.setAlpha(clamp(remaining / 260, 0, 1));
  }

  private drawRope(): void {
    this.ropeGraphics.clear();

    if (
      (this.phase !== 'attached' && this.phase !== 'reeling') ||
      !this.anchor
    ) {
      this.hookImage?.setVisible(false);
      return;
    }

    const origin = this.player.rig.getHandWorldPoint();
    const distance = Math.hypot(this.anchor.x - this.player.x, this.anchor.y - this.player.y);
    const slack = Math.max(0, this.ropeLength - distance);
    const sag = clamp(7 + slack * 0.14, 6, 30);
    const controlX = (origin.x + this.anchor.x) / 2;
    const controlY = (origin.y + this.anchor.y) / 2 + sag;

    const points: Phaser.Types.Math.Vector2Like[] = [];
    const segments = 18;
    for (let index = 0; index <= segments; index += 1) {
      const t = index / segments;
      const inv = 1 - t;
      points.push({
        x: inv * inv * origin.x + 2 * inv * t * controlX + t * t * this.anchor.x,
        y: inv * inv * origin.y + 2 * inv * t * controlY + t * t * this.anchor.y,
      });
    }

    this.ropeGraphics.lineStyle(4, 0x0b1412, 0.55);
    this.ropeGraphics.strokePoints(points, false);
    this.ropeGraphics.lineStyle(2, GRAPPLE.color, 0.95);
    this.ropeGraphics.strokePoints(points, false);

    if (this.hookImage) {
      // Pivot da arte fica na ponta; o cabo (local -x) aponta para o jogador.
      this.hookImage
        .setPosition(this.anchor.x, this.anchor.y)
        .setRotation(
          Math.atan2(this.anchor.y - this.player.y, this.anchor.x - this.player.x),
        )
        .setVisible(true);
      return;
    }

    this.ropeGraphics.fillStyle(GRAPPLE.color, 1);
    this.ropeGraphics.fillCircle(this.anchor.x, this.anchor.y, 4);
    this.ropeGraphics.lineStyle(1, 0x080a09, 0.9);
    this.ropeGraphics.strokeCircle(this.anchor.x, this.anchor.y, 4);
    this.ropeGraphics.lineStyle(1, GRAPPLE.color, 0.65);
    this.ropeGraphics.lineBetween(
      this.anchor.x - 8,
      this.anchor.y,
      this.anchor.x + 8,
      this.anchor.y,
    );
    this.ropeGraphics.lineBetween(
      this.anchor.x,
      this.anchor.y - 8,
      this.anchor.x,
      this.anchor.y + 8,
    );
  }
}
