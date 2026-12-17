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

describe('P5.10 — política de morte e abandono na RaidScene', () => {
  it('handleRunEnd captura conteúdos antes de handleDeath(runSeed) e combina lostEquipped no lost', () => {
    const block = blockBetween(
      'protected handleRunEnd(',
      'protected handleExtractionComplete(',
    );
    const deathAt = block.indexOf('this.inventory.handleDeath(this.runSeed)');
    expect(deathAt).toBeGreaterThan(-1);
    expect(block).toContain('const belt = this.inventory.getBeltGrid();');
    expect(block).toContain('...this.inventory.getBackpack().items,');
    expect(block).toContain('penalty.lostEquipped');
    expect(block).toContain(
      'computeLost([...contentLosses, ...equippedLosses])',
    );
    // Captura dos conteúdos ocorre antes de handleDeath; lostEquipped depois.
    expect(block.indexOf('this.inventory.getBackpack().items')).toBeLessThan(
      deathAt,
    );
    expect(block.indexOf('penalty.lostEquipped', deathAt)).toBeGreaterThan(
      deathAt,
    );
    expect(
      block.indexOf('computeLost([...contentLosses, ...equippedLosses])', deathAt),
    ).toBeGreaterThan(deathAt);
  });

  it('toast de boot de run abandonada informa mochila/cinto perdidos e equipamento danificado', () => {
    expect(source).toContain(
      "'INCURSÃO INTERROMPIDA — MOCHILA E CINTO PERDIDOS; EQUIPAMENTO DANIFICADO'",
    );
    // A wiring preservada da política de abandono no boot continua presente.
    expect(source).toContain('applyAbandonedRun(toCompleteSave(initialSave))');
  });

  it('toasts de abandono na BaseScene/ArenaScene refletem a penalidade P5.10 (sem copy antiga)', () => {
    const base = readFileSync(resolve(ROOT, 'src/game/scenes/BaseScene.ts'), 'utf8');
    const arena = readFileSync(resolve(ROOT, 'src/game/scenes/ArenaScene.ts'), 'utf8');
    expect(base).toContain(
      "'INCURSÃO INTERROMPIDA — MOCHILA E CINTO PERDIDOS; EQUIPAMENTO DANIFICADO'",
    );
    expect(base).not.toContain('MOCHILA E CINTO PADRÃO RESTAURADOS');
    expect(arena).toContain(
      'ARENA INTERROMPIDA — MOCHILA E CINTO PERDIDOS; EQUIPAMENTO DANIFICADO; PRÊMIOS NÃO EXTRAÍDOS PERDIDOS.',
    );
    expect(arena).not.toContain('ARENA INTERROMPIDA — EQUIPAMENTO PRESERVADO');
  });

  it('extração não chama handleDeath (mochila intacta)', () => {
    const extraction = blockBetween(
      'protected handleExtractionComplete(',
      'private handleAlarmStarted(',
    );
    expect(extraction).not.toContain('handleDeath');
    expect(extraction).toContain("outcome: 'extracted'");
    expect(extraction).toContain('carried: computeCarried(this.inventory.getBackpack().items)');
  });
});

