import Phaser from 'phaser';
import type { AssetCatalog, AssetEntry, Point } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import { clamp } from '../../shared/math';
import type { EquipSlot } from '../../shared/items';
import { SceneKeys } from '../../shared/routes';
import { getGameBootContext } from '../assets/bootstrap';
import { catalogPivotOrigin, getCatalogDisplayScale } from '../assets/catalogDisplay';
import { createFallbackTexture } from '../assets/fallbackFactory';
import { createRigPreview } from '../entities/rig/rigPreviewFactory';
import type { IRigPreview } from '../entities/rig/rigTypes';
import type { RigFaction } from '../entities/PlayerRig';

const LAB = {
  rigX: 760,
  rigY: 860,
  rigScale: 3,
  previewX: 1380,
  previewY: 700,
  previewScale: 2.5,
} as const;

const DEFAULT_AIM = 0;
const DEFAULT_WEIGHT = 0.5;
const MIN_AIM = -180;
const MAX_AIM = 180;
const MAX_WEIGHT = 1.2;

// Contraste de teste (Etapa 1): fundo/grade/pedestal um degrau acima do tema
// original para inspeção em monitor comum. Não é iluminação final.
const COLORS = {
  pivot: 0xf2c14e,
  socket: 0x4fd1c5,
  line: 0x34423b,
  frame: 0x1a2420,
  grid: 0x202b25,
  gridMajor: 0x2b3a32,
  ink: '#c8d0c4',
  muted: '#7d8a80',
  placeholder: '#45564d',
  cyan: '#4fd1c5',
  amber: '#d9a441',
} as const;

/** Marcadores/labels adaptativos para assets compactos (armas curtas). */
const MARKER_LAYOUT = {
  /** Abaixo desta largura o asset é tratado como compacto. */
  compactWidthPx: 30,
  markerCompactPx: 3,
  markerFullPx: 4,
  fontCompactPx: 6,
  fontFullPx: 7,
  spacingCompactPx: 12,
  spacingFullPx: 11,
  gapCompactPx: 6,
  gapFullPx: 8,
} as const;

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatPoint(point: Point): string {
  return `${formatNumber(point.x)}/${formatNumber(point.y)}`;
}

/**
 * Asset Lab funcional: rig modular real, preview do asset selecionado com
 * pivot/sockets e controles vindos do overlay React via Event Bus.
 */
export class LabScene extends Phaser.Scene {
  private catalog: AssetCatalog | null = null;
  private rigPreview: IRigPreview | null = null;
  private assetPreview: Phaser.GameObjects.Container | null = null;
  private previewMarkers: Phaser.GameObjects.Container | null = null;
  private previewCaption: Phaser.GameObjects.Text | null = null;
  private previewHint: Phaser.GameObjects.Text | null = null;
  private previewPlaceholder: Phaser.GameObjects.Text | null = null;

  private aimAngle = DEFAULT_AIM;
  private weightRatio = DEFAULT_WEIGHT;
  private markersEnabled = true;
  private selectedKey: string | null = null;
  private faction: RigFaction = 'operator';
  private weaponMods: Partial<Record<EquipSlot, string>> = {};
  private unsubscribers: Array<() => void> = [];

  constructor() {
    super({ key: SceneKeys.Lab });
  }

