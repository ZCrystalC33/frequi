/**
 * Dump the interactive controls of a page, so the checks can target the real
 * labels instead of guessing at them.
 *
 * Run: node tools/dump-controls.mjs <route> [origin]
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const route = process.argv[2] || '/trade';
const origin = process.argv[3] || 'http://127.0.0.1:8181';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(origin + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
for (const el of await page.$$('input')) {
  const ph = ((await el.getAttribute('placeholder')) || '').toLowerCase();
  const typ = (await el.getAttribute('type')) || '';
  if (typ === 'password') await el.fill('p');
  else if (ph.includes('freqtrader') || ph.includes('使用者')) await el.fill('u');
  else if (ph.includes('機器人') || ph.includes('bot name')) await el.fill('zh_live_readonly');
}
await ((await page.$$('button[type=submit]'))[0]).click({ timeout: 8000 });
await page.waitForTimeout(7000);

await page.goto(origin + route, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);

const info = await page.evaluate(() => ({
  title: document.title,
  buttons: [...document.querySelectorAll('button')].map((b) => ({
    text: (b.innerText || '').trim().slice(0, 40),
    title: b.getAttribute('title'),
    disabled: b.disabled,
  })),
  inputs: [...document.querySelectorAll('input')].map((i) => ({
    type: i.type,
    ph: i.placeholder,
    val: i.value,
  })),
  selects: [...document.querySelectorAll('select')].map((s) => ({
    id: s.id,
    opts: [...s.options].map((o) => o.text).slice(0, 10),
  })),
  text: (document.body.innerText || '').slice(0, 1200),
}));

console.log(JSON.stringify(info, null, 1));
await browser.close();
