import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path: string): string => readFileSync(resolve(ROOT, path), 'utf8');

describe('WP4.11 — wiring da extração silenciosa e reforços contextuais', () => {
  const scene = read('src/game/scenes/RaidScene.ts');

  it('deriva, cria e registra o gatilho secreto no InteractionSystem', () => {
    expect(scene).toContain('deriveSilentTrigger(this.layout)');
    expect(scene).toContain('new SilentTrigger(this, {');
    expect(scene).toContain('this.interaction.register(trigger);');
    expect(scene).toContain('silentTriggerKind: this.silentTriggerPlan?.kind ?? null');
    expect(scene).toContain('this.createSilentTrigger();');
  });

  it('aplica custo/consumo pelo InventorySystem e destrava a saída silenciosa', () => {
    expect(scene).toContain('this.inventory.spendCredits(SILENT_HACKER_COST_CR)');
    expect(scene).toContain('this.inventory.consumeItemFromAnyGrid(');
    expect(scene).toContain('SILENT_OVERRIDE_ITEM_IDS');
    expect(scene).toContain('unlockSilent?.(kind)');
    expect(scene).toContain('SILENT_EXTRACTION_UNLOCKED_TOAST');
    expect(scene).toContain('silentTriggerConfirmSfx(kind)');
    expect(scene).toContain('silentTriggerDeniedSfx()');
  });

  it('publica a dica na interação trancada e emite pistas de luz/áudio', () => {
    expect(scene).toContain('handleSilentLockedInteract');
    expect(scene).toContain('payload.hint');
    expect(scene).toContain('getSilentTriggerPoints: () => this.getSilentTriggerLightPoints()');
    expect(scene).toContain("'audio:silent-trigger'");
    expect(scene).toContain('updateSilentTriggerCue()');
  });

  it('reforços recebem contexto de jogador, viewport, blockers e distância mínima', () => {
    const call = scene.indexOf('deriveExtractionReinforcements(');
    expect(call).toBeGreaterThan(-1);
    const block = scene.slice(call, call + 800);
    expect(block).toContain('this.player.center');
    expect(scene).toContain('this.cameras.main.worldView');
    expect(block).toContain('visionBlockers: this.visionBlockers');
    expect(block).toContain('minDistancePx: REINFORCEMENT_MIN_DISTANCE_PX');
    // WP4.10 integrado: a onda passa ordens táticas, alvo na base e direções.
    expect(scene).toContain('this.enemyAi.spawnReinforcements(spawns, {');
  });

  it('entidades usam catálogo + fallback, sem caminho solto de imagem', () => {
    for (const path of [
      'src/game/entities/ExtractionPoint.ts',
      'src/game/entities/SilentTrigger.ts',
    ]) {
      const source = read(path);
      expect(source).toContain("from '../../shared/silentExtractionMath'");
      expect(source).toContain('catalogPivotOrigin');
      expect(source).toContain('getCatalogDisplayScale');
      expect(source).toContain('createFallbackTexture');
      expect(source).not.toMatch(/assets\/[^'"]+\.png/);
    }
  });

  it('RaidStatus renderiza os rótulos explícitos de alarme vs silenciosa', () => {
    const source = read('src/ui/hud/RaidStatus.tsx');
    expect(source).toContain('EXTRACTION_ALARM_LABEL');
    expect(source).toContain('EXTRACTION_SILENT_LOCKED_LABEL');
    expect(source).toContain('EXTRACTION_SILENT_READY_LABEL');
    expect(source).toContain("gameBus.on('silentExtraction:state'");
  });
});
