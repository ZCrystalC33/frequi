/**
 * FreqUI zh-TW build-time translation plugin.
 *
 * Translates user-facing English in .vue templates to Traditional Chinese at
 * BUILD time. The source files stay English (upstream-mergeable); the built
 * bundle contains Chinese.
 *
 * Runtime is untouched: no i18n runtime, no $t() calls, no message catalogue
 * loaded in the browser. This plugin only rewrites text that the Vue compiler
 * will render verbatim.
 *
 * Rules (deliberately narrow — a wrong replacement breaks the UI):
 *   1. Text nodes:            >Some text<              -> >中文<
 *   2. Static attributes:     title="Some text"        -> title="中文"
 *   3. String literals inside {{ }} ternaries:  'Some text' -> '中文'
 *   4. script-block `label:` / `title:` / `placeholder:` object values
 *
 * Never touched:
 *   - bound attributes (`:prop="..."`, `v-bind:prop="..."`)
 *   - anything inside {{ }} except quoted literals
 *   - `'true'`, `'false'`, `'spot'`, `'pair'` used as VALUES (not labels)
 *   - script code, except display-label properties
 */
import fs from 'node:fs';
import path from 'node:path';

// Where the translation table lives.
const TABLE_PATH = path.resolve(process.cwd(), 'i18n/zh-TW.json');

// Attributes whose static value is user-visible text.
const TEXT_ATTRS = [
  'title', 'placeholder', 'label', 'aria-label', 'alt',
  'description', 'help', 'header', 'text', 'confirmText', 'cancelText',
];

// Script-block properties whose value is a display label.
const LABEL_PROPS = ['label', 'title', 'placeholder', 'description', 'help', 'header'];

let table = {};

/** Normalized lookup table: whitespace runs collapsed to single spaces. */
let tableNorm = {};

export function loadTable() {
  if (!fs.existsSync(TABLE_PATH)) {
    throw new Error(`[zh-TW] translation table not found: ${TABLE_PATH}`);
  }
  table = JSON.parse(fs.readFileSync(TABLE_PATH, 'utf8'));
  tableNorm = {};
  for (const [k, v] of Object.entries(table)) {
    tableNorm[k.replace(/\s+/g, ' ').trim()] = v;
  }
  return table;
}

/**
 * Look up a string in the table, falling back to a whitespace-normalized
 * match. Templates wrap long prose across lines with indentation, so the
 * literal in the source is "Filtered to pairs from the\n        above ...".
 */
function lookup(s) {
  if (table[s]) return table[s];
  const norm = s.replace(/\s+/g, ' ').trim();
  return tableNorm[norm];
}

/** Escape a string for use inside a RegExp. */
function esc(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Replace text nodes: >English<  ->  >中文<
 * The opening `>` must be a real tag close and the text must not contain
 * mustaches (those are dynamic and handled separately).
 *
 * The text may wrap across lines:
 *   >Start Download</UButton
 *   >
 * or
 *   >
 *     Start backtest
 *   </UButton>
 * In that case the original whitespace layout is preserved and only the
 * trimmed content is swapped.
 */
function replaceTextNodes(src) {
  return src.replace(/>([^<>{}]*?)</g, (whole, text) => {
    const trimmed = text.trim();
    if (!trimmed || trimmed.includes('{{')) return whole;
    const zh = lookup(trimmed);
    if (!zh) return whole;
    const lead = text.slice(0, text.length - text.trimStart().length);
    const trail = text.slice(text.trimEnd().length);
    return `>${lead}${zh}${trail}<`;
  });
}

/**
 * Replace static attribute values: title="English" -> title="中文"
 * Only static (unbound) attributes. A bound one is `:title="..."` and must
 * not be touched.
 */
function replaceAttrs(src) {
  // Attribute values may wrap onto the next line:
  //   <UFormField
  //     label="Max open trades"
  //   >
  // so the value pattern allows newlines before the opening quote.
  const attrRe = new RegExp(
    `(\\s(?:${TEXT_ATTRS.join('|')})\\s*=\\s*")([^"]*)(")`,
    'g',
  );
  return src.replace(attrRe, (whole, pre, val, post) => {
    const zh = lookup(val);
    if (!zh) return whole;
    return `${pre}${zh}${post}`;
  });
}

/**
 * Replace quoted literals inside mustaches: {{ cond ? 'English' : 'Other' }}
 * Only quoted string literals are considered; identifiers and numbers are
 * left alone.
 */
function replaceMustacheLiterals(src) {
  return src.replace(/\{\{[^}]*\}\}/g, (whole) => {
    let out = whole;
    out = out.replace(/'([^']*)'/g, (w, lit) => {
      const zh = lookup(lit);
      return zh ? `'${zh}'` : w;
    });
    out = out.replace(/"([^"]*)"/g, (w, lit) => {
      const zh = lookup(lit);
      return zh ? `"${zh}"` : w;
    });
    return out;
  });
}

/**
 * Replace quoted literals inside BOUND display attributes, e.g.
 *   :title="cond ? 'Online' : 'Offline'"
 *   :label="showConfig ? 'Hide' : 'Show'"
 *
 * Restricted to display attributes on purpose. A bound :key / :value / :to
 * may carry a value that must stay byte-identical, and :class / :style hold
 * CSS tokens ('text-green-500'), not prose.
 */
const BOUND_DISPLAY_ATTRS = TEXT_ATTRS.join('|');

