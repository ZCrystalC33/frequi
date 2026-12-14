/**
 * Self-check for the zh-TW build-time translator.
 *
 * Verifies three things:
 *   1. Display text IS translated.
 *   2. Logic values are NOT translated (bound :value, class tokens, 'true').
 *   3. Non-display identifiers are NOT translated.
 *
 * Run: node plugins/zh-tw.test.cjs
 */
const assert = require('node:assert');
const path = require('node:path');

process.chdir(path.join(__dirname, '..'));

let pass = 0;
let fail = 0;

function check(name, fn) {
  try {
    fn();
    pass++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    fail++;
    console.log(`  FAIL ${name}\n       ${e.message}`);
  }
}

(async () => {
// The plugin is ESM; load it from CommonJS via dynamic import.
const mod = await import('../plugins/zh-tw.mjs');
const { translateVue } = mod;
// loadTable() is normally called by the Vite plugin; call it explicitly here.
mod.loadTable();
const t = (src) => translateVue(src, 'test.vue').code;

console.log('--- display text is translated ---');

check('text node', () => {
  const out = t('<template><p>Reset</p></template>');
  assert.ok(out.includes('重設'), out);
});

check('static title attribute', () => {
  const out = t('<template><button title="Pair">x</button></template>');
  assert.ok(out.includes('title="交易對"'), out);
});

check('bound ternary title', () => {
  const out = t('<template><b :title="ok ? \'Online\' : \'Offline\'" /></template>');
  assert.ok(out.includes("'線上'") && out.includes("'離線'"), out);
});

check('mustache ternary', () => {
  const out = t('<template><p>{{ c ? \'Hide\' : \'Show\' }}</p></template>');
  assert.ok(out.includes("'隱藏'") && out.includes("'顯示'"), out);
});

check('script label property', () => {
  const out = t(`<script setup>
const cols = [{ key: 'pair', label: 'Pair' }]
</script>`);
  assert.ok(out.includes("label: '交易對'"), out);
});

check('multiline prose', () => {
  const out = t(`<template><p>Filtered to pairs from the
        above pairlist evaluation results.</p></template>`);
  assert.ok(out.includes('已篩選為上方配對清單評估結果中的交易對。'), out);
});

console.log('--- logic is NOT translated ---');

check('bound :value keeps original', () => {
  const out = t('<template><select :value="\'Spot\'" /></template>');
  assert.ok(out.includes("'Spot'"), out);
});

check('class binding keeps tokens', () => {
  const out = t('<template><i :class="a ? \'text-green-500\' : \'text-red-500\'" /></template>');
  assert.ok(out.includes("'text-green-500'"), out);
});

check('static class attribute untouched', () => {
  const out = t('<template><i class="text-red-500" /></template>');
  assert.ok(out.includes('class="text-red-500"'), out);
});

check('boolean literals untouched', () => {
  const out = t('<template><i :show-title="true" :overlay="false" /></template>');
  assert.ok(out.includes(':show-title="true"'), out);
  assert.ok(out.includes(':overlay="false"'), out);
});

check('trading_mode value untouched', () => {
  const out = t("<template><p>{{ mode || 'spot' }}</p></template>");
  assert.ok(out.includes("'spot'"), out);
});

check('identifiers untouched', () => {
  const out = t('<template><p>{{ param.name }} {{ job.job_id }}</p></template>');
  assert.ok(out.includes('param.name') && out.includes('job.job_id'), out);
});

check('unrelated script code untouched', () => {
  const src = `<script setup>
const x = 'someInternalValue'
function doThing() { return x }
</script>`;
  assert.strictEqual(t(src), src);
});

check('const declaration SURVIVES the value translation', () => {
  // The constant is referenced by name elsewhere (nameTrades is passed to
  // addLegend / generateTradeSeries). If the plugin rewrote the whole
  // statement to just the quoted literal, `const nameTrades = ` would be gone
  // and the reference would throw ReferenceError at runtime -- the chart
  // would silently render nothing.
  const src = `<script setup>
const nameTrades = 'Trades';
function add() { addLegend(nameTrades, 4); }
</script>`;
  const out = t(src);
  assert.ok(/const\s+nameTrades\s*=\s*['"]/.test(out), out);
  assert.ok(out.includes('nameTrades,'), out);
  assert.ok(!/^\s*['"]Trades['"];?\s*$/m.test(out), out);
});

check('every const/let/var declaration keeps its binding', () => {
  const src = `<script setup>
const CHART_TRADE_COUNT = 'Trade Count';
const CHART_PROFIT = 'Profit %';
const CHART_MARKET_CHANGE = 'Market change %';
let label = 'Pair';
</script>`;
  const out = t(src);
  for (const name of ['CHART_TRADE_COUNT', 'CHART_PROFIT', 'CHART_MARKET_CHANGE', 'label']) {
    assert.ok(new RegExp(`(const|let|var)\\s+${name}\\s*=`).test(out), `${name} lost:\n${out}`);
  }
});

check('object key that is not a catalogue entry untouched', () => {
  const src = `<script setup>
const map = { someInternalKey: 1, another_key: 2 }
</script>`;
  assert.strictEqual(t(src), src);
});

check('object VALUE is never changed by key translation', () => {
  const src = `<script setup>
const row = { 'Profit': result.profit_value }
</script>`;
  // 'Profit' IS in the table, so the key is translated -- but the value
  // expression must be untouched.
  const out = t(src);
  assert.ok(out.includes('result.profit_value'), out);
});

check('ts module: object key translated, value kept', () => {
  const out = t(`const rows = [
{ 'Enable protections': result.enable_protections },
]`);
  assert.ok(out.includes("'啟用保護機制'"), out);
  assert.ok(out.includes('result.enable_protections'), out);
});

check('a computed template-literal object key is translated', () => {
  const out = t("<script setup>\nconst rows = [{ [`Max Drawdown${s}`]: v }]\n</script>");
  assert.ok(out.includes('最大回撤'), out);
  assert.ok(out.includes('${s}'), out);
});

check("a bot profit table's metric labels are translated", () => {
  const out = t(`<script setup>
const profitItems = computed(() => {
  return [
    { metric: 'Avg. Duration', value: 1 },
  ]
})
</script>`);
  assert.ok(out.includes("'平均時長'"), out);
});

check("another script's metric key is NOT translated", () => {
  // formatObjectForTable moves an object's own keys into a `metric` field and
  // the comparison views read those values back — they must stay identical.
  const out = t(`<script setup>
const rows = [{ metric: 'Profit', value: 1 }]
</script>`);
  assert.ok(out.includes("'Profit'"), out);
});

check('a server-supplied display string is translated', () => {
  const out = t(`<template>
  <p><strong>{{ botStore.activeBot.balance.note }}</strong></p>
</template>`);
  assert.ok(out.includes('模擬餘額'), out);
  // the original value stays as the fallback for any other server string
  assert.ok(out.includes('botStore.activeBot.balance.note'), out);
  // a Vue mustache holds ONE expression: no template literal
  assert.ok(!out.includes('`${'), out);
});

check('a template literal head is translated, its placeholder is not duplicated', () => {
  const out = t('<template><p :title="`Auto refresh for ${bot.botId}`"></p></template>');
  assert.ok(out.includes('自動更新間隔'), out);
  assert.ok(out.includes('${bot.botId}'), out);
  assert.ok(!out.includes('${bot.botId}${bot.botId}'), out);
});

check('a confirm dialog button label is translated', () => {
  const out = t(`<script setup>
const { confirm } = useConfirmBox();
await confirm({
  title: 'Force exit trade',
  description: 'This action cannot be undone.',
  message,
  confirmText: 'Confirm',
});
</script>`);
  assert.ok(out.includes("confirmText: '確認'"), out);
  assert.ok(!out.includes("confirmText: 'Confirm'"), out);
});

check('both branches of a ternary are translated', () => {
  const out = t(`<script setup>
const side = trade.is_short === undefined || !trade.is_short ? 'Long' : 'Short';
</script>`);
  assert.ok(out.includes("'多頭' : '空頭'"), out);
  assert.ok(!out.includes("'Short'"), out);
});

check('a nullish fallback literal is translated', () => {
  const out = t(`<script setup>
const d = result.drawdown_duration ?? 'N/A';
const e = result.timeframe_detail || 'N/A';
</script>`);
  assert.ok(out.includes("?? '不適用'"), out);
  assert.ok(out.includes("|| '不適用'"), out);
});

check('a ternary branch is NOT mistaken for an object key', () => {
  // 'Long' used to be translated by the object-key rule, which left the
  // second branch ('Short') untranslated.
  const out = t(`<script setup>
const x = { 'Enable protections': true };
const side = cond ? 'Long' : 'Short';
</script>`);
  assert.ok(out.includes("'多頭' : '空頭'"), out);
  assert.ok(out.includes("'啟用保護機制': true"), out);
});

console.log('--- structure is preserved ---');

check('script/style blocks intact', () => {
  const src = `<template><p>Reset</p></template>

<script setup>
const label = 'Pair'
</script>

<style scoped>
.p { color: red }
</style>`;
  const out = t(src);
  assert.ok(out.includes('<style scoped>'), out);
  assert.ok(out.includes('.p { color: red }'), out);
  assert.ok(out.includes('<script setup>'), out);
});

check('vue compiler still accepts the output', () => {
  const { parse, compileTemplate } = require('@vue/compiler-sfc');
  const src = `<template><p>Reset</p></template>`;
  const out = t(src);
  const { descriptor } = parse(out, { filename: 'x.vue' });
  const res = compileTemplate({
    source: descriptor.template.content,
    filename: 'x.vue',
    id: 'x',
  });
  assert.ok(!res.errors || res.errors.length === 0, JSON.stringify(res.errors));
  assert.ok(res.code.includes('重設'), res.code);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
})();
