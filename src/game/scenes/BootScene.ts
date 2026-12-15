import Phaser from 'phaser';
import type { CatalogReport } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import { parseBiome, resolveMode, sceneKeyForMode, SceneKeys } from '../../shared/routes';
import { getGameBootContext } from '../assets/bootstrap';
import { assetUrl } from '../assets/catalogLoader';
import { createFallbackTexture } from '../assets/fallbackFactory';

const SEED_PATTERN = /^-?\d+$/;
const UINT32_RANGE = 0x1_0000_0000;

/**
 * Lê a seed da RAID de `?seed=<int>` no boot, uma única vez.
 *
 * A URL é a única fonte (sem router). Valor ausente, não inteiro ou fora do
 * range seguro devolve `null`; o chamador decide entre aleatória e default.
 * A seed é normalizada para uint32 (`>>> 0`), o mesmo domínio de
 * `mulberry32`/`buildSector`.
 */
export function parseBootSeed(search: string): number | null {
  const raw = new URLSearchParams(search).get('seed');
  if (raw === null) {
    return null;
  }

  const trimmed = raw.trim();
  if (!SEED_PATTERN.test(trimmed)) {
    return null;
  }

  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    return null;
  }

  return Math.trunc(value) >>> 0;
}

/**
 * Seed aleatória de uma nova run (boot sem `?seed` e `cmd:startRun` sem seed).
 *
 * `Math.random` é aceitável **aqui** (borda de UI/boot), nunca dentro do
 * procgen: o setor é 100% determinístico a partir da seed recebida.
 */
export function randomRaidSeed(): number {
  return Math.floor(Math.random() * UINT32_RANGE) >>> 0;
}

/**
 * Boot real da Etapa 1:
 * - enfileira somente as chaves `available:true`;
 * - registra falhas de PNG em `failedKeys`;
 * - cria fallback para `available:false` e para falhas;
 * - publica catálogo/status e inicia a cena do modo atual.
 *
 * v0.3 (WP7): a rota é resolvida de `window.location.search` uma única vez
 * neste `create`. WP4.1: o boot padrão (`/`, sem query de QA) inicia a
 * `MenuScene` (Menu Principal com 3 slots); `?raid=1`/`?seed=N`/`?biome=`
 * continuam iniciando a `RaidScene`, e `?test=1`/`?lab=1` seguem como antes.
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
    const { data } = getGameBootContext(this);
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

    // Leitura única da URL (padrão sem router). O App já resolveu o mesmo
    // modo por `resolveMode`; aqui o boot decide qual cena inicia.
    const search = window.location.search;
    const mode = resolveMode(search);

    if (mode === 'raid') {
      const seed = parseBootSeed(search) ?? randomRaidSeed();
      const biome = parseBiome(search);
      this.scene.start(SceneKeys.Raid, { seed, biome });
      return;
    }

    if (mode === 'arena') {
      // WP3.3: QA direto (`?arena=1`): não exige passe nem Ala 3.
      const seed = parseBootSeed(search) ?? randomRaidSeed();
      this.scene.start(SceneKeys.Arena, { seed, direct: true });
      return;
    }

    // WP4.1: `menu` → MenuScene; `?base=1` (WP3.1), `?lab=1` e `?test=1`
    // seguem o mapa canônico.
    this.scene.start(sceneKeyForMode(mode));
  }

  private handleFileLoadError(file: Phaser.Loader.File): void {
    this.failedKeys.add(file.key);
  }
}
