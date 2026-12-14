/**
 * Check the zh-TW UI served by the Freqtrade webserver mode (8183).
 *
 * 8183 runs `freqtrade webserver`, which serves the same ui/installed bundle
 * but with the webserver-only API (strategies, backtest, lookahead,
 * recursive, download-data). Those routes 503 in trade mode, so this is the
 * only place they can be exercised.
 *
 * Run: node tools/check-webserver-ui.mjs
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const UI = 'http://127.0.0.1:8180';
const BOT = 'zh_webserver';
const USER = 'u';
const PASS = 'p';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));

console.log('1) login against the webserver instance');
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

const ROUTES = [
  '/', '/dashboard', '/balance', '/pairlist', '/trade', '/trade_history',
  '/open_trades', '/graph', '/settings', '/logs', '/download_data',
  '/backtest', '/lookahead_analysis', '/recursive_analysis', '/profit',
];

console.log('2) every route loads without a JS error');
const perRoute = {};
for (const r of ROUTES) {
  errors.length = 0;
  await page.goto(UI + r, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(7000);
  const d = await page.evaluate(() => ({
    text: (document.body.innerText || '').replace(/\s+/g, ' '),
    canvas: document.querySelectorAll('canvas').length,
    inputs: document.querySelectorAll('input').length,
    buttons: document.querySelectorAll('button').length,
  }));
  perRoute[r] = d;
  const bad = errors.filter((e) => !/Failed to load resource|favicon/i.test(e));
  check(`${r} loads`, bad.length === 0, bad[0] || `buttons=${d.buttons}`);
}

console.log('3) the webserver-only routes are usable');
// The strategy picker is a Nuxt UI custom select (not a native <select>), so
// read the trigger button's value. It is populated from
// /api/v1/strategies, which only exists in webserver mode.
await page.goto(UI + '/backtest', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(8000);
const bt = perRoute['/backtest'];
check('/backtest has a strategy form', bt.inputs > 0, `inputs=${bt.inputs}`);
const strategyShown = await page.evaluate(async () => {
  // The strategy picker is a Nuxt UI USelectMenu: the trigger shows the
  // placeholder until a value is chosen, and the items only render when the
  // menu is open. Open it, then read the option list.
  const trigger = [...document.querySelectorAll('button')].find((b) =>
    /^\s*策略\s*$/.test(b.innerText || ''),
  );
  if (!trigger) return { ok: false, why: 'no strategy trigger' };
  trigger.click();
  await new Promise((r) => setTimeout(r, 1500));
  const items = [...document.querySelectorAll('[role=option], [role=menuitem], li')]
    .map((e) => (e.textContent || '').trim())
    .filter(Boolean);
  return { ok: items.includes('SampleStrategy'), items: items.slice(0, 6) };
});
check(
  '/backtest strategy picker populated',
  strategyShown.ok,
  strategyShown.ok ? strategyShown.items.join(', ') : strategyShown.why || 'options: ' + (strategyShown.items || []).join(', '),
);

await page.goto(UI + '/lookahead_analysis', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(8000);
const la = perRoute['/lookahead_analysis'];
check('/lookahead_analysis has a form', la.inputs > 0, `inputs=${la.inputs}`);

await page.goto(UI + '/recursive_analysis', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(8000);
const ra = perRoute['/recursive_analysis'];
check('/recursive_analysis has a form', ra.inputs > 0, `inputs=${ra.inputs}`);

console.log('4) the UI is Chinese');
// In webserver mode the nav shows the analysis pages; in trade mode the trade
// pages. Either set proves the labels are localized.
const navText = await page.evaluate(() => document.body.innerText || '');
const analysisNav = ['回測', '分析', '下載資料'];
const tradeNav = ['餘額', '歷史紀錄', '配對清單'];
const foundAnalysis = analysisNav.filter((m) => navText.includes(m));
const foundTrade = tradeNav.filter((m) => navText.includes(m));
check(
  'Chinese navigation visible',
  foundAnalysis.length + foundTrade.length >= 2,
  `analysis=${foundAnalysis.join('/')} trade=${foundTrade.join('/')}`,
);

console.log('5) no uncaught JS errors overall');
const real = errors.filter((e) => !/Failed to load resource|favicon/i.test(e));
check('no uncaught JS errors', real.length === 0, real.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
