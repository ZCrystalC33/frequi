// Browser-side probe: collect structural signals for one route.
// Injected via browser_exec js() -- kept in a file so escaping stays sane.
(() => {
  const t = document.body.innerText || '';
  const nums = t.match(/-?[0-9][0-9,]*\.?[0-9]*/g) || [];
  return {
    canvas: document.querySelectorAll('canvas').length,
    ec: document.querySelectorAll('x-vue-echarts').length,
    host: document.querySelectorAll('.echarts-host').length,
    tbl: document.querySelectorAll('table').length,
    rows: document.querySelectorAll('tbody tr').length,
    inputs: document.querySelectorAll('input').length,
    buttons: document.querySelectorAll('button').length,
    errs: (window.__caught || []).filter(
      (e) => !/Failed to load resource|favicon/i.test(e),
    ),
    nums: nums.slice(0, 40),
    len: t.length,
  };
})()
