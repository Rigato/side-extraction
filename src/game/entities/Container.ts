/**
 * Container de loot do mundo.
 *
 * O núcleo (`ContainerLoot`) é puro e testável em Node: gera o conteúdo com a
 * tabela de loot + seed própria e controla aberto/fechado. A entidade
 * `Container` adiciona o visual, o AABB 48×48 e o tratamento dos comandos do
 * React no Event Bus.
 *
 * v0.3.2 (E6): a transferência é **bidirecional** e atômica. O comando
 * `cmd:moveContainerItem` move/troca um item entre o conteúdo aberto e a
 * mochila real (via `containerMath.moveOrSwapBetweenGrids`). Os antigos
 * `cmd:takeLoot`/`cmd:takeAllLoot` (lista/pegar-tudo) **não têm mais handler
 * aqui**; os eventos seguem `@deprecated` no mapa apenas até o WP5 removê-los
 * junto com a UI antiga.
 *
 * v0.3.1: a caixa é **passável** por padrão — não cria corpo Arcade e não
 * bloqueia o movimento de personagens (um corredor de 2 blocos com caixa
 * precisa manter a passagem). O AABB (`bounds`) continua valendo para as
 * listas de sólidos da cena (projéteis/grapple) e para a interação `E`.
 * `passable: false` restaura o corpo estático para usos futuros de cobertura.
 *
 * WP4.9: o visual é catalog-driven — a chave vem da definição (ou do perfil
 * temático padrão), e origem/escala são lidas de `asset_catalog.json` via
 * `crateSpriteFrame` (pivot base, escala lógica 1/pixelDensity). A arte HD 3×
 * fica LIMPA (sem overlay procedural); só o fallback geométrico desenha a
 * moldura/rebites legados em `Graphics`.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import {
  moveOrSwapBetweenGrids,
  type MoveOrSwapResult,
} from '../../shared/containerMath';
import type { GameEventMap, ToastPayload } from '../../shared/events';
import { gameBus } from '../../shared/gameBus';
import {
  autoPlace,
  placeItem,
  removeItem,
  sumGridWeight,
} from '../../shared/inventoryMath';
import {
  ITEM_DEFS,
  NO_BACKPACK_CARRY_CAPACITY_KG,
  MAX_WEIGHT_RATIO,
  type EquipmentSlotId,
  type EquipSlot,
  type GridItem,
  type GridSize,
  type InventoryGrid,
  type ItemId,
  type ItemInstance,
} from '../../shared/items';
import {
  applyVaultLootFloor,
  getLootTable,
  rollLootTable,
  type LootEntry,
  type LootRoll,
  type LootTable,
  type LootTableId,
} from '../../shared/loot';
import {
  LOOT_CRATE_PROFILES,
  type LootCrateProfileId,
} from '../../shared/lootCrateProfile';
import type { InventoryPort } from '../../shared/ports';
import { mulberry32 } from '../../shared/rng';
import type {
  ContainerUiState,
  Vec2,
  WeaponSlotIndex,
} from '../../shared/state';
import { getGameBootContext } from '../assets/bootstrap';
import {
  crateBasePoint,
  crateFallbackColor,
  crateSpriteFrame,
} from '../assets/crateViewMath';
import type { Interactable } from '../systems/InteractionSystem';

/** Catálogo do boot, quando disponível; ausente em testes sem Phaser registry. */
function resolveBootCatalog(scene: Phaser.Scene | undefined): AssetCatalog | null {
  if (!scene) {
    return null;
  }
  try {
    return getGameBootContext(scene).data.catalog ?? null;
  } catch {
    return null;
  }
}

/**
 * AABB do container no mundo, em px. Independe do corpo Arcade: é a fonte de
 * `bounds`/interação/FoW e NÃO entra em `solids` — caixas são atravessáveis
 * por projéteis, granadas e personagens.
 */
export const CONTAINER_SIZE = 48;

/** Grade do painel de conteúdo: comporta até quatro itens grandes. */
export const CONTAINER_GRID: GridSize = { w: 8, h: 4 };

/** Item garantido adicional, composto sobre a tabela base (seção 7.4). */
export interface ContainerGuarantee {
  readonly defId: ItemId;
  readonly min?: number;
  readonly max?: number;
}

export interface ContainerDefinition {
  readonly id: string;
  readonly title: string;
  /** Canto superior esquerdo do corpo 48×48, em px de mundo. */
  readonly x: number;
  readonly y: number;
  /** Seed própria do container; mesma seed ⇒ mesmo conteúdo. */
  readonly seed: number;
  readonly tableId: LootTableId;
  readonly guaranteed?: readonly ContainerGuarantee[];
  readonly grid?: GridSize;
  /**
   * WP4.9: perfil temático propagado do layout (`common|military|medical|tech`).
   * Opcional e retrocompatível: serve de fallback de textura/identidade
   * quando `textureKey` não vem explícito.
   */
  readonly profileId?: LootCrateProfileId;
  /**
   * WP4.9: chave do catálogo do caixote temático. Opcional e retrocompatível:
   * sem ela usa o perfil (`profileId`) ou `LOOT_CRATE_PROFILES.common.textureKey`
   * (`prop_crate`).
   */
  readonly textureKey?: string;
  /**
   * P5.2/Item #7: container da sala do cofre. Aditivo/opcional: se a rolagem
   * normal resultar vazia, `createContainerContent` aplica o piso mínimo
   * (`VAULT_LOOT_FLOOR`). Ausente equivale a `false`.
   */
  readonly isVaultRoom?: boolean;
}

