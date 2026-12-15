import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(
  resolve(ROOT, 'src/game/scenes/RaidScene.ts'),
  'utf8',
);

function countOccurrences(needle: string): number {
  return source.split(needle).length - 1;
}

describe('WP4.4/WP4.5 — wiring na RaidScene', () => {
  it('mantém `solids` cheio e um array derivado de raycast com referência estável', () => {
    expect(source).toContain('private raycastSolids: RaycastSolidBounds[] = [];');
    expect(source).toContain('this.raycastSolids = level.raycastSolids;');
    // Campo + create: nenhum outro método troca o array (push/splice preservam a ref).
    expect(countOccurrences('this.raycastSolids =')).toBe(2);
    expect(countOccurrences('this.solids =')).toBe(2);
  });

  it('grapple e projéteis consomem as AABBs finas', () => {
    const grapple = source.indexOf('new GrappleSystem(');
    const raycastArg = source.indexOf('this.raycastSolids,', grapple);
    expect(grapple).toBeGreaterThan(-1);
    expect(raycastArg).toBeGreaterThan(grapple);
    expect(source).toContain('getSolids: () => this.raycastSolids,');
  });

  it('drops usam os sólidos reais do setor (WP4.4)', () => {
    const loot = source.indexOf('new LootSystem({');
    const getSolids = source.indexOf('getSolids: () => this.layout.solids,', loot);
    expect(loot).toBeGreaterThan(-1);
    expect(getSolids).toBeGreaterThan(loot);
    expect(getSolids - loot).toBeLessThan(400);
  });

  it('porta e barricadas espelham remoções no array de raycast', () => {
    expect(source).toContain('this.raycastSolids.push(rect);');
    expect(source).toContain(
      'removeRaycastSolidRefs(this.raycastSolids, [entry.rect]);',
    );
    expect(source).toContain(
      'for (const list of [this.solids, this.raycastSolids, this.aiSolids]) {',
    );
  });
});

function blockBetween(start: string, end: string): string {
  const from = source.indexOf(start);
  expect(from, `início ausente: ${start}`).toBeGreaterThan(-1);
  const to = source.indexOf(end, from);
  expect(to, `fim ausente: ${end}`).toBeGreaterThan(from);
  return source.slice(from, to);
}

describe('WP4.10 — integração final da IA tática na RaidScene', () => {
  it('injeta layout lazy e o callback de rádio no EnemyAiSystem', () => {
    const ai = blockBetween(
      'this.enemyAi = new EnemyAiSystem(this, {',
      'this.weapon = new WeaponSystem(',
    );
    expect(ai).toContain('getLayout: () => this.layout,');
    expect(ai).toContain(
      'onRadioAlert: (event) => this.handleRadioAlert(event),',
    );
    // `this.layout` já existe quando o sistema é criado (getter lazy cobre restart).
    const layoutAt = source.indexOf('this.layout = buildSector(');
    const aiAt = source.indexOf('this.enemyAi = new EnemyAiSystem(');
    expect(layoutAt).toBeGreaterThan(-1);
    expect(aiAt).toBeGreaterThan(layoutAt);
    expect(source).toContain('type RadioAlertEvent,');
  });

  it('rádio: SFX espacial discreto + marcador transitório com tween', () => {
    const radio = blockBetween(
      'private handleRadioAlert(',
      'private createLightingAndFog()',
    );
    expect(radio).toContain("gameBus.emit('audio:sfx', {");
    expect(radio).toContain("key: 'anomaly_electric_hum'");
    expect(radio).toContain('volume: 0.26');
    expect(radio).toContain('pitch: 0.86');
    expect(radio).toContain('x: event.x');
    expect(radio).toContain('y: event.y');
    expect(radio).toContain('this.add.container(event.x, event.y - 40)');
    expect(radio).toContain("'RÁDIO'");
    expect(radio).toContain('this.tweens.add({');
    expect(radio).toContain('duration: 620');
    expect(radio).toContain('this.radioMarkers.delete(container)');
    expect(radio).toContain('container.destroy(true)');
    expect(radio).toContain('this.radioMarkers.set(container, tween)');
  });

  it('limpa os marcadores de rádio no restart sem vazar tween', () => {
    expect(source).toContain('private readonly radioMarkers = new Map<');
    expect(countOccurrences('this.radioMarkers.clear();')).toBe(2);
    const cleanupAt = source.indexOf('private cleanup(): void {');
    expect(cleanupAt).toBeGreaterThan(-1);
    const cleanup = source.slice(cleanupAt);
    expect(cleanup).toContain('for (const [container, tween] of this.radioMarkers) {');
    expect(cleanup).toContain('tween.stop();');
    expect(cleanup).toContain('container.destroy(true);');
  });

  it('ondas passam ordem tática, alvo na base da extração e direções reais', () => {
    const wave = blockBetween(
      'private handleExtractionReinforcementWave(',
      'private toRunExtractionState()',
    );
    expect(wave).toContain(
      'this.getExtractionPointDefinition(payload.extractionId)',
    );
    expect(wave).toContain(
      "const initialMode = payload.wave % 2 === 1 ? 'engage' : 'reposition_flank';",
    );
    expect(wave).toContain('this.enemyAi.spawnReinforcements(spawns, {');
    expect(wave).toContain('initialMode,');
    expect(wave).toContain(
      'targetPoint: point ? { x: point.x, y: point.y } : null,',
    );
    expect(wave).toContain('entryDirections: point?.entryDirections,');
    // Ambas as ordens aparecem ao longo do alarme (onda 1 e onda 2).
    expect(wave).toContain("'engage'");
    expect(wave).toContain("'reposition_flank'");
    expect(wave).not.toContain('this.enemyAi.spawnReinforcements(spawns);');
    // FoW e o resto da onda seguem intactos.
    expect(wave).toContain('this.registerEnemyFogTargets(spawned);');
    expect(wave).toContain('this.fog?.setTargets(this.fogTargets);');
    expect(wave).toContain('this.cameras.main.worldView');
    expect(wave).toContain('visionBlockers: this.visionBlockers');
    expect(wave).toContain('minDistancePx: REINFORCEMENT_MIN_DISTANCE_PX');
    expect(wave).toContain('REFORÇOS HOSTIS NA ZONA');
  });

  it('resolve a definição da extração pelo id e preserva patrulhas legadas', () => {
    const lookup = blockBetween(
      'getExtractionPointDefinition(',
      'getSilentTrigger(',
    );
    expect(lookup).toContain('this.layout.extractionPoints.find(');
    expect(lookup).toContain('point.id === extractionId');
    expect(lookup).toContain('?? null');
    expect(source).toContain('type SectorExtractionPoint,');

    const patrols = blockBetween(
      'private releaseWanderingPatrols(',
      'private startRun()',
    );
    expect(patrols).toContain('this.enemyAi.spawnReinforcements(spawns);');
    expect(patrols).toContain('this.registerEnemyFogTargets(spawned);');
  });
});
