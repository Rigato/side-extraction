/**
 * Container de loot do mundo.
 *
 * O núcleo (`ContainerLoot`) é puro e testável em Node: gera o conteúdo com a
 * tabela de loot + seed própria, controla aberto/fechado e move itens para a
 * mochila via `InventoryPort`. A entidade `Container` adiciona o visual, o
 * AABB 48×48 e o tratamento dos comandos do React no Event Bus.
 *
 * v0.3.1: a caixa é **passável** por padrão — não cria corpo Arcade e não
 * bloqueia o movimento de personagens (um corredor de 2 blocos com caixa
 * precisa manter a passagem). O AABB (`bounds`) continua valendo para as
 * listas de sólidos da cena (projéteis/grapple) e para a interação `E`.
 * `passable: false` restaura o corpo estático para usos futuros de cobertura.
 *
 * O visual usa a textura `prop_crate` quando ela existe na cena; caso
 * contrário, desenha um retângulo procedural (sem PNG novo).
 */
import type Phaser from 'phaser';
import type { ToastPayload } from '../../shared/events';
import { gameBus } from '../../shared/gameBus';
import {
  autoPlace,
  findItem,
  placeItem,
  removeItem,
} from '../../shared/inventoryMath';
import {
  getItemDef,
  type GridItem,
  type GridSize,
  type InventoryGrid,
  type ItemId,
  type ItemInstance,
} from '../../shared/items';
import {
  getLootTable,
  rollLootTable,
  type LootEntry,
  type LootRoll,
  type LootTable,
  type LootTableId,
} from '../../shared/loot';
import type { InventoryPort } from '../../shared/ports';
import { mulberry32 } from '../../shared/rng';
import type { ContainerUiState, Vec2 } from '../../shared/state';
import type { Interactable } from '../systems/InteractionSystem';

/**
 * AABB do container no mundo, em px. Independe do corpo Arcade: é a fonte de
 * `bounds`/interação e o retângulo que as cenas empilham em `solids`.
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

export type ContainerTakeStatus = 'ok' | 'missing' | 'full' | 'closed';

export interface ContainerTakeResult {
  readonly status: ContainerTakeStatus;
  readonly item: ItemInstance | null;
}

export interface ContainerTakeAllResult {
  readonly status: 'ok' | 'closed';
  readonly taken: number;
  readonly failed: number;
  readonly remaining: number;
}

export interface ContainerLootOptions {
  /** Recebe avisos de mochila cheia; o Container liga isso ao `ui:toast`. */
  readonly onToast?: (payload: ToastPayload) => void;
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