/**
 * Containers da seção 7.4. `crate_rare_1` garante um silenciador — um mod que
 * não aparece nas tabelas de caixa comum/rara — e `crate_rare_2` garante um
 * medkit, conforme o plano.
 */
export const CONTAINER_DEFINITIONS = [
  {
    id: 'crate_common_1',
    title: 'Caixa de Suprimentos',
    x: 800,
    y: 1632,
    seed: 23001,
    tableId: 'common_crate',
  },
  {
    id: 'crate_common_2',
    title: 'Caixa de Suprimentos',
    x: 2200,
    y: 1152,
    seed: 23002,
    tableId: 'common_crate',
  },
  {
    id: 'crate_rare_1',
    title: 'Caixa Blindada',
    x: 3300,
    y: 752,
    seed: 23003,
    tableId: 'rare_crate',
    guaranteed: [{ defId: 'mod_suppressor' }],
  },
  {
    id: 'crate_rare_2',
    title: 'Caixa Blindada',
    x: 3400,
    y: 1968,
    seed: 23004,
    tableId: 'rare_crate',
    guaranteed: [{ defId: 'item_medkit' }],
  },
] as const satisfies readonly ContainerDefinition[];

/**
 * Porta estrutural para a mochila real (v0.3.2, E6).
 *
 * O WP1 implementa estes métodos no `InventorySystem`; o Container os consome
 * por esta interface local para não importar `src/game/systems/**` (o contrato
 * é congelado e os WPs da Onda 1 são disjuntos). O `swapBackpackGrid` publica
 * `inventory:state` no commit normal; o handler só publica `container:state`.
 */
/**
 * Resultado aditivo das transações Caixa ↔ Equipamento (P5.7): em sucesso
 * devolve a grade final da caixa (o inventário já foi commitado); em falha
 * devolve o toast claro e NADA foi mutado em caixa/inventário.
 */
export type ContainerTransferResult =
  | { readonly ok: true; readonly grid: InventoryGrid }
  | {
      readonly ok: false;
      readonly tone: ToastPayload['tone'];
      readonly message: string;
    };

export interface BackpackGridPort {
  /** Cópia da grade da mochila (o Container nunca muta esta referência). */
  getBackpackGrid(): InventoryGrid;
  /**
   * Substituição atômica validada; `false` mantém a grade anterior. Em
   * sucesso o WP1 publica `inventory:state` (o handler não republica).
   */
  swapBackpackGrid(next: InventoryGrid): boolean;
  /**
   * Conteúdo do cinto equipado (v0.3.2), ou `null` sem cinto. Opcional para
   * consumidores antigos; o `InventorySystem` do WP1 já o expõe.
   */
  getBeltGrid?(): InventoryGrid | null;
  /** P5.5: teto efetivo total (base + cinto + mochila + talento, × 1,2). */
  getMaxCarryLimitKg?(): number;
  /**
   * P5.3: peso do equipamento vestido (armas/mods, armadura, capacete, cinto
   * e mochila). Opcional para consumidores/mocks antigos (ausente = 0).
   */
  getEquippedWeightKg?(): number;
  /**
   * P5.4/BUG #1: auto-equipa uma arma de container no primeiro slot livre
   * quando ela não cabe na mochila (peso/espaço validados pelo inventário).
   * Opcional para consumidores/mocks antigos.
   */
  tryEquipWeaponFromLoot?(instance: ItemInstance): boolean;
  /**
   * P5.7: equipa item da grade da caixa no slot indicado, devolvendo o
   * substituído para a caixa (ou mochila fallback) atomicamente. O método
   * NÃO publica `container:state`; o Container aplica `result.grid` e publica.
   */
  equipFromContainer?(
    containerGrid: InventoryGrid,
    instanceId: string,
    target: {
      readonly weaponSlot?: WeaponSlotIndex;
      readonly equipmentSlot?: EquipmentSlotId;
    },
  ): ContainerTransferResult;
  /**
   * P5.7: desequipa arma/equipamento do operador direto para a grade da
   * caixa (célula exata ou autoPlace), atomicamente. O Container aplica
   * `result.grid` e publica `container:state`.
   */
  unequipToContainer?(
    containerGrid: InventoryGrid,
    request: GameEventMap['cmd:unequipToContainer'],
  ): ContainerTransferResult;
  /**
   * P5.8/WP1: `true` quando há mochila equipada. Opcional para mocks/portas
   * antigas; quando ausente o Container assume `true` (comportamento legado).
   */
  hasEquippedBackpack?(): boolean;
  /**
   * P5.8/WP1: `true` quando o slot de equipamento informado está vazio.
   * Opcional para mocks/portas antigas (ausente = não tenta auto-equip).
   */
  hasFreeEquipmentSlot?(slot: EquipmentSlotId): boolean;
  /**
   * P5.8/WP1: primeiro slot de arma livre (`0`/`1`) ou `null` se ambos estão
   * ocupados. Opcional para mocks/portas antigas (ausente = sem slot livre).
   */
  getFreeWeaponSlot?(): WeaponSlotIndex | null;
}

