import type { FactionId } from '../../shared/combat';
import { gameBus, type GameBus } from '../../shared/gameBus';

/** Raio de ruído de uma explosão (granada/barris), em px. */
export const EXPLOSION_NOISE_RADIUS = 1400;

/** Emissor mínimo aceito por `NoiseSystem` (facilita testes/integração). */
export type NoiseBus = Pick<GameBus, 'emit'>;

/**
 * Ruído de gameplay: publica `noise:emitted` no Event Bus.
 *
 * A IA (WP7) assina o evento e investiga a posição. O sistema não conhece
 * inimigos nem cena; é um adaptador fino para o contrato congelado.
 */
export class NoiseSystem {
  private readonly bus: NoiseBus;
  /** WP3.2: multiplicador do ruído de passos (survival_stealth = 0.80). */
  private footstepNoiseMultiplier: () => number = () => 1;

  constructor(bus: NoiseBus = gameBus) {
    this.bus = bus;
  }

  /** Provider dinâmico do talento de furtividade (default neutro = 1). */
  setFootstepNoiseMultiplierProvider(provider: (() => number) | null): void {
    this.footstepNoiseMultiplier = provider ?? (() => 1);
  }

  /** Emite um ruído genérico; raios inválidos viram 0. */
  emit(x: number, y: number, radius: number, faction: FactionId): void {
    const safeX = Number.isFinite(x) ? x : 0;
    const safeY = Number.isFinite(y) ? y : 0;
    const safeRadius = Number.isFinite(radius) ? Math.max(0, radius) : 0;

    this.bus.emit('noise:emitted', {
      x: safeX,
      y: safeY,
      radius: safeRadius,
      faction,
    });
  }

  /** Ruído de um tiro; o raio vem dos atributos efetivos da arma. */
  emitShot(
    x: number,
    y: number,
    radius: number,
    faction: FactionId = 'player',
  ): void {
    this.emit(x, y, radius, faction);
  }

  /** Ruído de explosão; por padrão usa o raio de explosão do v0.2. */
  emitExplosion(
    x: number,
    y: number,
    faction: FactionId = 'player',
    radius: number = EXPLOSION_NOISE_RADIUS,
  ): void {
    this.emit(x, y, radius, faction);
  }

  /**
   * Ruído de passos, com o multiplicador do talento `survival_stealth`
   * aplicado (default ×1, preservando o comportamento legado). O raio base
   * vem do `LocomotionSystem`.
   */
  emitFootstep(
    x: number,
    y: number,
    baseRadius: number,
    faction: FactionId = 'player',
  ): void {
    const raw = this.footstepNoiseMultiplier();
    const multiplier =
      typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 1;
    const safeRadius = Number.isFinite(baseRadius) ? Math.max(0, baseRadius) : 0;
    this.emit(x, y, safeRadius * multiplier, faction);
  }
}