function itemDisplayName(defId: ItemId): string {
  return getItemDef(defId)?.name ?? defId;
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
  const rolls: readonly LootRoll[] = rollLootTable(table, mulberry32(definition.seed));
  const grid: InventoryGrid = {
    width: definition.grid?.w ?? CONTAINER_GRID.w,
    height: definition.grid?.h ?? CONTAINER_GRID.h,
    items: [],
  };

  let sequence = 1;
  for (const roll of rolls) {
    const instance: ItemInstance = {
      instanceId: `${definition.id}-${sequence.toString().padStart(2, '0')}`,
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
  private readonly onToast: (payload: ToastPayload) => void;
  private grid: InventoryGrid;
  private opened = false;

  constructor(definition: ContainerDefinition, options: ContainerLootOptions = {}) {
    this.definition = definition;
    this.onToast = options.onToast ?? (() => undefined);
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
    this.grid = createContainerContent(this.definition);
  }

  take(instanceId: string, inventory: InventoryPort): ContainerTakeResult {
    if (!this.opened) {
      return { status: 'closed', item: null };
    }

    const entry = findItem(this.grid, instanceId);
    if (!entry) {
      return { status: 'missing', item: null };
    }

    const item = entry.instance;
    if (!inventory.addLoot(item.defId, item.quantity)) {
      this.onToast({
        tone: 'warning',
        message: `Sem espaço na mochila para ${itemDisplayName(item.defId)} ×${item.quantity}.`,
      });
      return { status: 'full', item };
    }

    removeItem(this.grid, instanceId);
    return { status: 'ok', item };
  }

  takeAll(inventory: InventoryPort): ContainerTakeAllResult {
    if (!this.opened) {
      return {
        status: 'closed',
        taken: 0,
        failed: 0,
        remaining: this.grid.items.length,
      };
    }

    const snapshot = [...this.grid.items];
    let taken = 0;
    let failed = 0;

    for (const entry of snapshot) {
      const item = entry.instance;
      if (inventory.addLoot(item.defId, item.quantity)) {
        removeItem(this.grid, item.instanceId);
        taken += 1;
      } else {
        failed += 1;
      }
    }

    if (failed > 0) {
      this.onToast({
        tone: 'warning',
        message:
          failed === 1
            ? 'Sem espaço na mochila: 1 item permaneceu no container.'
            : `Sem espaço na mochila: ${failed} itens permaneceram no container.`,
      });
    }

    return {
      status: 'ok',
      taken,
      failed,
      remaining: this.grid.items.length,
    };
  }
}

export interface ContainerOptions {
  readonly inventory: InventoryPort;
  /**
   * Cena para criar visual/corpo estático. Sem cena, a entidade continua
   * funcional (comandos/loot) e é usada assim nos testes.
   */
  readonly scene?: Phaser.Scene;
  readonly crateTextureKey?: string;
  /**
   * Caixa passável por personagens (default `true`): não cria corpo Arcade,
   * então nada colide com ela. `false` cria o corpo estático 48×48 para quem
   * precisar de cobertura física no futuro — as cenas atuais não usam.
   */
  readonly passable?: boolean;
  /** Override de toast (testes); padrão publica `ui:toast` no GameBus. */
  readonly onToast?: (payload: ToastPayload) => void;
}

type ContainerVisual = Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle;

/**
 * Container interativo: AABB 48×48, conteúdo determinístico e comandos
 * `cmd:takeLoot`, `cmd:takeAllLoot` e `cmd:closeContainer`. Passável por
 * personagens por padrão (sem corpo Arcade).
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

  private readonly inventory: InventoryPort;
  private readonly passable: boolean;
  private readonly unsubscribers: Array<() => void> = [];
  private visual: ContainerVisual | null = null;
  private decoration: Phaser.GameObjects.Graphics | null = null;
  private destroyed = false;

  constructor(definition: ContainerDefinition, options: ContainerOptions) {
    this.definition = definition;
    this.inventory = options.inventory;
    this.bounds = {
      x: definition.x,
      y: definition.y,
      width: CONTAINER_SIZE,
      height: CONTAINER_SIZE,
    };

    const toast =
      options.onToast ??
      ((payload: ToastPayload): void => {
        gameBus.emit('ui:toast', payload);
      });

    this.loot = new ContainerLoot(definition, { onToast: toast });
    this.passable = options.passable ?? true;

    if (options.scene) {
      this.createView(
        options.scene,
        options.crateTextureKey ?? 'prop_crate',
        this.passable,
      );
    }

    this.unsubscribers.push(
      gameBus.on('cmd:takeLoot', (payload) => {
        if (
          this.destroyed ||
          payload.containerId !== this.definition.id ||
          !this.isOpen
        ) {
          return;
        }
        this.takeLoot(payload.instanceId);
      }),
      gameBus.on('cmd:takeAllLoot', (payload) => {
        if (
          this.destroyed ||
          payload.containerId !== this.definition.id ||
          !this.isOpen
        ) {
          return;
        }
        this.takeAllLoot();
      }),
      gameBus.on('cmd:closeContainer', () => {
        if (this.destroyed || !this.isOpen) {
          return;
        }
        this.close();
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

  takeLoot(instanceId: string): ContainerTakeResult {
    if (this.destroyed) {
      return { status: 'closed', item: null };
    }

    const result = this.loot.take(instanceId, this.inventory);
    if (result.status === 'ok') {
      this.publish();
    }
    return result;
  }

  takeAllLoot(): ContainerTakeAllResult {
    if (this.destroyed) {
      return {
        status: 'closed',
        taken: 0,
        failed: 0,
        remaining: this.loot.content.length,
      };
    }

    const result = this.loot.takeAll(this.inventory);
    if (result.taken > 0) {
      this.publish();
    }
    return result;
  }

  /** Restaura conteúdo/estado fechado; usado pelo reset da sala. */
  reset(): void {
    const wasOpen = this.isOpen;
    this.loot.reset();
    if (wasOpen) {
      gameBus.publishContainer(null);
    }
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
  }

  private publish(): void {
    gameBus.publishContainer(this.loot.toUiState());
  }

  private createView(
    scene: Phaser.Scene,
    textureKey: string,
    passable: boolean,
  ): void {
    const centerX = this.bounds.x + CONTAINER_SIZE / 2;
    const centerY = this.bounds.y + CONTAINER_SIZE / 2;

    let visual: ContainerVisual;
    if (textureKey !== '' && scene.textures.exists(textureKey)) {
      visual = scene.add
        .image(centerX, centerY, textureKey)
        .setDisplaySize(CONTAINER_SIZE, CONTAINER_SIZE);
    } else {
      const rectangle = scene.add.rectangle(
        centerX,
        centerY,
        CONTAINER_SIZE,
        CONTAINER_SIZE,
        0x39463f,
        1,
      );
      rectangle.setStrokeStyle(2, 0x7d8a80, 0.9);
      visual = rectangle;
    }

    visual.setDepth(2);

    // Corpo estático só no opt-in `passable: false`. Sem corpo, o container
    // não colide com nada; o AABB de `bounds` continua nos `solids` da cena.
    if (!passable) {
      scene.physics.add.existing(visual, true);

      const body = visual.body as Phaser.Physics.Arcade.StaticBody;
      body.setSize(CONTAINER_SIZE, CONTAINER_SIZE);
      body.updateFromGameObject();
    }

    this.visual = visual;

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
