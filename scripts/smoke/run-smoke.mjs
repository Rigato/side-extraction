#!/usr/bin/env node
/**
 * ONDA 4G — smoke de navegador do ciclo completo de run (v0.4).
 *
 * Roda contra o build de produção: executa `npm run build`, sobe `vite preview`
 * numa porta determinística e dirige o jogo com Playwright/Chromium. Qualquer
 * etapa que falhe — incluindo UM único erro de console/pageerror — encerra com
 * saída non-zero. Screenshots de QA visual ficam em `scripts/smoke/artifacts/`
 * (fora do git).
 *
 * WP4.1: o boot padrão `/` agora abre o Menu Principal. O ciclo de raid usa a
 * rota explícita `?raid=1` (que continua indo direto à RaidScene, sem menu).
 *
 * Uso: npm run smoke:run
 * Variáveis opcionais: SMOKE_PORT (padrão 4179), SMOKE_SKIP_BUILD=1 (depuração).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ARTIFACTS = path.join(ROOT, 'scripts', 'smoke', 'artifacts');
const PORT = Number(process.env.SMOKE_PORT ?? '4179');
const BASE = `http://127.0.0.1:${PORT}`;
/** `/` = Menu Principal (WP4.1); `?raid=1` = RaidScene direta, sem menu. */
const MENU_URL = `${BASE}/`;
const RAID_URL = `${BASE}/?raid=1`;
const STEP_TIMEOUT_MS = 30_000;
const SKIP_BUILD = process.env.SMOKE_SKIP_BUILD === '1';
const SEED_42_HEX = '0x0000002A';
const CYCLE_MARKER = 'v04-onda-4g';

const results = [];
const consoleErrors = [];
const consoleWarnings = [];

let browser = null;
let server = null;
let page = null;

function log(message) {
  console.log(`[smoke] ${message}`);
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

/** Executa `npm run build` com saída visível; falha => smoke falha. */
async function runBuild() {
  if (SKIP_BUILD) {
    log('build ignorado (SMOKE_SKIP_BUILD=1) — use apenas ao depurar o smoke');
    return;
  }

  log('npm run build');
  await new Promise((resolve, reject) => {
    const child = spawn('npm', ['run', 'build'], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`npm run build falhou (código ${code ?? signal})`));
      }
    });
  });
}

