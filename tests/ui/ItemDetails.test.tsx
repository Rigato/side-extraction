import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { ITEM_DEFS } from '../../src/shared/items';
import { ItemDetails, type RepairActionView } from '../../src/ui/inventory/ItemDetails';
import {
  PET_SAFE_LOCKED_REASON,
} from '../../src/ui/inventory/PetSafePanel';
import { makeItem } from './helpers';

function details(instanceId: string, defId: 'weapon_pistol' | 'weapon_smg') {
  return (
    <ItemDetails
      item={{ instance: makeItem(instanceId, defId), x: 0, y: 0 }}
      def={ITEM_DEFS[defId]}
      container="backpack"
      disassemble
      disassemblyLabel={defId === 'weapon_pistol' ? '2× Sucata' : '4× Sucata'}
    />
  );
}

describe('ItemDetails — DESMONTAR (WP1.3)', () => {
  it('2 cliques Confirmam e emitem cmd:disassembleItem uma única vez', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:disassembleItem'][] = [];
    const unsubscribe = gameBus.on('cmd:disassembleItem', (payload) => {
      commands.push(payload);
    });

    render(details('details-pistol', 'weapon_pistol'));

    expect(screen.getByText('2× Sucata')).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: 'Desmontar Pistola 9mm da mochila' }),
    );
    expect(commands).toEqual([]);
    expect(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    ).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    );
    expect(commands).toEqual([{ instanceId: 'details-pistol' }]);
    unsubscribe();
  });

  it('funciona por teclado e desarma ao trocar a seleção', async () => {
    const user = userEvent.setup();
    const { rerender } = render(details('details-armed', 'weapon_pistol'));

    const arm = screen.getByRole('button', {
      name: 'Desmontar Pistola 9mm da mochila',
    });
    arm.focus();
    await user.keyboard('{Enter}');
    expect(arm.getAttribute('aria-pressed')).toBe('true');

    rerender(details('details-other', 'weapon_smg'));
    expect(
      screen.getByRole('button', { name: 'Desmontar SMG 9mm da mochila' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    ).toBeNull();
  });

  it('esconde a ação quando o item não é da mochila', () => {
    render(
      <ItemDetails
        item={{ instance: makeItem('stash-pistol', 'weapon_pistol'), x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        container="stash"
        disassemble
      />,
    );

    expect(screen.queryByRole('button', { name: /Desmontar Pistola/ })).toBeNull();
  });
});

describe('ItemDetails — WP2.1 calibre, 5 slots de mod e fallback de ícone', () => {
  it('mostra calibre, 0/5 mods e os 5 sockets incluindo CORONHA; acopla stock', async () => {
    const user = userEvent.setup();
    const weapon = makeItem('details-carbine', 'weapon_carbine');
    const stock = makeItem('details-stock', 'mod_stock_light');
    const attached: string[] = [];
    const { container } = render(
      <ItemDetails
        item={{ instance: weapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_carbine}
        equippedWeapon={weapon}
        equipped
        weaponIsActive
        modInHands={stock}
        onAttachMod={(slot) => attached.push(slot)}
      />,
    );

    expect(screen.getByText('CALIBRE')).toBeTruthy();
    expect(screen.getByText('5.56')).toBeTruthy();
    expect(screen.getByText('0/5 MODS')).toBeTruthy();
    expect(container.textContent).toContain('CARREGADOR: 30 / 30');

    const socketButtons = screen.getAllByRole('button', { name: /^Acoplar em / });
    expect(socketButtons).toHaveLength(5);
    for (const label of ['MUZZLE', 'OPTIC', 'UNDERBARREL', 'MAGAZINE', 'CORONHA']) {
      expect(
        screen.getByRole('button', { name: `Acoplar em ${label}` }),
      ).toBeTruthy();
    }

    const stockButton = screen.getByRole('button', {
      name: 'Acoplar em CORONHA',
    }) as HTMLButtonElement;
    expect(stockButton.disabled).toBe(false);
    await user.click(stockButton);
    expect(attached).toEqual(['stock']);
  });

  it('lança-granadas mostra calibre 40mm e info de explosivo', () => {
    render(
      <ItemDetails
        item={{ instance: makeItem('details-launcher', 'weapon_grenade_launcher'), x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_grenade_launcher}
      />,
    );
    expect(screen.getByText('40mm')).toBeTruthy();
    expect(screen.getByText('EXPLOSIVO 80 / 130PX')).toBeTruthy();
  });

  it('munição 40mm mostra calibre e cai no SVG quando o ícone falha', () => {
    const { container } = render(
      <ItemDetails
        item={{ instance: makeItem('details-ammo-40', 'ammo_40mm', 5), x: 0, y: 0 }}
        def={ITEM_DEFS.ammo_40mm}
      />,
    );

    expect(screen.getByText('CALIBRE')).toBeTruthy();
    expect(screen.getByText('40mm')).toBeTruthy();
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toContain('assets/ui/icons/icon_ammo_40mm.png');

    fireEvent.error(img as HTMLImageElement);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
    expect(screen.getByText('40mm')).toBeTruthy();
  });
});

describe('ItemDetails — durabilidade e reparo (WP2.1)', () => {
  it('mostra barra/percentual de durabilidade e alerta abaixo de 25% na arma', () => {
    // P6.4: pistola 200 → 160; 20/160 = 13% mantém o alerta de desgaste crítico.
    const weapon = { ...makeItem('dur-pistol', 'weapon_pistol'), durability: 20 };
    render(
      <ItemDetails
        item={{ instance: weapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
      />,
    );

    expect(screen.getByText('DURABILIDADE')).toBeTruthy();
    expect(screen.getByText('20/160 · 13%')).toBeTruthy();
    expect(screen.getByText('DESGASTE CRÍTICO · DISPERSÃO ×1,5')).toBeTruthy();
    const meter = screen.getByRole('meter', { name: 'Durabilidade' });
    expect(meter.getAttribute('aria-valuenow')).toBe('20');
    expect(meter.getAttribute('aria-valuemax')).toBe('160');
  });

  it('mostra alerta de proteção zerada em armadura com durabilidade 0', () => {
    const armor = {
      ...makeItem('dur-armor', 'equip_body_armor_basic'),
      durability: 0,
    };
    render(
      <ItemDetails
        item={{ instance: armor, x: 0, y: 0 }}
        def={ITEM_DEFS.equip_body_armor_basic}
      />,
    );

    expect(screen.getByText('DURABILIDADE')).toBeTruthy();
    expect(screen.getByText('0/105 · 0%')).toBeTruthy();
    expect(screen.getByText('PROTEÇÃO ZERADA — REPARE NO ABRIGO')).toBeTruthy();
  });

  it('exibe REPARAR com custos em CR e sucata e emite o pagamento escolhido', async () => {
    const user = userEvent.setup();
    const payments: Array<'credits' | 'scrap'> = [];
    const weapon = { ...makeItem('rep-pistol', 'weapon_pistol'), durability: 100 };
    const repair: RepairActionView = {
      full: false,
      current: 100,
      max: 160,
      creditsCost: 73,
      scrapCost: 3,
      creditsAvailable: 100,
      scrapAvailable: 3,
      canRepairCredits: true,
      canRepairScrap: true,
    };
    render(
      <ItemDetails
        item={{ instance: weapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        container="stash"
        repair={repair}
        onRepair={(payment) => payments.push(payment)}
      />,
    );

    expect(screen.queryByText('REPARO // ABRIGO')).toBeNull();
    expect(screen.getByText('100/160 · 63%')).toBeTruthy();
    expect(screen.getByText(/SALDO 100 CR · SUCATA 3×/)).toBeTruthy();

    const creditsButton = screen.getByRole('button', {
      name: 'Reparar Pistola 9mm com créditos (73 CR)',
    }) as HTMLButtonElement;
    const scrapButton = screen.getByRole('button', {
      name: 'Reparar Pistola 9mm com sucata (3× Sucata)',
    }) as HTMLButtonElement;
    expect(creditsButton.disabled).toBe(false);
    expect(scrapButton.disabled).toBe(false);
    expect(creditsButton.textContent).toContain('73 CR');
    expect(scrapButton.textContent).toContain('3 SUCATA');

    await user.click(creditsButton);
    await user.click(scrapButton);
    expect(payments).toEqual(['credits', 'scrap']);
  });

  it('desabilita REPARAR quando cheio ou sem pagamento', async () => {
    const user = userEvent.setup();
    const onRepair = vi.fn();
    const fullWeapon = makeItem('full-pistol', 'weapon_pistol');
    const { rerender } = render(
      <ItemDetails
        item={{ instance: fullWeapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        repair={{
          full: true,
          current: 110,
          max: 110,
          creditsCost: 0,
          scrapCost: 0,
          creditsAvailable: 100,
          scrapAvailable: 0,
          canRepairCredits: false,
          canRepairScrap: false,
        }}
        onRepair={onRepair}
      />,
    );

    expect(screen.getByText('DURABILIDADE NO MÁXIMO')).toBeTruthy();
    const fullCredits = screen.getByRole('button', {
      name: 'Reparar Pistola 9mm com créditos (0 CR)',
    }) as HTMLButtonElement;
    const fullScrap = screen.getByRole('button', {
      name: 'Reparar Pistola 9mm com sucata (0× Sucata)',
    }) as HTMLButtonElement;
    expect(fullCredits.disabled).toBe(true);
    expect(fullScrap.disabled).toBe(true);
    await user.click(fullCredits);
    expect(onRepair).not.toHaveBeenCalled();

    const damaged = { ...makeItem('poor-pistol', 'weapon_pistol'), durability: 100 };
    rerender(
      <ItemDetails
        item={{ instance: damaged, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        repair={{
          full: false,
          current: 100,
          max: 110,
          creditsCost: 54,
          scrapCost: 3,
          creditsAvailable: 10,
          scrapAvailable: 1,
          canRepairCredits: false,
          canRepairScrap: false,
        }}
        onRepair={onRepair}
      />,
    );
    const poorCredits = screen.getByRole('button', {
      name: 'Reparar Pistola 9mm com créditos (54 CR)',
    }) as HTMLButtonElement;
    const poorScrap = screen.getByRole('button', {
      name: 'Reparar Pistola 9mm com sucata (3× Sucata)',
    }) as HTMLButtonElement;
    expect(poorCredits.disabled).toBe(true);
    expect(poorScrap.disabled).toBe(true);
  });
});

describe('ItemDetails — Cofre Pet 100% oculto quando bloqueado (P5.4)', () => {
  it('safeStore nulo ou com reason de trava: nenhuma seção/ação/badge e nenhum comando', () => {
    for (const safeStore of [
      null,
      { enabled: false, reason: PET_SAFE_LOCKED_REASON },
    ] as const) {
      const onStore = vi.fn();
      const { unmount } = render(
        <ItemDetails
          item={{ instance: makeItem('locked-scrap', 'loot_scrap'), x: 0, y: 0 }}
          def={ITEM_DEFS.loot_scrap}
          container="backpack"
          safeStore={safeStore}
          onStoreInSafe={onStore}
        />,
      );

      for (const text of [
        'COFRE PET', 'COFRE PET // SEGURO', 'GUARDAR NO PET', 'RETIRAR DO PET',
        'PET_SAFE_LOCKED_REASON', 'NO COFRE PET', 'Cofre seguro do companion',
      ]) {
        expect(document.body.textContent, text).not.toContain(text);
      }
      expect(screen.queryByRole('button', { name: 'GUARDAR NO PET' })).toBeNull();
      expect(onStore).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('com o Pet liberado preserva GUARDAR NO PET e RETIRAR DO PET', async () => {
    const user = userEvent.setup();
    const onStore = vi.fn();
    const onRetrieve = vi.fn();
    const { rerender } = render(
      <ItemDetails
        item={{ instance: makeItem('unlocked-scrap', 'loot_scrap'), x: 0, y: 0 }}
        def={ITEM_DEFS.loot_scrap}
        container="backpack"
        safeStore={{ enabled: true, reason: 'Guardar o item no cofre seguro do pet.' }}
        onStoreInSafe={onStore}
      />,
    );
    const button = screen.getByRole('button', {
      name: 'GUARDAR NO PET',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await user.click(button);
    expect(onStore).toHaveBeenCalledTimes(1);

    rerender(
      <ItemDetails
        item={{ instance: makeItem('safe-key', 'item_keycard'), x: 0, y: 0 }}
        def={ITEM_DEFS.item_keycard}
        container={null}
        safeItem
        onRetrieveFromSafe={onRetrieve}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'RETIRAR DO PET' }));
    expect(onRetrieve).toHaveBeenCalledTimes(1);
  });
});

describe('ItemDetails — WP2.1 carga de demolição (PLANTAR)', () => {
  it('mostra PLANTAR com timer/explosão e dispara por ponteiro e teclado', async () => {
    const user = userEvent.setup();
    const onUse = vi.fn();
    render(
      <ItemDetails
        item={{ instance: makeItem('details-breach', 'item_breach_charge'), x: 0, y: 0 }}
        def={ITEM_DEFS.item_breach_charge}
        container="backpack"
        onUse={onUse}
      />,
    );

    expect(screen.getByText('TEMPORIZADOR')).toBeTruthy();
    expect(screen.getByText('4,0 s')).toBeTruthy();
    expect(screen.getByText('40 DANO / 110PX')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'USAR' })).toBeNull();

    const plant = screen.getByRole('button', { name: 'PLANTAR' });
    await user.click(plant);
    expect(onUse).toHaveBeenCalledTimes(1);

    plant.focus();
    await user.keyboard('{Enter}');
    expect(onUse).toHaveBeenCalledTimes(2);
  });

  it('mantém USAR para medkit e granada sem quebrar o fluxo existente', async () => {
    const user = userEvent.setup();
    const onUse = vi.fn();
    const { rerender } = render(
      <ItemDetails
        item={{ instance: makeItem('details-medkit', 'item_medkit'), x: 0, y: 0 }}
        def={ITEM_DEFS.item_medkit}
        container="backpack"
        onUse={onUse}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'USAR' }));
    expect(onUse).toHaveBeenCalledTimes(1);

    rerender(
      <ItemDetails
        item={{ instance: makeItem('details-grenade', 'item_grenade'), x: 0, y: 0 }}
        def={ITEM_DEFS.item_grenade}
        container="backpack"
        onUse={onUse}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'USAR' }));
    expect(onUse).toHaveBeenCalledTimes(2);
  });
});


describe('ItemDetails — slots de mod suportados por arma (P5.7)', () => {
  it('pistola omite CORONHA/UNDERBARREL (zero N/A), mostra 0/3 MODS e acopla OPTIC', async () => {
    const user = userEvent.setup();
    const weapon = makeItem('details-pistol-ui', 'weapon_pistol');
    const optic = makeItem('details-pistol-optic', 'mod_optic');
    const attached: string[] = [];
    const { rerender } = render(
      <ItemDetails
        item={{ instance: weapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        equippedWeapon={weapon}
        equipped
        weaponIsActive
        modInHands={optic}
        onAttachMod={(slot) => attached.push(slot)}
      />,
    );

    expect(screen.getByText('0/3 MODS')).toBeTruthy();
    expect(
      screen.queryByRole('button', {
        name: 'Slot CORONHA indisponível nesta arma',
      }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: 'Slot UNDERBARREL indisponível nesta arma',
      }),
    ).toBeNull();
    expect(screen.queryByText('N/A')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Acoplar em CORONHA' }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Acoplar em UNDERBARREL' }),
    ).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Acoplar em / })).toHaveLength(3);

    for (const label of ['MUZZLE', 'OPTIC', 'MAGAZINE']) {
      expect(
        screen.getByRole('button', { name: `Acoplar em ${label}` }),
      ).toBeTruthy();
    }
    const opticButton = screen.getByRole('button', {
      name: 'Acoplar em OPTIC',
    }) as HTMLButtonElement;
    expect(opticButton.disabled).toBe(false);
    await user.click(opticButton);
    expect(attached).toEqual(['optic']);

    // Mesmo com uma coronha em mãos, o slot não existe na UI e nunca vira ACOPLAR.
    rerender(
      <ItemDetails
        item={{ instance: weapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        equippedWeapon={weapon}
        equipped
        weaponIsActive
        modInHands={makeItem('details-pistol-stock', 'mod_stock_light')}
        onAttachMod={(slot) => attached.push(slot)}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'Acoplar em CORONHA' }),
    ).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Acoplar em / })).toHaveLength(3);
    expect(screen.queryByText('N/A')).toBeNull();
  });

  it('painel ACOPLAR NA ARMA ATIVA filtra slots suportados (pistola: 3 botões, zero N/A)', async () => {
    const user = userEvent.setup();
    const weapon = makeItem('details-pistol-panel', 'weapon_pistol');
    const optic = makeItem('details-panel-optic', 'mod_optic');
    const attached: string[] = [];
    render(
      <ItemDetails
        item={{ instance: optic, x: 0, y: 0 }}
        def={ITEM_DEFS.mod_optic}
        container="backpack"
        equippedWeapon={weapon}
        onAttachMod={(slot) => attached.push(slot)}
      />,
    );

    expect(screen.getByText('ACOPLAR NA ARMA ATIVA')).toBeTruthy();
    expect(screen.getByText('Pistola 9mm')).toBeTruthy();

    expect(
      screen.queryByRole('button', {
        name: 'N/A · CORONHA não suportado por Pistola 9mm',
      }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: 'N/A · UNDERBARREL não suportado por Pistola 9mm',
      }),
    ).toBeNull();
    expect(screen.queryByText('N/A')).toBeNull();

    const panelButtons = screen.getAllByRole('button', { name: /^(Acoplar em|Incompatível:)/ });
    expect(panelButtons).toHaveLength(3);

    const opticButton = screen.getByRole('button', {
      name: 'Acoplar em OPTIC',
    }) as HTMLButtonElement;
    expect(opticButton.disabled).toBe(false);
    await user.click(opticButton);
    expect(attached).toEqual(['optic']);

    const incompatibleButtons = screen.getAllByRole('button', {
      name: 'Incompatível: o mod é OPTIC.',
    }) as HTMLButtonElement[];
    expect(incompatibleButtons).toHaveLength(2);
    expect(incompatibleButtons.every((button) => button.disabled)).toBe(true);
  });

  it('mod legado acoplado em slot não suportado continua removível pela coronha da pistola', async () => {
    const user = userEvent.setup();
    const weapon = {
      ...makeItem('details-legacy-pistol', 'weapon_pistol'),
      mods: {
        stock: makeItem('details-legacy-stock', 'mod_stock_light'),
      },
    };
    const detached: string[] = [];
    render(
      <ItemDetails
        item={{ instance: weapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        equippedWeapon={weapon}
        equipped
        weaponIsActive
        onDetachMod={(slot) => detached.push(slot)}
      />,
    );

    // Pistola suporta 3 slots; o mod legado ocupa 1 e continua contado.
    expect(screen.getByText('1/3 MODS')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Acoplar em CORONHA' }),
    ).toBeNull();
    const removeStock = screen.getByRole('button', {
      name: 'Remover CORONHA',
    }) as HTMLButtonElement;
    expect(removeStock.disabled).toBe(false);
    expect(removeStock.textContent).toContain('REMOVER');
    await user.click(removeStock);
    expect(detached).toEqual(['stock']);
  });

  it('shotgun/sniper/GL mostram 4/4/2 slots e zero botões N/A no ACOPLAR', () => {
    const cases = [
      { defId: 'weapon_shotgun', mods: 4 },
      { defId: 'weapon_sniper', mods: 4 },
      { defId: 'weapon_grenade_launcher', mods: 2 },
    ] as const;
    for (const entry of cases) {
      const weapon = makeItem(`details-${entry.defId}`, entry.defId);
      const { unmount } = render(
        <ItemDetails
          item={{ instance: weapon, x: 0, y: 0 }}
          def={ITEM_DEFS[entry.defId]}
          equippedWeapon={weapon}
          equipped
          weaponIsActive
        />,
      );
      expect(screen.getByText(`0/${entry.mods} MODS`)).toBeTruthy();
      expect(
        screen.getAllByRole('button', { name: /^(Acoplar em|Slot .* indisponível)/ }),
      ).toHaveLength(entry.mods);
      expect(screen.queryByText('N/A')).toBeNull();
      unmount();
    }
  });
});

describe('ItemDetails — linha CARGA (P5.5)', () => {
  it('exibe CARGA +X kg para cada mochila e cinto conforme o bônus aditivo', () => {
    const expected: ReadonlyArray<[string, number]> = [
      ['equip_backpack_pouch', 4],
      ['equip_backpack_small', 8],
      ['equip_backpack_basic', 13],
      ['equip_backpack_large', 20],
      ['equip_backpack_expedition', 28],
      ['equip_belt_basic', 2],
      ['equip_belt_t2', 4],
      ['equip_belt_t3', 6],
    ];

    for (const [defId, bonusKg] of expected) {
      const { unmount } = render(
        <ItemDetails
          item={{ instance: makeItem(`carga-${defId}`, defId), x: 0, y: 0 }}
          def={ITEM_DEFS[defId]}
        />,
      );
      expect(screen.getByText('CARGA'), defId).toBeTruthy();
      expect(screen.getByText(`+${bonusKg} kg`), defId).toBeTruthy();
      unmount();
    }
  });

  it('não exibe CARGA para itens sem carryCapacityKg (arma, armadura, loot)', () => {
    for (const defId of [
      'weapon_pistol',
      'equip_body_armor_basic',
      'equip_helmet_tactical',
      'loot_scrap',
    ]) {
      const { unmount } = render(
        <ItemDetails
          item={{ instance: makeItem(`sem-carga-${defId}`, defId), x: 0, y: 0 }}
          def={ITEM_DEFS[defId]}
        />,
      );
      expect(screen.queryByText('CARGA'), defId).toBeNull();
      expect(document.body.textContent, defId).not.toContain('CARGA');
      unmount();
    }
  });
});
