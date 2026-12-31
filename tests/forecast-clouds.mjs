// Cloud by height (a test) under the Low clouds chart: folded by default and nothing asked until it is opened;
// one request for two models and eight levels, reused; four grids (cloud cover of DWD ICON's own layers, UK Met Office and
// Météo-France each, then the higher humidity of the first two) with values interpolated to the rows and the flight
// altitude (worked out again here), levels under the ground and missing data left out; the values beside the selected
// hour; the summary on top (headline by the most cautious model, a line per model, humidity; no averaging) and the
// shared hour with the chart; alignment with the chart; Ensemble mode; the icing indicator off / on; failures and
// limits; Ukrainian, Portuguese; a 390 px phone; the flight verdict untouched.
import { routeAll } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext, pastHourChange, testNow } from './lib/env.mjs';
const b = await launch();
await pastHourChange(150000);   // hours are addressed by their place in the stamped data
const errors = [];
const KYIV = { name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine', elevation: 179 };
const ICON = 'icon_seamless', UKMO = 'ukmo_seamless', MF = 'meteofrance_seamless';
const KEY = 'cloud_cover_low';

// k = hours from now. 0–2: cloud at 950 + 925 hPa (~380–590 m); 3–5: at 900 + 850 hPa (~865–1320 m); 8: at the ground
// and 975 hPa (~180 m); otherwise none. 1000 hPa (inside the ground) is always saturated and must never be used.
const wetAt = (k, p) => p === 1000 || (k >= 0 && k < 3 && (p === 950 || p === 925)) || (k >= 3 && k < 6 && (p === 900 || p === 850)) || (k === 8 && p === 975);
const scenario = () => ({
  icing: (m, k, p) => (m === UKMO && k >= 100 ? null : { relative_humidity: wetAt(k, p) ? (m === ICON ? 99 : 97) : (m === ICON ? 60 : 70) }),
  icingSfc: (m, k) => (m === UKMO && k >= 100 ? null : { relative_humidity_2m: k === 8 ? 100 : 80 }),
  cloudLevels: (m, k, p) => (m === MF && (p === 975 || k >= 90) ? null : m === UKMO && k >= 100 ? null : wetAt(k, p) ? (m === UKMO ? 60 : 100) : 0),
  dwdTile: ownTile(ownAt)
});
// ICON's own layers, here one per row (100: 0–100 m, 200: 100–200 m …) for 52 hours from now; cover(k, row) in even %, null: no data.
const ROWS = [100, 200, 300, 400, 500, 600, 800, 1000, 1500], DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxy';
function ownTile(cover) {
  return () => {
    const c = Array.from({ length: 52 }, (_, k) => ROWS.map(r => { const v = cover(k, r); return v === null ? '-' : DIGITS[v / 2]; }).join('')).join('');
    return { run: new Date(Math.floor(testNow() / 3600e3) * 3600e3).toISOString().slice(0, 16) + 'Z', h: Array(100).fill([0, ...ROWS]), c: Array(100).fill(c) };
  };
}
const OWN = { 0: { 300: 20, 400: 90, 500: 90, 600: 90 }, 3: { 800: 90, 1000: 90 }, 8: { 200: 90, 300: 90 } };
function ownAt(k, r) { return (OWN[k < 3 ? 0 : k < 6 ? 3 : k] || {})[r] || 0; }

async function open(opts, { ctxOpts = {}, store = {} } = {}) {
  const ctx = await newContext(b, { serviceWorkers: 'block', viewport: { width: 1280, height: 900 }, ...ctxOpts });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  const { log } = await routeAll(page, opts);
  await page.goto(BASE_URL);
  await page.evaluate(s => { localStorage.clear(); Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v))); }, { flysky_last_location: KYIV, flysky_mode: '"deterministic"', ...store });
  await page.reload(); await page.waitForSelector('#nowStrip', { timeout: 20000 }); await page.waitForTimeout(3500);
  return { ctx, page, reqs: () => (log.cloudReq || []).length, log, I: (fn, arg) => page.evaluate(fn, arg) };
}
const OPEN = { flysky_cloud_heights_open: true };
const toggle = async page => { await page.locator('#btnCloudH').scrollIntoViewIfNeeded(); await page.click('#btnCloudH'); await page.waitForTimeout(900); };
const select = (page, i) => page.evaluate(([k, i]) => selectChartHour(k, i), [KEY, i]);
const HEAD = '#cloudHHour > .on [data-cloudh-headline]';
// The shown summary: { head: [kind, text], dwd, ukmo, mf, rh } (a model's line without its name).
const summary = page => page.evaluate(() => {
  const el = document.querySelector('#cloudHHour > .on'), text = e => e.innerText.replace(/\s+/g, ' ').trim(), head = el.querySelector('[data-cloudh-headline]');
  return Object.fromEntries([['head', [head.dataset.cloudhHeadline, text(head)]], ...[...el.querySelectorAll('[data-cloudh-line]')].map(l => [l.dataset.cloudhLine, text(l)])]);
});
const paint = (page, sel) => page.locator(`#cloudHHour > .on ${sel}`).last().evaluate(e => getComputedStyle(e.querySelector('span:last-child') || e).color);
const RED = 'rgb(252, 165, 165)', AMBER = 'rgb(252, 211, 77)', WHITE = 'rgb(255, 255, 255)', MUTED = 'rgb(148, 163, 184)';
// Where everything under the summary starts, and the block's height.
const layout = page => page.evaluate(() => [document.getElementById('cloudHGrids').offsetTop - document.getElementById('cloudHHour').offsetTop, document.getElementById('cloudH').offsetHeight].join());
const color = (page, src, row, i) => page.evaluate(([s, r, i]) => { const c = document.querySelector(`[data-cloudh-grid="${s}"] [data-cloudh-row="${r}"] [data-cloudh-hour="${i}"]`); return c.hasAttribute('data-none') ? null : c.style.background; }, [src, row, i]);
// The same maths, written again: interpolation, the shade, the mean.
const interp = (pts, h) => {
  const s = pts.slice().sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < s.length; i++) if (s[i - 1][0] <= h && s[i][0] >= h) return s[i - 1][1] + (s[i][1] - s[i - 1][1]) * (h - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
  const near = s.reduce((a, p) => (!a || Math.abs(p[0] - h) < Math.abs(a[0] - h) ? p : a), null);
  return near && Math.abs(near[0] - h) <= 250 ? near[1] : null;
};
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
// Per grid: the value column's texts and classes (highest row first), and where it stands against the mark and grid.
const columns = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-cloudh-grid]')].map(g => {
  const col = g.querySelector('.cloudh-values'), c = col.getBoundingClientRect(), m = g.querySelector('.cloudh-mark').getBoundingClientRect(), r = g.getBoundingClientRect();
  const rows = [...g.querySelectorAll('[data-cloudh-row]')].map(e => e.getBoundingClientRect());
  return [g.dataset.cloudhGrid, { text: [...col.children].map(e => e.textContent), cls: [...col.children].map(e => e.className), color: [...col.children].map(e => getComputedStyle(e).color),
    side: c.left >= m.right ? 'right' : c.right <= m.left ? 'left' : 'over', gap: Math.min(Math.abs(c.left - m.right), Math.abs(m.left - c.right)), inside: c.left >= r.left - 0.5 && c.right <= r.right + 0.5, width: c.width,
    lined: [...col.children].every((e, i) => Math.abs(e.getBoundingClientRect().top - rows[i].top) < 0.5), fits: [...col.children].every(e => e.scrollWidth <= e.clientWidth), pe: getComputedStyle(col).pointerEvents, aria: col.getAttribute('aria-hidden') }];
})));
const shade = v => `rgb(${[[23, 241], [32, 245], [51, 249]].map(([a, c]) => Math.round(a + (c - a) * v / 100)).join(', ')})`;

