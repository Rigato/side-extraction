/**
 * P5.4 — wiring da BaseScene 2D (inspeção de fonte, sem Phaser).
 *
 * complementa os testes puros de `baseSceneMath`: aqui verificamos que a cena
 * liga `E` ao painel da estação, publica `ui:basePanel`, mantém só `T`/`Esc`
 * como atalhos globais e não deixou os antigos atalhos I/B/R nem o prompt
 * duplicado no HUD.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(
  resolve(ROOT, 'src/game/scenes/BaseScene.ts'),
  'utf8',
);

function countOccurrences(needle: string): number {
  return source.split(needle).length - 1;
}

function blockBetween(start: string, end: string): string {
  const from = source.indexOf(start);
  expect(from, `início ausente: ${start}`).toBeGreaterThan(-1);
  const to = source.indexOf(end, from);
  expect(to, `fim ausente: ${end}`).toBeGreaterThan(from);
  return source.slice(from, to);
}

describe('P5.4 — BaseScene: E abre somente o painel do totem', () => {
  it('interactNearest publica o painel da estação e trata o Portão da Arena à parte', () => {
    const interact = blockBetween('private interactNearest()', 'private openPanel(');
    expect(interact).toContain("if (station.action === 'arenaGate')");
    expect(interact).toContain("gameBus.emit('cmd:enterArena', {})");
    expect(interact).toContain('if (station.panel) {');
    expect(interact).toContain('this.openPanel(station.panel);');

    const open = blockBetween('private openPanel(', 'private closeBaseOverlay()');
    expect(open).toContain('gameBus.publishBasePanel(panel);');
  });

  it('E e T são capturados; Esc fecha o topo; não existem atalhos I/B/R', () => {
    const setup = blockBetween('private setupInput()', 'private handleInput(');
    for (const code of [
      'Phaser.Input.Keyboard.KeyCodes.E',
      'Phaser.Input.Keyboard.KeyCodes.T',
      'Phaser.Input.Keyboard.KeyCodes.ESC',
    ]) {
      expect(setup, code).toContain(code);
    }
    for (const code of ['KeyCodes.I', 'KeyCodes.B', 'KeyCodes.R', 'keyI', 'keyB', 'keyR']) {
      expect(source, code).not.toContain(code);
    }

    const input = blockBetween('private handleInput(', 'private interactNearest()');
    expect(input).toContain('Phaser.Input.Keyboard.JustDown(this.keyE)');
    expect(input).toContain('this.interactNearest();');
    expect(input).toContain('Phaser.Input.Keyboard.JustDown(this.keyT)');
    expect(input).toContain('gameBus.publishSkillTreeOpen(true);');
    expect(input).toContain('Phaser.Input.Keyboard.JustDown(this.keyEscape)');
    expect(input).toContain('this.closeBaseOverlay();');
    // Gamepad: nenhum menu/reload/next/prev que pulasse a caminhada.
    expect(input).not.toContain("wasPressed('menuNext')");
    expect(input).not.toContain("wasPressed('menuPrev')");
    expect(input).not.toContain("wasPressed('reload')");
    expect(input).not.toContain("wasPressed('menu') )");
    // `swap` (gamepad) é o equivalente de T, preservado.
    expect(input).toContain("wasPressed('swap')");
  });

  it('prompt de mundo único e banner das alas aponta para o TERMINAL DA BASE', () => {
    expect(source).toContain('BLOQUEADA · USE O TERMINAL DA BASE [E]');
    expect(source).toContain('gameBus.publishBaseScene({ active: true, prompt });');
    expect(source).toContain('private setPrompt(station: BaseStationDef | null)');
    // Um único objeto de prompt desenhado na cena; nada de `role="status"` duplicado.
    expect(source).not.toContain('Interação disponível');
    expect(countOccurrences('gameBus.publishBaseScene({ active: true, prompt });')).toBe(1);
  });

  it('cmd:openBasePanel/cmd:closeUi seguem o mesmo caminho dos totens', () => {
    const bind = blockBetween('private bindEvents()', 'private cleanup()');
    expect(bind).toContain("gameBus.on('cmd:openBasePanel'");
    expect(bind).toContain('this.openPanel(payload.panel);');
    expect(bind).toContain("gameBus.on('cmd:closeUi'");
    expect(bind).toContain('this.closeBaseOverlay();');
  });
});

describe('P5.5 — BaseScene: mobilidade 100% leve, peso real apenas na UI', () => {
  it('fixa weightRatio=0 no boot e no callback, mantendo publishInventory do peso real', () => {
    const create = blockBetween('  create(): void {', '  override update(');

    // Spawn centralizado vem da matemática pura da Base.
    expect(create).toContain('BASE_SPAWN.x');
    expect(create).toContain('BASE_SPAWN.y');

    // O callback do InventorySystem ignora o ratio recebido e zera a física do
    // jogador/locomotion: a Base é sempre leve, mesmo com mochila pesada.
    expect(create).toContain('onWeightRatioChanged: (_ratio) => {');
    expect(create).toContain('this.player?.setWeightRatio(0);');
    expect(create).toContain('this.locomotion?.setWeightRatio(0);');
    // ...e o boot aplica o zero diretamente (antes de qualquer publicação).
    expect(create).toContain('this.player.setWeightRatio(0);');
    expect(create).toContain('this.locomotion.setWeightRatio(0);');
    expect(countOccurrences('setWeightRatio(0);')).toBe(4);

    // Nenhum repasse do ratio real para a física.
    expect(source).not.toContain('setWeightRatio(_ratio)');
    expect(source).not.toContain('setWeightRatio(ratio)');
    expect(source).not.toContain('setWeightRatio(this.inventory');

    // O InventorySystem continua calculando/publicando o peso real para a UI.
    expect(create).toContain('new InventorySystem({');
    expect(create).toContain('this.inventory.publishInventory();');
    expect(countOccurrences('this.inventory.publishInventory();')).toBeGreaterThanOrEqual(3);
  });

  it('não referencia os ids removidos (ammo_crate/elevador único); totens usam panel/action', () => {
    expect(source).not.toContain("'ammo_crate'");
    expect(source).not.toContain("'elevator'");

    const interact = blockBetween('private interactNearest()', 'private openPanel(');
    expect(interact).toContain('if (station.panel) {');
    expect(interact).toContain('this.openPanel(station.panel);');
    expect(interact).toContain("if (station.action === 'arenaGate')");
  });
});
