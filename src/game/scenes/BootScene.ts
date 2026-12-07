import Phaser from 'phaser';
import type { CatalogReport } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import { SceneKeys } from '../../shared/routes';
import { getGameBootContext } from '../assets/bootstrap';
import { assetUrl } from '../assets/catalogLoader';
import { createFallbackTexture } from '../assets/fallbackFactory';

/**
 * Boot real da Etapa 1:
 * - enfileira somente as chaves `available:true`;
 * - registra falhas de PNG em `failedKeys`;
 * - cria fallback para `available:false` e para falhas;
 * - publica catálogo/status e inicia a cena do modo atual.
 */
export class BootScene extends Phaser.Scene {
  private readonly failedKeys = new Set<string>();

  constructor() {
    super({ key: SceneKeys.Boot });
  }

  preload(): void {
    const { data } = getGameBootContext(this);
    this.failedKeys.clear();

    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, this.handleFileLoadError, this);

    for (const key of data.availableKeys) {
      const entry = data.catalog.assets[key];
      if (!entry || !entry.available) {
        continue;
      }
      this.load.image(key, assetUrl(entry.path));
    }
  }

  create(): void {
    const { mode, data } = getGameBootContext(this);
    this.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, this.handleFileLoadError, this);

    const fallbackKeys = [...data.fallbackKeys];
    const failedKeys = [...this.failedKeys].filter((key) => data.catalog.assets[key] !== undefined);

    for (const key of [...fallbackKeys, ...failedKeys]) {
      const entry = data.catalog.assets[key];
      if (entry) {
        createFallbackTexture(this, entry);
      }
    }

    const report: CatalogReport = {
      catalog: data.catalog,
      fallbackKeys,
      failedKeys,
    };
    gameBus.publishCatalog(report);

    const failedSet = new Set(failedKeys);
    const loaded = data.availableKeys.filter((key) => !failedSet.has(key)).length;

    gameBus.publishCatalogStatus({
      state: 'ready',
      total: Object.keys(data.catalog.assets).length,
      loaded,
      fallback: fallbackKeys.length + failedKeys.length,
      failed: failedKeys.length,
    });

    this.scene.start(mode === 'lab' ? SceneKeys.Lab : SceneKeys.TestRoom);
  }

  private handleFileLoadError(file: Phaser.Loader.File): void {
    this.failedKeys.add(file.key);
  }
}