describe('P5.5 — VFX de dano na RaidScene (shake, número flutuante, faíscas e cleanup)', () => {
  it('assina combat:hit no Event Bus dentro do bloco de unsubscribers e limpa VFX em create/cleanup', () => {
    expect(source).toContain("gameBus.on('combat:hit', (payload) => {");
    expect(source).toContain('this.handleCombatHitVfx(payload);');
    const createAt = source.indexOf('create(): void {');
    const pushAt = source.indexOf('this.unsubscribers.push(', createAt);
    const pageHideAt = source.indexOf('this.onPageHide = () => {', createAt);
    expect(pushAt).toBeGreaterThan(createAt);
    expect(pageHideAt).toBeGreaterThan(pushAt);
    expect(source.slice(pushAt, pageHideAt)).toContain(
      "gameBus.on('combat:hit', (payload) => {",
    );
    expect(source).toContain('private readonly combatVfxObjects = new Set<');
    expect(source).toContain('private readonly combatVfxTweens = new Set<');
    expect(source).toContain('private combatVfxSequence = 0;');
    expect(source).toContain('this.combatVfxSequence = 0;');
    expect(countOccurrences('this.clearCombatVfx();')).toBe(2);
    const cleanup = source.slice(source.indexOf('private cleanup(): void {'));
    expect(cleanup).toContain('for (const unsubscribe of this.unsubscribers) {');
    expect(cleanup).toContain('this.clearCombatVfx();');
  });

  it('jogador: micro camera shake 110ms escalado pelo dano com clamp', () => {
    const handle = blockBetween(
      'private handleCombatHitVfx(',
      'private spawnEnemyDamageVfx(',
    );
    expect(handle).toContain(
      "private handleCombatHitVfx(payload: GameEventMap['combat:hit']): void",
    );
    expect(handle).toContain('typeof damage !== \'number\'');
    expect(handle).toContain('!Number.isFinite(damage)');
    expect(handle).toContain('damage <= 0');
    expect(handle).toContain("if (payload.targetId === 'player') {");
    expect(handle).toContain('if (!this.player || !this.player.isAlive()) {');
    expect(handle).toContain(
      'const scale = Math.max(0.45, Math.min(1.6, damage / 25));',
    );
    expect(handle).toContain('this.cameras.main.shake(110, 0.0045 * scale);');
    expect(handle).toContain("typeof payload.x !== 'number'");
    expect(handle).toContain("typeof payload.y !== 'number'");
    expect(handle).toContain('!Number.isFinite(payload.x)');
    expect(handle).toContain('!Number.isFinite(payload.y)');
    expect(handle).toContain(
      'this.spawnEnemyDamageVfx(payload.x, payload.y, damage);',
    );
  });

  it('inimigo: número -N monospace subindo 26px em 550ms + 5 faíscas 3×3 em 220ms sem random', () => {
    const vfx = blockBetween(
      'private spawnEnemyDamageVfx(',
      'private clearCombatVfx(',
    );
    expect(vfx).toContain('const amount = Math.max(1, Math.round(damage));');
    expect(vfx).toContain('.text(x, y - 6, `-${amount}`, {');
    expect(vfx).toContain("fontFamily: 'monospace'");
    expect(vfx).toContain("color: '#ffe6a8'");
    expect(vfx).toContain('strokeThickness: 3');
    expect(vfx).toContain('.setDepth(2000)');
    expect(vfx).toContain('y: y - 32,');
    expect(vfx).toContain('duration: 550,');
    expect(vfx).toContain('text.destroy();');
    expect(vfx).toContain('for (let index = 0; index < 5; index += 1)');
    expect(vfx).toContain('.rectangle(x, y, 3, 3, color)');
    expect(vfx).toContain('.setDepth(1999)');
    expect(vfx).toContain('duration: 220,');
    expect(vfx).toContain('particle.destroy();');
    expect(vfx).toContain('const colors = [0xf2c14e, 0xe06c5a, 0x8a857c] as const;');
    // Direção/distância determinísticas por sequência + índice, sem Math.random.
    expect(vfx).toContain('const sequence = this.combatVfxSequence;');
    expect(vfx).toContain('this.combatVfxSequence += 1;');
    expect(vfx).toContain('const angleDeg = (sequence * 53 + index * 72 + 11) % 360;');
    expect(vfx).toContain('const distance = 12 + ((sequence * 7 + index * 5) % 12);');
    expect(vfx).not.toContain('Math.random');
    // Rastreamento para cleanup: ambos os tipos entram nos sets.
    expect(vfx).toContain('this.combatVfxObjects.add(text);');
    expect(vfx).toContain('this.combatVfxTweens.add(textTween);');
    expect(vfx).toContain('this.combatVfxObjects.add(particle);');
    expect(vfx).toContain('this.combatVfxTweens.add(particleTween);');
    expect(vfx).toContain('this.combatVfxObjects.delete(text);');
    expect(vfx).toContain('this.combatVfxObjects.delete(particle);');
  });

  it('clearCombatVfx para tweens, destrói objetos e limpa os sets', () => {
    const clear = blockBetween(
      'private clearCombatVfx(): void {',
      'private cleanup(): void {',
    );
    expect(clear).toContain('for (const tween of this.combatVfxTweens) {');
    expect(clear).toContain('tween.stop();');
    expect(clear).toContain('this.combatVfxTweens.clear();');
    expect(clear).toContain('for (const object of this.combatVfxObjects) {');
    expect(clear).toContain('object.destroy();');
    expect(clear).toContain('this.combatVfxObjects.clear();');
    expect(clear.indexOf('tween.stop();')).toBeLessThan(
      clear.indexOf('this.combatVfxTweens.clear();'),
    );
    expect(clear.indexOf('object.destroy();')).toBeLessThan(
      clear.indexOf('this.combatVfxObjects.clear();'),
    );
  });

  it('Enemy.takeDamage encadeia EnemyVisual.flashHit', () => {
    const enemySource = readFileSync(
      resolve(ROOT, 'src/game/entities/Enemy.ts'),
      'utf8',
    );
    const start = enemySource.indexOf('takeDamage(amount: number');
    const end = enemySource.indexOf('heal(amount: number', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(enemySource.slice(start, end)).toContain('this.visual.flashHit();');
  });
});

describe('P5.9 — medkits leve/tático dinâmicos na raid e arena', () => {
  it('RaidScene e ArenaScene curam por CONSUMABLE_DEFS × medkitHealMultiplier e aceitam item_medkit_large', () => {
    const arenaSource = readFileSync(
      resolve(ROOT, 'src/game/scenes/ArenaScene.ts'),
      'utf8',
    );
    for (const [label, text] of [
      ['RaidScene', source],
      ['ArenaScene', arenaSource],
    ] as const) {
      expect(text, label).toContain(
        'const healAmount = getConsumableDef(def.id)?.healAmount;',
      );
      expect(text, label).toContain(
        'this.inventory.getSkillModifiers().medkitHealMultiplier',
      );
      expect(text, label).toContain(
        'this.player.heal(healAmount * healMultiplier)',
      );
      expect(text, label).toContain("defId === 'item_medkit_large'");
    }
  });

  it('TestRoomScene também cura por CONSUMABLE_DEFS × medkitHealMultiplier (leve e tático)', () => {
    const testRoomSource = readFileSync(
      resolve(ROOT, 'src/game/scenes/TestRoomScene.ts'),
      'utf8',
    );
    expect(testRoomSource).toContain(
      'const healAmount = getConsumableDef(def.id)?.healAmount;',
    );
    expect(testRoomSource).toContain(
      'this.inventory.getSkillModifiers().medkitHealMultiplier',
    );
    expect(testRoomSource).toContain(
      'this.player.heal(healAmount * healMultiplier)',
    );
    expect(testRoomSource).not.toContain('MEDKIT_HEAL_AMOUNT');
  });
});
