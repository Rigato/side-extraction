/**
 * Contrato do setor procedural (v0.4, Onda 1 — contratos congelados).
 *
 * Apenas tipos e helpers puros: nenhuma dependência de Phaser ou React.
 * Posições em px, múltiplos de 48 (tile); eixo Y crescendo para baixo.
 */
import type { BiomeId } from './biomes';

export type { BiomeId } from './biomes';
import type { EnemyArchetypeId } from './combat';
import type { ItemId } from './items';
import type { LootTableId } from './loot';
import type { LootCrateProfileId } from './lootCrateProfile';
import type { RoomThemeId, StitchProfileId } from './procgen/roomTheme';

export type { RoomThemeId, StitchProfileId } from './procgen/roomTheme';

/**
 * Tipos de sólido reconhecidos pelo render/motor v0.3.
 *
 * D1 (v0.4): `metal` passa a significar **BLOCO PLATAFORMA** — a laje fina
 * dos "blocos claros", alinhada ao topo da célula de 48 px (a superfície de
 * caminhada não muda de altura). Regras de contrato:
 *
 * - o jogador **atravessa de baixo para cima** ao pular (colisão só por cima);
 * - o **grappling hook ancora nele vindo por baixo** (e pelas outras direções);
 * - em pé sobre ele, **`S` derruba através** — não existe agachar sobre bloco
 *   plataforma (sem distinção toque/segurar, sem S+Espaço);
 * - a laje é fina e **NÃO bloqueia visão** (cone da lanterna/FoW atravessa).
 *
 * `floor` e `wall` continuam sólidos cheios e opacos.
 */
export type SectorTile = 'floor' | 'wall' | 'metal';

/**
 * Extensões de tipo de sólido da v0.4 usadas dentro de `SectorSolid[]`.
 *
 * `fragile` (D4) é a parede frágil: sólida, opaca, destrutível **apenas por
 * explosão**. O procgen só a coloca em ramos opcionais/atalhos — nunca no
 * único caminho entre spawn e extrações (a remoção atualiza `solids`,
 * `aiSolids` e render de forma consistente).
 */
export type SectorSolidKindV04 = 'fragile';

/**
 * Todas as variedades de tile com relevância para as regras de gameplay
 * (colisão, visão, explosão). Inclui a porta do cofre, que é representada
 * por um campo dedicado em `SectorLayout`, não por um item de `solids`.
 */
export type SectorTileKind = SectorTile | SectorSolidKindV04 | 'vault_door';

export interface SectorSolid {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Tipo base do render (v0.3). Veja `kind` para as regras da v0.4. */
  tile: SectorTile;
  /**
   * WP2.3: chave de textura do catálogo resolvida para o bioma do layout
   * (floor/wall/platform). Opcional para manter os layouts industriais legados
   * idênticos; a cena resolve via `tileKeysForBiome(biomeOf(layout))` quando
   * ausente. Em layouts de novos biomas é sempre preenchida.
   */
  textureKey?: string;
  /**
   * v0.4: tipo estendido; quando presente, **substitui** `tile` para fins de
   * colisão, visão e explosão. `tile` continua preenchendo o mapa de texturas
   * legado até a Onda 2C/3 atualizar o render (ver apêndice §7 do plano).
   * Ex.: uma barricada frágil é `{ tile: 'wall', kind: 'fragile' }`.
   */
  kind?: SectorSolidKindV04;
  /**
   * P6.2/WP2: meia-cobertura tática real (~32–36 px, gerada com 34 px).
   * O topo fica a `HALF_COVER_HEIGHT_PX` acima do piso mantendo x/width e a
   * base alinhados ao grid de 48 px; `checkWorld` aceita esse offset vertical
   * apenas quando `halfCover` é verdadeiro. Não é superfície caminhável.
   */
  halfCover?: boolean;
}

/** Resolve o tipo efetivo de um sólido para as regras da v0.4. */
export function solidTileKind(solid: SectorSolid): SectorTileKind {
  return solid.kind ?? solid.tile;
}

