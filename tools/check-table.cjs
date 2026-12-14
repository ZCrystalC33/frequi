/**
 * Gate for the zh-TW translation table.
 *
 * The plugin looks up a string's STATIC part only:
 *   `Auto refresh for ${bot.botId}`   -> looks up "Auto refresh for"
 *   `Amount in ${x} [optional]`       -> looks up "Amount in"
 * So a table key or value that contains a placeholder can never be applied,
 * and a value that carries a placeholder would duplicate it at render time.
 *
 * This is the mechanical gate that stops a translation worker from shipping
 * `${...}` inside a value: it fails loudly instead of rendering a broken label.
 *
 * Run: node tools/check-table.cjs [table.json ...]
 *   With no argument it checks i18n/zh-TW.json.
 *   Point it at a worker's output (e.g. a fleet slice) to gate that table too.
 */
const fs = require('node:fs');
const path = require('node:path');

process.chdir(path.join(__dirname, '..'));

const PLACEHOLDER = /\$\{[^}]*\}|\{\{[^}]*\}\}/g;

function checkTable(table, file) {
  const out = [];
  const bad = (msg) => out.push(`${file}: ${msg}`);
  for (const [key, value] of Object.entries(table)) {
    PLACEHOLDER.lastIndex = 0;
    if (PLACEHOLDER.test(key)) {
      bad(`key 含 placeholder，plugin 永不 lookup：${JSON.stringify(key)}`);
    }
    PLACEHOLDER.lastIndex = 0;
    if (PLACEHOLDER.test(String(value))) {
      bad(`value 含 placeholder，會在畫面重複：${JSON.stringify(key)} -> ${JSON.stringify(value)}`);
    }
    if (typeof value !== 'string' || !value.trim()) {
      bad(`value 為空：${JSON.stringify(key)}`);
    }
  }
  return out;
}

const files = process.argv.slice(2);
const tables = files.length ? files : [path.join(process.cwd(), 'i18n', 'zh-TW.json')];

let entries = 0;
const problems = [];
for (const file of tables) {
  const table = JSON.parse(fs.readFileSync(file, 'utf8'));
  entries += Object.keys(table).length;
  problems.push(...checkTable(table, file));
}

console.log(`tables checked : ${tables.length}`);
console.log(`entries        : ${entries}`);
console.log(`problems       : ${problems.length}`);
for (const p of problems) console.log(`  - ${p}`);

if (problems.length) process.exit(1);
console.log('\nOK — every key/value is placeholder-free and non-empty.');