  create(): void {
    const { data } = getGameBootContext(this);
    this.catalog = data.catalog;

    this.drawBackdrop();
    this.createLabels();

    this.rigPreview = createRigPreview(this, data.catalog, this.faction);
    this.rigPreview.root.setPosition(LAB.rigX, LAB.rigY);
    this.rigPreview.root.setScale(LAB.rigScale);
    this.rigPreview.setSelectedAsset(null);
    this.applyRigState();
    this.bindEvents();
    this.renderAssetPreview();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.shutdown();
    });
    this.events.once(Phaser.Scenes.Events.DESTROY, () => {
      this.shutdown();
    });
  }

  override update(time: number, delta: number): void {
    this.rigPreview?.update(time, delta);
  }

  private drawBackdrop(): void {
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor('#0b100e');

    const grid = this.add.graphics();
    grid.lineStyle(1, COLORS.grid, 0.75);
    for (let x = 0; x <= width; x += 48) {
      grid.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += 48) {
      grid.lineBetween(0, y, width, y);
    }

    grid.lineStyle(1, COLORS.gridMajor, 0.8);
    for (let x = 0; x <= width; x += 240) {
      grid.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += 240) {
      grid.lineBetween(0, y, width, y);
    }

    grid.lineStyle(1, COLORS.line, 1);
    grid.strokeRect(24, 24, 380, 1032);
    grid.strokeRect(1576, 24, 320, 1032);
    grid.strokeRect(1200, 560, 360, 280);

    // Eixos do preview.
    grid.lineStyle(1, COLORS.line, 0.65);
    grid.lineBetween(1200, LAB.previewY, 1560, LAB.previewY);
    grid.lineBetween(LAB.previewX, 560, LAB.previewX, 840);

    // Pedestal do rig.
    grid.fillStyle(COLORS.frame, 1);
    grid.fillEllipse(LAB.rigX, LAB.rigY + 6, 280, 34);
    grid.lineStyle(1, COLORS.line, 1);
    grid.strokeEllipse(LAB.rigX, LAB.rigY + 6, 280, 34);
    grid.lineStyle(2, COLORS.socket, 0.5);
    grid.lineBetween(LAB.rigX - 110, LAB.rigY, LAB.rigX + 110, LAB.rigY);

    // Divisória do cabeçalho.
    grid.lineStyle(1, COLORS.line, 0.8);
    grid.lineBetween(500, 84, 1560, 84);

    // Legenda de marcadores.
    grid.fillStyle(COLORS.pivot, 1);
    grid.fillCircle(900, 1008, 5);
    grid.fillStyle(COLORS.socket, 1);
    grid.fillRect(1004, 1003, 6, 6);
  }

  private createLabels(): void {
    this.add
      .text(500, 38, 'ASSET LAB // INSPEÇÃO VISUAL', {
        fontFamily: 'monospace',
        fontSize: '16px',
        color: COLORS.amber,
      })
      .setOrigin(0, 0);

    this.add
      .text(500, 62, 'GRID 48 · 1920×1080 · PIVOT/SOCKETS EM PX (ORIGEM TOPO-ESQUERDA)', {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: COLORS.muted,
      })
      .setOrigin(0, 0);

    this.add
      .text(LAB.rigX, 930, 'RIG MODULAR // 7 PARTES + SMG', {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: COLORS.muted,
      })
      .setOrigin(0.5, 0);

    this.add
      .text(912, 1008, 'PIVOT', {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: COLORS.muted,
      })
      .setOrigin(0, 0.5);

    this.add
      .text(1016, 1008, 'SOCKETS', {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: COLORS.muted,
      })
      .setOrigin(0, 0.5);

    this.previewCaption = this.add
      .text(LAB.previewX, 528, 'ASSET PREVIEW', {
        fontFamily: 'monospace',
        fontSize: '13px',
        color: COLORS.ink,
      })
      .setOrigin(0.5, 0.5);

    this.previewHint = this.add
      .text(LAB.previewX, 548, 'PIVOT + SOCKETS · CLIQUE EM UM CARD', {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: COLORS.muted,
      })
      .setOrigin(0.5, 0.5);

    this.previewPlaceholder = this.add
      .text(LAB.previewX, LAB.previewY, 'SELECIONE UM ASSET', {
        fontFamily: 'monospace',
        fontSize: '14px',
        color: COLORS.placeholder,
      })
      .setOrigin(0.5);
  }

  private bindEvents(): void {
    this.unsubscribers.push(
      gameBus.on('debug:setAimAngle', ({ angle }) => {
        this.aimAngle = clamp(angle, MIN_AIM, MAX_AIM);
        this.rigPreview?.setAim(this.aimAngle, 1);
      }),
      gameBus.on('debug:setWeightRatio', ({ ratio }) => {
        this.weightRatio = clamp(ratio, 0, MAX_WEIGHT);
        this.rigPreview?.setWeightRatio(this.weightRatio);
      }),
      gameBus.on('debug:setMarkers', ({ enabled }) => {
        this.markersEnabled = enabled;
        this.rigPreview?.setMarkersVisible(enabled);
        this.previewMarkers?.setVisible(enabled);
      }),
      gameBus.on('debug:selectAsset', ({ key }) => {
        this.selectedKey = key;
        this.rigPreview?.setSelectedAsset(key);
        this.renderAssetPreview();
      }),
      gameBus.on('debug:setFaction', ({ faction }) => {
        this.faction = faction;
        this.rebuildRigPreview();
      }),
      gameBus.on('debug:setWeaponMods', ({ mods }) => {
        this.weaponMods = mods;
        this.rigPreview?.setWeaponMods?.(mods);
      }),
      gameBus.on('debug:resetRoom', () => {
        this.resetView();
      }),
    );
  }

  private resetView(): void {
    this.aimAngle = DEFAULT_AIM;
    this.weightRatio = DEFAULT_WEIGHT;
    this.markersEnabled = true;
    this.selectedKey = null;
    this.faction = 'operator';
    this.weaponMods = {};

    this.rebuildRigPreview();
    this.rigPreview?.setSelectedAsset(null);
    this.applyRigState();
    this.renderAssetPreview();
  }

  private rebuildRigPreview(): void {
    if (!this.catalog) {
      return;
    }

    this.rigPreview?.destroy();
    this.rigPreview = createRigPreview(this, this.catalog, this.faction);
    this.rigPreview.root.setPosition(LAB.rigX, LAB.rigY);
    this.rigPreview.root.setScale(LAB.rigScale);
    this.rigPreview.setSelectedAsset(this.selectedKey);
    this.applyRigState();
  }

  private applyRigState(): void {
    this.rigPreview?.setAim(this.aimAngle, 1);
    this.rigPreview?.setWeightRatio(this.weightRatio);
    this.rigPreview?.setMarkersVisible(this.markersEnabled);
    this.rigPreview?.setWeaponMods?.(this.weaponMods);
  }

  private renderAssetPreview(): void {
    this.assetPreview?.destroy(true);
    this.assetPreview = null;
    this.previewMarkers = null;

    const entry = this.catalog && this.selectedKey ? this.catalog.assets[this.selectedKey] : undefined;

    if (!entry) {
      this.previewCaption?.setText(this.selectedKey ? `ASSET AUSENTE // ${this.selectedKey}` : 'ASSET PREVIEW');
      this.previewHint?.setText('PIVOT + SOCKETS · CLIQUE EM UM CARD');
      this.previewPlaceholder?.setVisible(true);
      return;
    }

    if (!this.textures.exists(entry.key)) {
      createFallbackTexture(this, entry);
    }

    const container = this.add.container(LAB.previewX, LAB.previewY).setScale(LAB.previewScale);
    const display = getCatalogDisplayScale(this, entry);
    const origin = catalogPivotOrigin(entry);
    const image = this.add
      .image(0, 0, entry.key)
      .setOrigin(origin.x, origin.y)
      .setScale(display.x, display.y);
    container.add(image);

    const markerLayer = this.add.container(0, 0);
    this.drawAssetMarkers(markerLayer, entry);
    markerLayer.setVisible(this.markersEnabled);
    container.add(markerLayer);

    this.assetPreview = container;
    this.previewMarkers = markerLayer;
    this.previewPlaceholder?.setVisible(false);
    this.previewCaption?.setText(entry.key);
    this.previewHint?.setText(
      `${entry.category} · ${entry.width}×${entry.height} · PIVOT ${formatPoint(entry.pivot)} · ${
        Object.keys(entry.sockets).length
      } SOCKETS`,
    );
  }

  private drawAssetMarkers(layer: Phaser.GameObjects.Container, entry: AssetEntry): void {
    const { pivot } = entry;
    const markers = this.add.graphics();

    // Assets compactos (pistola, por exemplo) usam marcadores menores e
    // espaçamento maior para os labels não se sobreporem.
    const compact = entry.width <= MARKER_LAYOUT.compactWidthPx;
    const markerSize = compact
      ? MARKER_LAYOUT.markerCompactPx
      : MARKER_LAYOUT.markerFullPx;
    const halfMarker = markerSize / 2;
    const fontPx = compact
      ? MARKER_LAYOUT.fontCompactPx
      : MARKER_LAYOUT.fontFullPx;
    const spacing = compact
      ? MARKER_LAYOUT.spacingCompactPx
      : MARKER_LAYOUT.spacingFullPx;
    const gap = compact ? MARKER_LAYOUT.gapCompactPx : MARKER_LAYOUT.gapFullPx;

    markers.lineStyle(1, COLORS.line, 0.9);
    markers.strokeRect(-pivot.x, -pivot.y, entry.width, entry.height);

    markers.lineStyle(1, COLORS.socket, 0.22);
    markers.lineBetween(-pivot.x, 0, entry.width - pivot.x, 0);
    markers.lineBetween(0, -pivot.y, 0, entry.height - pivot.y);

    markers.fillStyle(COLORS.pivot, 1);
    markers.fillCircle(0, 0, markerSize);
    markers.lineStyle(1, 0x080a09, 0.9);
    markers.strokeCircle(0, 0, markerSize);

    for (const point of Object.values(entry.sockets)) {
      const x = point.x - pivot.x;
      const y = point.y - pivot.y;
      markers.fillStyle(COLORS.socket, 1);
      markers.fillRect(x - halfMarker, y - halfMarker, markerSize, markerSize);
      markers.lineStyle(1, 0x080a09, 0.9);
      markers.strokeRect(x - halfMarker, y - halfMarker, markerSize, markerSize);
    }

    layer.add(markers);

    const pivotLabel = this.add
      .text(0, -(markerSize + 6), 'P', {
        fontFamily: 'monospace',
        fontSize: `${compact ? 8 : 9}px`,
        color: '#f2c14e',
        fontStyle: 'bold',
      })
      .setOrigin(0.5, 1);
    pivotLabel.setBackgroundColor('rgba(8, 10, 9, 0.72)');
    pivotLabel.setPadding(1, 0, 1, 0);
    layer.add(pivotLabel);

    const sockets = Object.entries(entry.sockets)
      .map(([name, point]) => ({
        name,
        socketX: point.x - pivot.x,
        socketY: point.y - pivot.y,
      }))
      .sort((first, second) => first.socketY - second.socketY);

    // Em armas compactas os sockets ficam muito próximos: alternamos as colunas
    // para que os labels não se empilhem sobre o mesmo ponto.
    const twoColumns = compact || sockets.length > 2;
    const leftX = -pivot.x - gap;
    const rightX = entry.width - pivot.x + gap;
    const lastLabelY: Record<'left' | 'right', number> = {
      left: Number.NEGATIVE_INFINITY,
      right: Number.NEGATIVE_INFINITY,
    };

    for (let index = 0; index < sockets.length; index += 1) {
      const socket = sockets[index]!;
      const column: 'left' | 'right' = twoColumns && index % 2 === 1
        ? 'right'
        : 'left';
      const labelX = column === 'left' ? leftX : rightX;
      const labelY = Math.max(
        socket.socketY,
        lastLabelY[column] + spacing,
      );
      lastLabelY[column] = labelY;

      markers.lineStyle(1, COLORS.socket, 0.32);
      markers.lineBetween(
        socket.socketX,
        socket.socketY,
        labelX + (column === 'left' ? 2 : -2),
        labelY,
      );

      const label = this.add
        .text(labelX, labelY, socket.name, {
          fontFamily: 'monospace',
          fontSize: `${fontPx}px`,
          color: COLORS.cyan,
        })
        .setOrigin(column === 'left' ? 1 : 0, 0.5);
      label.setBackgroundColor('rgba(8, 10, 9, 0.72)');
      label.setPadding(1, 0, 1, 0);
      layer.add(label);
    }
  }

  private shutdown(): void {
    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];

    this.rigPreview?.destroy();
    this.rigPreview = null;

    this.assetPreview?.destroy(true);
    this.assetPreview = null;
    this.previewMarkers = null;
    this.catalog = null;
  }
}
