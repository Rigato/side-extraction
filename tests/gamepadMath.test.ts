import { describe, expect, it } from 'vitest';
import {
  AIM_DISTANCE_MAX_PX,
  AIM_DISTANCE_MIN_PX,
  AIM_SENSITIVITY_MAX,
  AIM_SENSITIVITY_MIN,
  GAMEPAD_BUTTON_INDEX,
  GAMEPAD_DEADZONE_DEFAULT,
  GAMEPAD_DEADZONE_MAX,
  GAMEPAD_DEADZONE_MIN,
  INITIAL_GAMEPAD_AIM_STATE,
  NEUTRAL_GAMEPAD_SNAPSHOT,
  NEUTRAL_INPUT_UI_STATE,
  activeGamepadActions,
  applyStickDeadzone,
  buildInputUiState,
  clampAimSensitivity,
  clampDeadzone,
  detectGamepadPreset,
  promptLabel,
  readGamepadSnapshot,
  resolvePromptKind,
  resolveQuickUse,
  shortestAngleDeltaDeg,
  snapshotActionDown,
  snapshotHasActivity,
  snapshotHasNewPress,
  stepAimState,
  stickAimAngleDeg,
  transformPrompt,
  wrapAngleDeg,
  type GamepadLike,
} from '../src/shared/gamepadMath';

function makePad(overrides: Partial<GamepadLike> = {}): GamepadLike {
  const buttons = Array.from({ length: 16 }, () => ({
    pressed: false,
    value: 0,
  }));
  return {
    id: 'Xbox Wireless Controller',
    mapping: 'standard',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons,
    ...overrides,
  };
}

function withButton(
  pad: GamepadLike,
  index: number,
  pressed = true,
  value = pressed ? 1 : 0,
): GamepadLike {
  const buttons = (pad.buttons ?? []).map((button) => ({ ...(button ?? {}) }));
  buttons[index] = { pressed, value };
  return { ...pad, buttons };
}

describe('gamepadMath — deadzone e eixos', () => {
  it('zera o stick dentro da deadzone radial e normaliza acima dela', () => {
    expect(applyStickDeadzone(0.1, 0.1, 0.18)).toEqual({
      x: 0,
      y: 0,
      magnitude: 0,
    });

    const half = applyStickDeadzone(0.59, 0, 0.18);
    expect(half.x).toBeCloseTo(0.5, 5);
    expect(half.y).toBe(0);
    expect(half.magnitude).toBeCloseTo(0.5, 5);

    const full = applyStickDeadzone(0, -1, 0.18);
    expect(full.x).toBe(0);
    expect(full.y).toBeCloseTo(-1, 5);
    expect(full.magnitude).toBeCloseTo(1, 5);
  });

  it('preserva a direção em diagonal e satura entradas inválidas/fora da faixa', () => {
    const diagonal = applyStickDeadzone(1, 1, 0.18);
    expect(diagonal.x).toBeCloseTo(diagonal.y, 6);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1, 6);

    const partial = applyStickDeadzone(0.6, 0.6, 0.18);
    expect(partial.x).toBeCloseTo(partial.y, 6);
    expect(Math.hypot(partial.x, partial.y)).toBeLessThan(1);

    expect(applyStickDeadzone(Number.NaN, Number.POSITIVE_INFINITY, 0.18)).toEqual(
      { x: 0, y: 0, magnitude: 0 },
    );
    const clamped = applyStickDeadzone(4, 4, 0.18);
    expect(Math.hypot(clamped.x, clamped.y)).toBeCloseTo(1, 5);
  });

  it('clampa deadzone e sensibilidade nas faixas documentadas', () => {
    expect(GAMEPAD_DEADZONE_DEFAULT).toBe(0.18);
    expect(clampDeadzone(-1)).toBe(GAMEPAD_DEADZONE_MIN);
    expect(clampDeadzone(9)).toBe(GAMEPAD_DEADZONE_MAX);
    expect(clampDeadzone(Number.NaN)).toBe(GAMEPAD_DEADZONE_DEFAULT);

    expect(clampAimSensitivity(0)).toBe(AIM_SENSITIVITY_MIN);
    expect(clampAimSensitivity(99)).toBe(AIM_SENSITIVITY_MAX);
    expect(clampAimSensitivity(Number.NaN)).toBe(1);
  });
});

