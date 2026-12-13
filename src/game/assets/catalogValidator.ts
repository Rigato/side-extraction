import type {
  AssetCatalog,
  AssetCategory,
  AssetEntry,
  AssetFallback,
  FallbackShape,
  Point,
} from '../../shared/assets';

const CATEGORIES: readonly AssetCategory[] = [
  'characters',
  'weapons',
  'world/tiles',
  'world/props',
  'ui/icons',
];

const FALLBACK_SHAPES: readonly FallbackShape[] = ['rect', 'capsule', 'circle', 'weapon'];

const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) {
    fail(path, 'deve ser um objeto');
  }
  return value;
}

function readString(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    fail(path, 'deve ser uma string');
  }
  return value;
}

function readBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') {
    fail(path, 'deve ser um boolean');
  }
  return value;
}

function readPositiveInt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
    fail(path, 'deve ser um inteiro positivo');
  }
  return value;
}

function readFiniteNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(path, 'deve ser um número finito');
  }
  return value;
}

function readOptionalPixelDensity(value: unknown, path: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    fail(path, 'deve ser um número positivo');
  }
  return value;
}

function readPoint(value: unknown, path: string, width: number, height: number): Point {
  const record = readRecord(value, path);
  const x = readFiniteNumber(record['x'], `${path}.x`);
  const y = readFiniteNumber(record['y'], `${path}.y`);

  if (x < 0 || x > width) {
    fail(`${path}.x`, 'deve estar entre 0 e width');
  }
  if (y < 0 || y > height) {
    fail(`${path}.y`, 'deve estar entre 0 e height');
  }

  return { x, y };
}

function readCategory(value: unknown, path: string): AssetCategory {
  const category = readString(value, path);
  if (!CATEGORIES.includes(category as AssetCategory)) {
    fail(path, `deve ser uma destas categorias: ${CATEGORIES.join(', ')}`);
  }
  return category as AssetCategory;
}

function readPath(value: unknown, path: string): string {
  const assetPath = readString(value, path);
  if (assetPath.length === 0) {
    fail(path, 'não pode ser vazio');
  }
  if (assetPath.startsWith('/')) {
    fail(path, 'não pode começar com "/"');
  }
  if (assetPath.includes('..')) {
    fail(path, 'não pode conter ".."');
  }
  if (!assetPath.endsWith('.png')) {
    fail(path, 'deve terminar em ".png"');
  }
  return assetPath;
}

function readFallback(value: unknown, path: string): AssetFallback {
  const record = readRecord(value, path);

  const shape = readString(record['shape'], `${path}.shape`);
  if (!FALLBACK_SHAPES.includes(shape as FallbackShape)) {
    fail(`${path}.shape`, `deve ser uma destas formas: ${FALLBACK_SHAPES.join(', ')}`);
  }

  const color = readString(record['color'], `${path}.color`);
  if (!COLOR_PATTERN.test(color)) {
    fail(`${path}.color`, 'deve estar no formato "#RRGGBB"');
  }

  const fallback: AssetFallback = {
    shape: shape as FallbackShape,
    color,
  };

  const label = record['label'];
  if (label !== undefined) {
    fallback.label = readString(label, `${path}.label`);
  }

  return fallback;
}

function readSockets(
  value: unknown,
  path: string,
  width: number,
  height: number,
): Record<string, Point> {
  const record = readRecord(value, path);
  const sockets: Array<[string, Point]> = [];

  for (const [name, point] of Object.entries(record)) {
    if (name.trim().length === 0) {
      fail(path, 'nomes de socket não podem ser vazios');
    }
    sockets.push([name, readPoint(point, `${path}.${name}`, width, height)]);
  }

  // Object.fromEntries cria propriedades próprias mesmo para nomes reservados
  // como "__proto__", sem alterar o protótipo do mapa.
  return Object.fromEntries(sockets);
}

function readTags(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) {
    fail(path, 'deve ser um array de strings');
  }
  return value.map((item, index) => readString(item, `${path}[${index}]`));
}

function readAsset(mapKey: string, value: unknown): AssetEntry {
  const path = `assets.${mapKey}`;
  const record = readRecord(value, path);

  const key = readString(record['key'], `${path}.key`);
  if (key !== mapKey) {
    fail(`${path}.key`, `deve ser igual à chave "${mapKey}"`);
  }

  const category = readCategory(record['category'], `${path}.category`);
  const assetPath = readPath(record['path'], `${path}.path`);
  const width = readPositiveInt(record['width'], `${path}.width`);
  const height = readPositiveInt(record['height'], `${path}.height`);
  const pixelDensity = readOptionalPixelDensity(
    record['pixelDensity'],
    `${path}.pixelDensity`,
  );
  const pivot = readPoint(record['pivot'], `${path}.pivot`, width, height);
  const sockets = readSockets(record['sockets'], `${path}.sockets`, width, height);
  const fallback = readFallback(record['fallback'], `${path}.fallback`);
  const tags = readTags(record['tags'], `${path}.tags`);
  const available = readBoolean(record['available'], `${path}.available`);

  return {
    key,
    category,
    path: assetPath,
    width,
    height,
    ...(pixelDensity !== undefined ? { pixelDensity } : {}),
    pivot,
    sockets,
    fallback,
    tags,
    available,
  };
}

function readGrid(value: unknown): AssetCatalog['grid'] {
  const record = readRecord(value, 'grid');
  const tileSize = readPositiveInt(record['tileSize'], 'grid.tileSize');
  const characterHeight = readPositiveInt(record['characterHeight'], 'grid.characterHeight');
  const unit = readString(record['unit'], 'grid.unit');

  if (unit !== 'px') {
    fail('grid.unit', 'deve ser "px"');
  }

  return { tileSize, characterHeight, unit };
}

/**
 * Valida o JSON do catálogo de assets e devolve uma cópia tipada.
 *
 * A mensagem de erro sempre inclui o caminho do campo inválido, por exemplo
 * `assets.char_operator_head.pivot.x: deve estar entre 0 e width`.
 */
export function validateCatalog(input: unknown): AssetCatalog {
  const root = readRecord(input, 'catálogo');

  const version = readString(root['version'], 'version');
  if (version.trim().length === 0) {
    fail('version', 'não pode ser vazia');
  }

  const grid = readGrid(root['grid']);
  const rawAssets = readRecord(root['assets'], 'assets');
  const entries = Object.entries(rawAssets);

  if (entries.length === 0) {
    fail('assets', 'deve conter ao menos uma entrada');
  }

  const assets: Array<[string, AssetEntry]> = [];
  for (const [key, value] of entries) {
    assets.push([key, readAsset(key, value)]);
  }

  return { version, grid, assets: Object.fromEntries(assets) };
}