/** Detecta a porta de mochila em um `InventoryPort` (o InventorySystem real). */
function detectBackpackGridPort(value: unknown): BackpackGridPort | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as {
    getBackpackGrid?: unknown;
    swapBackpackGrid?: unknown;
  };

  if (
    typeof candidate.getBackpackGrid !== 'function' ||
    typeof candidate.swapBackpackGrid !== 'function'
  ) {
    return null;
  }

  return candidate as unknown as BackpackGridPort;
}

const EQUIP_SLOTS: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
  'stock',
];

function cloneInstance(instance: ItemInstance): ItemInstance {
  const clone: ItemInstance = {
    instanceId: instance.instanceId,
    defId: instance.defId,
    quantity: instance.quantity,
    ...(instance.durability !== undefined ? { durability: instance.durability } : {}),
    ...(typeof instance.ammoInMagazine === 'number'
      ? { ammoInMagazine: instance.ammoInMagazine }
      : {}),
  };

  if (instance.mods) {
    const mods: Partial<Record<EquipSlot, ItemInstance>> = {};
    for (const slot of EQUIP_SLOTS) {
      const mod = instance.mods[slot];
      if (mod) {
        mods[slot] = cloneInstance(mod);
      }
    }
    clone.mods = mods;
  }

  return clone;
}

function cloneGrid(grid: InventoryGrid): InventoryGrid {
  return {
    width: grid.width,
    height: grid.height,
    items: grid.items.map((entry): GridItem => ({
      instance: cloneInstance(entry.instance),
      x: entry.x,
      y: entry.y,
    })),
  };
}

/**
 * Texto de toast para cada `reason` estável de `containerMath`.
 * Fallback sem porta: base 14 kg × 1,2 = 16,8 kg.
 */
function transferFailureMessage(
  reason: string | undefined,
  direction: 'toBackpack' | 'toContainer',
  maxCarryLimitKg: number = NO_BACKPACK_CARRY_CAPACITY_KG * MAX_WEIGHT_RATIO,
): string {
  switch (reason) {
    case 'item-ausente':
      return direction === 'toBackpack'
        ? 'Item não encontrado na caixa.'
        : 'Item não encontrado na mochila.';
    case 'peso-excedido':
      return `Peso máximo da mochila excedido (${maxCarryLimitKg} kg).`;
    case 'destino-ocupado':
      return 'Destino ocupado: o item não cabe na troca.';
    case 'sem-espaco':
      return direction === 'toBackpack'
        ? 'Sem espaço na mochila.'
        : 'Sem espaço na caixa.';
    default:
      return 'Transferência não realizada.';
  }
}

function guaranteeEntry(guarantee: ContainerGuarantee): LootEntry {
  return {
    defId: guarantee.defId,
    min: guarantee.min ?? 1,
    max: guarantee.max ?? 1,
    weight: 0,
  };
}

/** Compõe a tabela canônica com os garantidos específicos do container. */
function buildContainerTable(definition: ContainerDefinition): LootTable {
  const base = getLootTable(definition.tableId);
  if (!base) {
    throw new Error(
      `Container "${definition.id}": tabela de loot "${definition.tableId}" desconhecida.`,
    );
  }

  const guaranteed: LootEntry[] = [
    ...(base.guaranteed ?? []),
    ...(definition.guaranteed ?? []).map(guaranteeEntry),
  ];

  return {
    id: base.id,
    rolls: base.rolls,
    entries: base.entries,
    guaranteed,
  };
}

/**
 * Gera o conteúdo determinístico do container.
 *
 * Cada rolagem vira uma instância própria (sem fundir pilhas) e é posicionada
 * por `autoPlace` na grade do painel. A ordem é a mesma de `rollLootTable`:
 * rolagens ponderadas primeiro, garantidos no fim.
 */
export function createContainerContent(definition: ContainerDefinition): InventoryGrid {
  const table = buildContainerTable(definition);
  const rolled: readonly LootRoll[] = rollLootTable(table, mulberry32(definition.seed));
  const rolls = applyVaultLootFloor(rolled, definition.isVaultRoom === true);
  const grid: InventoryGrid = {
    width: definition.grid?.w ?? CONTAINER_GRID.w,
    height: definition.grid?.h ?? CONTAINER_GRID.h,
    items: [],
  };

  // BUG #8: a seed base36 entra no instanceId além da sequência, evitando
  // colisão entre itens de containers de runs diferentes.
  const seedTag = (definition.seed >>> 0).toString(36);
  let sequence = 1;
  for (const roll of rolls) {
    const instance: ItemInstance = {
      instanceId: `${definition.id}-${seedTag}-${sequence.toString().padStart(2, '0')}`,
      defId: roll.defId,
      quantity: roll.quantity,
    };
    sequence += 1;

    const placement = autoPlace(grid, instance);
    if (!placement) {
      throw new Error(`Container "${definition.id}": grade de conteúdo sem espaço.`);
    }

    placeItem(grid, instance, placement.x, placement.y);
  }

  return grid;
}

