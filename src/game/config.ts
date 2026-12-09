import Phaser from 'phaser';
import type { GameBootContext } from './assets/bootstrap';
import { REGISTRY_KEYS } from './assets/bootstrap';
import { BootScene } from './scenes/BootScene';
import { LabScene } from './scenes/LabScene';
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
    scene: [BootScene, TestRoomScene, LabScene, RaidScene],
    callbacks: {
      preBoot: (game) => {
        game.registry.set(REGISTRY_KEYS.mode, mode);
        game.registry.set(REGISTRY_KEYS.bootData, data);
      },
    },
  };
}
