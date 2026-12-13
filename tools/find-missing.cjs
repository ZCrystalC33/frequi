/**
 * Find English text that the translator WOULD translate if it were in the
 * table, but that is not yet in the table.
 *
 * It asks the plugin itself (plugins/zh-tw.mjs) which strings it looks up,
 * so the scanner and the translator can never drift apart: the report is
 * exactly "display strings with no translation yet".
 */
const fs = require('node:fs');
const path = require('node:path');

process.chdir(path.join(__dirname, '..'));

(async () => {
  const { translateVue, loadTable } = await import('../plugins/zh-tw.mjs');
  const table = loadTable();
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const tableNorm = new Set(Object.keys(table).map(norm));

  const SRC = path.join(__dirname, '..', 'src');
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.vue') || (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))) {
        files.push(p);
      }
    }
  };
  walk(SRC);

  const found = new Map(); // string -> Set(file)
  for (const file of files) {
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    const src = fs.readFileSync(file, 'utf8');
    const { candidates } = translateVue(src, file);
    for (const c of candidates) {
      const t = c.trim();
      if (!t || t.length < 2) continue;
      if (!/^[A-Za-z]/.test(t)) continue;
      if (t.includes('{{') || t.includes('}}')) continue;
      if (!found.has(t)) found.set(t, new Set());
      found.get(t).add(rel);
    }
  }

  const missing = [];
  for (const [s, fl] of found) {
    if (table[s]) continue;
    if (tableNorm.has(norm(s))) continue;
    missing.push([s, [...fl]]);
  }
  missing.sort((a, b) => b[1].length - a[1].length);

  console.log(`display strings found : ${found.size}`);
  console.log(`already translated    : ${found.size - missing.length}`);
  console.log(`MISSING               : ${missing.length}\n`);
  for (const [s, fl] of missing) {
    console.log(`${JSON.stringify(s)}\t${fl.join(', ')}`);
  }
})();
