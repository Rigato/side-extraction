import { describe, expect, it } from 'vitest';
import {
  EXTRACTION_ALARM_LABEL,
  EXTRACTION_SILENT_LOCKED_LABEL,
  EXTRACTION_SILENT_READY_LABEL,
  SILENT_EXTRACTION_UNLOCKED_TOAST,
  SILENT_HACKER_COST_CR,
  SILENT_OVERRIDE_ITEM_IDS,
  SILENT_TRIGGER_CUE_MAX_DISTANCE_PX,
  SILENT_TRIGGER_HINTS,
  SILENT_TRIGGER_KINDS,
  SILENT_TRIGGER_SPRITES,
  deriveSilentTrigger,
  deriveSilentTrigger as deriveAgain,
  resolveSilentExtractionPoint,
  silentTriggerConfirmSfx,
  silentTriggerCueFor,
  silentTriggerCueIntervalMs,
  silentTriggerCueVolume,
  silentTriggerDeniedSfx,
  silentTriggerHint,
  silentTriggerPrompt,
  silentTriggerPulseAlpha,
} from '../src/shared/silentExtractionMath';
import { SFX_KEYS } from '../src/shared/audio';
import { assignExtractionVariants } from '../src/shared/extractionAlarm';
import { BIOME_IDS, type BiomeId } from '../src/shared/biomes';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import type { SectorLayout } from '../src/shared/sector';

const SEEDS = [1, 7, 42, 1337, 20261209] as const;

function layoutsFor(seeds: readonly number[], biome: BiomeId): SectorLayout[] {
  return seeds.map((seed) => buildSector(seed, biome));
}

