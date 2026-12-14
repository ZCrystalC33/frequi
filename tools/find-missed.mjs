/**
 * Find strings the plugin looked up but left untranslated.
 *
 * A missed string is one whose English text is still present in the output
 * even though the table has a translation for it. Reported as
 *   file:line  <source line>
 */
import fs from 'node:fs';
import path from 'node:path';
import { translateVue, loadTable } from '../plugins/zh-tw.mjs';

loadTable();
const table = JSON.parse(fs.readFileSync('i18n/zh-TW.json', 'utf8'));

const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(vue|ts)$/.test(e.name)) out.push(p);
  }
  return out;
};

const misses = [];
for (const f of walk('src')) {
  const src = fs.readFileSync(f, 'utf8');
  const out = translateVue(src, f).code;
  if (out === src) continue;
  const a = src.split('\n');
  const b = out.split('\n');
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    // every quoted literal in the source line
    for (const m of a[i].matchAll(/'([^'\n]+)'|"([^"\n]+)"/g)) {
      const s = m[1] ?? m[2];
      if (!table[s]) continue;
      // still present in the output line -> not translated
      if (b[i].includes(`'${s}'`) || b[i].includes(`"${s}"`)) {
        misses.push({
          file: f.replace(/\\/g, '/'),
          line: i + 1,
          text: s,
          src: a[i].trim().slice(0, 110),
          out: b[i].trim().slice(0, 110),
        });
      }
    }
  }
}

// de-duplicate by file+text
const seen = new Set();
const uniq = misses.filter((m) => {
  const k = `${m.file}|${m.text}`;
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
});

console.log(`missed translations: ${uniq.length}\n`);
for (const m of uniq) {
  console.log(`${m.file}:${m.line}  "${m.text}"`);
  console.log(`   src: ${m.src}`);
  console.log(`   out: ${m.out}`);
}
