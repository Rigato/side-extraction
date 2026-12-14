import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { validateCatalog } from '../../src/game/assets/catalogValidator';
import type { AssetCatalog, AssetEntry } from '../../src/shared/assets';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import {
  allocateSkill,
  applyXp,
  createDefaultProgression,
  type Progression,
} from '../../src/shared/skills';
import { SkillTreeOverlay } from '../../src/ui/skills/SkillTreeOverlay';
import {
  P3_KEYS,
  p3SyntheticCatalog,
  p3SyntheticEntry,
} from '../p3Contract';
import { makeInventoryState } from './helpers';

function progressionWith(
  xp: number,
  nodes: readonly string[] = [],
): Progression {
  let progress = applyXp(createDefaultProgression(), xp).progress;
  for (const node of nodes) {
    progress = allocateSkill(progress, node);
  }
  return progress;
}

function publishSkillCatalog(entry: AssetEntry | null): void {
  const catalog: AssetCatalog = {
    version: '0.3.0',
    grid: { tileSize: 48, characterHeight: 52, unit: 'px' },
    assets: entry ? { [entry.key]: entry } : {},
  };
  gameBus.publishCatalog({ catalog, fallbackKeys: [], failedKeys: [] });
}

function skillIconEntry(overrides: Partial<AssetEntry> = {}): AssetEntry {
  return {
    key: 'icon_skill_combat',
    category: 'ui/icons',
    path: 'assets/ui/icons/icon_skill_combat.png',
    width: 32,
    height: 32,
    pixelDensity: 3,
    pivot: { x: 16, y: 16 },
    sockets: {},
    fallback: { shape: 'circle', color: '#d9a441', label: 'COMBAT' },
    tags: ['ui', 'skill', 'combat'],
    available: true,
    ...overrides,
  };
}