describe('gamepadMath — mapeamento Xbox / PlayStation (padrão W3C)', () => {
  it('snapshot neutro sem controle/conectado=false', () => {
    expect(readGamepadSnapshot(null)).toEqual(NEUTRAL_GAMEPAD_SNAPSHOT);
    expect(
      readGamepadSnapshot(makePad({ connected: false })),
    ).toEqual(NEUTRAL_GAMEPAD_SNAPSHOT);
    expect(NEUTRAL_GAMEPAD_SNAPSHOT.connected).toBe(false);
    expect(NEUTRAL_GAMEPAD_SNAPSHOT.fire).toBe(false);
    expect(
      snapshotActionDown(NEUTRAL_GAMEPAD_SNAPSHOT, 'jump'),
    ).toBe(false);
  });

  it('mapeia stick esquerdo (movimento + agachar) e stick direito (mira)', () => {
    const pad = makePad({ axes: [0.5, 1, -1, 0] });
    const snapshot = readGamepadSnapshot(pad, { deadzone: 0.18 });
    expect(snapshot.connected).toBe(true);
    expect(snapshot.moveX).toBeGreaterThan(0);
    expect(snapshot.moveY).toBeGreaterThan(snapshot.moveX);
    expect(snapshot.moveY).toBeCloseTo(2 / Math.sqrt(5), 5);
    expect(snapshot.crouch).toBe(true);
    expect(snapshot.aimX).toBeCloseTo(-1, 5);
    expect(snapshot.aimY).toBe(0);

    const up = readGamepadSnapshot(
      makePad({ axes: [0, -1, 0, -1] }),
      { deadzone: 0.18 },
    );
    expect(up.crouch).toBe(false);
  });

  it('mapeia todos os botões/triggers do contrato', () => {
    let pad = makePad();
    pad = withButton(pad, 0); // A
    pad = withButton(pad, 1); // B
    pad = withButton(pad, 2); // X
    pad = withButton(pad, 3); // Y
    pad = withButton(pad, 4); // LB
    pad = withButton(pad, 7); // RT
    pad = withButton(pad, 8); // Select
    pad = withButton(pad, 9); // Start
    pad = withButton(pad, 13); // D-pad down
    const snapshot = readGamepadSnapshot(pad);

    expect(snapshot.jump).toBe(true);
    expect(snapshot.interact).toBe(true);
    expect(snapshot.reload).toBe(true);
    expect(snapshot.swap).toBe(true);
    expect(snapshot.quickUse).toBe(true);
    expect(snapshot.fire).toBe(true);
    expect(snapshot.fireValue).toBe(1);
    expect(snapshot.select).toBe(true);
    expect(snapshot.menu).toBe(true);
    expect(snapshot.down).toBe(true);
    expect(snapshot.crouch).toBe(false);
    expect(snapshotActionDown(snapshot, 'confirm')).toBe(true);
    expect(snapshotActionDown(snapshot, 'cancel')).toBe(true);
    expect(snapshotActionDown(snapshot, 'fire')).toBe(true);
    expect(activeGamepadActions(snapshot)).toEqual(
      expect.arrayContaining([
        'jump',
        'interact',
        'reload',
        'swap',
        'quickUse',
        'fire',
        'menu',
        'select',
        'down',
      ]),
    );
    expect(snapshotHasActivity(snapshot)).toBe(true);
  });

  it('LT/L2 e RB/R1 acionam o grappling hook; RT abaixo do limiar não atira', () => {
    const lt = readGamepadSnapshot(withButton(makePad(), 6, false, 0.6));
    expect(lt.grapple).toBe(true);
    expect(lt.fire).toBe(false);

    const rb = readGamepadSnapshot(withButton(makePad(), 5));
    expect(rb.grapple).toBe(true);
    expect(rb.menuNext).toBe(true);

    const rtAnalog = readGamepadSnapshot(withButton(makePad(), 7, false, 0.4));
    expect(rtAnalog.fire).toBe(true);
    expect(rtAnalog.fireValue).toBe(0.4);

    const rtLow = readGamepadSnapshot(withButton(makePad(), 7, false, 0.2));
    expect(rtLow.fire).toBe(false);
    expect(rtLow.fireValue).toBe(0.2);
  });

  it('detecta preset Xbox/PlayStation e os prompts são equivalentes por índice', () => {
    expect(detectGamepadPreset('Xbox Wireless Controller')).toBe('xbox');
    expect(
      detectGamepadPreset('Wireless Controller (054c:0ce6) DualSense'),
    ).toBe('playstation');
    expect(detectGamepadPreset(null)).toBe('xbox');

    const xbox = readGamepadSnapshot(
      withButton(makePad({ id: 'Xbox Wireless Controller' }), 0),
    );
    const ps = readGamepadSnapshot(
      withButton(makePad({ id: 'DualSense Wireless Controller' }), 0),
    );
    expect(xbox.preset).toBe('xbox');
    expect(ps.preset).toBe('playstation');
    expect(xbox.jump).toBe(true);
    expect(ps.jump).toBe(true);
    expect(promptLabel('jump', 'gamepad', { preset: 'xbox' })).toBe('(A)');
    expect(promptLabel('jump', 'gamepad', { preset: 'playstation' })).toBe(
      '(✕)',
    );
    expect(promptLabel('interact', 'gamepad', { preset: 'xbox' })).toBe('(B)');
    expect(promptLabel('interact', 'gamepad', { preset: 'playstation' })).toBe(
      '(○)',
    );
    expect(promptLabel('reload', 'gamepad', { preset: 'playstation' })).toBe(
      '(□)',
    );
    expect(promptLabel('swap', 'gamepad', { preset: 'playstation' })).toBe(
      '(△)',
    );
  });

  it('detecta borda de botão e atividade analógica', () => {
    const idle = readGamepadSnapshot(makePad());
    const pressed = readGamepadSnapshot(withButton(makePad(), 0));
    expect(snapshotHasNewPress(idle, pressed)).toBe(true);
    expect(snapshotHasNewPress(pressed, pressed)).toBe(false);
    expect(snapshotHasActivity(idle)).toBe(false);
    expect(
      snapshotHasActivity(readGamepadSnapshot(makePad({ axes: [0.5, 0, 0, 0] }))),
    ).toBe(true);
  });

  it('deadzone configurável altera a leitura do stick', () => {
    const pad = makePad({ axes: [0.15, 0, 0, 0] });
    expect(readGamepadSnapshot(pad, { deadzone: 0.18 }).moveX).toBe(0);
    expect(readGamepadSnapshot(pad, { deadzone: 0.1 }).moveX).toBeGreaterThan(0);
  });
});