// ---- The pure functions
{
  const { ctx, page, reqs, log, I } = await open(scenario());
  const m = await I(() => {
    const pts = cloudPoints([{ agl: -20, v: 100 }, { agl: 19, v: 100 }, { agl: 200, v: 40 }, { agl: null, v: 9 }, { agl: 400, v: 80 }, { agl: 700, v: null }]);
    return { pts, below: valueAtHeight(pts, 100), far: valueAtHeight([{ agl: 351, v: 70 }], 100), near: valueAtHeight([{ agl: 350, v: 70 }], 100), mid: valueAtHeight(pts, 250), exact: valueAtHeight(pts, 400), over: valueAtHeight(pts, 651),
      ground: cloudPoints([{ agl: 202, v: 90 }], 70), groundAlone: cloudPoints([], 90), at100: valueAtHeight(cloudPoints([{ agl: 202, v: 90 }], 70), 102),
      cls: [84.4, 84.6, 94.4, 94.6].map(humidityClass),
      top: cloudValue([{ points: [{ agl: 100, v: 0 }, { agl: 300, v: 100 }] }, { points: [{ agl: 150, v: 0 }, { agl: 250, v: 100 }] }, { points: [] }], 175), none: cloudValue([{ points: [] }], 200),
      high: [cloudHighest([{ agl: 100, v: 30 }, { agl: 200, v: 88 }, { agl: 300, v: 88.4 }, { agl: 400, v: 20 }], 400), cloudHighest([{ agl: 100, v: 10 }, { agl: 200, v: 10 }, { agl: 260, v: 70 }], 260), cloudHighest([{ agl: 900, v: 70 }], 400), cloudHighest([], 400)],
      read: (() => { const f = (h, ...p) => { const r = cloudReading(p.map(([agl, v]) => ({ agl, v })), h); return [r.state, r.base, r.orLess, r.max && r.max.v, r.low]; };
        return [f(600, [100, 0], [600, 100]), f(200, [100, 0], [600, 100]), f(100, [460, 100], [900, 100]), f(600, [460, 100], [900, 100]), f(400, [20, 100], [900, 100]), f(400, [100, 0], [900, 0]),
          f(400, [100, 10], [900, 10]), f(400, [100, 9.4], [900, 9]), f(400, [100, 49.4], [900, 0]), f(400, [100, 49.5], [900, 0]), f(400, [460, 0], [900, 100]), f(400, [460, 30], [900, 100]), f(400)]; })(),
      head: (() => { const c = (state, base = null, orLess = false) => ({ state, base, orLess }), f = (...r) => Object.values(cloudHeadline(r));
        return [f(c('ceiling', 300), c('ceiling', 100), c('ceiling', 200)), f(c('none'), c('ceiling', 200, true), c('partial', 800)), f(c('ceiling', 100), c('nodata'), c('ceiling', 100, true)),
          f(c('partial'), c('none'), c('nodata')), f(c('none', 800), c('none'), c('nodata', 200)), f(c('nodata'), c('nodata'), c('nodata'))]; })(),
      left: [cloudValuesLeft(0.1, 0.2, 300, 26), cloudValuesLeft(0.9, 1, 300, 26), cloudValuesLeft(0, 1, 20, 26)],
      lvl: [levelAgl([{ p: 850, agl: 1300 }, { p: 700, agl: 2800 }, { p: 1000, agl: -20 }], 800), levelAgl([{ p: 850, agl: 1300 }], 800), levelAgl([{ p: 850, agl: 1300 }], 850)] };
  });
  ok('points: levels under 20 m above the ground and empty ones left out', JSON.stringify(m.pts) === '[{"agl":200,"v":40},{"agl":400,"v":80}]', m.pts);
  ok('value at a height: interpolated; alone only within 250 m', m.mid === 50 && m.exact === 80 && m.below === 40 && m.near === 70 && m.far === null && m.over === null, m);
  ok('the 2 m value counts as the lower point, never on its own', m.at100 === 80 && m.ground.length === 2 && m.groundAlone.length === 0, m);
  ok('humidity steps at 85 and 95 % (whole percent)', m.cls.join() === 'low,mid,mid,high', m.cls);
  ok('two models: each at the height first, then the higher (37.5 and 25 → 37.5)', m.top === 37.5 && m.none === null, m.top);
  ok('a level the icing data lacks: placed between its neighbours, none outside', Math.abs(m.lvl[0] - (1300 + 1500 * Math.log(850 / 800) / Math.log(850 / 700))) < 1e-6 && m.lvl[1] === null && m.lvl[2] === 1300, m.lvl);

  ok('a model\'s reading [state, base, or less, highest, lowest with data]: ceiling from 50 % (whole percent), partial from 10, above the altitude apart, no data', JSON.stringify(m.read) === JSON.stringify([
    ['ceiling', 400, false, 100, 100], ['partial', 400, false, 20, 100], ['nodata', 300, true, null, 300], ['ceiling', 300, true, 100, 300], ['ceiling', 100, false, 100, 100], ['none', null, false, 0, 100],
    ['partial', null, false, 10, 100], ['none', null, false, 9, 100], ['partial', null, false, 49, 100], ['ceiling', 100, false, 50, 100], ['none', 800, false, 0, 300], ['partial', 600, false, 30, 300], ['nodata', null, false, null, null]]), m.read);
  ok('headline [kind, lowest ceiling, or less, models with a ceiling, models with data]', JSON.stringify(m.head) === JSON.stringify([
    ['all', 100, false, 3, 3], ['some', 200, true, 1, 3], ['all', 100, true, 2, 2], ['partial', null, false, 0, 2], ['none', null, false, 0, 2], ['nodata', null, false, 0, 0]]), m.head);
  ok('highest at or below the altitude: the rows under it and itself, the lowest height on a tie, none without data', JSON.stringify(m.high) === '[{"v":88,"h":200},{"v":70,"h":260},null,null]', m.high);
  ok('value column: right of the mark, left where there is no room, never before the grid', JSON.stringify(m.left) === '[61,243,0]', m.left);

  // ---- Folded for a new user; opened: one request
  const fold = await I(() => ({ body: document.getElementById('cloudHBody').offsetHeight, exp: document.getElementById('btnCloudH').getAttribute('aria-expanded'), head: document.getElementById('btnCloudH').innerText.replace(/\s+/g, ' ').trim(), after: document.querySelector('#chartWrap-cloud_cover_low .chart-box').compareDocumentPosition(document.getElementById('cloudH')) & Node.DOCUMENT_POSITION_FOLLOWING, saved: localStorage.getItem('flysky_cloud_heights_open'), cards: document.querySelectorAll('#cloudH').length }));
  ok('folded by default under the Low clouds chart, nothing asked', fold.body === 0 && fold.exp === 'false' && /^Cloud by height test$/i.test(fold.head) && fold.after && fold.saved === null && fold.cards === 1 && reqs() === 0, { fold, n: reqs() });
  const verdict = () => I(() => JSON.stringify([processed.flight.hours, document.getElementById('nowMain').innerText, document.getElementById('nowStrip').innerHTML]));
  const before = await verdict();
  const icingBefore = (log.icingReq || []).length;
  await toggle(page);
  const u = new URL(log.cloudReq[0]);
  ok('opened: one request, two models, eight levels, 8 days', reqs() === 1 && u.searchParams.get('models') === `${UKMO},${MF}` && u.searchParams.get('hourly') === [1000, 975, 950, 925, 900, 850, 800, 700].map(p => `cloud_cover_${p}hPa`).join() && u.searchParams.get('forecast_days') === '8' && u.searchParams.get('timezone') === 'auto', log.cloudReq);
  ok('its cost in the log: 1.6 calls', await I(() => omLog.some(e => e[1] === 1.6 && e[2] === 'f')));
  ok('no new icing request', (log.icingReq || []).length === icingBefore);
  ok('the flight verdict is unchanged by the block', await verdict() === before);
  await toggle(page); await toggle(page);
  await page.click('[data-window="72"]'); await page.waitForTimeout(600);
  await I(() => loadForecast()); await page.waitForTimeout(400);
  ok('fold, reopen, another window, an automatic load: nothing asked', reqs() === 1, reqs());
  ok('order in the block: the summary, the legend, then the grids ICON, UK Met Office, Météo-France, humidity', await I(() => { const names = [...document.querySelectorAll('[data-cloudh-grid]')].map(g => g.parentNode.firstElementChild.innerText.replace(/ \(run of .*\)$/, ''));
    return document.getElementById('cloudHHour').nextElementSibling.id === 'cloudHGrids' && /ceiling from 50%.*no data.*your 400 m/s.test(document.getElementById('cloudHGrids').firstElementChild.innerText)
      && names.join('|') === "Cloud cover, % · DWD ICON, the model's own layers|Cloud cover, % · UK Met Office, estimated from humidity|Cloud cover, % · Météo-France|Air humidity, % · the higher of DWD ICON and UK Met Office"
      && /^under 85%\s+85–95%\s+from 95%: cloud can form$/.test(document.querySelector('[data-cloudh-grid="rh"]').previousElementSibling.innerText.trim()); }));
  ok('grids: 9 rows, highest first, a cell per hour of the window', await I(() => [...document.querySelectorAll('[data-cloudh-grid]')].map(g => g.dataset.cloudhGrid).join() === 'dwd,ukmo,mf,rh' && [...document.querySelectorAll('[data-cloudh-grid]')].every(g => [...g.querySelectorAll('[data-cloudh-row]')].map(r => r.dataset.cloudhRow).join() === '1500,1000,800,600,500,400,300,200,100' && [...g.querySelectorAll('[data-cloudh-row]')].every(r => r.querySelectorAll('i').length === processed.times.length))));
  ok('no tooltip boxes over the grids', await page.locator('#cloudHGrids [title]').count() === 0);

  // ---- The values, against the same maths written here
  let agl;   // the level heights of one hour (they differ a little between hours)
  const heightsAt = async i => {
    const prof = await I(([ms, i]) => { const j = ICING.index.get(processed.times[i]); return ms.map(m => ICING.result.profiles[m][j].levels.map(l => [l.p, l.agl])); }, [[ICON, UKMO], i]);
    agl = prof.map(l => Object.fromEntries(l));
    agl.forEach(a => { a[800] ??= a[850] + (a[700] - a[850]) * Math.log(850 / 800) / Math.log(850 / 700); });   // not in the icing request for 400 m
  };
  await heightsAt(1);
  ok('level heights as the mock has them, 1000 hPa under the ground', agl.every(a => a[1000] < 0 && Math.abs(a[975] - 180) < 15 && Math.abs(a[950] - 380) < 20 && Math.abs(a[925] - 590) < 25), agl);
  const LV = [975, 950, 925, 900, 850], ALL = [...LV, 800, 700];
  const rhOf = (i, h, k = 1) => interp([[2, k === 8 ? 100 : 80], ...LV.map(p => [agl[i][p], wetAt(k, p) ? [99, 97][i] : [60, 70][i]])], h);
  const rhAt = (h, k = 1) => Math.max(rhOf(0, h, k), rhOf(1, h, k));
  const coverAt = i => (h, k = 1) => interp(ALL.map(p => [agl[i][p], wetAt(k, p) ? [90, 60][i] : 0]), h);
  const iconAt = (h, k = 1) => ownAt(k, ROWS.find(r => r >= h)), ukmoAt = coverAt(1);
  const mfAt = (h, k = 1) => interp(ALL.filter(p => p !== 975).map(p => [mean([agl[0][p], agl[1][p]]), wetAt(k, p) ? 100 : 0]), h);
  const GRIDS = [['dwd', iconAt], ['ukmo', ukmoAt], ['mf', mfAt], ['rh', rhAt]];
  const rows = [100, 200, 300, 400, 500, 600, 800, 1000];
  const step = v => shade(Math.round(v) >= 95 ? 100 : Math.round(v) >= 85 ? 40 : 0);
  const bad = [];
  for (const r of rows) for (const [key, f] of GRIDS) {
    const got = await color(page, key, r, 1), v = f(r), want = v === null ? null : key === 'rh' ? step(v) : shade(v);
    if (got !== want) bad.push({ key, r, got, want });
  }
  ok('every row up to 1000 m has the interpolated value\'s colour: each model alone, the humidity the higher of two', !bad.length, bad);
  ok('100 m: the saturated 1000 hPa level under the ground is not used', await color(page, 'ukmo', 100, 20) === shade(0) && await color(page, 'rh', 100, 20) === shade(0));
  ok('a level a model lacks: Météo-France without 975 hPa has no data at 100 m, and at 200 m the 950 hPa value', await color(page, 'mf', 100, 1) === null && await color(page, 'mf', 200, 1) === shade(100));

  // ---- The values beside the selected hour
  const all = [...rows, 1500].reverse(), pct = v => (v === null ? '–' : `${Math.round(v)}%`);
  const beside = async (i, h = 400) => {
    await select(page, i); await heightsAt(i);
    const c = await columns(page), wrong = [];
    for (const [key, f] of GRIDS) {
      for (const [n, r] of all.entries()) {
        if (r === 1500) continue;   // above the icing request's levels here: checked through the cells below
        const v = f(r, i), x = v === null ? -1 : Math.round(v);
        const cls = key === 'rh' ? (x >= 95 ? 'cloudh-high' : '') : x >= 50 ? (r <= h ? 'cloudh-red' : 'cloudh-high') : r <= h && x >= 10 ? 'cloudh-amber' : '';
        if (c[key].text[n] !== pct(v) || c[key].cls[n] !== cls) wrong.push({ key, r, got: [c[key].text[n], c[key].cls[n]], want: [pct(v), cls] });
      }
      const cells = await Promise.all(all.map(r => color(page, key, r, i)));
      const shown = c[key].text.map(t => (t === '–' ? null : key === 'rh' ? step(parseInt(t, 10)) : shade(parseInt(t, 10))));
      // a whole-percent label may differ from the unrounded value's shade by one step of grey
      const off = cells.some((x, n) => (x === null) !== (shown[n] === null) || (x && x.match(/\d+/g).some((q, z) => Math.abs(q - shown[n].match(/\d+/g)[z]) > 2)));
      if (off) wrong.push({ key, cells, shown });
    }
    return { c, wrong };
  };
  let col = await beside(1);
  ok('beside the mark: each row\'s value, the same as the cell\'s; red from 50 % at or below 400 m, white above it, humidity never red', !col.wrong.length && col.c.dwd.cls.includes('cloudh-high') && col.c.dwd.cls.includes('cloudh-red') && col.c.rh.cls.includes('cloudh-high') && !col.c.rh.cls.includes('cloudh-red') && col.c.mf.text.at(-1) === '–', col.wrong);
  ok('the colours as drawn', ['dwd', 'rh'].every(g => col.c[g].cls.every((k, n) => col.c[g].color[n] === { 'cloudh-red': RED, 'cloudh-amber': AMBER, 'cloudh-high': WHITE, '': MUTED }[k])), col.c.dwd.color);
  ok('a narrow column right of the mark, lined up with the rows, inside the grid, no taps, hidden from readers', Object.values(col.c).every(g => g.side === 'right' && g.gap <= 1.5 && g.inside && g.lined && g.fits && g.width === 28 && g.pe === 'none' && g.aria === 'true'), col.c);
  col = await beside(4);
  ok('it follows the selection', !col.wrong.length && col.c.dwd.cls.includes('cloudh-high') && !col.c.dwd.cls.includes('cloudh-red'), col.wrong);
  col = await beside(8);
  ok('cloud only under the altitude: red there', !col.wrong.length && col.c.ukmo.cls.at(-1) === 'cloudh-red', col.c.ukmo);

  // ---- The summary
  await select(page, 1); await heightsAt(1);
  let l = await summary(page);
  const highest = (f, h, k) => [...rows.filter(r => r < h), h].reduce((b, r) => { const x = f(r, k); return x !== null && (!b || Math.round(x) > b.v) ? { v: Math.round(x), r } : b; }, null);
  const lowest = (f, k) => [...rows, 1500].find(r => Math.round(f(r, k)) >= 50);
  const humid = (h, k) => { const a = highest((r, k) => rhOf(0, r, k), h, k), b = highest((r, k) => rhOf(1, r, k), h, k), u = b.v > a.v || (b.v === a.v && b.r < a.r); return `Humidity: up to ${(u ? b : a).v}% at ${(u ? b : a).r} m (${u ? 'UK Met Office' : 'DWD ICON'})`; };
  const low = (base, h = 400) => `Ground to ${h} m: cloud, ceiling ~${base} m`;
  ok('all three at or below the altitude: the lowest ceiling; each model its own, "or less" with no data under it', l.head[0] === 'all' && l.head[1] === low(`${lowest(mfAt, 1)} m or less`).replace('less m', 'less') && lowest(mfAt, 1) < Math.min(300, lowest(ukmoAt, 1)) && l.dwd === 'DWD ICON: ceiling ~300 m' && l.ukmo === `UK Met Office: ceiling ~${lowest(ukmoAt, 1)} m` && l.mf === 'Météo-France: ceiling ~200 m or less', l);
  ok('under them the humidity: the highest up to the altitude, its height and model', l.rh === humid(400, 1), { got: l.rh, want: humid(400, 1) });
  ok('in red', await paint(page, '[data-cloudh-headline]') === RED && await paint(page, '[data-cloudh-line="ukmo"]') === RED);
  const top = await layout(page), head = await page.evaluate(() => document.querySelector('#cloudHHour > .on').firstElementChild.innerText === formatDateHour(processed.times[1]));
  await select(page, 4); l = await summary(page);
  ok('a ceiling only above: almost no cloud up to the altitude, the ceiling in the model\'s line, not red', l.head[1] === 'Ground to 400 m: almost no cloud' && l.dwd === 'DWD ICON: ceiling ~600 m, above 400 m' && l.ukmo === 'UK Met Office: ceiling ~800 m, above 400 m' && await page.locator('#cloudHHour > .on .cloudh-red').count() === 0, l);
  ok('the summary has its date and no layout jump from hour to hour', head && await layout(page) === top);
  await select(page, 8); l = await summary(page); await heightsAt(8);
  ok('cloud only under the altitude: blocked too', l.head[1] === 'Ground to 400 m: possible cloud, ceiling ~100 m (2 of 3 models)' && l.mf === 'Météo-France: almost no cloud (up to 0%), no data under 200 m' && l.dwd === 'DWD ICON: ceiling ~100 m' && l.rh === humid(400, 8), l);
  await select(page, 20); l = await summary(page);
  ok('none: "almost no cloud"; no data in the lowest rows said', l.head[0] === 'none' && l.dwd === 'DWD ICON: almost no cloud (up to 0%)' && l.mf === 'Météo-France: almost no cloud (up to 0%), no data under 200 m' && await layout(page) === top, l);
  ok('no "clear", "safe", "likely" or "probability" anywhere in the block', !/clear|safe|likely|probab/i.test(await page.locator('#cloudHBody').innerText()));

  // ---- The flight altitude between rows and under the lowest row
  for (const h of [120, 10]) {
    await I(h => setFlightHeight(h), h); await page.waitForTimeout(900);
    await select(page, 8); l = await summary(page); await heightsAt(8);
    ok(`flight altitude ${h} m: cloud at it`, l.head[1] === (h === 10 ? 'Ground to 10 m: possible cloud, ceiling ~10 m (1 of 2 models)' : low(100, h)) && l.ukmo === `UK Met Office: ceiling ~${Math.min(100, h)} m` && l.mf === 'Météo-France: no data' && l.rh === humid(h, 8), { l, want: humid(h, 8) });
  }
  await I(() => setFlightHeight(120)); await page.waitForTimeout(700);
  await select(page, 1); l = await summary(page);
  ok('no data at the altitude, under a ceiling: "cloud from ~200 m or less"; ceilings above the altitude do not make the headline', l.mf === 'Météo-France: cloud from ~200 m or less, no data at 120 m' && l.head[1] === 'Ground to 120 m: almost no cloud' && await paint(page, '[data-cloudh-line="mf"]') !== RED, l);
  ok('no cloud request for another flight altitude', reqs() === 1, reqs());
  await I(() => setFlightHeight(120)); await page.waitForTimeout(700);
  const dash = await I(() => { const g = document.querySelector('[data-cloudh-grid="dwd"]').getBoundingClientRect(), y = document.querySelector('[data-cloudh-grid="dwd"] .cloudh-flight').getBoundingClientRect(), c = r => { const x = document.querySelector(`[data-cloudh-grid="dwd"] [data-cloudh-row="${r}"]`).getBoundingClientRect(); return (x.top + x.bottom) / 2; }; return { y: (y.top + y.bottom) / 2, want: c(100) + (c(200) - c(100)) * 0.2 }; });
  ok('the dashed line at 120 m: a fifth of the way from the 100 m row to the 200 m row', Math.abs(dash.y - dash.want) < 1, dash);
  await I(() => setFlightHeight(400)); await page.waitForTimeout(700);

  // ---- The value column in the narrowest and widest cells, and at both edges
  for (const w of [3, 48, 168]) {
    await page.click(`[data-window="${w}"]`); await page.waitForTimeout(900);
    const n = await I(() => processed.times.length), sides = [], bad = [];
    for (const i of [0, Math.floor(n / 2), n - 2, n - 1]) {
      await select(page, i);
      const c = Object.values(await columns(page));
      sides.push(c[0].side);
      if (!c.every(g => g.inside && g.side !== 'over' && g.gap <= 1.5 && g.lined && g.fits)) bad.push({ i, c });
    }
    ok(`${w} h window: the column beside the mark inside the grid, left of it at the right edge`, !bad.length && sides[0] === 'right' && sides.at(-1) === 'left', { sides, bad });
  }
  await page.click('[data-window="24"]'); await page.waitForTimeout(700);
  await select(page, 23);
  await page.setViewportSize({ width: 700, height: 900 }); await page.waitForTimeout(900);
  let c = Object.values(await columns(page));
  ok('after a resize the column is placed again', c.every(g => g.side === 'left' && g.gap <= 1.5 && g.inside), c);
  await select(page, 5);
  await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(900);
  c = Object.values(await columns(page));
  ok('and back', c.every(g => g.side === 'right' && g.gap <= 1.5 && g.inside), c);

  // ---- Models ending: UKMO (the other model alone), then Météo-France (no data)
  await page.click('[data-window="168"]'); await page.waitForTimeout(900);
  await select(page, 120); l = await summary(page);
  ok('past the end of the models: "no data", humidity from the one left', l.dwd === 'DWD ICON: no data' && l.head[1] === 'No cloud data for this hour' && l.ukmo === 'UK Met Office: no data' && l.mf === 'Météo-France: no data' && /\(DWD ICON\)$/.test(l.rh) && await color(page, 'mf', 400, 120) === null && await color(page, 'ukmo', 400, 120) === null && await color(page, 'dwd', 400, 120) === null, l);
  await page.click('[data-window="24"]'); await page.waitForTimeout(700);

  // ---- The shared hour, and the alignment with the chart
  const cell = i => page.locator(`[data-cloudh-grid="dwd"] [data-cloudh-row="400"] [data-cloudh-hour="${i}"]`);
  await cell(6).click(); await page.waitForTimeout(250);
  const shared = () => I(k => ({ chart: chartInstances[k].$hour, values: document.getElementById(`chartValues-${k}`).innerText.split('\n')[0], block: document.querySelector('#cloudHHour > .on').firstElementChild.innerText, want: formatDateHour(processed.times[chartInstances[k].$hour]) }), KEY);
  let s = await shared();
  ok('a tap on a cell selects its hour on the chart', s.chart === 6 && s.values === s.want && s.block === s.want, s);
  await cell(9).hover(); await page.waitForTimeout(250);
  ok('hovering a cell too', (await shared()).chart === 9);
  const p = await I(k => { const c = chartInstances[k]; c.canvas.scrollIntoView({ block: 'center' }); const r = c.canvas.getBoundingClientRect(); return { x: r.left + c.scales.x.getPixelForValue(13), y: r.top + 100 }; }, KEY);
  await page.mouse.move(p.x - 20, p.y); await page.mouse.move(p.x, p.y, { steps: 3 }); await page.waitForTimeout(300);
  s = await shared();
  ok('an hour selected on the chart moves the block', s.chart === 13 && s.block === s.want, s);
  const align = () => I(k => {
    const c = chartInstances[k], r = c.canvas.getBoundingClientRect(), n = processed.times.length, x = i => r.left + c.scales.x.getPixelForValue(i), sel = c.$hour;
    return [...document.querySelectorAll('[data-cloudh-grid]')].map(g => {
      const gr = g.getBoundingClientRect(), cells = [...g.querySelectorAll('[data-cloudh-row="400"] i')].map(e => e.getBoundingClientRect()), mark = g.querySelector('.cloudh-mark').getBoundingClientRect();
      return Math.max(Math.abs(gr.left - x(0)), Math.abs(gr.right - x(n - 1)), ...cells.slice(1, -1).map((q, i) => Math.abs((q.left + q.right) / 2 - x(i + 1))), Math.abs(cells[0].right - (x(0) + x(1)) / 2), Math.abs(mark.left - cells[sel].left), Math.abs(mark.right - cells[sel].right));
    });
  }, KEY);
  let a = await align();
  ok('grids aligned with the chart: edges, each cell centred on its hour, the mark on the selected cell', a.length === 4 && a.every(d => d < 1), a);
  // Under each grid: the chart's hour labels at the chart's places, the day / night band, midnight in the grid.
  const axis = () => I(k => {
    const c = chartInstances[k], r = c.canvas.getBoundingClientRect(), x = c.scales.x, mid = processed.times.findIndex((tm, i) => i > 0 && tm.slice(11, 13) === '00');
    const labels = x.ticks.map(q => q.label).join(), px = x.ticks.map((q, i) => r.left + x.getPixelForTick(i));
    return [...document.querySelectorAll('.cloudh-axis')].map((ax, g) => {
      const s = [...ax.querySelectorAll('span')], band = ax.firstElementChild, line = document.querySelectorAll('[data-cloudh-grid]')[g].querySelector('.cloudh-midnight').getBoundingClientRect();
      return s.length > 2 && s.map(e => e.innerText).join() === labels && s.every((e, i) => { const q = e.getBoundingClientRect(); return Math.abs((q.left + q.right) / 2 - px[i]) < 1; })
        && band.style.background.startsWith('linear-gradient') && Math.abs(band.getBoundingClientRect().left - r.left - c.chartArea.left) < 1 && Math.abs((line.left + line.right) / 2 - r.left - x.getPixelForValue(mid)) < 1.5;
    });
  }, KEY);
  let ax = await axis();
  ok('under each grid: the chart\'s hour labels and a day / night band; midnight in the grid', ax.length === 4 && ax.every(Boolean), ax);
  await page.mouse.move(2, 2); await page.waitForTimeout(150);   // a resting mouse would point at another hour of the narrower chart
  await page.setViewportSize({ width: 900, height: 900 }); await page.waitForTimeout(900);
  ax = await axis();
  ok('the hour labels follow a resize', ax.length === 4 && ax.every(Boolean), ax);
  a = await align();
  ok('still aligned after a resize', a.every(d => d < 1), a);
  await I(() => rebuildAllCharts()); await page.waitForTimeout(500);
  a = await align();
  ok('and after the charts are rebuilt, with the hour kept', a.every(d => d < 1) && (await shared()).chart === 13, a);
  await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(500);
  await page.click(`[data-chart-move="-1"][data-chart-key="${KEY}"]`); await page.waitForTimeout(600);
  ok('the block moves with its card', await I(k => document.getElementById('cloudH').parentNode.id === `chartWrap-${k}` && document.querySelectorAll('[data-cloudh-grid]').length === 4, KEY));

  // ---- The ⓘ note
  await page.click('#btnCloudHInfo'); await page.waitForTimeout(200);
  const info = await page.locator('#cloudHInfo').innerText();
  ok('ⓘ: low cloud and the ceiling, what each % is, sources, limits, how the verdict uses it', /up to about 3 km/.test(info) && /flying ceiling/.test(info) && /share of the sky covered at that height, not a probability and not a density/.test(info) && /moisture of the air/.test(info) && /near 100%/.test(info) && /from humidity/.test(info) && /model's own/.test(info) && /a thin layer can be missed/.test(info) && /source: Deutscher Wetterdienst/.test(info) && /verdict uses only DWD ICON's layers, and only to be stricter/.test(info) && !/likely/.test(info), info);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  ok('Escape closes it', !(await page.locator('#cloudHInfo').isVisible()));

  // ---- Reload, age, another place, Refresh
  await page.reload(); await page.waitForTimeout(4500);
  ok('a reload keeps the block open and asks once (kept in memory only)', await page.locator('[data-cloudh-grid]').count() === 4 && reqs() === 2, reqs());
  await I(() => { CLOUDH.byKey.forEach(d => { d.fetchedAt -= 3 * 3600e3 + 1000; }); return loadForecast(); }); await page.waitForTimeout(700);
  ok('data older than 3 h: asked again', reqs() === 3, reqs());
  await I(() => selectLocation({ name: 'Lviv', latitude: 49.84, longitude: 24.03, country: 'Ukraine', elevation: 296 })); await page.waitForTimeout(2500);
  ok('another place with the block open: asked for it', reqs() === 4 && new URL(log.cloudReq[3]).searchParams.get('latitude') === '49.84', reqs());
  await I(k => selectLocation(k), KYIV); await page.waitForTimeout(2000);
  ok('back to the first place: nothing asked', reqs() === 4, reqs());
  await page.click('#btnRefresh'); await page.waitForTimeout(2500);
  ok('Refresh asks again', reqs() === 5, reqs());
  await toggle(page); await page.click('#btnRefresh'); await page.waitForTimeout(2500);
  ok('folded: Refresh does not ask', reqs() === 5 && await I(() => JSON.parse(localStorage.getItem('flysky_cloud_heights_open')) === false), reqs());
  await ctx.close();
}