/**
 * Porta do cofre (D5) — **representação escolhida: campo dedicado em
 * `SectorLayout`**, e não um novo tile dentro de `solids`. É a opção menos
 * invasiva: o cofre já tem `vaultRoomId`, a porta vira um único objeto com
 * identidade própria (interação `E`, HUD e remoção de colisão) sem mexer na
 * geometria/ordem dos arrays de sólidos — determinismo de `?seed=42` intacto.
 *
 * Enquanto fechada é um sólido opaco que sela a entrada da sala do cofre;
 * `cmd:openVaultDoor` com `item_keycard` no inventário abre e **consome** a
 * chave; sem chave a porta continua sólida (toast informando o que falta).
 * O estado de "aberta" é volátil da run e vive na cena/sistemas, não no layout.
 */
export interface SectorVaultDoor {
  /** Id estável para a interação (`cmd:openVaultDoor`). */
  readonly id: string;
  /** Sala do cofre selada pela porta. */
  readonly roomId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type RoomKind =
  | 'spawn'
  | 'corridor'
  | 'hall'
  | 'shaft'
  | 'walkway'
  | 'extraction'
  | 'vault';

/** Lado real de uma porta. Topo/base cobrem poços/escotilhas verticais. */
export type DoorSide = 'left' | 'right' | 'top' | 'bottom';

/**
 * Porta de uma sala no contrato público. Os campos novos (P4-B) são opcionais
 * para manter fixtures antigas (`{x,y,width,height}`) válidas; layouts gerados
 * sempre os preenchem.
 */
export interface SectorDoorway {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Lado físico da abertura (left/right/top/bottom). */
  side?: DoorSide;
  /** Nível acima do piso em tiles (0 = piso/teto/escotilha). */
  levelTiles?: number;
  /** Coluna inicial em tiles para portas top/bottom (2 tiles de largura). */
  columnTiles?: number;
}

/**
 * Metadado de nicho/superfície especial deixado pelos templates (P4-B).
 *
 * ONDA P6.2 (WP1): separação explícita entre cobertura real e plataforma
 * one-way:
 * - `cover` é SOMENTE obstáculo sólido (`wall`) que bloqueia linha de tiro;
 * - `ledge` / `platform` são lajes/passarelas `metal` one-way (não bloqueiam
 *   tiro) e nunca devem ser usadas como cobertura pela IA;
 * - `grapple_lane` é uma viga/passarela alta opcional de flanco (sem escada).
 */
export type SectorRoomFeatureKind =
  | 'niche'
  | 'cover'
  | 'ledge'
  | 'platform'
  | 'bridge'
  | 'hazard_basin'
  | 'hatch'
  | 'container_anchor'
  | 'grapple_lane';

export interface SectorRoomFeature {
  kind: SectorRoomFeatureKind;
  x: number;
  y: number;
  width: number;
  height: number;
  /** P6.2/WP2: feature `cover` derivada de sólido `halfCover` (34 px reais). */
  halfCover?: boolean;
}

export interface SectorRoom {
  id: string;
  kind: RoomKind;
  /** Template de origem (opcional em fixtures legadas). */
  templateId?: string;
  /** Caixa da sala em px, alinhada ao tile. */
  bounds: { x: number; y: number; width: number; height: number };
  solids: SectorSolid[];
  doorways: SectorDoorway[];
  /** Salas principais alcançáveis por portas (grafo contraído). */
  adjacentRoomIds?: string[];
  /** Ids das conexões (`SectorConnection.id`) que tocam esta sala. */
  connectionIds?: string[];
  /** Nichos/pontes/coberturas expostos pelos templates para P4.9/P4-C. */
  features?: SectorRoomFeature[];
  /**
   * P6.2/WP2: tema determinístico da sala (`control|storage|utility|medical|security`).
   * Opcional para manter fixtures legadas válidas; layouts gerados preenchem.
   */
  theme?: RoomThemeId;
  /**
   * P6.2/WP3: perfil determinístico de corredores `stitch-*`
   * (`bulkhead|tactical|technical`). Opcional para fixtures legadas.
   */
  stitchProfile?: StitchProfileId;
}

/** Variantes arquitetônicas das câmaras de extração (P4-B). */
export type ExtractionTopology = 'open_passage' | 'well' | 'sublevel';

export interface SectorExtractionPoint {
  id: string;
  roomId: string;
  x: number;
  y: number;
  /** Topologia sorteada deterministicamente por (seed, bioma). */
  topology?: ExtractionTopology;
  /** Direções reais de entrada (portas) da câmara. */
  entryDirections?: DoorSide[];
  /** Salas principais ligadas à câmara (para P4-C). */
  adjacentRoomIds?: string[];
  /** Ids das conexões que chegam/saem da câmara. */
  connectionIds?: string[];
}

/** Aresta de topologia do setor entre duas salas principais. */
export interface SectorConnection {
  id: string;
  /** Id da aresta lógica do grafo de salas (`edge-*`). */
  edgeId: string;
  fromRoomId: string;
  toRoomId: string;
  /** Sala de costura que materializa a ligação, quando houver. */
  stitchRoomId: string | null;
  kind: 'floor' | 'vertical' | 'upper';
  fromSide: DoorSide;
  toSide: DoorSide;
  fromLevelTiles: number;
  toLevelTiles: number;
  /** `true` quando a aresta participa de pelo menos um ciclo real. */
  cycle: boolean;
}

export interface SectorCycleInfo {
  /** Posto do ciclo (arestas - salas + 1) do grafo principal. */
  count: number;
  connectionIds: string[];
}

export interface SectorEnemySpawn {
  roomId: string;
  archetypeId: EnemyArchetypeId;
  x: number;
  y: number;
  facing: 1 | -1;
  patrolMinX: number;
  patrolMaxX: number;
  deathSeed: number;
}

export interface SectorContainer {
  id: string;
  roomId: string;
  title: string;
  x: number;
  y: number;
  seed: number;
  tableId: LootTableId | 'vault_crate';
  /**
   * Item garantido no container (v0.3). Aceita `KEYCARD_ITEM_ID` na v0.4:
   * a Onda 3 escolhe, pela seed, um container de ramo distante do cofre e
   * escreve `guaranteed: 'item_keycard'` — sem caso especial no save.
   */
  guaranteed?: ItemId;
  /**
   * WP4.9: perfil temático (`common|military|medical|tech`) dos caixotes
   * ordinários. Ausente nos containers especiais (`vault_crate`,
   * `keycard_crate`), cujos títulos/tabelas seguem o contrato legado.
   */
  profileId?: LootCrateProfileId;
  /**
   * WP4.9: chave do catálogo para o render catalog-driven do caixote
   * temático (`prop_crate*`). Ausente nos containers especiais (o render cai
   * no caixote padrão do perfil comum).
   */
  textureKey?: string;
  /**
   * P5.2/Item #7: `true` quando o container foi gerado dentro da sala do cofre
   * (`vault`). Aditivo/opcional: o `ContainerDefinition` propaga o flag e o
   * `createContainerContent` aplica o piso mínimo de loot se a rolagem vier
   * vazia. Ausente em layouts antigos equivale a `false`.
   */
  isVaultRoom?: boolean;
}

export interface SectorLayout {
  seed: number;
  /**
   * WP2.3: bioma que parametrizou o layout. Opcional para compatibilidade
   * binária com o setor `industrial` legado: ausente significa `industrial`
   * (use `biomeOf(layout)` em vez de ler o campo diretamente).
   */
  biome?: BiomeId;
  world: { width: number; height: number };
  spawn: { x: number; y: number };
  rooms: SectorRoom[];
  solids: SectorSolid[];
  /** ≥ 2, em ramos distintos. */
  extractionPoints: SectorExtractionPoint[];
  vaultRoomId: string;
  enemySpawns: SectorEnemySpawn[];
  containers: SectorContainer[];
  /**
   * v0.4/D5: porta que sela o cofre. Opcional no tipo para os layouts v0.3
   * continuarem válidos; a Onda 3 emite exatamente uma por setor.
   */
  vaultDoor?: SectorVaultDoor;
  /** P4-B: conexões principais (incluindo arestas de ciclo). */
  connections?: SectorConnection[];
  /** P4-B: resumo do posto de ciclo do setor. */
  cycles?: SectorCycleInfo;
}
