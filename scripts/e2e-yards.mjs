// Backyards and privacy against the real server: A buys a house, places a hot tub in the yard and walks out into it; B visits and sees it;
// A changes who may enter and the server keeps B out.  npm run e2e:yards
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
const port = process.env.E2E_PORT ?? '8108';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port, WORLD_DATA: join(outDir, `yards-${Date.now()}.json`) }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 150)); }
const results = [];
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
const open = async (name) => {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') problems.push(`${name} console.error: ${m.text()}`); });
  await p.goto(url);
  await p.waitForFunction(() => window.__f1 && window.__f1.watch.active && window.__f1.world.phone);
  await p.evaluate(() => { window.__f1.watch.wallet.data.adFree = true; });
  return p;
};
try {
  const A = await open('A');
  const B = await open('B');
  const bPhone = await B.evaluate(() => window.__f1.world.phone);
  const pid = await A.evaluate(() => {
    const w = window.__f1.watch;
    w.wallet.add(60000);
    w.wallet.buyProperty('house');
    w.publishResidence();
    return w.wallet.data.props[0].pid;
  });
  await A.evaluate(() => window.__f1.watch.enter('home'));
  await sleep(400);
  const placed = await A.evaluate(() => {
    const w = window.__f1.watch.wallet;
    w.buyFurniture('hottub');
    for (let y = 0; y < 60; y++) for (let x = 0; x < 60; x++) { const it = w.place('hottub', x, y, 0); if (it) return { x: it.x, y: it.y }; }
    return null;
  });
  check('a hot tub can be placed in the backyard', !!placed, JSON.stringify(placed));
  await A.evaluate(() => window.__f1.watch.publishResidence());
  await sleep(600);
  // walk out to the yard
  const out = await A.evaluate(({ x, y }) => { const wm = window.__f1.watch; wm.walker.x = x * 0.5 - 1.2; wm.walker.y = y * 0.5 + 1.5; return true; }, placed);
  await sleep(500);
  const still = await A.evaluate(() => { const d = window.__f1.watch.debug(); return { s: d.state, x: d.walker.x, y: d.walker.y }; });
  check('the player can stand in the yard (not pushed back into a room)', still.s === 'home' && Math.abs(still.x - (placed.x * 0.5 - 1.2)) < 0.5, JSON.stringify(still));
  await A.screenshot({ path: join(outDir, 'yard-A.png') });
  const addr = await A.evaluate((pid) => window.__f1.world.homeAddrs[pid], pid);
  check('the house has an address on the server', !!addr, addr);

  await B.evaluate((a) => window.__f1.world.visit(a), addr);
  await B.waitForFunction(() => window.__f1.watch.debug().visiting, null, { timeout: 8000 });
  const seen = await B.evaluate(() => window.__f1.watch.debug().items);
  check('B visits and sees A\'s yard objects', seen >= 1, `items ${seen}`);
  await B.evaluate(() => { const wm = window.__f1.watch; wm.walker.x = 1.5; wm.walker.y = 5.2; wm.walker.yaw = -Math.PI / 2; });
  await sleep(700);
  await B.screenshot({ path: join(outDir, 'yard-B.png') });
  await B.keyboard.press('Escape');
  await sleep(500);

  await A.evaluate((pid) => window.__f1.world.setPrivacy(pid, 'private'), pid);
  await sleep(500);
  await B.evaluate((a) => window.__f1.world.visit(a), addr);
  await sleep(800);
  const vis = await B.evaluate(() => window.__f1.watch.debug().visiting);
  check('private: B is refused', !vis);
  await A.evaluate(({ pid, ph }) => { window.__f1.world.setPrivacy(pid, 'friends'); window.__f1.world.guest(null, ph, true); }, { pid, ph: bPhone });
  await sleep(600);
  await B.evaluate((a) => window.__f1.world.visit(a), addr);
  await B.waitForFunction(() => window.__f1.watch.debug().visiting, null, { timeout: 8000 }).catch(() => {});
  check('friends only: B gets in once added as a friend', !!(await B.evaluate(() => window.__f1.watch.debug().visiting)));
  await A.evaluate((ph) => window.__f1.world.guest(null, ph, false), bPhone);
  await sleep(1000);
  check('removing the friend sends B back out', !(await B.evaluate(() => window.__f1.watch.debug().visiting)) || (await B.evaluate(() => window.__f1.watch.debug().state)) !== 'home');
  check('no page errors', problems.length === 0, problems.join(' | ').slice(0, 300));
} catch (e) {
  check('script ran to the end', false, String(e).slice(0, 400));
} finally {
  await browser.close();
  server.kill();
}
const pass = results.filter(Boolean).length;
console.log(`\n${pass}/${results.length} checks passed`);
process.exit(pass === results.length ? 0 : 1);