describe('gamepadMath — mira 360° e sensibilidade', () => {
  it('resolve a direção absoluta do stick em 360°', () => {
    expect(stickAimAngleDeg(1, 0)).toBeCloseTo(0, 6);
    expect(stickAimAngleDeg(0, 1)).toBeCloseTo(90, 6);
    expect(stickAimAngleDeg(-1, 0)).toBeCloseTo(180, 6);
    expect(stickAimAngleDeg(0, -1)).toBeCloseTo(-90, 6);
    expect(stickAimAngleDeg(0, 0)).toBeNull();
    expect(wrapAngleDeg(270)).toBe(-90);
    expect(wrapAngleDeg(-270)).toBe(90);
    expect(shortestAngleDeltaDeg(170, -170)).toBe(20);
    expect(shortestAngleDeltaDeg(-170, 170)).toBe(-20);
  });

  it('gira suavemente em direção ao alvo 360° e mantém o ângulo no neutro', () => {
    const start = { ...INITIAL_GAMEPAD_AIM_STATE, angleDeg: 0 };
    const first = stepAimState(start, { x: 0, y: -1 }, 1, 16);
    expect(first.hasInput).toBe(true);
    expect(first.angleDeg).toBeLessThan(0);
    expect(first.angleDeg).toBeGreaterThan(-90);

    let state = first;
    for (let frame = 0; frame < 180; frame += 1) {
      state = stepAimState(state, { x: 0, y: -1 }, 1, 16);
    }
    expect(state.angleDeg).toBeCloseTo(-90, 1);

    const neutral = stepAimState(state, { x: 0, y: 0 }, 1, 16);
    expect(neutral.hasInput).toBe(false);
    expect(neutral.angleDeg).toBeCloseTo(state.angleDeg, 6);
  });

  it('maior sensibilidade aproxima mais rápido e expande a retícula (clamp 120..420)', () => {
    const start = { ...INITIAL_GAMEPAD_AIM_STATE, angleDeg: 0 };
    const slow = stepAimState(start, { x: 1, y: 1 }, 0.3, 16);
    const normal = stepAimState(start, { x: 1, y: 1 }, 1, 16);
    const fast = stepAimState(start, { x: 1, y: 1 }, 2, 16);

    expect(slow.angleDeg).toBeLessThan(normal.angleDeg);
    expect(normal.angleDeg).toBeLessThan(fast.angleDeg);
    expect(fast.angleDeg).toBeLessThan(45);

    expect(slow.distancePx).toBeGreaterThanOrEqual(AIM_DISTANCE_MIN_PX);
    expect(fast.distancePx).toBeLessThanOrEqual(AIM_DISTANCE_MAX_PX);
    expect(fast.distancePx).toBeGreaterThan(slow.distancePx);
    expect(stepAimState(start, { x: 1, y: 0 }, 2, 16).distancePx).toBe(
      AIM_DISTANCE_MAX_PX,
    );
    expect(stepAimState(start, { x: 0.01, y: 0 }, 0.3, 16).distancePx).toBeGreaterThanOrEqual(
      AIM_DISTANCE_MIN_PX,
    );
  });

  it('respeita deadzone da mira (vetor zero não altera ângulo/distância)', () => {
    const state = { angleDeg: 33, distancePx: 280, hasInput: false };
    expect(stepAimState(state, { x: 0, y: 0 }, 1, 16)).toEqual({
      angleDeg: 33,
      distancePx: 280,
      hasInput: false,
    });
  });
});

