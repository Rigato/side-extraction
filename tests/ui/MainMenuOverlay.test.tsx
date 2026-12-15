import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gameBus } from '../../src/shared/gameBus';
import {
  SAVE_STORAGE_KEY,
  createDefaultSave,
  saveKeysForSlot,
  serializeSave,
} from '../../src/shared/persistence';
import {
  clearActiveSlot,
  createSlotSave,
  type SlotStorage,
} from '../../src/shared/saveSlots';
import { createEmptyAllocations } from '../../src/shared/skills';
import { MainMenuOverlay } from '../../src/ui/menu/MainMenuOverlay';

class MemoryStorage implements SlotStorage {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
}

const NOW = new Date('2026-12-15T10:00:00.000Z');

function slotCard(slot: number): HTMLElement {
  const heading = screen.getByRole('heading', { name: `SLOT ${slot}` });
  const section = heading.closest('section');
  if (!section) {
    throw new Error('card do slot não encontrado');
  }
  return section;
}

beforeEach(() => {
  clearActiveSlot();
  localStorage.clear();
  gameBus.publishSettingsOpen(false);
});

describe('MainMenuOverlay — WP4.1', () => {
  it('abre com título, 3 slots vazios e botão CONFIGURAÇÕES', () => {
    const storage = new MemoryStorage();
    render(<MainMenuOverlay storage={storage} />);

    expect(
      screen.getByRole('heading', { name: 'SIDE EXTRACTION' }),
    ).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Menu Principal' })).toBeTruthy();
    for (const slot of [1, 2, 3]) {
      expect(within(slotCard(slot)).getByText('VAZIO')).toBeTruthy();
      expect(
        within(slotCard(slot)).getByRole('button', { name: 'NOVO SAVE' }),
      ).toBeTruthy();
    }

    fireEvent.click(screen.getByRole('button', { name: 'CONFIGURAÇÕES' }));
    expect(gameBus.getSettingsOpen()).toBe(true);
  });

  it('migra o save legado para o SLOT 1 e exibe o resumo com badge de abandono', () => {
    const storage = new MemoryStorage();
    const legacy = {
      ...createDefaultSave({ now: () => NOW }),
      credits: 950,
      progression: { xp: 450, level: 4, unspentPoints: 3, allocated: createEmptyAllocations() },
      biomeProgress: { extractions: 6, unlocked: ['industrial', 'labs'] as const },
      raidWasActive: true,
    };
    storage.setItem(SAVE_STORAGE_KEY, serializeSave(legacy));

    render(<MainMenuOverlay storage={storage} />);

    const card = slotCard(1);
    expect(within(card).queryByText('VAZIO')).toBeNull();
    expect(within(card).getByText(/NÍVEL 04/)).toBeTruthy();
    expect(within(card).getByText(/450 XP/)).toBeTruthy();
    expect(within(card).getByText(/950 CR/)).toBeTruthy();
    expect(within(card).getByText(/EXTRAÇÕES/)).toBeTruthy();
    expect(within(card).getByText(/Laboratórios de Contenção/)).toBeTruthy();
    expect(within(card).getByText('RAID ABANDONADA')).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'JOGAR' })).toBeTruthy();
    expect(within(slotCard(2)).getByText('VAZIO')).toBeTruthy();
  });

  it('JOGAR em slot vazio cria o save e pede a entrada na Base', () => {
    const storage = new MemoryStorage();
    const onSelectSlot = vi.fn();
    render(
      <MainMenuOverlay storage={storage} onSelectSlot={onSelectSlot} />,
    );

    fireEvent.click(within(slotCard(2)).getByRole('button', { name: 'NOVO SAVE' }));

    expect(onSelectSlot).toHaveBeenCalledWith('slot-2', false);
    expect(storage.getItem(saveKeysForSlot('slot-2').main)).not.toBeNull();
  });

  it('sem handler injetado, publica cmd:selectSlot e o slot ativo no GameBus', () => {
    const storage = new MemoryStorage();
    const events: Array<{ slot: string; fresh: boolean }> = [];
    const off = gameBus.on('cmd:selectSlot', (payload) => {
      events.push({ slot: payload.slot, fresh: payload.fresh === true });
    });
    render(<MainMenuOverlay storage={storage} />);

    fireEvent.click(within(slotCard(3)).getByRole('button', { name: 'NOVO SAVE' }));

    expect(events).toEqual([{ slot: 'slot-3', fresh: false }]);
    expect(gameBus.getActiveSlot()).toBe('slot-3');
    off();
  });

  it('APAGAR exige 2 cliques e limpa os 3 artefatos daquele slot', () => {
    const storage = new MemoryStorage();
    createSlotSave(storage, 'slot-2', () => NOW);
    storage.setItem(saveKeysForSlot('slot-2').backup, 'backup');
    storage.setItem(saveKeysForSlot('slot-2').corrupt, 'corrupt');
    createSlotSave(storage, 'slot-3', () => NOW);
    render(<MainMenuOverlay storage={storage} onSelectSlot={vi.fn()} />);

    const erase = () => within(slotCard(2)).getByRole('button', { name: /APAGAR|CONFIRMAR APAGAMENTO/ });
    fireEvent.click(erase());
    expect(erase().textContent).toContain('CONFIRMAR APAGAMENTO');
    expect(storage.getItem(saveKeysForSlot('slot-2').main)).not.toBeNull();

    fireEvent.click(erase());
    for (const key of Object.values(saveKeysForSlot('slot-2'))) {
      expect(storage.getItem(key)).toBeNull();
    }
    expect(within(slotCard(2)).getByText('VAZIO')).toBeTruthy();
    expect(storage.getItem(saveKeysForSlot('slot-3').main)).not.toBeNull();
  });

  it('NOVO SAVE em slot ocupado também é armado em 2 cliques', () => {
    const storage = new MemoryStorage();
    createSlotSave(storage, 'slot-1', () => NOW);
    const onSelectSlot = vi.fn();
    render(
      <MainMenuOverlay storage={storage} onSelectSlot={onSelectSlot} />,
    );

    const buttons = () =>
      within(slotCard(1)).getAllByRole('button', { name: /NOVO SAVE|CONFIRMAR NOVO SAVE/ });
    const novo = buttons().find((b) => b.textContent?.includes('NOVO SAVE'));
    if (!novo) {
      throw new Error('botão NOVO SAVE não encontrado');
    }
    fireEvent.click(novo);
    expect(onSelectSlot).not.toHaveBeenCalled();
    expect(buttons().some((b) => b.textContent?.includes('CONFIRMAR'))).toBe(true);

    const confirm = buttons().find((b) => b.textContent?.includes('CONFIRMAR'));
    if (!confirm) {
      throw new Error('confirmação não encontrada');
    }
    fireEvent.click(confirm);
    expect(onSelectSlot).toHaveBeenCalledWith('slot-1', true);
  });
});
