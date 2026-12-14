/**
 * Two-bot setup, served from ONE UI origin.
 *
 * FreqUI keeps its bot list in localStorage (per origin) but calls each bot's
 * OWN apiUrl -- `ofetch.create({ baseURL: userService.baseUrl.value })` -- and
 * derives its websocket URL from that same apiUrl. So registering two bots
 * that point at the two instances gives:
 *
 *   zh_trade    -> http://127.0.0.1:8181  (dry_run)     trade pages
 *   zh_analysis -> http://127.0.0.1:8183  (webserver)  analysis pages
 *
 * The UI origin only has to serve the SPA; the API calls go straight to each
 * instance. Both instances serve the same localized bundle, so the UI origin
 * can be either of them.
 *
 * Run: node tools/check-two-bots.mjs
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const UI = 'http://127.0.0.1:8181';
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
}

/** Fill the login form and submit. */
async function login(page, botName, apiUrl) {
  await page.goto(UI + '/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  for (const el of await page.$$('input')) {
    const ph = ((await el.getAttribute('placeholder')) || '').toLowerCase();
    const typ = (await el.getAttribute('type')) || '';
    const val = (await el.inputValue().catch(() => '')) || '';
    if (typ === 'password') await el.fill('p');
    else if (ph.includes('freqtrader') || ph.includes('使用者')) await el.fill('u');
    else if (ph.includes('機器人') || ph.includes('bot name')) await el.fill(botName);
    else if (val.includes('127.0.0.1') || val.includes('8181')) await el.fill(apiUrl);
  }
  await ((await page.$$('button[type=submit]'))[0]).click({ timeout: 8000 });
  await page.waitForTimeout(8000);
}

/** Click the bot entry in the bot switcher so it becomes the active bot. */
async function selectBot(page, botName) {
  const ok = await page.evaluate((name) => {
    const el = [...document.querySelectorAll('*')].find(
      (e) => e.children.length === 0 && (e.textContent || '').trim() === name,
    );
    if (!el) return false;
    (el.closest('button, a, [role=menuitem], li') || el).click();
    return true;
  }, botName);
  await page.waitForTimeout(9000);
  return ok;
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));

console.log('1) register the trade bot (apiUrl 8181)');
await login(page, 'zh_trade', 'http://127.0.0.1:8181');
await page.goto(UI + '/dashboard', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(10000);
const tradeNav = await page.evaluate(() => (document.body.innerText || ''));
const tradeCanvas = await page.evaluate(() => document.querySelectorAll('canvas').length);
check('trade bot: dashboard renders', tradeCanvas > 0, `canvas=${tradeCanvas}`);
check(
  'trade bot: nav shows trade pages',
  /交易/.test(tradeNav) && /儀表板/.test(tradeNav),
  tradeNav.split('\n').slice(0, 8).join(' | '),
);
check('trade bot: nav hides backtest', !/回測/.test(tradeNav.split('\n').slice(0, 12).join(' ')));

await page.goto(UI + '/graph', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(13000);
const chart = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  if (!c) return { painted: 0 };
  const d = c.getContext('2d').getImageData(0, 0, Math.min(c.width, 500), Math.min(c.height, 350)).data;
  let painted = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 0) painted++;
  return { painted };
});
check('trade bot: K-line chart painted', chart.painted > 1000, `${chart.painted} px`);

console.log('2) register the analysis bot (apiUrl 8183)');
await login(page, 'zh_analysis', 'http://127.0.0.1:8183');

console.log('3) switch to the analysis bot and check its pages');
await page.goto(UI + '/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(7000);
const bots = await page.evaluate(() => {
  const t = document.body.innerText || '';
  return ['zh_trade', 'zh_analysis'].filter((b) => t.includes(b));
});
check('both bots registered', bots.length === 2, bots.join(', '));

const picked = await selectBot(page, 'zh_analysis');
check('analysis bot selectable', picked);
await page.goto(UI + '/backtest', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(10000);
const anaText = await page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' '));
const anaInputs = await page.evaluate(() => document.querySelectorAll('input').length);
check('analysis bot: backtest form present', anaInputs > 0, `inputs=${anaInputs}`);
check('analysis bot: nav shows analysis pages', /回測/.test(anaText) && /下載資料/.test(anaText));
check('analysis bot: nav hides trade pages', !/餘額/.test(anaText.slice(0, 300)));

await page.goto(UI + '/lookahead_analysis', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
const laInputs = await page.evaluate(() => document.querySelectorAll('input').length);
check('analysis bot: lookahead form present', laInputs > 0, `inputs=${laInputs}`);

await page.goto(UI + '/recursive_analysis', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
const raInputs = await page.evaluate(() => document.querySelectorAll('input').length);
check('analysis bot: recursive form present', raInputs > 0, `inputs=${raInputs}`);

console.log('4) switching back to the trade bot restores the trade pages');
await page.goto(UI + '/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(6000);
await selectBot(page, 'zh_trade');
await page.goto(UI + '/balance', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
const balText = await page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' '));
check('trade bot: balance page works again', /9899|10000|餘額/.test(balText), balText.slice(0, 110));

console.log('5) no uncaught JS errors');
// In webserver mode the UI polls the trading endpoints, which do not exist
// there and answer 503. That is upstream behaviour (the English build does
// the same), so it is not a localization defect.
const real = errors.filter(
  (e) => !/Failed to load resource|favicon/i.test(e) && !/8183\/api\/v1\/(profit|trades|balance|status|whitelist)/.test(e),
);
check('no uncaught JS errors', real.length === 0, real.slice(0, 2).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
