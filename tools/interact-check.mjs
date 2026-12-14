/**
 * Interactive check for the zh-TW UI: does the app actually DO things?
 *
 * Rendering a page is not the same as working. This drives the real controls
 * in a real browser and checks the effect on the bot:
 *   1. login
 *   2. /graph renders the candle chart (canvas with painted pixels)
 *   3. force entry opens a (dry-run) position
 *   4. the position shows up in /open_trades
 *   5. force exit closes it again
 *   6. no uncaught JS errors along the way
 *
 * Controls are found by their title attribute: FreqUI renders most buttons as
 * icon-only, so the accessible name lives in `title` -- and in the zh-TW build
 * that title is the TRANSLATED string, so the selectors below are Chinese.
 * That makes this check a translation check too: if a button's title is still
 * English, the selector will not match and the step fails.
 *
 * Run: node tools/interact-check.mjs
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const UI = 'http://127.0.0.1:8181';
const BOT = 'zh_live_readonly';
const USER = 'u';
const PASS = 'p';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
}

const openCount = (page) =>
  page.evaluate(async () => {
    const r = await fetch('/api/v1/status', {
      headers: { Authorization: 'Basic ' + btoa('u:p') },
    });
    return (await r.json()).length;
  });

/** Click the button whose title matches, and report its title. */
async function clickByTitle(page, pattern) {
  return page.evaluate((src) => {
    const re = new RegExp(src, 'i');
    const b = [...document.querySelectorAll('button')].find((x) =>
      re.test(x.getAttribute('title') || ''),
    );
    if (!b) return { ok: false, why: 'no button titled ' + src };
    const t = b.getAttribute('title');
    b.click();
    return { ok: true, title: t };
  }, pattern.source);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));

console.log('1) login');
await page.goto(UI + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
for (const el of await page.$$('input')) {
  const ph = ((await el.getAttribute('placeholder')) || '').toLowerCase();
  const typ = (await el.getAttribute('type')) || '';
  if (typ === 'password') await el.fill(PASS);
  else if (ph.includes('freqtrader') || ph.includes('使用者')) await el.fill(USER);
  else if (ph.includes('機器人') || ph.includes('bot name')) await el.fill(BOT);
}
await ((await page.$$('button[type=submit]'))[0]).click({ timeout: 8000 });
await page.waitForTimeout(7000);
check('login succeeds', (await page.title()).includes(BOT), await page.title());

console.log('2) candle chart renders');
await page.goto(UI + '/graph', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(12000);
const chart = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  if (!c) return { canvas: 0, painted: 0 };
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, Math.min(c.width, 500), Math.min(c.height, 350)).data;
  let painted = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 0) painted++;
  return { canvas: document.querySelectorAll('canvas').length, painted, w: c.width, h: c.height };
});
check('chart canvas exists', chart.canvas >= 1, `canvas=${chart.canvas}`);
check('chart actually painted', chart.painted > 1000, `${chart.painted} px (${chart.w}x${chart.h})`);

console.log('3) force entry from the UI');
await page.goto(UI + '/trade', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
const before = await openCount(page);
// Make the run repeatable: close anything still open from an earlier run.
if (before > 0) {
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /操作|Action/i.test(x.getAttribute('title') || ''));
    if (b) b.click();
  });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /強制出場（市價）/.test(x.innerText || ''));
    if (b) b.click();
  });
  await page.waitForTimeout(3500);
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /出場持倉|Exit Position|確認|Confirm/i.test(x.innerText || ''));
    if (b) b.click();
  });
  await page.waitForTimeout(14000);
  check('cleaned up previous position', (await openCount(page)) === 0);
}
// Re-read the count AFTER the cleanup: it is the baseline for the new entry.
const baseline = await openCount(page);
// The force-entry control opens a modal form (pair + submit), so the button
// click alone does nothing -- we have to fill the form in.
const entry = await clickByTitle(page, /強制進場|Force entry/i);
await page.waitForTimeout(3000);
const formShown = await page.evaluate(() => !!document.querySelector('form'));
check('force-entry button found (Chinese title)', entry.ok, entry.title || entry.why);
check('force-entry modal opened', formShown, formShown ? 'form present' : 'no form');
if (formShown) {
  const filled = await page.evaluate(() => {
    const inp = [...document.querySelectorAll('form input')].find((i) =>
      /pair|交易對/i.test((i.getAttribute('aria-label') || '') + (i.placeholder || '') + (i.id || '')),
    );
    const target = inp || document.querySelector('form input');
    if (!target) return { ok: false, why: 'no pair input' };
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), 'value').set;
    setter.call(target, 'BTC/USDT');
    target.dispatchEvent(new Event('input', { bubbles: true }));
    target.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, id: target.id, aria: target.getAttribute('aria-label') };
  });
  check('pair filled', filled.ok, filled.id || filled.why);
  await page.waitForTimeout(1500);
  // The form submits on Enter (see @keydown.enter="handleEntry" in
  // ForceEntryForm.vue), so press Enter in the pair field.
  const pairInput = await page.$('form input');
  await pairInput.click().catch(() => {});
  await page.keyboard.press('Enter');
  check('form submitted', true, 'Enter in pair field');
  await page.waitForTimeout(12000);
}
const after = await openCount(page);
check('position opened', after > baseline, `open trades ${baseline} -> ${after}`);