// ---- Ensemble mode: the chart above has no data, the block works
{
  const { ctx, page, reqs, I } = await open({ ...scenario(), cloudMissing: (m, p) => m === UKMO && p === 925 }, { store: { ...OPEN, flysky_mode: '"ensemble"' } });
  await select(page, 1);
  const l = await summary(page);
  ok('Ensemble mode: the overlay on the chart, the summary and four grids under it', reqs() === 1 && await page.locator(`#chartOverlay-${KEY}`).isVisible() && await page.locator('[data-cloudh-grid]').count() === 4 && l.head[0] === 'all' && /^DWD ICON: ceiling ~\d+ m$/.test(l.dwd), l);
  // 925 hPa (~590 m) is above the altitude: read at the 600 m row, where UKMO has only the levels around it.
  const at600 = await I(() => valueAtHeight(CLOUDH.cols[1].ukmo[0].points, 600));
  ok('a column missing from the answer: that model without the level (its value from the levels around it)', at600 < 55, at600);
  await page.locator('[data-cloudh-grid="mf"] [data-cloudh-row="300"] [data-cloudh-hour="7"]').click(); await page.waitForTimeout(200);
  ok('Ensemble mode: a tap on a cell selects the hour', await I(k => chartSelected(k) === 7 && document.querySelector('#cloudHHour > .on').firstElementChild.innerText === formatDateHour(processed.times[7]), KEY));
  const d = await I(k => { const c = chartInstances[k], r = c.canvas.getBoundingClientRect(), g = document.querySelector('[data-cloudh-grid]').getBoundingClientRect(); return [g.left - r.left - c.chartArea.left, g.right - r.left - c.chartArea.right]; }, KEY);
  ok('Ensemble mode: aligned with the empty chart', d.every(x => Math.abs(x) < 1), d);

  // The icing indicator off, then on with the block's own button.
  await I(() => setFlightProfile({ icing: false })); await page.waitForTimeout(400);
  const off = await I(() => ({ text: document.getElementById('cloudHNote').innerText, grids: document.querySelectorAll('[data-cloudh-grid]').length, lines: document.getElementById('cloudHHour').innerText }));
  ok('icing indicator off: the block says so and offers to switch it on, no grids', /heights of the levels come from the icing indicator's data, and the indicator is off/.test(off.text) && /Switch the icing indicator on/.test(off.text) && off.grids === 0 && off.lines === '', off);
  await page.click('#btnRefresh'); await page.waitForTimeout(2000);
  ok('icing indicator off: nothing asked', reqs() === 1, reqs());
  await page.click('[data-cloudh-icing]'); await page.waitForTimeout(1500);
  ok('its button switches the indicator on: the grids are back, the saved answer reused', await I(() => state.flightProfile.icing && document.getElementById('icingToggle').checked) && await page.locator('[data-cloudh-grid]').count() === 4 && reqs() === 1, reqs());
  await ctx.close();
}

// ---- Adding up the layers: each real layer once, by hand-worked values
{
  const { ctx, page, I } = await open(scenario(), { store: OPEN });
  const sum = list => I(l => cloudFromGround(l.map(([lo, hi, v]) => ({ lo, hi, v }))).map(v => Math.round(v * 10) / 10), list);
  const far = [[0, 100, 30], [100, 5000, 0], [5000, 5100, 30], [5100, 9900, 0], [9900, 10000, 30]];
  const r = [await sum([[0, 100, 30], [100, 200, 30], [200, 300, 30]]), await sum(far), await sum([[0, 100, 40]]), await sum([[0, 100, 100], [100, 200, 0], [200, 300, 50]]), await sum([[0, 100, 0], [100, 200, 0]])];
  ok('three layers of 30 %: close ones 34 %, apart with clear air between 66 %', r[0].join() === '30,32,33.9' && r[1].join() === '30,30,51,51,65.7', r);
  ok('one layer is itself, a closed one stays 100 %, none is 0 %', r[2].join() === '40' && r[3].join() === '100,100,100' && r[4].join() === '0,0', r);
  const read = (l, h) => I(([l, h]) => layersReading(l.map(([lo, hi, v]) => ({ lo, hi, v })), h, CLOUDH_COVER), [l, h]);
  const thin = [[0, 100, 0], [100, 200, 30], [200, 900, 0], [900, 1000, 40]];
  const x = [await read(thin, 1200), await read(thin, 900), await read(thin, 950), await read([[0, 100, null]], 400)];
  ok('thin layers make a ceiling at the layer where the total reaches 50 %', x[0].state === 'ceiling' && x[0].base === 900 && x[0].ground.v === 58 && x[0].ground.atLeast, x[0]);
  ok('a layer counts from its lower edge up: not at 900 m, all of it at 950 m', x[1].state === 'partial' && x[1].ground.v === 30 && x[1].base === 900 && x[2].state === 'ceiling' && x[2].ground.v === 58 && !x[2].ground.atLeast, x);
  ok('no layer with data: no data', x[3].state === 'nodata' && x[3].ground === null, x[3]);
  await ctx.close();
}

// ---- DWD ICON's own layers: 14 of them for 52 hours from a run 2 h ago; Kyiv is the only point with data in its file
{
  const EDGES = [0, 20, 60, 120, 200, 300, 400, 520, 650, 790, 940, 1110, 1280, 1470, 1670];
  const start = Math.floor(testNow() / 3600e3) * 3600e3 - 2 * 3600e3;
  const at = { 1: { 3: 84, 4: 40 }, 2: { 0: 100 }, 4: { 8: 100, 1: 30 }, 5: { 6: 60 } };   // hour of the window: { layer: cover }
  const chars = Array.from({ length: 52 * 14 }, (_, n) => { const h = at[Math.floor(n / 14) - 2]; return DIGITS[((h && h[n % 14]) || 0) / 2]; }).join('');
  let tile = name => (name === '50_30' ? { run: new Date(start).toISOString().slice(0, 16) + 'Z', h: Array(100).fill(EDGES), c: Array.from({ length: 100 }, (_, i) => (i === 55 ? chars : '-'.repeat(52 * 14))) } : null);
  const { ctx, page, log, I } = await open({ ...scenario(), dwdTile: name => tile(name) }, { store: OPEN });
  const g = page.locator('[data-cloudh-grid="dwd"]');
  ok('its own layers: one file asked, the first grid, with the run\'s time', (log.dwdReq || []).join() === '50_30' && await page.locator('[data-cloudh-grid]').count() === 4
    && await I(() => document.querySelector('[data-cloudh-grid]').dataset.cloudhGrid === 'dwd') && /^Cloud cover, % · DWD ICON, the model's own layers \(run of \w{3},? \d\d:00\)$/.test(await page.locator('[data-cloudh-grid="dwd"]').evaluate(e => e.previousElementSibling.innerText.trim())), log.dwdReq);
  await select(page, 1);
  let l = await summary(page), v = (await g.locator('.cloudh-values').innerText()).split(/\s+/).join();
  ok('a row: the highest layer between it and the row below, not interpolated', v === '0%,0%,0%,0%,0%,0%,40%,84%,0%', v);
  ok('the model line and the headline by its own layers, the ceiling at the layer\'s lower edge', l.dwd === 'DWD ICON: ceiling ~120 m' && l.head[0] === 'all' && /~120 m/.test(l.head[1]), l);
  await select(page, 2); l = await summary(page);
  ok('cloud in the lowest layer is fog', l.dwd === 'DWD ICON: ceiling ~0 m (fog)', l.dwd);
  await select(page, 4); l = await summary(page);
  ok('a ceiling only above the altitude: at the layer\'s edge', l.dwd === 'DWD ICON: partial, up to 30% at 20–60 m, ceiling ~650 m' && l.ground === 'Cloud cover from the ground to 400 m: 30%', l.dwd);
  await select(page, 5); l = await summary(page);
  ok('a layer that starts at the altitude is above it', l.dwd === 'DWD ICON: ceiling ~400 m, above 400 m', l.dwd);
  await page.click('[data-window="72"]'); await page.waitForTimeout(700); await select(page, 49);
  const last = await I(() => dwdLayers(processed.times[49]).length + ',' + dwdLayers(processed.times[50]).length);
  await select(page, 60); l = await summary(page);
  ok('past the run\'s end: no layers, "no data", never an estimate', last === '14,0' && l.dwd === 'DWD ICON: no data' && await g.locator('[data-cloudh-row="400"] [data-cloudh-hour="60"][data-none]').count() === 1, { last, l: l.dwd });
  await I(() => loadCloudHeights()); await page.waitForTimeout(300);
  ok('not asked again within 30 min', log.dwdReq.length === 1, log.dwdReq);
  const run = () => I(() => { const e = document.querySelector('[data-cloudh-run]'); return [e.dataset.cloudhRun, e.innerText.trim(), getComputedStyle(e).color]; });
  const age = h => I(h => { dwdTile().runMs = Date.now() - h * 3600e3; renderDwdAge(); }, h);
  const kept = await I(() => dwdTile().runMs), ages = [];
  for (const h of [5.9, 6.1, 13]) { await age(h); ages.push(await run()); }
  ok('a run over 6 h old: its age, highlighted; not before', ages[0][0] === '' && !/old/.test(ages[0][1]) && ages[1][0] === 'old' && /, 6 h old\)$/.test(ages[1][1]) && ages[1][2] !== ages[0][2] && /, 13 h old\)$/.test(ages[2][1]), ages);
  await I(ms => { dwdTile().runMs = ms; renderDwdAge(); }, kept);
  tile = () => null;
  await I(() => loadCloudHeights({ force: true })); await page.waitForTimeout(500);
  ok('a failed Refresh keeps the layers read before', log.dwdReq.length === 2 && await g.count() === 1);
  ok('outside the region: no file', await I(() => [dwdPlace({ latitude: 51.5, longitude: -0.1 }), dwdPlace({ latitude: 52.99, longitude: 30 }), dwdPlace({ latitude: 47.84, longitude: 35.14 }).name].map(x => x === null ? 'null' : x).join()) === 'null,null,47_35');
  await ctx.close();
}
{
  const { ctx, page, log } = await open({ ...scenario(), dwdTile: null }, { store: OPEN });
  ok('no file: a note with the reason, "no data" for ICON, the three other grids', (await summary(page)).dwd === 'DWD ICON: no data' && /DWD's own cloud layers are not available \(HTTP 404\)/.test(await page.locator('[data-cloudh-dwd-note]').innerText()) && await page.locator('[data-cloudh-grid]').count() === 3 && log.dwdReq.length === 1);
  await ctx.close();
}
{
  const { ctx, page, log } = await open(scenario(), { store: { ...OPEN, flysky_last_location: { name: 'London', latitude: 51.5, longitude: -0.12, country: 'United Kingdom', elevation: 11 } } });
  await select(page, 1);
  const l = await summary(page);
  ok('outside the region: no ICON grid, line or request, the headline by the other models', !log.dwdReq && l.dwd === undefined && l.ukmo && l.head[0] === 'all' && await page.locator('[data-cloudh-grid]').count() === 3 && await page.locator('[data-cloudh-dwd-note]').count() === 0, l);
  await ctx.close();
}

// ---- The icing data fails: no heights, the reason
{
  const { ctx, page } = await open({ ...scenario(), icingFail: 'icing boom' }, { store: OPEN });
  ok('no icing data: the reason instead of the grids', /icing indicator's data: data unavailable \(icing boom\)/.test(await page.locator('#cloudHNote').innerText()) && await page.locator('[data-cloudh-grid]').count() === 0);
  await ctx.close();
}

// ---- A failing and a rate-limited request
for (const [name, fail] of [['an error', { status: 500, reason: 'cloud boom <b>x</b>' }], ['a limit', { status: 429, reason: 'Hourly API request limit exceeded. Please try again in the next hour.' }]]) {
  const opts = { ...scenario(), cloudFail: fail };
  const { ctx, page, reqs, I } = await open(opts, { store: OPEN });
  const err = () => I(() => { const e = document.querySelector('[data-cloudh-error]'); return e ? e.innerText : ''; });
  await select(page, 1);
  const l0 = await summary(page);
  ok(`${name}: the reason above the first grid, the humidity grid and line still there, the cover asked there without data, ICON's own layers still there`, (await err()).includes(`(${fail.reason})`) && await I(() => !!(document.querySelector('[data-cloudh-error]').compareDocumentPosition(document.querySelector('[data-cloudh-grid]')) & Node.DOCUMENT_POSITION_FOLLOWING))
    && await color(page, 'rh', 400, 1) === shade(100) && await color(page, 'ukmo', 400, 1) === null && l0.head[1] === 'Ground to 400 m: cloud, ceiling ~300 m' && l0.dwd === 'DWD ICON: ceiling ~300 m' && l0.ukmo === 'UK Met Office: no data' && /^Humidity: up to 99% at \d+ m/.test(l0.rh), { e: await err(), l0 });
  await I(async () => { await loadForecast(); await loadForecast(); }); await page.click('[data-window="48"]'); await toggle(page); await toggle(page);
  ok(`${name}: not asked again on automatic loads or reopening`, reqs() === 1, reqs());
  await I(() => { CLOUDH.fails.forEach(f => { f.at -= 31 * 60e3; }); return loadForecast(); }); await page.waitForTimeout(500);
  ok(`${name}: asked again after 30 min`, reqs() === 2, reqs());
  opts.cloudFail = null;
  await page.click('#btnRefresh'); await page.waitForTimeout(2500);
  ok(`${name}: Refresh asks, the message goes`, reqs() === 3 && await err() === '' && await color(page, 'ukmo', 400, 1) !== null, { n: reqs(), e: await err() });
  opts.cloudFail = fail;
  await page.click('#btnRefresh'); await page.waitForTimeout(2500);
  ok(`${name} after good data: the data stays, its time and the reason said`, reqs() === 4 && /^Not updated \(.*shown is the data read at .*\d\d:\d\d\./.test(await err()) && await color(page, 'ukmo', 400, 1) !== null, await err());
  await ctx.close();
}

// ---- No network; FlySky's own pause near the limit
{
  const opts = { ...scenario(), cloudFail: 'network' };
  const { ctx, page, reqs, I } = await open(opts, { store: OPEN });
  ok('no network: said so', /\(no network\)/.test(await page.locator('[data-cloudh-error]').innerText()));
  opts.cloudFail = null; const n = reqs();
  await I(() => loadForecast()); await page.waitForTimeout(700);
  ok('no network: tried on the next automatic load', reqs() === n + 1 && await page.locator('[data-cloudh-error]').count() === 0, { n, now: reqs() });
  await I(() => { omLog.push([Date.now(), 4600, 'f']); return loadCloudHeights({ force: true }); }); await page.waitForTimeout(200);
  ok('near the hourly limit: held back, with the reason', reqs() === n + 1 && /paused to stay under Open-Meteo's free limit/.test(await page.locator('[data-cloudh-error]').innerText()), await page.locator('[data-cloudh-error]').innerText());
  await ctx.close();
}

// ---- The owner's case and the other headlines, at 600 m: an hour for each (k = hours from now)
{
  const P = { [UKMO]: 1, [MF]: 2 };
  // Per hour: ICON's cover at some rows, the other two's at some levels (975 hPa ~180 m, 950 ~380 m, 900 ~865 m), 0 elsewhere; null: no data.
  const CASES = {
    1: [{ 100: 4 }, { 975: 89 }, { 975: 47 }],                        // only UK Met Office has a ceiling
    2: [{ 200: 80 }, { 975: 89 }, { 975: 60 }],                       // all
    3: [{}, { 975: 30 }, {}],                                         // only partial
    4: [{ 100: 4 }, {}, {}],                                          // almost none
    5: [{ 1000: 90 }, { 900: 90 }, { 900: 90 }],                       // only above
    6: [{}, {}, null],                                                // a model without data
    7: [null, null, null],                                            // no data at all
    9: [{}, { 975: null, 950: 90 }, {}],                              // "or less"
    10: [{}, {}, { 975: null, 950: 30, 900: 90 }]                     // partial, a ceiling above, no data under 200 m
  };
  const cover = (m, k, p) => { const c = CASES[k] && CASES[k][P[m]]; return c === null ? null : c && p in c ? c[p] : 0; };
  const opts = { cloudLevels: cover, dwdTile: ownTile((k, r) => (!CASES[k] ? 0 : CASES[k][0] === null ? null : CASES[k][0][r] || 0)), icing: (m, k, p) => ({ relative_humidity: p === 975 && k === 1 ? (m === ICON ? 70 : 99) : p === 975 && k === 2 ? (m === ICON ? 99 : 70) : 60 }), icingSfc: (m, k) => ({ relative_humidity_2m: m === UKMO && k === 1 ? 99 : 75 }) };
  const { ctx, page, reqs, I } = await open(opts, { ctxOpts: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, store: OPEN });
  await I(() => setFlightHeight(600)); await page.waitForTimeout(900);
  await page.locator('[data-cloudh-grid="dwd"] [data-cloudh-row="500"] [data-cloudh-hour="4"]').scrollIntoViewIfNeeded();
  await page.locator('[data-cloudh-grid="dwd"] [data-cloudh-row="500"] [data-cloudh-hour="4"]').tap(); await page.waitForTimeout(300);
  ok('phone: a tap on a cell selects the hour', await I(k => chartInstances[k].$hour === 4, KEY));
  const at = async k => { await select(page, k); return summary(page); };
  const lineColors = () => Promise.all(['dwd', 'ukmo', 'mf'].map(m => paint(page, `[data-cloudh-line="${m}"]`)));
  let l = await at(1), c = await columns(page);
  ok('the owner\'s case: one model of three has the ceiling, each model\'s own line, no averaging', l.head[1] === 'Ground to 600 m: possible cloud, ceiling ~100 m (1 of 3 models)' && l.dwd === 'DWD ICON: almost no cloud (up to 4%)' && l.ukmo === 'UK Met Office: ceiling ~100 m' && l.mf === 'Météo-France: partial, up to 47% at 100 m' && l.rh === 'Humidity: up to 99% at 100 m (UK Met Office)', l);
  ok('its values: UK Met Office 89 % red, Météo-France 47 % amber, ICON 4 % muted; the humidity the higher, white, not red', c.ukmo.text.at(-1) === '89%' && c.ukmo.color.at(-1) === RED && c.mf.text.at(-1) === '47%' && c.mf.color.at(-1) === AMBER && c.dwd.text.at(-1) === '4%' && c.dwd.color.at(-1) === MUTED && l.ground === 'Cloud cover from the ground to 600 m: 4%' && c.rh.text.at(-1) === '99%' && c.rh.color.at(-1) === WHITE, c);
  const colors = await lineColors();
  ok('headline and lines in their colours', await paint(page, '[data-cloudh-headline]') === RED && ![RED, AMBER].includes(colors[0]) && colors[1] === RED && colors[2] === AMBER, colors);
  l = await at(2);
  ok('all blocked; humidity from the other model when it is higher', l.head[0] === 'all' && l.head[1] === 'Ground to 600 m: cloud, ceiling ~100 m' && /\(DWD ICON\)$/.test(l.rh), l);
  l = await at(3);
  ok('only partial: amber', l.head[1] === 'Ground to 600 m: partial cloud' && l.ukmo === 'UK Met Office: partial, up to 30% at 100 m' && await paint(page, '[data-cloudh-headline]') === AMBER, l);
  l = await at(4);
  ok('almost none', l.head[1] === 'Ground to 600 m: almost no cloud' && l.dwd === 'DWD ICON: almost no cloud (up to 4%)' && ![RED, AMBER].includes(await paint(page, '[data-cloudh-headline]')), l);
  l = await at(5); c = await columns(page);
  ok('a ceiling only above: said per model, white in the grid', l.head[0] === 'none' && l.dwd === 'DWD ICON: ceiling ~800 m, above 600 m' && c.dwd.color[1] === WHITE, { l, c: c.dwd });
  l = await at(6);
  ok('a model without data: said in its line, not counted', l.mf === 'Météo-France: no data' && l.head[1] === 'Ground to 600 m: almost no cloud', l);
  l = await at(7);
  ok('no data at all', l.head[0] === 'nodata' && l.head[1] === 'No cloud data for this hour' && [l.dwd, l.ukmo, l.mf].every(x => x.endsWith(': no data')), l);
  l = await at(9);
  ok('"or less" with no data under the ceiling', l.ukmo === 'UK Met Office: ceiling ~200 m or less' && l.head[1] === 'Ground to 600 m: possible cloud, ceiling ~200 m or less (1 of 3 models)', l);
  l = await at(10);
  ok('partial with a ceiling above and no data in the lowest rows', l.mf === 'Météo-France: partial, up to 30% at 200 m, ceiling ~800 m, no data under 200 m', l);

  // Three languages: the texts, the room for them, nothing beyond the card.
  const words = { en: /^Ground to 600 m: possible cloud, ceiling ~100 m \(1 of 3 models\)$/, uk: /^Від землі до 600 м: можливі хмари, нижня межа ~100 м \(1 з 3 моделей\)$/, 'pt-BR': /^Do solo a 600 m: possíveis nuvens, teto ~100 m \(1 de 3 modelos\)$/ };
  for (const [lang, want] of Object.entries(words)) {
    await page.selectOption('#langSelect', lang); await page.waitForTimeout(700);
    for (const width of [360, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(700);
      const seen = new Set(), cut = [];
      for (const k of [1, 2, 3, 4, 5, 6, 7, 9, 10]) {
        await select(page, k);
        seen.add(await layout(page));
        if (await I(() => { const a = document.querySelector('#cloudHHour > .on').getBoundingClientRect(), b = document.getElementById('cloudHHour').getBoundingClientRect(); return a.bottom > b.bottom + 0.5 || a.right > b.right + 0.5; })) cut.push(k);
      }
      const w = await I(() => { const c = document.getElementById('chartWrap-cloud_cover_low').getBoundingClientRect(); return { doc: document.documentElement.scrollWidth, view: document.getElementById('forecastView').scrollWidth, win: window.innerWidth, inside: [...document.querySelectorAll('#cloudH *')].filter(e => e.offsetWidth).every(e => { const r = e.getBoundingClientRect(); return r.left >= c.left && r.right <= c.right + 1; }) }; });
      ok(`${lang}, ${width} px: nothing moves between hours, no horizontal scroll, everything inside the card`, seen.size === 1 && !cut.length && w.doc <= w.win && w.view <= w.win && w.inside, { seen: [...seen], cut, w });
    }
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(700);
    ok(`${lang}: the headline in the language`, want.test((await at(1)).head[1]), (await at(1)).head);
    const tall = await I(() => [...document.querySelectorAll('#cloudHHour > .on [data-cloudh-line]')].filter(e => e.offsetHeight > 20).map(e => e.innerText));
    ok(`phone, ${lang}: each line of the owner's case fits on one line`, !tall.length, tall);
    for (const i of [0, 23]) {
      await select(page, i);
      const g = Object.values(await columns(page));
      ok(`phone, ${lang}: values beside hour ${i} inside the grids`, g.every(x => x.inside && x.side === (i ? 'left' : 'right') && x.fits), g);
    }
    const miss = await I(l => Object.keys(translations.en).filter(k => k.startsWith('cloudH') && (!translations[l][k] || (l !== 'en' && translations[l][k] === translations.en[k] && !/^cloudH(Base|Legend_mid)$/.test(k)))), lang);
    ok(`${lang}: every string of the block translated, the header too`, !miss.length && await I(() => document.getElementById('btnCloudH').innerText.includes(t('cloudHTitle')) && document.getElementById('cloudHInfo').textContent.includes(t('cloudHInfoSources'))), miss);
  }
  ok('changing the language or the width asks nothing', reqs() === 1, reqs());
  await ctx.close();
}
const real = errors.filter(e => !/tailwind is not defined/.test(e));
ok('no page errors', !real.length, real);
await b.close();