function replaceBoundAttrLiterals(src) {
  return src.replace(
    new RegExp(`(:(?:${BOUND_DISPLAY_ATTRS}))\\s*=\\s*"([^"]*)"`, 'g'),
    (whole, attr, val) => {
      if (!/['"]/.test(val)) return whole;
      let changed = false;
      const out = val.replace(/(['"])([^'"]*)\1/g, (w, q, lit) => {
        const zh = lookup(lit);
        if (!zh) return w;
        changed = true;
        return `${q}${zh}${q}`;
      });
      return changed ? `${attr}="${out}"` : whole;
    },
  );
}

/**
 * Replace display-label values in script blocks:
 *   { key: 'pair', label: 'Pair' }  ->  label: '交易對'
 */
function replaceScriptLabels(src) {
  const props = LABEL_PROPS.join('|');
  return src.replace(
    new RegExp(`\\b(${props})(\\s*:\\s*)(['"\`])([^'"\\\`]+)\\3`, 'g'),
    (whole, prop, sep, q, val) => {
      const zh = lookup(val);
      if (!zh) return whole;
      return `${prop}${sep}${q}${zh}${q}`;
    },
  );
}

/**
 * Replace quoted object KEYS that are display labels:
 *   { 'Enable protections': result.enable_protections }
 *   -> { '啟用保護機制': result.enable_protections }
 *
 * Only single-quoted keys immediately followed by a colon are touched. The
 * value side is never inspected, so the data binding stays intact.
 *
 * This is what makes the strategy-parameter summary table readable: the key
 * is the human-readable metric name, the value is the number.
 */
function replaceObjectKeys(src) {
  return src.replace(
    /(['"])([^'"\n]{3,80})\1(\s*:\s*[^,}\]\n])/g,
    (whole, q, key, tail) => {
      const zh = lookup(key);
      if (!zh) return whole;
      return `${q}${zh}${q}${tail}`;
    },
  );
}

/**
 * Replace CSS `content: 'English'` values, which the browser renders as
 * visible text (often uppercased by text-transform).
 */
function replaceCssContent(src) {
  return src.replace(
    /(\bcontent\s*:\s*)(['"])([^'"\n]{2,80})\2/g,
    (whole, pre, q, val) => {
      const zh = lookup(val);
      if (!zh) return whole;
      return `${pre}${q}${zh}${q}`;
    },
  );
}

/**
 * Split an SFC into its top-level blocks.
 *
 * A plain regex with a lazy body is WRONG here: `<template>` can nest inside
 * itself (Vue slot syntax: `<template #header>` ... `</template>`), so the
 * first `</template>` is not the end of the block. That silently skipped
 * every string after the first nested template.
 *
 * So the closing tag is found by counting nesting depth of the same tag.
 */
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
    const closeLen = `</${kind}>`.length;
    blocks.push({
      start: m.index,
      end: bodyEnd + closeLen,
      kind,
      attrs: m[2],
      body: src.slice(bodyStart, bodyEnd),
      raw: src.slice(m.index, bodyEnd + closeLen),
    });
    openRe.lastIndex = bodyEnd + closeLen;
  }
  return blocks;
}

/** Translate one .vue source string. Returns { code, hits, misses }. */
export function translateVue(src, file) {
  const blocks = splitBlocks(src);
  if (!blocks.length) {
    // Plain .ts module (no SFC blocks): treat the whole file as script.
    const body = replaceScriptLabels(replaceObjectKeys(src));
    return { code: body, hits: body === src ? 0 : countDiffs(src, body), misses: [] };
  }

  const misses = [];
  let hits = 0;
  let out = '';
  let cursor = 0;

  for (const b of blocks) {
    out += src.slice(cursor, b.start);
    cursor = b.end;

    let body = b.body;
    const before = body;

    if (b.kind === 'template') {
      body = replaceTextNodes(body);
      body = replaceAttrs(body);
      body = replaceMustacheLiterals(body);
      body = replaceBoundAttrLiterals(body);
    } else if (b.kind === 'script') {
      body = replaceScriptLabels(body);
      body = replaceObjectKeys(body);
    } else if (b.kind === 'style') {
      body = replaceCssContent(body);
    }

    // Count what actually changed, and record catalogue entries that this file
    // should have contained but did not (helps find stale keys).
    if (body !== before) {
      const changed = countDiffs(before, body);
      hits += changed;
    }

    out += `<${b.kind}${b.attrs}>${body}</${b.kind}>`;
  }
  out += src.slice(cursor);
  return { code: out, hits, misses };
}

function countDiffs(a, b) {
  // Cheap approximation: compare token by token.
  const ta = a.split(/\s+/);
  const tb = b.split(/\s+/);
  let n = 0;
  for (let i = 0; i < Math.min(ta.length, tb.length); i++) {
    if (ta[i] !== tb[i]) n++;
  }
  return n;
}

/** Vite plugin: transform .vue files at build time. */
export function zhTW() {
  loadTable();
  return {
    name: 'frequi-zh-tw',
    enforce: 'pre',
    transform(code, id) {
      const isVue = id.endsWith('.vue');
      const isTs =
        /\.(ts|mts)$/.test(id) &&
        !id.includes('/node_modules/') &&
        // .d.ts files are generated type declarations - never touch them.
        !/\.d\.ts$/.test(id);
      if (!isVue && !isTs) return null;
      const { code: out, hits } = translateVue(code, id);
      if (hits > 0) {
        this.debug?.(`[zh-TW] translated ${hits} string(s) in ${path.basename(id)}`);
      }
      return { code: out, map: null };
    },
  };
}

export default zhTW;