/**
 * Núcleo lógico do container, sem Phaser.
 *
 * `open`/`close` controlam apenas se o saque é permitido; publicar
 * `container:state` é responsabilidade da entidade `Container`.
 */
export class ContainerLoot {
  private readonly definition: ContainerDefinition;
  private grid: InventoryGrid;
  private opened = false;
  private factionLooted = false;

  constructor(definition: ContainerDefinition) {
    this.definition = definition;
    this.grid = createContainerContent(definition);
  }

  get id(): string {
    return this.definition.id;
  }

  get title(): string {
    return this.definition.title;
  }

  get isOpen(): boolean {
    return this.opened;
  }

  get content(): readonly GridItem[] {
    return this.grid.items;
  }

  /** WP2.2: marcado quando a facção humana saqueia este container. */
  get isLootedByFaction(): boolean {
    return this.factionLooted;
  }

  /** Conteúdo restante como rolagens (leitura para a IA). */
  peekRolls(): LootRoll[] {
    return this.grid.items.map((entry) => ({
      defId: entry.instance.defId,
      quantity: entry.instance.quantity,
    }));
  }

  /**
   * WP2.2: retira até `maxItems` entradas do container para uma facção.
   * Determinístico (ordem da grade); nunca duplica loot já retirado.
   */
  takeItemsForFaction(maxItems: number): LootRoll[] {
    const limit = Number.isFinite(maxItems) ? Math.max(0, Math.floor(maxItems)) : 0;
    if (limit <= 0 || this.grid.items.length === 0) {
      return [];
    }
    const takenEntries = this.grid.items.slice(0, limit);
    this.grid.items = this.grid.items.slice(limit);
    this.factionLooted = true;
    return takenEntries.map((entry) => ({
      defId: entry.instance.defId,
      quantity: entry.instance.quantity,
    }));
  }

  toUiState(): ContainerUiState {
    return {
      id: this.definition.id,
      title: this.definition.title,
      grid: {
        width: this.grid.width,
        height: this.grid.height,
        items: [...this.grid.items],
      },
    };
  }

  open(): boolean {
    if (this.opened) {
      return false;
    }

    this.opened = true;
    return true;
  }

  close(): boolean {
    if (!this.opened) {
      return false;
    }

    this.opened = false;
    return true;
  }

  /** Restaura o conteúdo determinístico e fecha (reset da sala). */
  reset(): void {
    this.opened = false;
    this.factionLooted = false;
    this.grid = createContainerContent(this.definition);
  }

  /**
   * Cópia profunda do conteúdo para uma simulação atômica de transferência.
   * O chamador pode mutar a cópia livremente; nada muda até `replaceContent`.
   */
  gridSnapshot(): InventoryGrid {
    return cloneGrid(this.grid);
  }

  /**
   * Substitui o conteúdo por uma grade já validada (transferência atômica
   * container ↔ mochila). A entidade `Container` publica `container:state`
   * depois; o núcleo não conhece o Event Bus.
   */
  replaceContent(next: InventoryGrid): void {
    this.grid = cloneGrid(next);
  }
}

export interface ContainerOptions {
  readonly inventory: InventoryPort;
  /**
   * Cena para criar visual/corpo estático. Sem cena, a entidade continua
   * funcional (comandos/loot) e é usada assim nos testes.
   */
  readonly scene?: Phaser.Scene;
  /**
   * Catálogo injetado (testes/hospedeiros). Por padrão a cena resolve via
   * `getGameBootContext(scene)` — nenhuma cena precisa mudar.
   */
  readonly catalog?: AssetCatalog;
  /**
   * @deprecated Use `ContainerDefinition.textureKey` (WP4.9). Mantido apenas
   * para compatibilidade com cenas antigas: é usado quando a definição não
   * traz chave própria. Uma definição temática SEMPRE prevalece (as cenas
   * legadas passam `crateTextureKey: 'prop_crate'`).
   */
  readonly crateTextureKey?: string;
  /**
   * Caixa passável por personagens (default `true`): não cria corpo Arcade,
   * então nada colide com ela. `false` cria o corpo estático 48×48 para quem
   * precisar de cobertura física no futuro — as cenas atuais não usam.
   */
  readonly passable?: boolean;
  /** Override de toast (testes); padrão publica `ui:toast` no GameBus. */
  readonly onToast?: (payload: ToastPayload) => void;
  /**
   * Porta da mochila real (v0.3.2, E6). Default: detecta
   * `getBackpackGrid`/`swapBackpackGrid` no `inventory` recebido (o
   * `InventorySystem` do WP1). Sem a porta, `cmd:moveContainerItem` falha
   * com toast e não muta nada.
   */
  readonly backpack?: BackpackGridPort;
}

