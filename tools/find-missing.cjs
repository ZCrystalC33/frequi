/**
 * Find English text that the translator WOULD translate if it were in the
 * table, but that is not yet in the table.
 *
 * It applies the same extraction rules as the plugin, minus the lookup, so
 * the result is exactly "display strings with no translation yet".
 */
const fs = require('node:fs');
const path = require('node:path');

process.chdir(path.join(__dirname, '..'));

const TEXT_ATTRS = [
  'title', 'placeholder', 'label', 'aria-label', 'alt',
  'description', 'help', 'header', 'text', 'confirmText', 'cancelText',
];

const found = new Map(); // string -> Set(file)

function add(s, file) {
  if (!s) return;
  const t = s.trim();
  if (t.length < 2) return;
  if (!/^[A-Za-z]/.test(t)) return;
  if (t.includes('{{') || t.includes('}}')) return;
  if (t.includes('=>') || t.includes('://')) return;
  if (!found.has(t)) found.set(t, new Set());
  found.get(t).add(file);
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.vue')) out.push(p);
  }
  return out;
}

const files = walk(path.join(__dirname, '..', 'src'));

// Same nesting-aware block splitter as the plugin: `<template>` can nest
// (Vue slot syntax), so a lazy regex would stop at the first `</template>`.
function findBlockEnd(src, from, kind) {
  const open = new RegExp(`<${kind}(?=[\\s/>])`, 'g');
  const close = new RegExp(`</${kind}\\s*>`, 'g');
  let depth = 1;
  let pos = from;
  while (pos < src.length) {
    open.lastIndex = pos;
    close.lastIndex = pos;
    const nextOpen = open.exec(src);
    const nextClose = close.exec(src);
    if (!nextClose) return -1;
    if (nextOpen && nextOpen.index < nextClose.index) {
      depth++;
      pos = nextOpen.index + 1;
      continue;
    }
    depth--;
    if (depth === 0) return nextClose.index;
    pos = nextClose.index + 1;
  }
  return -1;
}

function splitBlocks(src) {
  const blocks = [];
  const openRe = /<(template|script|style)([^>]*)>/g;
  let m;
  while ((m = openRe.exec(src)) !== null) {
    const kind = m[1];
    const bodyStart = m.index + m[0].length;
    const bodyEnd = findBlockEnd(src, bodyStart, kind);
    if (bodyEnd === -1) continue;
    blocks.push({ kind, body: src.slice(bodyStart, bodyEnd) });
    openRe.lastIndex = bodyEnd + `</${kind}>`.length;
  }
  return blocks;
}

for (const file of files) {
  const rel = path.relative(path.join(__dirname, '..', 'src'), file).replace(/\\/g, '/');
  const src = fs.readFileSync(file, 'utf8');

  for (const { kind, body } of splitBlocks(src)) {
    if (kind === 'template') {
      // text nodes
      for (const t of body.matchAll(/>([^<>{}]*?)</g)) {
        const v = t[1].trim();
        if (v && !v.includes('{{')) add(v, rel);
      }
      // static attributes
      const attrRe = new RegExp(
        `\\s(?:${TEXT_ATTRS.join('|')})\\s*=\\s*"([^"]*)"`,
        'g',
      );
      for (const a of body.matchAll(attrRe)) add(a[1], rel);
      // bound display attribute literals
      const boundRe = new RegExp(
        `:(?:${TEXT_ATTRS.join('|')})\\s*=\\s*"([^"]*)"`,
        'g',
      );
      for (const a of body.matchAll(boundRe)) {
        for (const lit of a[1].matchAll(/(['"])([^'"]*)\1/g)) add(lit[2], rel);
      }
      // mustache literals
      for (const i of body.matchAll(/\{\{[^}]*\}\}/g)) {
        for (const lit of i[0].matchAll(/(['"])([^'"]*)\1/g)) add(lit[2], rel);
      }
    } else {
      // script label props
      for (const l of body.matchAll(/\b(label|title|placeholder|help|header)\s*:\s*(['"])([^'"]+)\2/g)) {
        add(l[3], rel);
      }
      // quoted object keys
      for (const k of body.matchAll(/(['"])([^'"\n]{3,80})\1(\s*:\s*[^,}\]\n])/g)) {
        add(k[2], rel);
      }
    }
  }
}

// .ts modules
const TS_DIR = path.join(__dirname, '..', 'src');
for (const e of fs.readdirSync(TS_DIR, { recursive: true })) {
  if (typeof e !== 'string' || !e.endsWith('.ts')) continue;
  const file = path.join(TS_DIR, e);
  if (!fs.existsSync(file)) continue;
  const rel = path.relative(TS_DIR, file).replace(/\\/g, '/');
  const src = fs.readFileSync(file, 'utf8');
  for (const l of src.matchAll(/\b(label|title|placeholder|help|header)\s*:\s*(['"])([^'"]+)\2/g)) {
    add(l[3], rel);
  }
  for (const k of src.matchAll(/(['"])([^'"\n]{3,80})\1(\s*:\s*[^,}\]\n])/g)) {
    add(k[2], rel);
  }
}

// load current table
const table = JSON.parse(fs.readFileSync('i18n/zh-TW.json', 'utf8'));
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const tableNorm = new Set(Object.keys(table).map(norm));

const missing = [];
for (const [s, files] of found) {
  if (table[s]) continue;
  if (tableNorm.has(norm(s))) continue;
  missing.push([s, [...files]]);
}

missing.sort((a, b) => b[1].length - a[1].length);

console.log(`display strings found : ${found.size}`);
console.log(`already translated    : ${found.size - missing.length}`);
console.log(`MISSING               : ${missing.length}\n`);
for (const [s, fl] of missing) {
  console.log(`${JSON.stringify(s)}\t${fl.join(', ')}`);
}
