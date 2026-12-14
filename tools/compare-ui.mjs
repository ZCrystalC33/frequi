/**
 * Side-by-side functional check: zh-TW UI (8181) vs upstream English UI (8182).
 *
 * Both builds are served from the same bot API, so any difference is a
 * difference in the translation layer. For every route we compare:
 *   * structural signals (canvases, tables, rows, inputs, buttons)
 *   * uncaught JS exceptions and console errors
 *   * the numbers rendered on the page (real data, not wording)
 *
 * Run: node tools/compare-ui.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const ZH = 'http://127.0.0.1:8181';
const EN = 'http://127.0.0.1:8182';
const BOT = 'zh_live_readonly';
const USER = 'u';
const PASS = 'p';

const ROUTES = [
  '/', '/dashboard', '/balance', '/pairlist', '/trade', '/trade_history',
  '/open_trades', '/graph', '/settings', '/logs', '/download_data',
  '/backtest', '/lookahead_analysis', '/recursive_analysis', '/profit',
];

const PROBE = () => ({
  canvas: document.querySelectorAll('canvas').length,
  echarts: document.querySelectorAll('x-vue-echarts').length,
  host: document.querySelectorAll('.echarts-host').length,
  tables: document.querySelectorAll('table').length,
  rows: document.querySelectorAll('tbody tr').length,
  inputs: document.querySelectorAll('input').length,
  buttons: document.querySelectorAll('button').length,
  nums: ((document.body.innerText || '').match(/-?[0-9][0-9,]*\.?[0-9]*/g) || []).slice(0, 30),
  textLen: (document.body.innerText || '').length,
});

async function login(page, origin, isZh) {
  await page.goto(origin + '/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const inputs = await page.$$('input');
  if (inputs.length < 3) return false;
  for (const el of inputs) {
    const ph = ((await el.getAttribute('placeholder')) || '').toLowerCase();
    const typ = (await el.getAttribute('type')) || '';
    const val = (await el.inputValue().catch(() => '')) || '';
    if (typ === 'password') await el.fill(PASS);
    else if (ph.includes('freqtrader') || ph.includes('username') || ph.includes('使用者')) await el.fill(USER);
    else if (ph.includes('bot name') || ph.includes('機器人')) await el.fill(BOT);
    else if (val.includes('8182')) await el.fill(ZH); // English build talks to the same API
  }
  const btn = (await page.$$('button[type=submit]'))[0] ||
    (await page.$$('button')).find(async (b) => /送出|submit|login/i.test(await b.innerText()));
  if (!btn) return false;
  await btn.click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(7000);
  return true;
}
async function run(label, origin, isZh) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + String(e).slice(0, 180)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 180));
  });

  const out = {};
  if (!(await login(page, origin, isZh))) {
    console.log(`[${label}] LOGIN FAILED`);
    await browser.close();
    return out;
  }
  for (const r of ROUTES) {
    errors.length = 0;
    await page.goto(origin + r, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(7000);
    const d = await page.evaluate(PROBE);
    d.errors = errors.filter((e) => !/Failed to load resource|favicon/i.test(e));
    out[r] = d;
    console.log(
      `[${label}] ${r.padEnd(22)} cv=${d.canvas} tbl=${d.tables} row=${d.rows} ` +
      `in=${d.inputs} btn=${d.buttons} err=${d.errors.length}`,
      true,
    );
  }
  await browser.close();
  return out;
}

const zh = await run('zh', ZH, true);
const en = await run('en', EN, false);

console.log('\n' + '='.repeat(84));
console.log('SIDE-BY-SIDE COMPARISON   zh-TW (8181)  vs  upstream EN (8182)');
console.log('='.repeat(84));
const problems = [];
for (const r of ROUTES) {
  const z = zh[r];
  const e = en[r];
  if (!z || !e) {
    problems.push(`${r}: missing result`);
    continue;
  }
  const mark = (k) => (JSON.stringify(z[k]) === JSON.stringify(e[k]) ? '  ' : '! ');
  for (const k of ['canvas', 'echarts', 'host', 'tables', 'rows', 'inputs', 'buttons']) {
    if (z[k] !== e[k]) problems.push(`${r}: ${k} zh=${z[k]} en=${e[k]}`);
  }
  // real data must match: same bot, same numbers
  const zn = (z.nums || []).join(',');
  const enN = (e.nums || []).join(',');
  if (zn !== enN) problems.push(`${r}: numbers differ\n      zh: ${zn}\n      en: ${enN}`);
  const zErr = (z.errors || []).filter((x) => /ReferenceError|TypeError/.test(x));
  const eErr = (e.errors || []).filter((x) => /ReferenceError|TypeError/.test(x));
  if (zErr.length && !eErr.length) problems.push(`${r}: zh-only JS error -> ${zErr[0]}`);
  console.log(
    `${r.padEnd(22)} cv ${mark('canvas')}${z.canvas}/${e.canvas}  ` +
    `tbl ${mark('tables')}${z.tables}/${e.tables}  ` +
    `row ${mark('rows')}${z.rows}/${e.rows}  ` +
    `in ${mark('inputs')}${z.inputs}/${e.inputs}  ` +
    `btn ${mark('buttons')}${z.buttons}/${e.buttons}  ` +
    `nums ${mark('nums')}${(z.nums || []).length}/${(e.nums || []).length}  ` +
    `err ${z.errors.length}/${e.errors.length}`,
  );
}

console.log('\n' + '-'.repeat(84));
if (problems.length) {
  console.log(`PROBLEMS (${problems.length}):`);
  for (const p of problems) console.log('  - ' + p);
} else {
  console.log('NO DIFFERENCES between the zh-TW build and the upstream English build.');
}
fs.writeFileSync(
  path.join('tools', 'compare-ui-result.json'),
  JSON.stringify({ zh, en }, null, 1),
);
console.log('\nwrote tools/compare-ui-result.json');
process.exit(problems.length ? 1 : 0);