/** Etapa com timeout explícito, resultado impressivo e registro para o resumo. */
async function step(name, fn, timeoutMs = STEP_TIMEOUT_MS) {
  const started = Date.now();
  let timer;
  log(`INÍCIO  ${name}`);
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`timeout de ${timeoutMs} ms em "${name}"`)),
          timeoutMs,
        );
      }),
    ]);
    const ms = Date.now() - started;
    results.push({ name, status: 'OK', ms });
    log(`OK      ${name} (${ms} ms)`);
  } catch (error) {
    const ms = Date.now() - started;
    const message = describeError(error);
    results.push({ name, status: 'FALHA', ms, message });
    log(`FALHA   ${name}: ${message}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function attachConsoleCollectors(target) {
  target.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error') {
      consoleErrors.push(`console.error: ${text}`);
    } else if (message.type() === 'warning') {
      consoleWarnings.push(`console.warn: ${text}`);
    }
  });
  target.on('pageerror', (error) => {
    consoleErrors.push(`pageerror: ${describeError(error)}`);
  });
  target.on('crash', () => {
    consoleErrors.push('página travou (page crash)');
  });
}

async function shot(fileName) {
  const target = path.join(ARTIFACTS, fileName);
  await page.screenshot({ path: target, animations: 'disabled' });
  log(`screenshot: ${target}`);
}

/** Espera o HUD React + o canvas Phaser + o relógio da raid. */
async function waitRaid(seedHex = null) {
  await page
    .getByRole('button', { name: /console de debug/ })
    .waitFor({ state: 'visible', timeout: 15_000 });
  const canvas = page.locator('canvas').first();
  await canvas.waitFor({ state: 'visible', timeout: 15_000 });
  const box = await canvas.boundingBox();
  assert.ok(
    box && box.width > 0 && box.height > 0,
    'canvas Phaser não tem dimensão positiva',
  );
  await page.getByRole('timer').waitFor({ state: 'visible', timeout: 15_000 });

  if (seedHex !== null) {
    await page.waitForFunction(
      (expected) =>
        document
          .querySelector('aside[aria-label="Telemetria da raid"]')
          ?.textContent?.includes(expected) === true,
      `SEED ${seedHex}`,
      { timeout: 15_000 },
    );
  }
}

async function expandTelemetry() {
  const button = page.getByRole('button', { name: 'Abrir console de debug' });
  if ((await button.count()) > 0) {
    await button.click();
  }
}

async function readTimer() {
  return (await page.getByRole('timer').textContent()).trim();
}

/** Confirma que o relógio avança (delta real, não só DOM estático). */
async function assertClockRuns(label) {
  const before = await readTimer();
  await page.waitForFunction(
    (previous) => {
      const element = document.querySelector('[role="timer"]');
      return element !== null && element.textContent?.trim() !== previous;
    },
    before,
    { timeout: 8_000 },
  );
  const after = await readTimer();
  log(`${label}: ${before} -> ${after}`);
  assert.notEqual(after, before, `${label}: relógio não avançou`);
}

/** Lê o valor de uma linha <dt>/<dd> da telemetria (ou da raid). */
async function readRow(label) {
  return page.evaluate((wanted) => {
    const cell = Array.from(document.querySelectorAll('dt')).find(
      (element) => element.textContent?.trim() === wanted,
    );
    return cell?.nextElementSibling?.textContent?.trim() ?? null;
  }, label);
}

async function readSeed() {
  const text = await page
    .locator('aside[aria-label="Telemetria da raid"]')
    .innerText();
  const match = /SEED\s+(0x[0-9A-F]{8})/.exec(text);
  assert.ok(match, `seed não encontrado na telemetria: ${text.slice(0, 160)}`);
  return match[1];
}

async function cleanup() {
  if (browser) {
    try {
      await browser.close();
    } catch (error) {
      log(`aviso ao fechar browser: ${describeError(error)}`);
    }
    browser = null;
  }
  if (server) {
    try {
      await server.close();
    } catch (error) {
      log(`aviso ao fechar preview: ${describeError(error)}`);
    }
    server = null;
  }
}

function printSummary() {
  console.log('');
  console.log('===== RESUMO — SMOKE CICLO DE RUN (ONDA 4G) =====');
  for (const result of results) {
    const prefix = result.status === 'OK' ? '[OK]  ' : '[FALHA]';
    console.log(`${prefix} ${result.name} — ${result.ms} ms`);
    if (result.message) {
      console.log(`       ${result.message}`);
    }
  }
  console.log(`ERROS DE CONSOLE: ${consoleErrors.length}`);
  for (const error of consoleErrors) {
    console.log(`  - ${error}`);
  }
  console.log(`AVISOS DE CONSOLE: ${consoleWarnings.length} (não falham o smoke)`);
  console.log(`SCREENSHOTS: ${ARTIFACTS}`);
  console.log(
    `RESULTADO: ${results.every((item) => item.status === 'OK') ? 'PASS' : 'FAIL'}`,
  );
  console.log('=================================================');
}

async function main() {
  assert.ok(
    Number.isInteger(PORT) && PORT > 0 && PORT < 65_536,
    `SMOKE_PORT inválida: ${PORT}`,
  );

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      console.error(`[smoke] sinal ${signal} recebido; encerrando.`);
      process.exitCode = 130;
      void cleanup().finally(() => process.exit(process.exitCode));
    });
  }

  await mkdir(ARTIFACTS, { recursive: true });
  await runBuild();

  server = await preview({
    root: ROOT,
    preview: { host: '127.0.0.1', port: PORT, strictPort: true },
  });
  log(`vite preview em ${BASE}`);

  browser = await chromium.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
  });
  page = await browser.newPage({
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 1,
  });
  page.setDefaultTimeout(12_000);
  attachConsoleCollectors(page);

  // 0) WP4.1: o boot padrão (sem query) agora abre o Menu Principal.
  await step('0 — boot padrão abre o Menu Principal (3 slots)', async () => {
    await page.goto(MENU_URL, {
      waitUntil: 'domcontentloaded',
      timeout: 20_000,
    });
    await page
      .getByRole('dialog', { name: 'Menu Principal' })
      .waitFor({ state: 'visible', timeout: 15_000 });
    assert.equal(
      await page.getByRole('heading', { name: 'SIDE EXTRACTION' }).count(),
      1,
      'título SIDE EXTRACTION ausente no Menu Principal',
    );
    for (const slot of [1, 2, 3]) {
      assert.equal(
        await page.getByRole('heading', { name: `SLOT ${slot}` }).count(),
        1,
        `card SLOT ${slot} ausente no Menu Principal`,
      );
    }
    await shot('00-main-menu.png');
  });

  // a) Boot da raid pela rota explícita ?raid=1 (o "/" agora é o Menu Principal).
  await step('a — boot da raid (canvas, HUD, relógio, stash travada)', async () => {
    await page.goto(RAID_URL, {
      waitUntil: 'domcontentloaded',
      timeout: 20_000,
    });
    await waitRaid();
    assert.equal(
      await page.locator('section[aria-label="STASH, armazenamento"]').count(),
      0,
      'a stash não pode aparecer durante a raid',
    );
    await expandTelemetry();
    await assertClockRuns('relógio no boot');
    // Marcador de documento: prova que o ciclo c→nova raid não usou reload.
    await page.evaluate((marker) => {
      window.__smokeCycleMarker = marker;
    }, CYCLE_MARKER);
  });

  // b) Screenshots de QA visual + comandos sintéticos.
  await step('b1 — screenshot da raid inicial ( FoW / lanterna / plataformas )', () =>
    shot('01-raid-initial.png'),
  );

  await step('b2 — tecla G (arremesso ou toast de sem granada)', async () => {
    // O primeiro frame do Phaser pode demorar mais que o HUD React (14 rigs
    // chibi + mundo). Deixa o loop rodar antes de injetar a tecla, senão o
    // keydown/keyup cai antes do primeiro `update` e o JustDown se perde.
    await page.waitForTimeout(600);
    const before = await readRow('GRANADAS');
    await page.keyboard.down('g');
    await page.waitForTimeout(400);
    await page.keyboard.up('g');

    const toast = page
      .locator('[aria-live="polite"] [role="status"]')
      .filter({ hasText: /GRANADA/i })
      .first();
    const toastVisible = await toast
      .waitFor({ state: 'visible', timeout: 4_000 })
      .then(() => true)
      .catch(() => false);
    const after = await readRow('GRANADAS');
    const consumed =
      before !== null && after !== null && Number(after) < Number(before);

    assert.ok(
      toastVisible || consumed,
      `G sem efeito observável: GRANADAS ${before} -> ${after}; nenhum toast de granada`,
    );
    log(
      `G: GRANADAS ${before} -> ${after}; toast=${
        toastVisible ? (await toast.innerText()).replace(/\s+/g, ' ') : 'não'
      }`,
    );
    await shot('02-after-g.png');
  });

  await step('b3 — tecla S (crouch / drop-through)', async () => {
    await page.keyboard.down('s');
    await page.waitForTimeout(350);
    const crouch = await readRow('CROUCH');
    await shot('03-after-s.png');
    await page.keyboard.up('s');
    log(`S: CROUCH=${crouch ?? '—'} (SIM=crouch; NÃO=pode ser drop-through)`);
  });

  // c) Ciclo completo: morte → resultado → abrigo → nova incursão (sem reload).
  await step('c1 — SIMULAR MORTE → tela de resultado', async () => {
    await page.getByRole('button', { name: 'SIMULAR MORTE' }).click();
    const dialog = page.getByRole('dialog', { name: 'Resultado da incursão' });
    await dialog.waitFor({ state: 'visible', timeout: 15_000 });
    const text = await dialog.innerText();
    assert.match(text, /SEED/, 'resultado não mostra a seed da run');
    assert.match(text, /IR PARA A BASE/, 'resultado não oferece volta à base');
    await shot('04-result.png');
  });

  await step('c2 — resultado → abrigo com stash destravada', async () => {
    await page.getByRole('button', { name: 'IR PARA A BASE' }).click();
    // A BaseScene entra em uiMode 'game': o Abrigo abre pelo atalho do HUD
    // (`STASH & LOADOUT`), não automaticamente no boot da cena.
    const stashShortcut = page.getByRole('button', { name: /STASH & LOADOUT/ });
    await stashShortcut.waitFor({ state: 'visible', timeout: 15_000 });
    await stashShortcut.click();
    await page
      .getByRole('dialog', { name: 'Abrigo' })
      .waitFor({ state: 'visible', timeout: 15_000 });
    await page
      .locator('section[aria-label="STASH, armazenamento"]')
      .waitFor({ state: 'visible', timeout: 15_000 });
    await shot('05-base-stash.png');
  });

  await step('c3 — abrigo → nova incursão sem reload', async () => {
    await page.getByRole('button', { name: 'ENTRAR NA INCURSÃO' }).click();
    await page
      .getByRole('dialog', { name: 'Abrigo' })
      .waitFor({ state: 'hidden', timeout: 20_000 });
    await waitRaid();
    const marker = await page.evaluate(() => window.__smokeCycleMarker ?? null);
    assert.equal(
      marker,
      CYCLE_MARKER,
      'marcador de documento perdido: o ciclo usou reload',
    );
    await expandTelemetry();
    await assertClockRuns('relógio da nova raid');
    await shot('06-new-raid.png');
  });

  // d) Abandono por reload no meio da raid.
  await step('d — reload em raid → toast de abandono + kit restaurado', async () => {
    await page.reload({
      waitUntil: 'domcontentloaded',
      timeout: 20_000,
    });
    const toast = page
      .locator('[aria-live="polite"] [role="status"]')
      .filter({ hasText: /INCURSÃO INTERROMPIDA/ })
      .first();
    await toast.waitFor({ state: 'visible', timeout: 15_000 });
    const text = (await toast.innerText()).replace(/\s+/g, ' ');
    assert.match(
      text,
      /MOCHILA E CINTO PADRÃO RESTAURADOS/,
      `toast de abandono incompleto: ${text}`,
    );
    await waitRaid();
    log(`abandono: ${text}`);
    await shot('07-abandon-toast.png');
  });

  // e) Determinismo: mesma seed na telemetria em duas cargas frias.
  await step('e — determinismo /?raid=1&seed=42 carregado duas vezes', async () => {
    const observed = [];
    for (let index = 0; index < 2; index += 1) {
      await page.goto(`${BASE}/?raid=1&seed=42`, {
        waitUntil: 'domcontentloaded',
        timeout: 20_000,
      });
      await waitRaid(SEED_42_HEX);
      await expandTelemetry();
      const seed = await readSeed();
      const enemies = await readRow('INIMIGOS');
      const catalog = await readRow('CATÁLOGO');
      observed.push({ seed, enemies, catalog });
      assert.equal(
        seed,
        SEED_42_HEX,
        `seed exibida na carga ${index + 1} foi ${seed}, esperada ${SEED_42_HEX}`,
      );
      if (index === 0) {
        await shot('08-determinism-seed42.png');
      }
    }
    assert.equal(
      observed[0].seed,
      observed[1].seed,
      'seed divergiu entre as duas cargas de /?raid=1&seed=42',
    );
    log(
      `seed 42: ${JSON.stringify(observed)} — telemetria não expõe bounds/hash do setor`,
    );
  });

  // f) Console limpo em todo o percurso.
  await step('f — zero erros de console/pageerror', async () => {
    assert.equal(
      consoleErrors.length,
      0,
      `erros coletados:\n${consoleErrors.join('\n')}`,
    );
  });

  printSummary();
}

let failed = false;
try {
  await main();
} catch (error) {
  failed = true;
  console.error(`[smoke] abortado: ${describeError(error)}`);
  printSummary();
} finally {
  await cleanup();
}

process.exitCode = failed ? 1 : 0;
