import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AssetCatalog, AssetEntry } from '../../src/shared/assets';
import { gameBus } from '../../src/shared/gameBus';
import type { EquipmentState } from '../../src/shared/state';
import { OperatorPreview } from '../../src/ui/equipment/OperatorPreview';
import { makeItem } from './helpers';

function portrait(key: string, path: string, label: string): AssetEntry {
  return {
    key,
    category: 'ui/icons',
    path,
    width: 96,
    height: 112,
    pixelDensity: 3,
    pivot: { x: 48, y: 112 },
    sockets: {},
    fallback: { shape: 'capsule', color: '#7b856b', label },
    tags: ['ui', 'portrait', 'player'],
    available: true,
  };
}

function publishPortraits(): void {
  const catalog: AssetCatalog = {
    version: '0.2.0',
    grid: { tileSize: 48, characterHeight: 52, unit: 'px' },
    assets: {
      ui_portrait_operator: portrait(
        'ui_portrait_operator',
        'assets/ui/icons/portrait_operator.png',
        'OPERATOR',
      ),
      ui_portrait_operator_light: portrait(
        'ui_portrait_operator_light',
        'assets/ui/icons/portrait_operator_light.png',
        'OP LIGHT',
      ),
    },
  };

  gameBus.publishCatalog({ catalog, fallbackKeys: [], failedKeys: [] });
}

function equipment(overrides: Partial<EquipmentState> = {}): EquipmentState {
  return {
    armor: null,
    helmet: null,
    belt: null,
    backpack: makeItem('bag', 'equip_backpack_basic'),
    ...overrides,
  };
}

describe('OperatorPreview — retrato hero único', () => {
  beforeEach(() => {
    publishPortraits();
  });

  it('usa o retrato com mochila e o light ao desequipar, sem remontar a cena', () => {
    const loadout = {
      weapons: [makeItem('w', 'weapon_smg'), null] as [
        ReturnType<typeof makeItem>,
        null,
      ],
      activeIndex: 0 as const,
      equipment: equipment(),
    };

    const { rerender } = render(<OperatorPreview loadout={loadout} />);
    expect(screen.getByAltText('Operador Chibi com mochila equipada')).toBeTruthy();

    rerender(
      <OperatorPreview
        loadout={{ ...loadout, equipment: equipment({ backpack: null }) }}
      />,
    );

    const light = screen.getByAltText('Operador Chibi sem mochila');
    expect(light.getAttribute('src')).toContain(
      'assets/ui/icons/portrait_operator_light.png',
    );
  });

  it('mostra resumo único de proteção com tooltip do colete, sem duplicar cinto/arma nem rótulo técnico', () => {
    const loadout = {
      weapons: [makeItem('w', 'weapon_smg'), null] as [
        ReturnType<typeof makeItem>,
        null,
      ],
      activeIndex: 0 as const,
      equipment: equipment({
        armor: makeItem('armor', 'equip_body_armor_basic'),
        belt: makeItem('belt', 'equip_belt_basic'),
      }),
    };

    render(<OperatorPreview loadout={loadout} />);

    expect(document.body.textContent).toContain('PROTEÇÃO -25%');
    const badge = screen.getByText('PROTEÇÃO -25%');
    expect(badge.getAttribute('title')).toContain('Colete -25%');
    expect(document.body.textContent).not.toContain('BLINDADO -25%');
    expect(document.body.textContent).not.toContain('CINTO 3×1');
    expect(document.body.textContent).not.toContain('SMG 9mm');
    expect(document.body.textContent).not.toContain('CHIBI 1.6H');
  });

  it('sem colete nem capacete mostra SEM PROTEÇÃO e não repete o estado de arma', () => {
    render(
      <OperatorPreview
        loadout={{
          weapons: [null, null],
          activeIndex: 0,
          equipment: equipment({ backpack: null }),
        }}
      />,
    );

    expect(document.body.textContent).toContain('SEM PROTEÇÃO');
    expect(screen.getByText('SEM PROTEÇÃO').getAttribute('title')).toBe(
      'Sem colete ou capacete equipado',
    );
    expect(document.body.textContent).not.toContain('SEM COLETE');
    expect(document.body.textContent).not.toContain('SEM ARMA EQUIPADA');
    expect(document.body.textContent).not.toContain('DESARMADO');
  });
});


describe('OperatorPreview — capacete e cinto de tier (P2.1)', () => {
  it('soma colete e capacete na proteção e expõe capacete/gás no tooltip', () => {
    const loadout = {
      weapons: [makeItem('w2', 'weapon_rifle'), null] as [
        ReturnType<typeof makeItem>,
        null,
      ],
      activeIndex: 0 as const,
      equipment: equipment({
        armor: makeItem('armor2', 'equip_body_armor_heavy'),
        helmet: makeItem('helmet2', 'equip_helmet_tactical'),
        belt: makeItem('belt2', 'equip_belt_t2'),
      }),
    };
    const { rerender } = render(<OperatorPreview loadout={loadout} />);
    expect(document.body.textContent).toContain('PROTEÇÃO -58%');
    const firstBadge = screen.getByText('PROTEÇÃO -58%');
    expect(firstBadge.getAttribute('title')).toContain('Colete -50%');
    expect(firstBadge.getAttribute('title')).toContain('Capacete -8%');
    expect(document.body.textContent).not.toContain('BLINDADO -50%');
    expect(document.body.textContent).not.toContain('CAPACETE -8%');
    expect(document.body.textContent).not.toContain('CINTO 4×1');

    rerender(
      <OperatorPreview
        loadout={{
          ...loadout,
          equipment: equipment({
            helmet: makeItem('mask2', 'equip_gas_mask'),
            belt: makeItem('belt3', 'equip_belt_t3'),
          }),
        }}
      />,
    );
    expect(document.body.textContent).toContain('PROTEÇÃO -5%');
    const maskBadge = screen.getByText('PROTEÇÃO -5%');
    expect(maskBadge.getAttribute('title')).toContain('Capacete -5%');
    expect(maskBadge.getAttribute('title')).toContain('Gás 85%');
    expect(document.body.textContent).not.toContain('MÁSCARA GÁS 85%');
    expect(document.body.textContent).not.toContain('CINTO 5×1');
  });
});