describe('WP4.11 — contratos puros da extração silenciosa', () => {
  it('mantém os textos exatos de dicas, rótulos e toast', () => {
    expect(SILENT_TRIGGER_HINTS).toEqual({
      lever: 'CIRCUITO SEM ENERGIA — BUSQUE O DISJUNTOR',
      hacker: 'ACESSO CRIPTOGRAFADO — PROCURE TERMINAL CLANDESTINO',
      override: 'TRAVA DE SEGURANÇA — REQUER OVERRIDE',
    });
    expect(silentTriggerHint('lever')).toBe(SILENT_TRIGGER_HINTS.lever);
    expect(EXTRACTION_ALARM_LABEL).toBe(
      'EXTRAÇÃO RUIDOSA [ALARME · DEFESA]',
    );
    expect(EXTRACTION_SILENT_LOCKED_LABEL).toBe(
      'EXTRAÇÃO SILENCIOSA [TRANCADA]',
    );
    expect(EXTRACTION_SILENT_READY_LABEL).toBe(
      'EXTRAÇÃO SILENCIOSA [LIBERADA]',
    );
    expect(SILENT_EXTRACTION_UNLOCKED_TOAST).toBe(
      'SAÍDA SILENCIOSA LIBERADA NO SETOR',
    );
    expect(SILENT_HACKER_COST_CR).toBe(150);
    expect(SILENT_OVERRIDE_ITEM_IDS).toEqual([
      'loot_electronics',
      'item_keycard',
    ]);
  });

  it('mapeia os 6 sprites de gatilho P4 e prompts contextuais', () => {
    const keys = new Set<string>();
    for (const kind of SILENT_TRIGGER_KINDS) {
      keys.add(SILENT_TRIGGER_SPRITES[kind].inactive);
      keys.add(SILENT_TRIGGER_SPRITES[kind].active);
      expect(silentTriggerPrompt(kind, false)).toContain('[E]');
      expect(silentTriggerPrompt(kind, true)).not.toContain('[E]');
    }
    expect([...keys].sort()).toEqual([
      'prop_hacker_terminal_done',
      'prop_hacker_terminal_idle',
      'prop_override_panel_locked',
      'prop_override_panel_open',
      'prop_silent_lever_off',
      'prop_silent_lever_on',
    ]);
    expect(silentTriggerPrompt('lever', false)).toBe('ACIONAR DISJUNTOR [E]');
    expect(silentTriggerPrompt('hacker', false)).toBe('PAGAR 150 CR [E]');
    expect(silentTriggerPrompt('override', false)).toBe(
      'USAR ELETRÔNICO/KEYCARD [E]',
    );
  });

  it('pistas de áudio/luz são sutis, determinísticas e com throttle por distância', () => {
    expect(
      silentTriggerCueIntervalMs(SILENT_TRIGGER_CUE_MAX_DISTANCE_PX),
    ).toBe(Number.POSITIVE_INFINITY);
    expect(silentTriggerCueIntervalMs(SILENT_TRIGGER_CUE_MAX_DISTANCE_PX + 1)).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(silentTriggerCueVolume(SILENT_TRIGGER_CUE_MAX_DISTANCE_PX)).toBe(0);
    expect(silentTriggerCueVolume(Number.NaN)).toBe(0);

    const far = silentTriggerCueIntervalMs(300);
    const near = silentTriggerCueIntervalMs(40);
    expect(near).toBeLessThan(far);
    expect(near).toBeGreaterThanOrEqual(700);
    expect(far).toBeLessThanOrEqual(1400);

    const nearVolume = silentTriggerCueVolume(40);
    const farVolume = silentTriggerCueVolume(300);
    expect(nearVolume).toBeGreaterThan(farVolume);
    expect(nearVolume).toBeLessThanOrEqual(0.3);
    expect(farVolume).toBeGreaterThan(0);

    for (const kind of SILENT_TRIGGER_KINDS) {
      const cue = silentTriggerCueFor(kind);
      expect(SFX_KEYS).toContain(cue.key);
      expect(cue.pitch).toBeGreaterThan(0);
    }
    for (const sfx of [
      silentTriggerConfirmSfx('lever'),
      silentTriggerConfirmSfx('hacker'),
      silentTriggerConfirmSfx('override'),
      silentTriggerDeniedSfx(),
    ]) {
      expect(SFX_KEYS).toContain(sfx.key);
      expect(sfx.volume).toBeGreaterThan(0);
      expect(sfx.volume).toBeLessThanOrEqual(1);
    }

    let min = Number.POSITIVE_INFINITY;
    let max = 0;
    for (let ms = 0; ms <= 5000; ms += 50) {
      const value = silentTriggerPulseAlpha(ms);
      expect(value).toBe(silentTriggerPulseAlpha(ms));
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    expect(min).toBeGreaterThanOrEqual(0.22 - 1e-9);
    expect(max).toBeLessThanOrEqual(0.55 + 1e-9);
    expect(max - min).toBeGreaterThan(0.2);
    expect(silentTriggerPulseAlpha(Number.NaN)).toBe(silentTriggerPulseAlpha(0));
  });
});

describe('WP4.11 — placement determinístico do gatilho secreto', () => {
  it('mesma seed/bioma ⇒ mesmo gatilho (deep equal); nunca repete no-op', () => {
    const layout = buildSector(42, 'industrial');
    const first = deriveSilentTrigger(layout);
    expect(first).not.toBeNull();
    expect(deriveAgain(layout)).toEqual(first);
    expect(first?.id).toBe(first?.id);
  });

  it('gera 1 gatilho válido em outra sala alcançável, fora do spawn e apoiado em superfície', () => {
    const seenKinds = new Set<string>();
    let total = 0;

    for (const seed of SEEDS) {
      for (const biome of BIOME_IDS) {
        const layout = buildSector(seed, biome);
        const silentPoint = resolveSilentExtractionPoint(layout);
        expect(silentPoint, `${biome}/${seed}: sem saída silenciosa`).not.toBeNull();
        if (!silentPoint) {
          continue;
        }
        const plan = deriveSilentTrigger(layout);
        expect(plan, `${biome}/${seed}`).not.toBeNull();
        if (!plan) {
          continue;
        }
        total += 1;
        seenKinds.add(plan.kind);

        expect(plan.extractionId).toBe(silentPoint.id);
        expect(plan.hint).toBe(SILENT_TRIGGER_HINTS[plan.kind]);
        expect(plan.roomId).not.toBe(silentPoint.roomId);
        expect(plan.roomId).not.toBe(
          layout.rooms.find((room) => room.kind === 'spawn')?.id,
        );
        expect(plan.roomId).not.toBe(layout.vaultRoomId);
        expect(plan.costCredits).toBe(
          plan.kind === 'hacker' ? SILENT_HACKER_COST_CR : null,
        );
        expect(plan.acceptedItems).toEqual(
          plan.kind === 'override' ? [...SILENT_OVERRIDE_ITEM_IDS] : [],
        );

        const room = layout.rooms.find((candidate) => candidate.id === plan.roomId);
        expect(room, `${biome}/${seed}: sala ausente`).toBeDefined();
        if (!room) {
          continue;
        }
        expect(plan.x).toBeGreaterThanOrEqual(room.bounds.x);
        expect(plan.x).toBeLessThanOrEqual(room.bounds.x + room.bounds.width);
        expect(plan.y).toBeGreaterThanOrEqual(room.bounds.y);
        expect(plan.y).toBeLessThanOrEqual(room.bounds.y + room.bounds.height);

        const supportingSolid = room.solids.find(
          (solid) =>
            solid.y === plan.y &&
            plan.x >= solid.x &&
            plan.x <= solid.x + solid.width &&
            solid.height <= 48,
        );
        expect(supportingSolid, `${biome}/${seed}: sem apoio em superfície`).toBeDefined();

        for (const container of layout.containers) {
          if (container.roomId !== room.id) {
            continue;
          }
          const overlap =
            plan.x - 18 < container.x + 48 &&
            plan.x + 18 > container.x &&
            plan.y - 42 < container.y + 48 &&
            plan.y > container.y;
          expect(overlap, `${biome}/${seed}: gatilho sobre container`).toBe(false);
        }
      }
    }

    expect(total).toBeGreaterThanOrEqual(SEEDS.length * BIOME_IDS.length);
    expect([...seenKinds].sort()).toEqual(['hacker', 'lever', 'override']);
  });

  it('é determinístico também na distribuição de kinds ao longo de seeds', () => {
    const counts: Record<string, number> = { lever: 0, hacker: 0, override: 0 };
    for (let seed = 1; seed <= 18; seed += 1) {
      const layout = buildSector(seed, 'industrial');
      const plan = deriveSilentTrigger(layout);
      expect(plan).not.toBeNull();
      if (plan) {
        counts[plan.kind] = (counts[plan.kind] ?? 0) + 1;
      }
    }
    expect(counts.lever).toBeGreaterThan(0);
    expect(counts.hacker).toBeGreaterThan(0);
    expect(counts.override).toBeGreaterThan(0);
  });

  it('resolve o mesmo ponto silencioso de assignExtractionVariants e devolve null com 1 ponto', () => {
    const layout = buildSector(42, 'industrial');
    const assignments = assignExtractionVariants(
      layout.extractionPoints.map((point) => ({
        id: point.id,
        x: point.x,
        y: point.y,
      })),
      layout.spawn,
    );
    const expected = assignments.find((entry) => entry.variant === 'silent');
    expect(resolveSilentExtractionPoint(layout)?.id).toBe(expected?.id);

    const single: SectorLayout = {
      ...layout,
      extractionPoints: layout.extractionPoints.slice(0, 1),
    };
    expect(resolveSilentExtractionPoint(single)).toBeNull();
    expect(deriveSilentTrigger(single)).toBeNull();
  });
});
