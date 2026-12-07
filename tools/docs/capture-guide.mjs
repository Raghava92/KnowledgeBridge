// Takes the screenshots used by the Project Guide and the Setup Guide (docs/screenshots/guide/*.png) from the local demo.
// Start the demo first (npx vite frontend --port 5199), then run from the repository root: node tools/docs/capture-guide.mjs
// Each shot is taken at 1440 × 900 with a device pixel ratio of 2, so text stays sharp in Word and PDF. A shot that fails
// is reported and skipped; the others are still taken.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'docs', 'screenshots', 'guide');
const demo = process.env.KB_DEMO_URL ?? 'http://localhost:5199';
mkdirSync(out, { recursive: true });
const require = createRequire(join(root, 'frontend', 'package.json'));
const { chromium } = require('@playwright/test');

/** Moves inside the single-page app without reloading it, so the in-memory demo session stays signed in. */
async function goInside(page, path) {
  await page.evaluate((target) => {
    history.pushState({}, '', target);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.waitForTimeout(1100);
}

/** Signs in with the demo administrator ("Admin", then "Sign in"). */
async function signIn(page) {
  await page.goto(demo + '/login');
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  await page.waitForTimeout(800);
}

const failures = [];
/** Runs one shot; a failure is recorded and the run goes on. */
async function shot(page, name, prepare) {
  try {
    await prepare();
    await page.mouse.move(1430, 890);
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(out, name + '.png') });
    process.stdout.write('  ' + name + '\n');
  } catch (error) {
    failures.push(name + ': ' + (error instanceof Error ? error.message.split('\n')[0] : String(error)));
    await page.keyboard.press('Escape').catch(() => {});
  }
}

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('kb.theme', 'blur-light');
    } catch {
      /* storage unavailable: the default theme is used */
    }
  });
  const page = await context.newPage();
  await shot(page, '01-home', async () => {
    await page.goto(demo + '/home');
    await page.waitForTimeout(1500);
  });
  await shot(page, '02-sign-in', async () => {
    await page.goto(demo + '/login');
    await page.waitForTimeout(1200);
  });
  await signIn(page);
  await shot(page, '03-chat', async () => {
    await goInside(page, '/');
  });
  await shot(page, '04-answer', async () => {
    const box = page.getByRole('textbox').first();
    await box.fill('Why did Project Phoenix move to PostgreSQL?');
    await box.press('Enter');
    await page.waitForTimeout(6000);
  });
  const pages = [
    ['05-knowledge', '/knowledge'],
    ['06-add-knowledge', '/knowledge/new'],
    ['07-models', '/models'],
    ['09-plugins', '/plugins'],
    ['10-people', '/access'],
    ['12-analytics', '/usage'],
    ['13-workspace', '/workspace'],
    ['14-settings', '/settings'],
    ['16-collections', '/collections'],
    ['17-account', '/account'],
    ['18-help', '/help'],
  ];
  for (const [name, path] of pages) await shot(page, name, () => goInside(page, path));
  await shot(page, '11-groups', async () => {
    await goInside(page, '/access');
    await page.getByRole('navigation', { name: 'Access sections' }).getByRole('button', { name: 'Groups' }).click();
    await page.waitForTimeout(900);
  });
  await shot(page, '15-security', async () => {
    await goInside(page, '/settings?section=security');
    await page.waitForTimeout(900);
  });
  await shot(page, '08-add-model', async () => {
    await goInside(page, '/models');
    await page.getByRole('button', { name: 'Add model', exact: true }).click();
    await page.waitForTimeout(900);
  });
} finally {
  await browser.close();
}
process.stdout.write('Screenshots: ' + out + '\n');
if (failures.length) process.stdout.write('Skipped:\n  ' + failures.join('\n  ') + '\n');