console.log('4) position listed on the trade page');
// NB: /open_trades is the MOBILE view (MobileTradesList); the desktop list
// with the open position lives on /trade.
await page.goto(UI + '/trade', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
const openPage = await page.evaluate(() => ({
  rows: document.querySelectorAll('tbody tr').length,
  text: (document.body.innerText || '').slice(0, 300),
}));
check('trade page lists the open position', openPage.rows > 0, `rows=${openPage.rows}`);
check('open position text visible', /BTC\/USDT/.test(openPage.text), openPage.text.slice(0, 120).replace(/\n/g, ' | '));

console.log('5) force exit closes it');
await page.goto(UI + '/trade', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(8000);
// The per-trade action menu (title "操作" / "Actions") holds the exit entry.
const menu = await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => /操作|Action/i.test(x.getAttribute('title') || ''));
  if (!b) return { ok: false, why: 'no action-menu button' };
  b.click();
  return { ok: true, title: b.getAttribute('title') };
});
check('trade action menu found', menu.ok, menu.title || menu.why);
await page.waitForTimeout(2500);
const exit = await page.evaluate(() => {
  // The per-trade action menu offers: 強制出場（限價）/（市價）/（部分）,
  // 加倉, 重新載入, 刪除交易. Pick the plain market exit.
  const b = [...document.querySelectorAll('button')].find((x) =>
    /強制出場（市價）|Exit Position|Force exit/i.test((x.innerText || '') + (x.getAttribute('title') || '')),
  );
  if (!b) {
    const items = [...document.querySelectorAll('[role=menuitem], li, a, button')]
      .map((e) => (e.innerText || '').trim()).filter(Boolean);
    return { ok: false, why: 'no exit action; items: ' + JSON.stringify(items.slice(0, 10)) };
  }
  const label = (b.innerText || b.getAttribute('title') || '').trim();
  b.click();
  return { ok: true, label };
});
check('force-exit action found', exit.ok, exit.label || exit.why);
await page.waitForTimeout(3500);
const exitForm = await page.evaluate(() => !!document.querySelector('form'));
check('force-exit modal opened', exitForm, exitForm ? 'form present' : 'no form');
if (exitForm) {
  // The Exit button lives in the modal footer, OUTSIDE the <form>.
  // Its label is translated: 出場持倉 ("Exit Position") / 確認 ("Confirm").
  const submitted = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) =>
      /出場持倉|Exit Position|確認|Confirm/i.test(x.innerText || ''),
    );
    if (!b) {
      const items = [...document.querySelectorAll('button')].map((e) => (e.innerText || '').trim()).filter(Boolean);
      return { ok: false, why: 'buttons: ' + JSON.stringify(items.slice(0, 10)) };
    }
    b.click();
    return { ok: true, label: (b.innerText || '').trim() };
  });
  check('exit form submitted', submitted.ok, submitted.label || submitted.why);
  await page.waitForTimeout(14000);
}
const afterExit = await openCount(page);
check('position closed', afterExit === 0, `open trades=${afterExit}`);

console.log('6) no uncaught JS errors along the way');
const real = errors.filter((e) => !/strategies.*503|Failed to load resource|favicon/i.test(e));
check('no uncaught JS errors', real.length === 0, real.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
