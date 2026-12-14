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
 * Rules:
 *   1. Text nodes:            >Some text<              -> >中文<
 *   2. Static attributes:     title="Some text"        -> title="中文"
 *   3. String literals inside {{ }} ternaries:  'Some text' -> '中文'
 *   4. Script-block display properties: label/title/placeholder/description/
 *      help/header/text/emptyText/botName, including a conditional value:
 *      header: cond ? 'A' : 'B'   ->  header: cond ? '甲' : '乙'
 *   5. Template literals in a display position: the static head is translated
 *      (`Profit over time ${n}` -> `獲利隨時間變化${n}`)
 *   6. Script constants holding a display string:
 *      const CHART_TRADE_COUNT = 'Trade Count'  ->  '交易筆數'
 *
 * Never touched:
 *   - bound attributes (`:prop="..."`, `v-bind:prop="..."`)
 *   - anything inside {{ }} except quoted literals
 *   - `'true'`, `'false'`, `'spot'`, `'pair'` used as VALUES (not labels)
 *   - identifier positions (value / metric / key / accessorKey / === / case),
 *     and constants whose string also occurs there
 *
 * Every string that is looked up is recorded in `candidates`, so the scanner
 * (tools/find-missing.cjs) reports exactly the strings this plugin would
 * translate — one implementation, no drift between the two.
 */
import fs from 'node:fs';
import path from 'node:path';

// Where the translation table lives.
const TABLE_PATH = path.resolve(process.cwd(), 'i18n/zh-TW.json');

// Where the sources live (used once, to learn which strings are identifiers).
const SRC_DIR = path.resolve(process.cwd(), 'src');

// Attributes whose static value is user-visible text.
const TEXT_ATTRS = [
  'title', 'placeholder', 'label', 'aria-label', 'alt',
  'description', 'help', 'header', 'text', 'confirmText', 'cancelText',
  // Vue accepts both spellings; kebab-case is what the source uses for these.
  'empty-text', 'confirm-text', 'cancel-text',
];

// Script-block properties whose value is a display label.
const LABEL_PROPS = [
  'label', 'title', 'placeholder', 'description', 'help', 'header',
  'text', 'emptyText', 'botName',
  // confirm() options: these render the dialog's action buttons.
  'confirmText', 'cancelText',
];

// Positions where a string is an IDENTIFIER (API value, column key, enum) and
// must stay byte-identical.
const IDENTIFIER_PATTERNS = [
  /:value\s*=\s*['"]([^'"\n]+)['"]/g,
  /\b(?:accessorKey|metric|value|key|to|id)\s*:\s*['"]([^'"\n]+)['"]/g,
  /===\s*['"]([^'"\n]+)['"]/g,
  /!==\s*['"]([^'"\n]+)['"]/g,
  /\bcase\s+['"]([^'"\n]+)['"]/g,
];

let table = {};

/** Normalized lookup table: whitespace runs collapsed to single spaces. */
let tableNorm = {};

/** Strings that are identifiers somewhere in the sources — never translated. */
let identifierLike = new Set();

/** Every string this run looked up (per file; reset by translateVue). */
let candidates = new Set();

export function loadTable() {
  if (!fs.existsSync(TABLE_PATH)) {
    throw new Error(`[zh-TW] translation table not found: ${TABLE_PATH}`);
  }
  table = JSON.parse(fs.readFileSync(TABLE_PATH, 'utf8'));
  tableNorm = {};
  for (const [k, v] of Object.entries(table)) {
    tableNorm[k.replace(/\s+/g, ' ').trim()] = v;
  }
  identifierLike = scanIdentifierLike(SRC_DIR);
  return table;
}

/** Collect every string that is used as an identifier in the sources. */
function scanIdentifierLike(root) {
  const set = new Set();
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(p);
        continue;
      }
      if (!/\.(vue|ts)$/.test(e.name) || e.name.endsWith('.d.ts')) continue;
      const src = fs.readFileSync(p, 'utf8');
      for (const re of IDENTIFIER_PATTERNS) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(src)) !== null) set.add(m[1]);
      }
    }
  };
  walk(root);
  return set;
}

/**
 * Look up a string in the table, falling back to a whitespace-normalized
 * match. Templates wrap long prose across lines with indentation, so the
 * literal in the source is "Filtered to pairs from the\n        above ...".
 */
function lookup(s) {
  candidates.add(s);
  if (table[s]) return table[s];
  const norm = s.replace(/\s+/g, ' ').trim();
  return tableNorm[norm];
}

/**
 * Translate the static head of a template literal:
 *   `Profit over time ${n}`  ->  `獲利隨時間變化${n}`
 * Only the part before the first ${} is static text; the rest is code.
 */