type ContainerVisual = Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle;

/**
 * Container interativo: AABB 48×48, conteúdo determinístico e comandos
 * `cmd:moveContainerItem` (bidirecional, E6) e `cmd:closeContainer`. Os
 * antigos `cmd:takeLoot`/`cmd:takeAllLoot` não têm handler (fluxo removido).
 * Passável por personagens por padrão (sem corpo Arcade).
 */
export class Container implements Interactable {
  readonly definition: ContainerDefinition;
  readonly loot: ContainerLoot;
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };

  private readonly scene: Phaser.Scene | null;
  private readonly onToast: (payload: ToastPayload) => void;
  private readonly backpackPort: BackpackGridPort | null;
  private readonly passable: boolean;
  private readonly unsubscribers: Array<() => void> = [];
  private visual: ContainerVisual | null = null;
  private decoration: Phaser.GameObjects.Graphics | null = null;
  private factionLootMarker: Phaser.GameObjects.Graphics | null = null;
  private destroyed = false;

  constructor(definition: ContainerDefinition, options: ContainerOptions) {
    this.definition = definition;
    this.bounds = {
      x: definition.x,
      y: definition.y,
      width: CONTAINER_SIZE,
      height: CONTAINER_SIZE,
    };

    this.onToast =
      options.onToast ??
      ((payload: ToastPayload): void => {
        gameBus.emit('ui:toast', payload);
      });

    this.scene = options.scene ?? null;
    this.loot = new ContainerLoot(definition);
    this.backpackPort =
      options.backpack ?? detectBackpackGridPort(options.inventory);
    this.passable = options.passable ?? true;

    if (options.scene) {
      const profileTextureKey =
        definition.profileId !== undefined
          ? LOOT_CRATE_PROFILES[definition.profileId].textureKey
          : undefined;
      this.createView(
        options.scene,
        definition.textureKey ??
          profileTextureKey ??
          options.crateTextureKey ??
          LOOT_CRATE_PROFILES.common.textureKey,
        this.passable,
        options.catalog ?? resolveBootCatalog(options.scene),
      );
    }

    this.unsubscribers.push(
      gameBus.on('cmd:moveContainerItem', (payload) => {
        // Sem containerId no contrato: só o container ABERTO responde.
        if (this.destroyed || !this.isOpen) {
          return;
        }
        this.moveContainerItem(
          payload.direction,
          payload.instanceId,
          payload.x,
          payload.y,
        );
      }),
      gameBus.on('cmd:closeContainer', () => {
        if (this.destroyed || !this.isOpen) {
          return;
        }
        this.close();
      }),
      // P5.7: Caixa ↔ EquipmentStrip. Só a caixa aberta responde e orquestra
      // a transação pelo contrato opcional de `BackpackGridPort`.
      gameBus.on('cmd:equipFromContainer', (payload) => {
        if (this.destroyed || !this.isOpen) {
          return;
        }
        this.equipFromContainer(
          payload?.instanceId,
          payload?.weaponSlot,
          payload?.equipmentSlot,
        );
      }),
      gameBus.on('cmd:unequipToContainer', (payload) => {
        if (this.destroyed || !this.isOpen) {
          return;
        }
        this.unequipToContainer(payload);
      }),
    );
  }

  get id(): string {
    return this.definition.id;
  }

  get isOpen(): boolean {
    return this.loot.isOpen;
  }

  get interactionId(): string {
    return this.definition.id;
  }

  get interactionKind(): 'container' {
    return 'container';
  }

  get interactionPoint(): Vec2 {
    return {
      x: this.bounds.x + CONTAINER_SIZE / 2,
      y: this.bounds.y + CONTAINER_SIZE / 2,
    };
  }

  get interactionPrompt(): string {
    const action = this.isOpen ? 'FECHAR' : 'ABRIR';
    return `${action} ${this.definition.title.toUpperCase()} [E]`;
  }

  get interactionEnabled(): boolean {
    return !this.destroyed;
  }

  /**
   * Objeto com o corpo estático, ou `null` na caixa passável (default).
   * Nenhuma cena atual registra collider com containers; o AABB para
   * projéteis/grapple vem de `bounds`, não do corpo.
   */
  get physicalObject(): Phaser.GameObjects.GameObject | null {
    return this.passable ? null : this.visual;
  }

  interact(): void {
    if (this.isOpen) {
      this.close();
    } else {
      this.open();
    }
  }

  openInteraction(): void {
    this.open();
  }

  closeInteraction(): void {
    this.close();
  }

  open(): boolean {
    if (this.destroyed || !this.loot.open()) {
      return false;
    }

    this.publish();
    return true;
  }

  close(): boolean {
    if (this.destroyed || !this.loot.close()) {
      return false;
    }

    gameBus.publishContainer(null);
    return true;
  }

  /**
   * Transfere (ou troca) um item entre o container ABERTO e a mochila.
   *
   * A simulação roda em cópias das duas grades; só depois de o
   * `swapBackpackGrid` da mochila aceitar a grade final o conteúdo do
   * container é substituído. Em qualquer falha nenhuma das duas grades muda e
   * um toast com o motivo traduzido é publicado. O teto de peso de
   * `toBackpack` desconta o conteúdo do cinto, espelhando a validação do WP1.
   */
  moveContainerItem(
    direction: 'toBackpack' | 'toContainer',
    instanceId: string,
    x?: number,
    y?: number,
  ): MoveOrSwapResult {
    if (this.destroyed || !this.isOpen) {
      return { ok: false, reason: 'container-fechado' };
    }

    const port = this.backpackPort;
    if (!port) {
      this.toast('error', 'Mochila indisponível para transferência.');
      return { ok: false, reason: 'mochila-indisponivel' };
    }

    // Grades de trabalho: o conteúdo do container e a mochila nunca são
    // mutados antes do commit (o swap do WP1 valida a grade final).
    const containerGrid = this.loot.gridSnapshot();

    // P5.8/WP1: antes de qualquer transferência para a mochila, equipamento
    // com slot correspondente vazio (ou arma com slot livre quando não há
    // mochila) é equipado diretamente da caixa; sem mochila e sem slot livre,
    // recusa sem mutar o container (nunca usa a grade fantasma).
    if (direction === 'toBackpack') {
      const autoEquipResult = this.tryAutoEquipMove(
        port,
        containerGrid,
        instanceId,
      );
      if (autoEquipResult) {
        return autoEquipResult;
      }
    }

    const backpackGrid = cloneGrid(port.getBackpackGrid());

    // O WP1 revalida com mochila + CINTO. Espelhamos o mesmo teto aqui
    // descontando o peso do cinto para que a recusa chegue como
    // 'peso-excedido' (toast preciso) em vez de 'mochila-recusou'.
    const beltGrid = port.getBeltGrid?.() ?? null;
    const beltWeightKg = beltGrid ? sumGridWeight(beltGrid, ITEM_DEFS) : 0;
    const maxCarryLimitKg =
      port.getMaxCarryLimitKg?.() ??
      // Fallback sem porta: base 14 kg × 1,2 = 16,8 kg.
      NO_BACKPACK_CARRY_CAPACITY_KG * MAX_WEIGHT_RATIO;
    const rawEquippedWeightKg = port.getEquippedWeightKg?.() ?? 0;
    const equippedWeightKg =
      Number.isFinite(rawEquippedWeightKg) && rawEquippedWeightKg > 0
        ? rawEquippedWeightKg
        : 0;
    const backpackWeightLimitKg = Math.max(
      0,
      maxCarryLimitKg - beltWeightKg - equippedWeightKg,
    );

    const result =
      direction === 'toBackpack'
        ? moveOrSwapBetweenGrids({
            from: containerGrid,
            to: backpackGrid,
            instanceId,
            x,
            y,
            toMaxWeightKg: backpackWeightLimitKg,
          })
        : moveOrSwapBetweenGrids({
            from: backpackGrid,
            to: containerGrid,
            instanceId,
            x,
            y,
          });

    if (!result.ok) {
      // P5.4/BUG #1: arma que não cabe na mochila pode auto-equipar em slot
      // livre (ex.: Shotgun 4×2 com Pochete 3×3). O container só é mutado
      // depois do sucesso do inventário.
      if (
        direction === 'toBackpack' &&
        typeof port.tryEquipWeaponFromLoot === 'function'
      ) {
        const source = containerGrid.items.find(
          (item) => item.instance.instanceId === instanceId,
        );
        if (
          source &&
          ITEM_DEFS[source.instance.defId]?.category === 'weapon' &&
          port.tryEquipWeaponFromLoot(cloneInstance(source.instance))
        ) {
          removeItem(containerGrid, instanceId);
          this.loot.replaceContent(containerGrid);
          this.publish();
          return { ok: true };
        }
      }

      this.toast(
        'warning',
        transferFailureMessage(result.reason, direction, maxCarryLimitKg),
      );
      return result;
    }

    if (!port.swapBackpackGrid(backpackGrid)) {
      this.toast(
        'warning',
        direction === 'toBackpack'
          ? 'A mochila recusou o item.'
          : 'A mochila recusou a troca.',
      );
      return { ok: false, reason: 'mochila-recusou' };
    }

    this.loot.replaceContent(containerGrid);
    this.publish();

    return { ok: true };
  }

  /**
   * P5.8/WP1: decide se `toBackpack` deve virar auto-equip (equipamento com
   * slot vazio, ou arma/equipamento com slot livre quando não há mochila) ou
   * ser recusado com toast claro sem tocar no container. Devolve `null` para
   * seguir o fluxo normal de transferência para a mochila.
   */
  private tryAutoEquipMove(
    port: BackpackGridPort,
    containerGrid: InventoryGrid,
    instanceId: string,
  ): MoveOrSwapResult | null {
    const source = containerGrid.items.find(
      (item) => item.instance.instanceId === instanceId,
    );
    if (!source) {
      return null;
    }

    const def = ITEM_DEFS[source.instance.defId];
    if (!def) {
      return null;
    }

    const hasBackpack =
      typeof port.hasEquippedBackpack === 'function'
        ? port.hasEquippedBackpack()
        : true;
    const canEquip = typeof port.equipFromContainer === 'function';

    if (def.category === 'equipment' && def.equipment && canEquip) {
      const slot = def.equipment.slot;
      const slotFree =
        typeof port.hasFreeEquipmentSlot === 'function'
          ? port.hasFreeEquipmentSlot(slot)
          : false;
      if (slotFree) {
        return this.equipFromContainer(instanceId, undefined, slot)
          ? { ok: true }
          : { ok: false, reason: 'equipamento-recusado' };
      }
    }

    if (!hasBackpack) {
      if (def.category === 'weapon' && canEquip) {
        const weaponSlot =
          typeof port.getFreeWeaponSlot === 'function'
            ? port.getFreeWeaponSlot()
            : null;
        if (weaponSlot !== null && weaponSlot !== undefined) {
          return this.equipFromContainer(instanceId, weaponSlot, undefined)
            ? { ok: true }
            : { ok: false, reason: 'arma-recusada' };
        }
      }

      this.toast('warning', 'Equipe uma mochila antes de guardar itens.');
      return { ok: false, reason: 'sem-mochila' };
    }

    return null;
  }

  /**
   * P5.7: equipa direto da caixa aberta no slot de arma/equipamento indicado.
   * A validação/mutação atômica vive no `InventorySystem` (porta opcional);
   * o Container só aplica a grade final devolvida e publica `container:state`
   * (o inventário já republicou `inventory:state` no commit). Em falha nada
   * muda e o toast claro usa o `onToast` do Container.
   */
  equipFromContainer(
    instanceId: string,
    weaponSlot?: WeaponSlotIndex,
    equipmentSlot?: EquipmentSlotId,
  ): boolean {
    if (this.destroyed || !this.isOpen) {
      return false;
    }

    const port = this.backpackPort;
    if (!port || typeof port.equipFromContainer !== 'function') {
      this.toast('error', 'Inventário indisponível para equipar da caixa.');
      return false;
    }

    if (typeof instanceId !== 'string' || instanceId.length === 0) {
      this.toast('error', 'Item não encontrado na caixa.');
      return false;
    }

    const result = port.equipFromContainer(
      this.loot.gridSnapshot(),
      instanceId,
      { weaponSlot, equipmentSlot },
    );
    if (!result.ok) {
      this.toast(result.tone, result.message);
      return false;
    }

    this.loot.replaceContent(result.grid);
    this.publish();
    return true;
  }

  /**
   * P5.7: desequipa arma/equipamento do operador direto para a caixa aberta,
   * na célula `x`/`y` ou autoPlace. Mesmo contrato atômico de
   * `equipFromContainer`; publica `container:state` após o commit do
   * inventário e faz toast de falha sem mutar nenhum dos dois lados.
   */
  unequipToContainer(payload: GameEventMap['cmd:unequipToContainer']): boolean {
    if (this.destroyed || !this.isOpen) {
      return false;
    }

    const port = this.backpackPort;
    if (!port || typeof port.unequipToContainer !== 'function') {
      this.toast('error', 'Inventário indisponível para desequipar na caixa.');
      return false;
    }

    if (!payload || typeof payload !== 'object') {
      this.toast('error', 'Pedido de desequipamento inválido.');
      return false;
    }

    const result = port.unequipToContainer(
      this.loot.gridSnapshot(),
      payload,
    );
    if (!result.ok) {
      this.toast(result.tone, result.message);
      return false;
    }

    this.loot.replaceContent(result.grid);
    this.publish();
    return true;
  }

  /** WP2.2: rolagens restantes no container (para a IA de looting). */
  getLootRolls(): LootRoll[] {
    return this.loot.peekRolls();
  }

  getRemainingLootCount(): number {
    return this.loot.content.length;
  }

  isLootedByFaction(): boolean {
    return this.loot.isLootedByFaction;
  }

  /**
   * WP2.2: saque autônomo por facção humana. Marca o container como aberto
   * visualmente (sem publicar `container:state`, que abriria o overlay do
   * jogador) e não duplica itens em chamadas seguintes.
   */
  takeLootForFaction(
    maxItems: number,
  ): { readonly taken: LootRoll[]; readonly remaining: number } {
    if (this.destroyed) {
      return { taken: [], remaining: 0 };
    }
    const taken = this.loot.takeItemsForFaction(maxItems);
    if (taken.length > 0 || this.loot.isLootedByFaction) {
      this.markFactionLootedView();
    }
    return { taken, remaining: this.loot.content.length };
  }

  private markFactionLootedView(): void {
    if (!this.scene || this.factionLootMarker) {
      return;
    }
    const centerX = this.bounds.x + CONTAINER_SIZE / 2;
    const centerY = this.bounds.y + CONTAINER_SIZE / 2;
    const marker = this.scene.add.graphics().setDepth(2.65).setAlpha(0.8);
    marker.lineStyle(2, 0x0b100e, 0.75);
    marker.strokeRect(this.bounds.x + 5, this.bounds.y + 5, CONTAINER_SIZE - 10, CONTAINER_SIZE - 10);
    marker.lineStyle(2, 0xe06c5a, 0.65);
    marker.lineBetween(this.bounds.x + 14, this.bounds.y + 14, centerX + 10, centerY + 10);
    marker.lineBetween(this.bounds.x + CONTAINER_SIZE - 14, this.bounds.y + 14, centerX - 10, centerY + 10);
    marker.fillStyle(0xe06c5a, 0.5);
    marker.fillCircle(centerX, centerY, 3);
    this.factionLootMarker = marker;
  }

  /** Restaura conteúdo/estado fechado; usado pelo reset da sala. */
  reset(): void {
    const wasOpen = this.isOpen;
    this.loot.reset();
    this.factionLootMarker?.destroy();
    this.factionLootMarker = null;
    if (wasOpen) {
      gameBus.publishContainer(null);
    }
  }

  /**
   * Alpha do Fog of War. Containers descobertos que saem do cone ficam em
   * `0.35` como memória tática da sala; abaixo de `0.02` o visual some.
   */
  setFogAlpha(alpha: number): void {
    const clamped = Number.isFinite(alpha)
      ? Math.max(0, Math.min(1, alpha))
      : 0;
    const visible = clamped > 0.02;
    this.visual?.setAlpha(clamped).setVisible(visible);
    this.decoration?.setAlpha(clamped).setVisible(visible);
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers.length = 0;

    if (this.isOpen) {
      this.loot.close();
      gameBus.publishContainer(null);
    }

    this.visual?.destroy();
    this.visual = null;
    this.decoration?.destroy();
    this.decoration = null;
    this.factionLootMarker?.destroy();
    this.factionLootMarker = null;
  }

  private publish(): void {
    gameBus.publishContainer(this.loot.toUiState());
  }

  private toast(tone: ToastPayload['tone'], message: string): void {
    this.onToast({ tone, message });
  }

  private createView(
    scene: Phaser.Scene,
    textureKey: string,
    passable: boolean,
    catalog: AssetCatalog | null,
  ): void {
    const centerX = this.bounds.x + CONTAINER_SIZE / 2;
    const centerY = this.bounds.y + CONTAINER_SIZE / 2;

    // Nenhuma chave solta é carregada: a entrada do catálogo é a fonte de
    // verdade para pivot, dimensão lógica e densidade do PNG.
    const entry = textureKey !== '' ? (catalog?.assets[textureKey] ?? null) : null;
    const hasTexture = entry !== null && scene.textures.exists(textureKey);
    let visual: ContainerVisual;
    if (entry && hasTexture) {
      const frame = crateSpriteFrame(scene, entry);
      const base = crateBasePoint(this.bounds);
      visual = scene.add
        .image(base.x, base.y, textureKey)
        .setOrigin(frame.origin.x, frame.origin.y)
        .setScale(frame.scale.x, frame.scale.y);
    } else {
      const rectangle = scene.add.rectangle(
        centerX,
        centerY,
        CONTAINER_SIZE,
        CONTAINER_SIZE,
        crateFallbackColor(entry),
        1,
      );
      rectangle.setStrokeStyle(2, 0x7d8a80, 0.9);
      visual = rectangle;
    }

    visual.setDepth(2);

    // Corpo estático só no opt-in `passable: false`. Sem corpo, o container
    // não colide com nada e o AABB de `bounds` fica fora de `solids`.
    if (!passable) {
      scene.physics.add.existing(visual, true);

      const body = visual.body as Phaser.Physics.Arcade.StaticBody;
      body.setSize(CONTAINER_SIZE, CONTAINER_SIZE);
      body.updateFromGameObject();
    }

    this.visual = visual;
    this.decoration = null;

    // Com a arte HD 3× presente, a caixa fica LIMPA: o overlay procedural
    // legado (moldura cinza + rebites) só existe no fallback geométrico. Isso
    // também evita o antigo descompasso do decoration (sem fade) no FoW.
    if (hasTexture) {
      return;
    }

    const decoration = scene.add.graphics().setDepth(2.5);
    decoration.lineStyle(2, 0x0b100e, 0.6);
    decoration.strokeRect(
      this.bounds.x + 3,
      this.bounds.y + 3,
      CONTAINER_SIZE - 6,
      CONTAINER_SIZE - 6,
    );
    decoration.lineStyle(1, 0x9fb0a4, 0.35);
    decoration.lineBetween(
      this.bounds.x + 10,
      this.bounds.y + CONTAINER_SIZE / 2,
      this.bounds.x + CONTAINER_SIZE - 10,
      this.bounds.y + CONTAINER_SIZE / 2,
    );
    decoration.fillStyle(0x9fb0a4, 0.7);
    for (const [offsetX, offsetY] of [
      [7, 7],
      [41, 7],
      [7, 41],
      [41, 41],
    ] as const) {
      decoration.fillCircle(
        this.bounds.x + offsetX,
        this.bounds.y + offsetY,
        1.5,
      );
    }
    this.decoration = decoration;
  }
}