describe('gamepadMath — prompts dinâmicos', () => {
  it('promptLabel alterna teclas e glyphs pelo último input', () => {
    expect(promptLabel('interact', 'keyboard')).toBe('[E]');
    expect(promptLabel('interact', 'gamepad')).toBe('(B)');
    expect(promptLabel('jump', 'keyboard')).toBe('[ESPAÇO]');
    expect(promptLabel('jump', 'gamepad')).toBe('(A)');
    expect(promptLabel('reload', 'keyboard')).toBe('[R]');
    expect(promptLabel('reload', 'gamepad')).toBe('(X)');
    expect(promptLabel('swap', 'gamepad')).toBe('(Y)');
    expect(promptLabel('fire', 'gamepad')).toBe('(RT)');
    expect(promptLabel('grapple', 'gamepad')).toBe('(LT/RB)');
    expect(promptLabel('quickUse', 'gamepad')).toBe('(LB)');
    expect(promptLabel('inventory', 'gamepad')).toBe('(START)');
    expect(promptLabel('settings', 'gamepad')).toBe('(SELECT)');
  });

  it('promptMode sobrescreve o último input quando não é auto', () => {
    expect(resolvePromptKind('auto', 'gamepad')).toBe('gamepad');
    expect(resolvePromptKind('auto', 'keyboard')).toBe('keyboard');
    expect(resolvePromptKind('keyboard', 'gamepad')).toBe('keyboard');
    expect(resolvePromptKind('gamepad', 'keyboard')).toBe('gamepad');

    expect(
      promptLabel('interact', 'gamepad', { promptMode: 'keyboard' }),
    ).toBe('[E]');
    expect(
      promptLabel('interact', 'keyboard', { promptMode: 'gamepad' }),
    ).toBe('(B)');
  });

  it('transformPrompt converte [E] e mantém a string intacta no teclado', () => {
    const raw = '[E] COMERCIANTE — NEGOCIAR';
    expect(transformPrompt(raw, 'keyboard')).toBe(raw);
    expect(transformPrompt(raw, 'gamepad')).toBe('(B) COMERCIANTE — NEGOCIAR');
    expect(
      transformPrompt(raw, 'gamepad', { preset: 'playstation' }),
    ).toBe('(○) COMERCIANTE — NEGOCIAR');
    expect(
      transformPrompt('ATIVAR SINALIZADOR [E]', 'gamepad', {
        preset: 'xbox',
      }),
    ).toBe('ATIVAR SINALIZADOR (B)');
    expect(
      transformPrompt(raw, 'gamepad', { promptMode: 'keyboard' }),
    ).toBe(raw);
    expect(
      transformPrompt(raw, 'keyboard', { promptMode: 'gamepad' }),
    ).toBe('(B) COMERCIANTE — NEGOCIAR');
  });
});