function translateTemplateHead(tpl) {
  const i = tpl.indexOf('${');
  const head = i === -1 ? tpl : tpl.slice(0, i);
  const zh = lookup(head);
  if (!zh) return null;
  return zh + (i === -1 ? '' : tpl.slice(head.length));
}

/**
 * Translate the `metric` row labels of a bot's profit table.
 *
 * BotProfit.vue builds `profitItems` as [{ metric: 'Avg. Duration', value: n }]
 * and renders it in a UTable column keyed on 'metric', so the VALUE is the row
 * label the user reads. It is NOT the same as `metric:` elsewhere:
 * utils/objectToTableItems.ts moves an object's own keys into a `metric`
 * field, and those keys are data the comparison views read back. Translating
 * every `metric:` literal would change what those views see, so this rule is
 * scoped to the one array literal that is a display list.
 */
const PROFIT_METRIC_RE =
  /(const\s+profitItems\s*=\s*computed\(\(\)\s*=>\s*\{[\s\S]*?return\s*\[)([\s\S]*?)(\]\s*;?\s*\})/g;

function replaceProfitMetrics(src) {
  return src.replace(PROFIT_METRIC_RE, (whole, open, body, close) => {
    const out = body.replace(/(\bmetric\s*:\s*)(['"`])([^'"`\n]*)\2/g, (m, pre, q, lit) => {
      const zh = lookup(lit);
      return zh ? `${pre}${q}${zh}${q}` : m;
    });
    return open + out + close;
  });
}

/**
 * Translate a server-supplied display string.
 *
 * The balance panel renders `botStore.activeBot.balance.note`, which the
 * BACKEND sends as an English sentence ("Simulated balances"). A build-time
 * table cannot see it — it is not a literal in the source — so this rule
 * swaps the interpolation for the translated sentence, keeping the original
 * as the fallback for any other value the backend might send.
 */
const SERVER_TEXT_FIELDS = [
  { expr: 'botStore.activeBot.balance.note', literal: 'Simulated balances' },
];

function replaceServerText(src) {
  let out = src;
  for (const f of SERVER_TEXT_FIELDS) {
    const zh = lookup(f.literal);
    if (!zh) continue;
    const re = new RegExp(
      `\\{\\{\\s*${f.expr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'g');
    // A Vue template mustache holds ONE expression: no template literals.
    out = out.replace(re, `{{ ${f.expr} === '${f.literal}' ? '${zh}' : ${f.expr} }}`);
  }
  return out;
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
 * Replace the static parts of a text node that also contains a mustache:
 *   <p>UI Version: {{ settingsStore.uiVersion }}</p>
 *   ->  <p>UI 版本： {{ settingsStore.uiVersion }}</p>
 *
 * `replaceTextNodes` skips such nodes (its body pattern excludes `{`), so the
 * label half of a "label: {{ value }}" line would stay English. Only the
 * segments between the mustaches are touched; the expressions are left alone.
 */
function replaceTextNodesMixed(src) {
  return src.replace(/>([^<>]*?)</g, (whole, text) => {
    if (!text.includes('{{')) return whole;
    const parts = text.split(/(\{\{[^}]*\}\})/);
    let changed = false;
    const out = parts.map((part) => {
      if (part.startsWith('{{')) return part; // expressions are handled elsewhere
      const trimmed = part.trim();
      if (!trimmed) return part;
      const zh = lookup(trimmed);
      if (!zh) return part;
      changed = true;
      const lead = part.slice(0, part.length - part.trimStart().length);
      const trail = part.slice(part.trimEnd().length);
      return `${lead}${zh}${trail}`;
    });
    return changed ? `>${out.join('')}<` : whole;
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
 * left alone. Template literals are handled by their static head.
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
    out = out.replace(/`([^`]*)`/g, (w, tpl) => {
      const head = translateTemplateHead(tpl);
      return head ? '`' + head + '`' : w;
    });
    return out;
  });
}

/**
 * Replace quoted literals inside BOUND display attributes, e.g.
 *   :title="cond ? 'Online' : 'Offline'"
 *   :label="showConfig ? 'Hide' : 'Show'"
 *   :header="`Profit over time ${n}`"
 *   :items="[{ label: 'Left', value: 'left' }]"
 *
 * Restricted to display attributes on purpose. A bound :key / :value / :to
 * may carry a value that must stay byte-identical, and :class / :style hold
 * CSS tokens ('text-green-500'), not prose.
 *
 * 'items' is included because a Nuxt UI select/radio/checkbox group carries
 * its DISPLAY labels in :items as { label: 'Left', value: 'left' } — the label
 * is prose the user reads, the value is the identifier that must not change.
 */
const BOUND_DISPLAY_ATTRS = `${TEXT_ATTRS.join('|')}|items`;

function replaceBoundAttrLiterals(src) {
  return src.replace(
    new RegExp(`(:(?:${BOUND_DISPLAY_ATTRS}))\\s*=\\s*"([^"]*)"`, 'g'),
    (whole, attr, val) => {
      if (!/['"`]/.test(val)) return whole;
      let changed = false;
      let out = val.replace(/(['"])([^'"]*)\1/g, (w, q, lit) => {
        const zh = lookup(lit);
        if (!zh) return w;
        changed = true;
        return `${q}${zh}${q}`;
      });
      out = out.replace(/`([^`]*)`/g, (w, tpl) => {
        const head = translateTemplateHead(tpl);
        if (!head) return w;
        changed = true;
        return '`' + head + '`';
      });
      return changed ? `${attr}="${out}"` : whole;
    },
  );
}

/**
 * Replace quoted literals that are the BRANCHES of a ternary:
 *   trade.is_short ? 'Short' : 'Long'  ->  trade.is_short ? '空頭' : '多頭'
 *   x ?? 'N/A'                        ->  x ?? '不適用'
 *
 * The pattern is anchored on the ternary/nullish operator so that only
 * literals in a "pick one of these" position are touched. A plain string
 * assignment (`const side = 'Long'`) is NOT matched here -- that keeps this
 * rule from rewriting identifiers that happen to look like labels.
 */
function replaceTernaryLiterals(src) {
  // Ternary with two branches:  cond ? 'Long' : 'Short'
  let out = src.replace(
    /(?<op>\?|\?\?)\s*(?<q1>['"])(?<s1>[^'"\n]*)\k<q1>\s*(?::|\?\?)\s*(?<q2>['"])(?<s2>[^'"\n]*)\k<q2>/g,
    (whole, op, q1, s1, q2, s2) => {
      const zh1 = lookup(s1);
      const zh2 = lookup(s2);
      if (!zh1 || !zh2) return whole;
      const sep = whole.includes('??') ? '??' : ':';
      return `${op} ${q1}${zh1}${q1} ${sep} ${q2}${zh2}${q2}`;
    },
  );
  // Nullish / logical fallback with a single literal:  x ?? 'N/A'  |  x || 'N/A'
  out = out.replace(/(?<op>\?\?|\|\|)\s*(?<q>['"])(?<s>[^'"\n]*)\k<q>/g, (whole, op, q, s) => {
    const zh = lookup(s);
    return zh ? `${op} ${q}${zh}${q}` : whole;
  });
  // Ternary with an empty branch:  cond ? '(ratio)' : ''
  out = out.replace(
    /(?<op>\?)\s*(?<q1>['"])(?<s1>[^'"\n]*)\k<q1>\s*:\s*(?<q2>['"])\k<q2>/g,
    (whole, op, q1, s1, q2) => {
      const zh = lookup(s1);
      return zh ? `${op} ${q1}${zh}${q1} : ''` : whole;
    },
  );
  return out;
}

/**
 * Replace display-label values in script blocks:
 *   { key: 'pair', label: 'Pair' }       ->  label: '交易對'
 *   { label: cond ? 'A' : 'B' }          ->  label: cond ? '甲' : '乙'
 *   { emptyText: 'No trades to show.' }  ->  emptyText: '沒有交易紀錄可顯示。'
 */
function replaceScriptLabels(src) {
  const props = LABEL_PROPS.join('|');
  return src.replace(
    new RegExp(`\\b(${props})(\\s*:\\s*)([^\\n,]+)`, 'g'),
    (whole, prop, sep, expr) => {
      let changed = false;
      let out = expr.replace(/(['"])([^'"\n]*)\1/g, (w, q, lit) => {
        const zh = lookup(lit);
        if (!zh) return w;
        changed = true;
        return `${q}${zh}${q}`;
      });
      out = out.replace(/`([^`]*)`/g, (w, tpl) => {
        const head = translateTemplateHead(tpl);
        if (!head) return w;
        changed = true;
        return '`' + head + '`';
      });
      return changed ? `${prop}${sep}${out}` : whole;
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
  // Quoted keys: { 'Enable protections': result.enable_protections }
  // A quoted string followed by ':' is NOT always an object key -- in a
  // ternary it is a branch value:  cond ? 'Long' : 'Short'
  // Those branches are handled by replaceTernaryLiterals, so skip them here.
  let out = src.replace(
    /(['"])([^'"\n]{3,80})\1(\s*:\s*[^,}\]\n])/g,
    (whole, q, key, tail, offset, srcStr) => {
      // look at the text before the opening quote
      const before = srcStr.slice(Math.max(0, offset - 12), offset);
      if (/\?\s*$/.test(before)) return whole;
      const zh = lookup(key);
      if (!zh) return whole;
      return `${q}${zh}${q}${tail}`;
    },
  );
  // Template-literal keys: { [`Max Drawdown${suffix}`]: value }
  // Only the static HEAD before the first ${} is text; the rest is code.
  // The tail may be `]:` (a computed key in an object literal) or `:` (a
  // plain key), so accept `]` between the literal and the colon.
  out = out.replace(/`([^`\n]+)`(\]?\s*:\s*[^,}\]\n])/g, (whole, tpl, tail) => {
    const head = translateTemplateHead(tpl);
    if (!head) return whole;
    return `\`${head}\`${tail}`;
  });
  return out;
}

/**
 * Replace constants that hold a display string:
 *   const CHART_TRADE_COUNT = 'Trade Count';  ->  const CHART_TRADE_COUNT = '交易筆數';
 *
 * Skipped when the same string is used as an identifier somewhere in the
 * sources (value / metric / key / accessorKey / === / case): those bytes must
 * stay identical for the backend to match.
 *
 * The DECLARATION must survive: the constant is referenced by name
 * (`nameTrades` is passed to addLegend / generateTradeSeries). Replacing the
 * whole match with just the quoted literal would delete `const nameTrades = `
 * and leave `nameTrades` undefined at runtime — the chart would silently
 * render nothing. So only the quoted value is swapped.
 */
function replaceConstAssignments(src) {
  return src.replace(
    /\b(const|let|var)(\s+[A-Za-z_$][\w$]*\s*=\s*)(['"])([^'"\n]+)\3/g,
    (whole, decl, sep, q, lit) => {
      if (identifierLike.has(lit)) return whole;
      const zh = lookup(lit);
      if (!zh) return whole;
      return `${decl}${sep}${q}${zh}${q}`;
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

/**
 * Translate one .vue source string.
 * Returns { code, hits, candidates } — `candidates` is every string that was
 * looked up, so the scanner can report the ones the table is missing.
 */
export function translateVue(src, file) {
  candidates = new Set();
  const blocks = splitBlocks(src);
  if (!blocks.length) {
    // Plain .ts module (no SFC blocks): treat the whole file as script.
    let body = replaceScriptLabels(replaceObjectKeys(src));
    body = replaceTernaryLiterals(body);
    body = replaceConstAssignments(body);
    return { code: body, hits: body === src ? 0 : countDiffs(src, body), candidates: [...candidates] };
  }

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
      body = replaceTextNodesMixed(body);
      body = replaceAttrs(body);
      body = replaceMustacheLiterals(body);
      body = replaceBoundAttrLiterals(body);
      body = replaceServerText(body);
    } else if (b.kind === 'script') {
      body = replaceScriptLabels(body);
      body = replaceObjectKeys(body);
      // BEFORE replaceConstAssignments: that rule rewrites a lone 'Long' into
      // '多頭', which would leave the ternary with one translated and one
      // untranslated branch -- and the ternary rule needs both to translate.
      body = replaceTernaryLiterals(body);
      body = replaceConstAssignments(body);
      body = replaceProfitMetrics(body);
    } else if (b.kind === 'style') {
      body = replaceCssContent(body);
    }

    // Count what actually changed.
    if (body !== before) {
      const changed = countDiffs(before, body);
      hits += changed;
    }

    out += `<${b.kind}${b.attrs}>${body}</${b.kind}>`;
  }
  out += src.slice(cursor);
  return { code: out, hits, candidates: [...candidates] };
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

/**
 * @nuxt/ui ships every UI-library string (empty tables, pagination, selects…)
 * as one English locale module. Those are user-visible text too, so the same
 * table is applied to that single module: a literal is replaced only when the
 * table has it, everything else (`name: "English"`, `code: "en"`, placeholder
 * templates like `Go to slide {slide}`) passes through untouched.
 */
const LOCALE_MODULE_RE = /@nuxt\/ui\/dist\/runtime\/locale\/en\.[cm]?js$/;

/** Decode the escapes JS source uses, so `Search\u2026` matches `Search…`. */
function decodeLiterals(lit) {
  return lit
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\(['"\\])/g, '$1');
}

function translateLocaleModule(code) {
  return code.replace(/(['"])((?:[^'"\\\n]|\\.)*?)\1/g, (whole, q, lit) => {
    const zh = lookup(lit) || lookup(decodeLiterals(lit));
    return zh ? `${q}${zh}${q}` : whole;
  });
}

/** Vite plugin: transform .vue files at build time. */
export function zhTW() {
  loadTable();
  return {
    name: 'frequi-zh-tw',
    enforce: 'pre',
    transform(code, id) {
      if (LOCALE_MODULE_RE.test(id)) {
        return { code: translateLocaleModule(code), map: null };
      }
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
