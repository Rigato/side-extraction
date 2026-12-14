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

export interface SectorRoom {
  id: string;
  kind: RoomKind;
  /** Caixa da sala em px, alinhada ao tile. */
  bounds: { x: number; y: number; width: number; height: number };
  solids: SectorSolid[];
  doorways: { x: number; y: number; width: number; height: number }[];
}

export interface SectorExtractionPoint {
  id: string;
  roomId: string;
  x: number;
  y: number;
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
}
