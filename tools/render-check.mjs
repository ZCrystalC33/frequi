/**
 * Render-function equivalence check for the zh-TW build-time plugin.
 *
 * The decisive question is not "did the text change" but "did the RENDERED
 * STRUCTURE change". So we compile the original and the translated SFC with
 * the real Vue compiler and compare the generated render functions with every
 * string literal masked out. If the masked render functions are equal, the
 * translation changed wording only — the page renders the same structure.
 *
 * A dropped `const x =` (the bug that blanked the K-line chart) changes the
 * render function's shape, so it is caught here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { translateVue, loadTable } from '../plugins/zh-tw.mjs';

const require = createRequire(import.meta.url);
const { parse, compileTemplate } = require('@vue/compiler-sfc');

loadTable();

/** Mask every string literal in JS source so only structure remains. */
function maskJs(src) {
  return src.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g, 'S');
}

const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.vue$/.test(e.name)) out.push(p);
  }
  return out;
};

const changed = [];
const diffs = [];
const compileFail = [];

for (const f of walk('src')) {
  const src = fs.readFileSync(f, 'utf8');
  const { code } = translateVue(src, f);
  if (code === src) continue;
  changed.push(f);

  const render = (s) => {
    const { descriptor, errors } = parse(s, { filename: f });
    if (errors && errors.length) return { err: errors[0].message + '' };
    if (!descriptor.template) return { skip: true };
    const res = compileTemplate({
      source: descriptor.template.content,
      filename: f,
      id: 'x',
    });
    if (res.errors && res.errors.length) return { err: res.errors[0].message + '' };
    return { code: res.code };
  };

  const a = render(src);
  const b = render(code);
  if (a.err || b.err) {
    compileFail.push({ file: f, before: a.err || '-', after: b.err || '-' });
    continue;
  }
  if (a.skip && b.skip) continue;
  const ma = maskJs(a.code || '');
  const mb = maskJs(b.code || '');
  if (ma !== mb) {
    let k = 0;
    while (k < Math.min(ma.length, mb.length) && ma[k] === mb[k]) k++;
    diffs.push({
      file: f.replace(/\\/g, '/'),
      at: k,
      before: ma.slice(Math.max(0, k - 130), k + 130).replace(/\n/g, ' '),
      after: mb.slice(Math.max(0, k - 130), k + 130).replace(/\n/g, ' '),
    });
  }
}

console.log(`vue files changed by plugin : ${changed.length}`);
console.log(`render-fn differences      : ${diffs.length}`);
console.log(`compile failures           : ${compileFail.length}`);
for (const c of compileFail) console.log(`  COMPILE-FAIL ${c.file}: ${c.before} / ${c.after}`);
for (const d of diffs) {
  console.log(`\n  !! ${d.file} @ ${d.at}`);
  console.log(`     before: ...${d.before}...`);
  console.log(`     after : ...${d.after}...`);
}
process.exit(diffs.length || compileFail.length ? 1 : 0);
