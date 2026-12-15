import Phaser from 'phaser';
import type { GameBootContext } from './assets/bootstrap';
import { REGISTRY_KEYS } from './assets/bootstrap';
import { ArenaScene } from './scenes/ArenaScene';
import { BaseScene } from './scenes/BaseScene';
import { BootScene } from './scenes/BootScene';
import { LabScene } from './scenes/LabScene';
import { MenuScene } from './scenes/MenuScene';
import { RaidScene } from './scenes/RaidScene';
import { TestRoomScene } from './scenes/TestRoomScene';

/**
 * Configuração Phaser canônica da Etapa 1.
 * `preBoot` injeta o modo e o boot data no registry antes das cenas iniciarem.
 */
export function createGameConfig(
  parent: HTMLElement,
  context: GameBootContext,
): Phaser.Types.Core.GameConfig {
  const { mode, data } = context;

  return {
    type: Phaser.AUTO,
    parent,
    width: 1920,
    height: 1080,
    backgroundColor: '#080a09',
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    physics: {
      default: 'arcade',
      arcade: {
        gravity: { x: 0, y: 2200 },
        debug: false,
      },
    },
    fps: {
      target: 60,
      forceSetTimeOut: false,
    },
    render: {
      antialias: true,
      roundPixels: false,
    },
    scene: [BootScene, MenuScene, TestRoomScene, LabScene, RaidScene, BaseScene, ArenaScene],
    callbacks: {
      preBoot: (game) => {
        game.registry.set(REGISTRY_KEYS.mode, mode);
        game.registry.set(REGISTRY_KEYS.bootData, data);
      },
    },
  };
}

/**
 * v0.4/D2 — tuning de iluminação/FoW/lanterna. A definição vive no módulo puro
 * `systems/lightingTuning.ts` (testável em Node e sem Phaser); reexportamos
 * aqui para o wiring da cena e para playtest encontrarem as constantes no
 * ponto canônico de configuração.
 */
export {
  EMISSIVE_COLORS,
  FOG_TUNING,
  LIGHTING_TUNING,
  V04_LANTERN_CONE_HALF_ANGLE_DEG,
  V04_LANTERN_CONE_RANGE_PX,
} from './systems/lightingTuning';
