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

describe('P5.2 — wiring de hotfixes na RaidScene', () => {
  it('BUG #8: cmd:goToBase herda o slot ativo da raid para a BaseScene', () => {
    const handler = blockBetween(
      "gameBus.on('cmd:goToBase'",
      "gameBus.on('cmd:startRun'",
    );
    expect(handler).toContain('this.inventory.setStashAvailable(true);');
    expect(handler).toContain('this.inventory.saveNow();');
    expect(handler).toContain("this.scene.start(sceneForCommand('cmd:goToBase'), {");
    expect(handler).toContain('slot: this.activeSlot,');
    expect(handler).toMatch(/this\.scene\.start\(sceneForCommand\('cmd:goToBase'\),\s*\{\s*slot: this\.activeSlot,/);
    expect(source).not.toContain(
      "this.scene.start(sceneForCommand('cmd:goToBase'));",
    );
  });

  it('Item #7: getEnemyLootSources exclui containers da sala do cofre', () => {
    const method = blockBetween(
      'private getEnemyLootSources(): AiLootSource[] {',
      'private applyMeleeKnockback(',
    );
    expect(method).toContain('const vaultContainerIds = new Set(');
    expect(method).toContain(
      '.filter((def) => def.roomId === this.layout.vaultRoomId)',
    );
    expect(method).toContain('.map((def) => def.id)');
    expect(method).toContain('if (vaultContainerIds.has(container.id)) {');
    expect(method).toContain('continue;');
    // O continue do cofre vem antes de qualquer push de container e pickups
    // continuam sendo expostos normalmente.
    expect(method.indexOf('vaultContainerIds.has(container.id)')).toBeLessThan(
      method.indexOf('kind: \'container\''),
    );
    expect(method).toContain("kind: 'pickup'");
    expect(source).toContain('getSources: () => this.getEnemyLootSources(),');
  });

  it('StatePublisher usa a estamina real do LocomotionSystem (fim do stub 100/100)', () => {
    const publisher = blockBetween(
      'this.statePublisher = new StatePublisher(',
      'this.statePublisher.publish()',
    );
    expect(publisher).toContain('stamina: () => this.locomotion.getStamina(),');
    expect(publisher).toContain(
      'maxStamina: () => this.locomotion.getMaxStamina(),',
    );
    expect(source).toContain('stamina: () => this.locomotion.getStamina(),');
    expect(source).toContain('maxStamina: () => this.locomotion.getMaxStamina(),');
  });
});

describe('P5.3 — Pet/Mini-Drone condicionado a petUnlocked na RaidScene', () => {
  it('toCompleteSave propaga petUnlocked para o shell v3 do abandono', () => {
    const complete = blockBetween(
      'function toCompleteSave(',
      '/** Formata um marco do relógio',
    );
    expect(complete).toContain('readonly petUnlocked?: boolean');
    expect(complete).toContain('save.petUnlocked === undefined');
    expect(complete).toContain('{ petUnlocked: save.petUnlocked }');
    expect(source).toContain('applyAbandonedRun(toCompleteSave(initialSave))');
  });

  it('PetFollower só é criado quando inventory.isPetUnlocked(); caso contrário pet=null', () => {
    const petBlock = blockBetween(
      '// P5.3: o Mini-Drone',
      '// WP3.1: consome e aplica o buff pré-raid',
    );
    expect(petBlock).toContain('if (this.inventory.isPetUnlocked()) {');
    expect(petBlock).toContain('this.pet = new PetFollower(this, this.catalog, {');
    expect(petBlock).toContain('this.pet = null;');
    expect(petBlock).toMatch(/if \(this\.inventory\.isPetUnlocked\(\)\) \{[\s\S]*new PetFollower/);
    expect(petBlock).toMatch(/\} else \{\s*this\.pet = null;\s*\}/);
    // Nenhuma criação antecipada/incondicional do Pet fora do bloco condicional.
    expect(countOccurrences('new PetFollower(')).toBe(1);
    expect(source.indexOf('new PetFollower(')).toBeGreaterThan(
      source.indexOf('if (this.inventory.isPetUnlocked()) {'),
    );
  });
});
