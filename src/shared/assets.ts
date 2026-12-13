export type AssetCategory =
  | 'characters'
  | 'weapons'
  | 'world/tiles'
  | 'world/props'
  | 'ui/icons';

export type FallbackShape = 'rect' | 'capsule' | 'circle' | 'weapon';

export interface Point {
  x: number;
  y: number;
}

export interface AssetFallback {
  shape: FallbackShape;
  /** Cor hexadecimal no formato #RRGGBB. */
  color: string;
  label?: string;
}

export interface AssetEntry {
  key: string;
  category: AssetCategory;
  /** Caminho relativo à raiz pública, sem "/" inicial. */
  path: string;
  /** Largura LÓGICA no mundo em px (1×). */
  width: number;
  /** Altura LÓGICA no mundo em px (1×). */
  height: number;
  /**
   * Densidade de pixels do PNG em relação ao tamanho lógico.
   * Omitido = 1 (retrocompatível com PNGs 1×).
   * Ex.: `pixelDensity: 3` -> o PNG real tem `width*3 × height*3`.
   */
  pixelDensity?: number;
  /** Origem do pivot no espaço LÓGICO, canto superior esquerdo, em px. */
  pivot: Point;
  /** Pontos nomeados no espaço LÓGICO da imagem, mesma origem do pivot. */
  sockets: Record<string, Point>;
  fallback: AssetFallback;
  tags: string[];
  /** false = usar fallback sem tentar carregar o PNG. */
  available: boolean;
}

export interface AssetCatalog {
  version: string;
  grid: {
    tileSize: number;
    characterHeight: number;
    unit: 'px';
  };
  assets: Record<string, AssetEntry>;
}

export type CatalogLoadState = 'idle' | 'loading' | 'ready' | 'error';

export interface CatalogStatus {
  state: CatalogLoadState;
  total: number;
  loaded: number;
  fallback: number;
  failed: number;
  error?: string;
}

export interface CatalogReport {
  catalog: AssetCatalog;
  fallbackKeys: string[];
  failedKeys: string[];
}