describe('SkillTreeOverlay — progressão e árvore (WP3.2)', () => {
  it('renderiza nível, XP, pontos, 3 ramos e 12 nós com fallback SVG', () => {
    const progression = progressionWith(180);
    render(
      <SkillTreeOverlay
        state={makeInventoryState({ progression, credits: 500 })}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Árvore de Talentos' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.body.textContent).toContain('NÍVEL 02/15');
    expect(document.body.textContent).toContain('XP 80 / 150');
    expect(document.body.textContent).toContain('PONTOS 2');
    expect(document.body.textContent).toContain('SALDO 500 CR');

    for (const branch of [
      'Combate',
      'Logística',
      'Sobrevivência & Mobilidade',
    ]) {
      expect(screen.getByRole('region', { name: `Ramo ${branch}` })).toBeTruthy();
    }
    expect(document.querySelectorAll('[data-skill-node]')).toHaveLength(12);
    // Sem catálogo, os três ramos usam o SVG proporcional de fallback.
    expect(
      screen.getByRole('img', { name: 'Ícone do ramo Combate' }).tagName,
    ).toBe('svg');
    expect(
      screen.getByRole('img', { name: 'Ícone do ramo Logística' }).tagName,
    ).toBe('svg');
    expect(
      screen.getByRole('img', { name: 'Ícone do ramo Sobrevivência & Mobilidade' })
        .tagName,
    ).toBe('svg');

    expect(
      screen.getByRole('progressbar', { name: 'Experiência do nível' }).getAttribute(
        'aria-valuenow',
      ),
    ).toBe('80');
  });

  it('usa o PNG do catálogo quando o ícone do ramo está disponível', () => {
    publishSkillCatalog(skillIconEntry());
    render(
      <SkillTreeOverlay
        state={makeInventoryState({ progression: createDefaultProgression() })}
      />,
    );

    const image = screen.getByRole('img', { name: 'Ícone do ramo Combate' });
    expect(image.tagName).toBe('IMG');
    expect(image.getAttribute('src')).toContain(
      'assets/ui/icons/icon_skill_combat.png',
    );
  });

  it('P3: os 3 ícones de ramo usam o PNG assim que o lote é publicado', () => {
    const real = validateCatalog(
      JSON.parse(
        readFileSync(
          join(process.cwd(), 'public/assets/asset_catalog.json'),
          'utf8',
        ),
      ),
    );
    gameBus.publishCatalog({
      catalog: p3SyntheticCatalog(real),
      fallbackKeys: [],
      failedKeys: [],
    });
    render(
      <SkillTreeOverlay
        state={makeInventoryState({ progression: createDefaultProgression() })}
      />,
    );

    const expectedByBranch = [
      ['Combate', 'icon_skill_combat'],
      ['Logística', 'icon_skill_logistics'],
      ['Sobrevivência & Mobilidade', 'icon_skill_survival'],
    ] as const;
    for (const [branch, key] of expectedByBranch) {
      const image = screen.getByRole('img', { name: `Ícone do ramo ${branch}` });
      expect(image.tagName.toLowerCase(), key).toBe('img');
      const expected = P3_KEYS.find((entry) => entry.key === key)!;
      expect((image as HTMLImageElement).getAttribute('src'), key).toContain(
        p3SyntheticEntry(expected).path,
      );
    }
  });

  it('mostra estados disponível/bloqueado/alocado e ALOCAR emite cmd:allocateSkill', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:allocateSkill'][] = [];
    const unsubscribe = gameBus.on('cmd:allocateSkill', (payload) =>
      commands.push(payload),
    );

    const { rerender } = render(
      <SkillTreeOverlay
        state={makeInventoryState({ progression: createDefaultProgression() })}
      />,
    );

    const reload = screen.getByRole('button', {
      name: 'ALOCAR Recarga Tática',
    }) as HTMLButtonElement;
    const recoil = screen.getByRole('button', {
      name: 'ALOCAR Empunhadura Firme',
    }) as HTMLButtonElement;
    expect(reload.disabled).toBe(false);
    expect(recoil.disabled).toBe(true);
    expect(document.querySelector('[data-skill-node="combat_reload"]')?.getAttribute('data-state')).toBe(
      'available',
    );
    expect(document.querySelector('[data-skill-node="combat_recoil"]')?.getAttribute('data-state')).toBe(
      'locked',
    );

    await user.click(reload);
    expect(commands).toEqual([{ nodeId: 'combat_reload' }]);

    // Estado republicado pelo backend: nó alocado e sem pontos restantes.
    const allocated = progressionWith(0, ['combat_reload']);
    rerender(
      <SkillTreeOverlay
        state={makeInventoryState({ progression: allocated })}
      />,
    );
    expect(document.querySelector('[data-skill-node="combat_reload"]')?.getAttribute('data-state')).toBe(
      'allocated',
    );
    expect(document.querySelector('[data-skill-node="combat_reload"]')?.textContent).toContain(
      'ALOCADO',
    );
    expect(
      (screen.getByRole('button', { name: 'ALOCAR Recarga Tática' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'ALOCAR Empunhadura Firme' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    // Sem pontos, o nó já destravado fica em "SEM PONTOS".
    expect(document.querySelector('[data-skill-node="combat_recoil"]')?.getAttribute('data-state')).toBe(
      'no-points',
    );
    unsubscribe();
  });

  it('RESPEC mostra custo, desabilita sem saldo e emite cmd:respecSkills', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:respecSkills'][] = [];
    const unsubscribe = gameBus.on('cmd:respecSkills', (payload) =>
      commands.push(payload),
    );
    const progression = progressionWith(450, ['combat_reload', 'combat_recoil']);

    const { rerender } = render(
      <SkillTreeOverlay
        state={makeInventoryState({ progression, credits: 100 })}
      />,
    );

    const respec = screen.getByRole('button', { name: /RESPEC/i }) as HTMLButtonElement;
    expect(respec.disabled).toBe(false);
    expect(respec.textContent).toContain('50 CR');
    await user.click(respec);
    expect(commands).toEqual([undefined]);

    rerender(
      <SkillTreeOverlay
        state={makeInventoryState({ progression, credits: 49 })}
      />,
    );
    expect(
      (screen.getByRole('button', { name: /RESPEC/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('RESPEC fica desabilitado quando não há talentos alocados', () => {
    render(
      <SkillTreeOverlay
        state={makeInventoryState({
          progression: createDefaultProgression(),
          credits: 500,
        })}
      />,
    );
    const respec = screen.getByRole('button', { name: /RESPEC/i }) as HTMLButtonElement;
    expect(respec.disabled).toBe(true);
  });

  it('FECHAR e Esc chamam onClose e o foco entra no diálogo', () => {
    const onClose = vi.fn();
    render(
      <SkillTreeOverlay
        state={makeInventoryState({ progression: createDefaultProgression() })}
        onClose={onClose}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Árvore de Talentos' });
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'FECHAR' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