describe('gamepadMath — item rápido e estado UI', () => {
  it('LB/L1 escolhe medkit se HP < 60%; senão granada; senão medkit', () => {
    expect(
      resolveQuickUse({ hpRatio: 0.4, hasMedkit: true, hasGrenade: true }),
    ).toBe('medkit');
    expect(
      resolveQuickUse({ hpRatio: 0.9, hasMedkit: true, hasGrenade: true }),
    ).toBe('grenade');
    expect(
      resolveQuickUse({ hpRatio: 0.9, hasMedkit: true, hasGrenade: false }),
    ).toBe('medkit');
    expect(
      resolveQuickUse({ hpRatio: 0.4, hasMedkit: false, hasGrenade: true }),
    ).toBe('grenade');
    expect(
      resolveQuickUse({ hpRatio: 0.4, hasMedkit: false, hasGrenade: false }),
    ).toBe('none');
  });

  it('buildInputUiState resume conexão, último input e botões ativos', () => {
    const snapshot = readGamepadSnapshot(
      withButton(makePad(), 0),
    );
    const ui = buildInputUiState(snapshot, 'gamepad');
    expect(ui.connected).toBe(true);
    expect(ui.lastInputKind).toBe('gamepad');
    expect(ui.id).toBe('Xbox Wireless Controller');
    expect(ui.activeButtons).toContain('jump');
    expect(NEUTRAL_INPUT_UI_STATE).toMatchObject({
      lastInputKind: 'keyboard',
      connected: false,
      id: null,
    });
  });
});

describe('gamepadMath — sprint por L3/stickLeft (P5.2)', () => {
  it('L3 é o botão 10 e mapeia a ação lógica sprint', () => {
    expect(GAMEPAD_BUTTON_INDEX.stickLeft).toBe(10);
    expect(GAMEPAD_BUTTON_INDEX.jump).toBe(0);
    expect(GAMEPAD_BUTTON_INDEX.stickRight).toBe(11);
  });

  it('snapshot.sprint reflete apenas o botão 10 (digital ou analógico ≥ 0.5)', () => {
    expect(readGamepadSnapshot(makePad()).sprint).toBe(false);
    expect(NEUTRAL_GAMEPAD_SNAPSHOT.sprint).toBe(false);
    expect(readGamepadSnapshot(null).sprint).toBe(false);

    expect(readGamepadSnapshot(withButton(makePad(), 10)).sprint).toBe(true);
    expect(
      readGamepadSnapshot(withButton(makePad(), 10, false, 0.9)).sprint,
    ).toBe(true);
    expect(
      readGamepadSnapshot(withButton(makePad(), 10, false, 0.4)).sprint,
    ).toBe(false);
    // Outros botões não acionam sprint por acidente.
    expect(readGamepadSnapshot(withButton(makePad(), 0)).sprint).toBe(false);
  });

  it('snapshotActionDown/activeGamepadActions/buildInputUiState expõem sprint', () => {
    const idle = readGamepadSnapshot(makePad());
    const sprinting = readGamepadSnapshot(withButton(makePad(), 10));

    expect(snapshotActionDown(idle, 'sprint')).toBe(false);
    expect(snapshotActionDown(sprinting, 'sprint')).toBe(true);
    expect(activeGamepadActions(sprinting)).toContain('sprint');
    expect(activeGamepadActions(idle)).not.toContain('sprint');
    expect(buildInputUiState(sprinting, 'gamepad').activeButtons).toContain(
      'sprint',
    );
    expect(snapshotHasActivity(sprinting)).toBe(true);
  });

  it('snapshotHasNewPress detecta a borda de L3 sem disparar em hold', () => {
    const idle = readGamepadSnapshot(makePad());
    const sprinting = readGamepadSnapshot(withButton(makePad(), 10));

    expect(snapshotHasNewPress(idle, sprinting)).toBe(true);
    expect(snapshotHasNewPress(sprinting, sprinting)).toBe(false);
    expect(snapshotHasNewPress(sprinting, idle)).toBe(false);
  });
});
