// Cloud by height (a test) under the Low clouds chart: folded by default and nothing asked until it is opened;
// one request for the three models and eight levels, reused; three grids (from humidity, Open-Meteo per level for
// ICON + UKMO, Météo-France) with values interpolated to the rows and the flight altitude (worked out again here),
// levels under the ground and missing data left out; the values beside the selected hour (cells' values, side, red);
// the selected hour's lines (ceiling, each model's highest value) and the shared hour with the chart;
// alignment with the chart; Ensemble mode; the icing indicator off / on; failures and limits; Ukrainian, Portuguese;
// a 390 px phone; the flight verdict untouched.
import { routeAll } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext, pastHourChange } from './lib/env.mjs';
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
  cloudLevels: (m, k, p) => (m === MF && (p === 975 || k >= 90) ? null : m === UKMO && k >= 100 ? null : wetAt(k, p) ? (m === ICON ? 90 : m === UKMO ? 60 : 100) : 0)
});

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
const lines = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-cloudh-line]')].map(l => [l.dataset.cloudhLine, [...l.children].map(c => c.innerText.replace(/\s+/g, ' ').trim())])));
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
      mean: cloudValue([{ points: [{ agl: 100, v: 0 }, { agl: 300, v: 100 }] }, { points: [{ agl: 150, v: 0 }, { agl: 250, v: 100 }] }, { points: [] }], 175), none: cloudValue([{ points: [] }], 200),
      read: (() => { const prof = (...p) => [{ points: p.map(([agl, v]) => ({ agl, v })) }]; const f = (s, h) => { const r = cloudReading(s, 50, h); return [r.base, r.blocked, r.orLower]; };
        return [f(prof([100, 0], [600, 100]), 600), f(prof([100, 0], [600, 100]), 200), f(prof([460, 100], [900, 100]), 100), f(prof([460, 100], [900, 100]), 600), f(prof([20, 100], [900, 100]), 400), f(prof([100, 0], [900, 0]), 400)]; })(),
      high: [cloudHighest([{ agl: 100, v: 30 }, { agl: 200, v: 88 }, { agl: 300, v: 88.4 }, { agl: 400, v: 20 }], 400), cloudHighest([{ agl: 100, v: 10 }, { agl: 200, v: 10 }, { agl: 260, v: 70 }], 260), cloudHighest([{ agl: 900, v: 70 }], 400), cloudHighest([], 400)],
      left: [cloudValuesLeft(0.1, 0.2, 300, 26), cloudValuesLeft(0.9, 1, 300, 26), cloudValuesLeft(0, 1, 20, 26)],
      lvl: [levelAgl([{ p: 850, agl: 1300 }, { p: 700, agl: 2800 }, { p: 1000, agl: -20 }], 800), levelAgl([{ p: 850, agl: 1300 }], 800), levelAgl([{ p: 850, agl: 1300 }], 850)] };
  });
  ok('points: levels under 20 m above the ground and empty ones left out', JSON.stringify(m.pts) === '[{"agl":200,"v":40},{"agl":400,"v":80}]', m.pts);
  ok('value at a height: interpolated; alone only within 250 m', m.mid === 50 && m.exact === 80 && m.below === 40 && m.near === 70 && m.far === null && m.over === null, m);
  ok('the 2 m value counts as the lower point, never on its own', m.at100 === 80 && m.ground.length === 2 && m.groundAlone.length === 0, m);
  ok('humidity steps at 85 and 95 % (whole percent)', m.cls.join() === 'unlikely,possible,possible,likely', m.cls);
  ok('two models: each at the height first, then the mean (37.5 and 25 → 31.25)', m.mean === 31.25 && m.none === null, m.mean);
  ok('a level the icing data lacks: placed between its neighbours, none outside', Math.abs(m.lvl[0] - (1300 + 1500 * Math.log(850 / 800) / Math.log(850 / 700))) < 1e-6 && m.lvl[1] === null && m.lvl[2] === 1300, m.lvl);

  ok('reading: the ceiling, blocked at or below the altitude, "or lower" with no data under it above 100 m', JSON.stringify(m.read) === '[[400,true,false],[400,false,false],[300,false,true],[300,true,true],[100,true,false],[null,false,false]]', m.read);
  ok('highest at or below the altitude: the rows under it and itself, the lowest height on a tie, none without data', JSON.stringify(m.high) === '[{"v":88,"h":200},{"v":70,"h":260},null,null]', m.high);
  ok('value column: right of the mark, left where there is no room, never before the grid', JSON.stringify(m.left) === '[61,243,0]', m.left);

  // ---- Folded for a new user; opened: one request
  const fold = await I(() => ({ body: document.getElementById('cloudHBody').offsetHeight, exp: document.getElementById('btnCloudH').getAttribute('aria-expanded'), head: document.getElementById('btnCloudH').innerText.replace(/\s+/g, ' ').trim(), after: document.querySelector('#chartWrap-cloud_cover_low .chart-box').compareDocumentPosition(document.getElementById('cloudH')) & Node.DOCUMENT_POSITION_FOLLOWING, saved: localStorage.getItem('flysky_cloud_heights_open'), cards: document.querySelectorAll('#cloudH').length }));
  ok('folded by default under the Low clouds chart, nothing asked', fold.body === 0 && fold.exp === 'false' && /^Cloud by height test$/i.test(fold.head) && fold.after && fold.saved === null && fold.cards === 1 && reqs() === 0, { fold, n: reqs() });
  const verdict = () => I(() => JSON.stringify([processed.flight.hours, document.getElementById('nowMain').innerText, document.getElementById('flightStrip').innerHTML]));
  const before = await verdict();
  const icingBefore = (log.icingReq || []).length;
  await toggle(page);
  const u = new URL(log.cloudReq[0]);
  ok('opened: one request, three models, eight levels, 8 days', reqs() === 1 && u.searchParams.get('models') === `${ICON},${UKMO},${MF}` && u.searchParams.get('hourly') === [1000, 975, 950, 925, 900, 850, 800, 700].map(p => `cloud_cover_${p}hPa`).join() && u.searchParams.get('forecast_days') === '8' && u.searchParams.get('timezone') === 'auto', log.cloudReq);
  ok('its cost in the log: 2.4 calls', await I(() => omLog.some(e => e[1] === 2.4 && e[2] === 'f')));
  ok('no new icing request', (log.icingReq || []).length === icingBefore);
  ok('the flight verdict is unchanged by the block', await verdict() === before);
  await toggle(page); await toggle(page);
  await page.click('[data-window="72"]'); await page.waitForTimeout(600);
  await I(() => loadForecast()); await page.waitForTimeout(400);
  ok('fold, reopen, another window, an automatic load: nothing asked', reqs() === 1, reqs());
  ok('grids: 9 rows, highest first, a cell per hour of the window', await I(() => [...document.querySelectorAll('[data-cloudh-grid]')].map(g => g.dataset.cloudhGrid).join() === 'rh,om,mf' && [...document.querySelectorAll('[data-cloudh-grid]')].every(g => [...g.querySelectorAll('[data-cloudh-row]')].map(r => r.dataset.cloudhRow).join() === '1500,1000,800,600,500,400,300,200,100' && [...g.querySelectorAll('[data-cloudh-row]')].every(r => r.querySelectorAll('i').length === processed.times.length))));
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
  const rhAt = (h, k = 1) => mean([0, 1].map(i => interp([[2, k === 8 ? 100 : 80], ...LV.map(p => [agl[i][p], wetAt(k, p) ? [99, 97][i] : [60, 70][i]])], h)));
  const omAt = (h, k = 1) => mean([0, 1].map(i => interp(ALL.map(p => [agl[i][p], wetAt(k, p) ? [90, 60][i] : 0]), h)));
  const mfAt = (h, k = 1) => interp(ALL.filter(p => p !== 975).map(p => [mean([agl[0][p], agl[1][p]]), wetAt(k, p) ? 100 : 0]), h);
  const rows = [100, 200, 300, 400, 500, 600, 800, 1000];
  const step = v => shade(Math.round(v) >= 95 ? 100 : Math.round(v) >= 85 ? 40 : 0);
  const bad = [];
  for (const r of rows) {
    const got = [await color(page, 'rh', r, 1), await color(page, 'om', r, 1), await color(page, 'mf', r, 1)], mfv = mfAt(r);
    const want = [step(rhAt(r)), shade(omAt(r)), mfv === null ? null : shade(mfv)];
    if (got.join('|') !== want.join('|')) bad.push({ r, got, want });
  }
  ok('every row up to 1000 m has the interpolated value\'s colour, in the three grids', !bad.length, bad);
  ok('100 m: the saturated 1000 hPa level under the ground is not used', await color(page, 'om', 100, 20) === shade(0) && await color(page, 'rh', 100, 20) === shade(0));
  ok('a level a model lacks: Météo-France without 975 hPa has no data at 100 m, and at 200 m the 950 hPa value', await color(page, 'mf', 100, 1) === null && await color(page, 'mf', 200, 1) === shade(100));

  // ---- The values beside the selected hour
  const all = [...rows, 1500].reverse(), pct = v => (v === null ? '–' : `${Math.round(v)}%`);
  const beside = async (i, h = 400) => {
    await select(page, i); await heightsAt(i);
    const c = await columns(page), wrong = [];
    for (const [key, f, lim] of [['rh', rhAt, 95], ['om', omAt, 50], ['mf', mfAt, 50]]) {
      for (const [n, r] of all.entries()) {
        if (r === 1500) continue;   // above the icing request's levels here: checked through the cells below
        const v = f(r, i), cls = v !== null && Math.round(v) >= lim ? (r <= h ? 'cloudh-red' : 'cloudh-likely') : '';
        if (c[key].text[n] !== pct(v) || c[key].cls[n] !== cls) wrong.push({ key, r, got: [c[key].text[n], c[key].cls[n]], want: [pct(v), cls] });
      }
      const cells = await Promise.all(all.map(r => color(page, key, r, i)));
      const shown = c[key].text.map(t => (t === '–' ? null : key === 'rh' ? step(parseInt(t, 10)) : shade(parseInt(t, 10))));
      // a whole-percent label may differ from the unrounded mean's shade by one step of grey
      const off = cells.some((x, n) => (x === null) !== (shown[n] === null) || (x && x.match(/\d+/g).some((q, z) => Math.abs(q - shown[n].match(/\d+/g)[z]) > 2)));
      if (off) wrong.push({ key, cells, shown });
    }
    return { c, wrong };
  };
  let col = await beside(1);
  ok('beside the mark: each row\'s value, the same as the cell\'s; red at or below 400 m, white above it', !col.wrong.length && col.c.om.cls.includes('cloudh-likely') && col.c.om.cls.includes('cloudh-red') && col.c.mf.text.at(-1) === '–', col.wrong);
  ok('red and white as drawn, the rest muted', col.c.om.cls.every((k, n) => col.c.om.color[n] === { 'cloudh-red': 'rgb(252, 165, 165)', 'cloudh-likely': 'rgb(255, 255, 255)', '': 'rgb(148, 163, 184)' }[k]), col.c.om.color);
  ok('a narrow column right of the mark, lined up with the rows, inside the grid, no taps, hidden from readers', Object.values(col.c).every(g => g.side === 'right' && g.gap <= 1.5 && g.inside && g.lined && g.fits && g.width === 28 && g.pe === 'none' && g.aria === 'true'), col.c);
  col = await beside(4);
  ok('it follows the selection', !col.wrong.length && col.c.om.cls.includes('cloudh-likely') && !col.c.om.cls.includes('cloudh-red'), col.wrong);
  col = await beside(8);
  ok('cloud only under the altitude: red there', !col.wrong.length && col.c.om.cls.at(-1) === 'cloudh-red', col.c.om);

  // ---- The selected hour's lines
  await select(page, 1); await heightsAt(1);
  let l = await lines(page);
  const highest = (pts, h) => [...rows.filter(r => r < h), h].reduce((b, r) => { const x = interp(pts, r); return x !== null && (!b || Math.round(x) > b.v) ? { v: Math.round(x), r } : b; }, null);
  const rhPts = (i, k) => [[2, k === 8 ? 100 : 80], ...LV.map(p => [agl[i][p], wetAt(k, p) ? [99, 97][i] : [60, 70][i]])];
  const omPts = (i, k) => ALL.map(p => [agl[i][p], wetAt(k, p) ? [90, 60][i] : 0]);
  const most = (h, k, pts) => `Highest up to ${h} m: ` + ['DWD ICON', 'UK Met Office'].map((n, i) => { const m = highest(pts(i, k), h); return `${n} ${m.v}% (${m.r} m)`; }).join(', ');
  const lowest = (f, lim, k) => [...rows, 1500].find(r => Math.round(f(r, k)) >= lim);
  const blocked = (base, h = 400) => `ceiling ~${base} m: cloud at or below your ${h} m, no view of the ground`;
  ok('cloud at or below the altitude: the ceiling, no view of the ground; "or less" with no data under it', l.rh[0] === `From humidity: ${blocked(lowest(rhAt, 95, 1))}` && l.om[0] === `Open-Meteo, ICON + UK Met Office: ${blocked(lowest(omAt, 50, 1))}` && l.mf[0] === `Open-Meteo, Météo-France: ${blocked(200).replace('~200 m', '~200 m or less')}`, l);
  ok('in red', await page.locator('[data-cloudh-line="om"] .cloudh-red').evaluate(e => getComputedStyle(e).color) === 'rgb(252, 165, 165)');
  ok('under it each model\'s highest value up to the altitude and its height', l.rh[1] === most(400, 1, rhPts) && l.om[1] === most(400, 1, omPts) && /DWD ICON 90% \(\d00 m\), UK Met Office 60% \(\d00 m\)$/.test(l.om[1]) && /^Highest up to 400 m: Météo-France 100% \(\d00 m\)$/.test(l.mf[1]), { l, want: most(400, 1, rhPts) });
  const h1 = await page.locator('#cloudHHour').evaluate(e => e.offsetHeight);
  await select(page, 4); l = await lines(page); await heightsAt(4);
  ok('above: "ceiling ~800 m, above your 400 m", not red', l.om[0].endsWith(': ceiling ~800 m, above your 400 m') && l.rh[0].endsWith(`: ceiling ~${lowest(rhAt, 95, 4)} m, above your 400 m`) && await page.locator('[data-cloudh-line] .cloudh-red').count() === 0, l);
  await select(page, 8); l = await lines(page); await heightsAt(8);
  ok('cloud only under the altitude: blocked too', l.rh[0] === `From humidity: ${blocked(100)}` && l.om[0].endsWith(`: ${blocked(100)}`) && l.om[1] === most(400, 8, omPts), l);
  await select(page, 20); l = await lines(page);
  ok('none: "no likely cloud up to …"; without data at the lowest row, from where', /: no likely cloud up to 1[05]00 m$/.test(l.rh[0]) && l.om[0].endsWith(': no likely cloud up to 1500 m') && l.mf[0].endsWith(': no likely cloud from 200 to 1500 m, no data lower') && !/clear|safe/i.test(JSON.stringify(l)), l);
  ok('the lines keep their height from hour to hour', await page.locator('#cloudHHour').evaluate(e => e.offsetHeight) === h1);
  ok('the hour above the lines is the chart\'s', await I(() => document.getElementById('cloudHHour').firstElementChild.innerText === formatDateHour(processed.times[20])));

  // ---- The flight altitude between rows and under the lowest row
  for (const h of [120, 10]) {
    await I(h => setFlightHeight(h), h); await page.waitForTimeout(900);
    await select(page, 8); l = await lines(page);
    ok(`flight altitude ${h} m: cloud at it`, l.rh[1] === most(h, 8, rhPts) && l.rh[0] === `From humidity: ${blocked(Math.min(100, h), h)}` && l.mf[1] === `Highest up to ${h} m: Météo-France –`, { l, want: most(h, 8, rhPts) });
  }
  await I(() => setFlightHeight(120)); await page.waitForTimeout(700);
  await select(page, 1); l = await lines(page);
  ok('no data at the altitude, under the lowest likely row: "cloud from ~200 m or less"', l.mf[0].endsWith(': cloud from ~200 m or less, no data at your 120 m') && l.mf[1] === 'Highest up to 120 m: Météo-France –' && await page.locator('[data-cloudh-line="mf"] .cloudh-red').count() === 0, l);
  ok('no cloud request for another flight altitude', reqs() === 1, reqs());
  await I(() => setFlightHeight(120)); await page.waitForTimeout(700);
  const dash = await I(() => { const g = document.querySelector('[data-cloudh-grid="om"]').getBoundingClientRect(), y = document.querySelector('[data-cloudh-grid="om"] .cloudh-flight').getBoundingClientRect(), c = r => { const x = document.querySelector(`[data-cloudh-grid="om"] [data-cloudh-row="${r}"]`).getBoundingClientRect(); return (x.top + x.bottom) / 2; }; return { y: (y.top + y.bottom) / 2, want: c(100) + (c(200) - c(100)) * 0.2 }; });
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
  await select(page, 120); l = await lines(page);
  ok('past the end of a model: the other alone; Météo-France "no data for this hour"', /DWD ICON \d+% \(\d+ m\), UK Met Office –$/.test(l.rh[1]) && /DWD ICON 0% \(100 m\), UK Met Office –$/.test(l.om[1]) && l.mf[0].endsWith(': no data for this hour') && await color(page, 'mf', 400, 120) === null && await color(page, 'om', 400, 120) === shade(0), l);
  await page.click('[data-window="24"]'); await page.waitForTimeout(700);

  // ---- The shared hour, and the alignment with the chart
  const cell = i => page.locator(`[data-cloudh-grid="om"] [data-cloudh-row="400"] [data-cloudh-hour="${i}"]`);
  await cell(6).click(); await page.waitForTimeout(250);
  const shared = () => I(k => ({ chart: chartInstances[k].$hour, values: document.getElementById(`chartValues-${k}`).innerText.split('\n')[0], block: document.getElementById('cloudHHour').firstElementChild.innerText, want: formatDateHour(processed.times[chartInstances[k].$hour]) }), KEY);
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
  ok('grids aligned with the chart: edges, each cell centred on its hour, the mark on the selected cell', a.length === 3 && a.every(d => d < 1), a);
  await page.setViewportSize({ width: 900, height: 900 }); await page.waitForTimeout(900);
  a = await align();
  ok('still aligned after a resize', a.every(d => d < 1), a);
  await I(() => rebuildAllCharts()); await page.waitForTimeout(500);
  a = await align();
  ok('and after the charts are rebuilt, with the hour kept', a.every(d => d < 1) && (await shared()).chart === 13, a);
  await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(500);
  await page.click(`[data-chart-move="-1"][data-chart-key="${KEY}"]`); await page.waitForTimeout(600);
  ok('the block moves with its card', await I(k => document.getElementById('cloudH').parentNode.id === `chartWrap-${k}` && document.querySelectorAll('[data-cloudh-grid]').length === 3, KEY));

  // ---- The ⓘ note
  await page.click('#btnCloudHInfo'); await page.waitForTimeout(200);
  const info = await page.locator('#cloudHInfo').innerText();
  ok('ⓘ: what low cloud means, estimates, 200–450 m, thin layers, likely and not dense', /up to about 3 km/.test(info) && /estimate/.test(info) && /200–450 m/.test(info) && /thin layer can be missed/.test(info) && /how likely cloud is, not how dense/.test(info) && /verdict does not use it/.test(info), info);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  ok('Escape closes it', !(await page.locator('#cloudHInfo').isVisible()));

  // ---- Reload, age, another place, Refresh
  await page.reload(); await page.waitForTimeout(4500);
  ok('a reload keeps the block open and asks once (kept in memory only)', await page.locator('[data-cloudh-grid]').count() === 3 && reqs() === 2, reqs());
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
  const l = await lines(page);
  ok('Ensemble mode: the overlay on the chart, the three grids and the lines under it', reqs() === 1 && await page.locator(`#chartOverlay-${KEY}`).isVisible() && await page.locator('[data-cloudh-grid]').count() === 3 && /your 400 m, no view of the ground$/.test(l.rh[0]) && /^Highest up to 400 m: DWD ICON 90% \(\d+ m\), UK Met Office \d+% \(\d+ m\)$/.test(l.om[1]), l);
  // 925 hPa (~590 m) is above the altitude: read at the 600 m row, where ICON has it and UKMO only the levels around it.
  const at600 = await I(() => { const c = CLOUDH.cols[1].om; return [valueAtHeight(c[0].points, 600), valueAtHeight(c[1].points, 600)]; });
  ok('a column missing from the answer: that model without the level (its value from the levels around it)', at600[0] > 80 && at600[1] < 55, at600);
  await page.locator('[data-cloudh-grid="mf"] [data-cloudh-row="300"] [data-cloudh-hour="7"]').click(); await page.waitForTimeout(200);
  ok('Ensemble mode: a tap on a cell selects the hour', await I(k => chartSelected(k) === 7 && document.getElementById('cloudHHour').firstElementChild.innerText === formatDateHour(processed.times[7]), KEY));
  const d = await I(k => { const c = chartInstances[k], r = c.canvas.getBoundingClientRect(), g = document.querySelector('[data-cloudh-grid]').getBoundingClientRect(); return [g.left - r.left - c.chartArea.left, g.right - r.left - c.chartArea.right]; }, KEY);
  ok('Ensemble mode: aligned with the empty chart', d.every(x => Math.abs(x) < 1), d);

  // The icing indicator off, then on with the block's own button.
  await I(() => setFlightProfile({ icing: false })); await page.waitForTimeout(400);
  const off = await I(() => ({ text: document.getElementById('cloudHNote').innerText, grids: document.querySelectorAll('[data-cloudh-grid]').length, lines: document.getElementById('cloudHHour').innerText }));
  ok('icing indicator off: the block says so and offers to switch it on, no grids', /heights of the levels come from the icing indicator's data, and the indicator is off/.test(off.text) && /Switch the icing indicator on/.test(off.text) && off.grids === 0 && off.lines === '', off);
  await page.click('#btnRefresh'); await page.waitForTimeout(2000);
  ok('icing indicator off: nothing asked', reqs() === 1, reqs());
  await page.click('[data-cloudh-icing]'); await page.waitForTimeout(1500);
  ok('its button switches the indicator on: the grids are back, the saved answer reused', await I(() => state.flightProfile.icing && document.getElementById('icingToggle').checked) && await page.locator('[data-cloudh-grid]').count() === 3 && reqs() === 1, reqs());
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
  const l0 = await lines(page);
  ok(`${name}: the reason as text in the block, the humidity grid still there, the others without data`, (await err()).includes(`(${fail.reason})`) && await color(page, 'rh', 400, 1) === shade(100) && await color(page, 'om', 400, 1) === null && l0.om[0].endsWith(': no data for this hour'), { e: await err(), l0 });
  await I(async () => { await loadForecast(); await loadForecast(); }); await page.click('[data-window="48"]'); await toggle(page); await toggle(page);
  ok(`${name}: not asked again on automatic loads or reopening`, reqs() === 1, reqs());
  await I(() => { CLOUDH.fails.forEach(f => { f.at -= 31 * 60e3; }); return loadForecast(); }); await page.waitForTimeout(500);
  ok(`${name}: asked again after 30 min`, reqs() === 2, reqs());
  opts.cloudFail = null;
  await page.click('#btnRefresh'); await page.waitForTimeout(2500);
  ok(`${name}: Refresh asks, the message goes`, reqs() === 3 && await err() === '' && await color(page, 'om', 400, 1) !== null, { n: reqs(), e: await err() });
  opts.cloudFail = fail;
  await page.click('#btnRefresh'); await page.waitForTimeout(2500);
  ok(`${name} after good data: the data stays, its time and the reason said`, reqs() === 4 && /^Not updated \(.*shown is the data read at .*\d\d:\d\d\./.test(await err()) && await color(page, 'om', 400, 1) !== null, await err());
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

// ---- A 390 px phone, three languages
{
  const { ctx, page, reqs, I } = await open(scenario(), { ctxOpts: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, store: OPEN });
  await page.locator('[data-cloudh-grid="rh"] [data-cloudh-row="500"] [data-cloudh-hour="4"]').scrollIntoViewIfNeeded();
  await page.locator('[data-cloudh-grid="rh"] [data-cloudh-row="500"] [data-cloudh-hour="4"]').tap(); await page.waitForTimeout(300);
  ok('phone: a tap on a cell selects the hour', await I(k => chartInstances[k].$hour === 4, KEY));
  const words = { en: [/^From humidity: ceiling ~\d+ m: cloud at or below your 400 m, no view of the ground$/, /no likely cloud/], uk: [/^За вологістю: нижня межа хмар ~\d+ м: хмари на ваших 400 м або нижче, землю не видно$/, /імовірних хмар .* немає/], 'pt-BR': [/^Pela umidade: teto ~\d+ m: nuvem na altura do seu voo \(400 m\) ou abaixo, sem visão do solo$/, /sem nuvem provável/] };
  for (const [lang, [inside, none]] of Object.entries(words)) {
    await page.selectOption('#langSelect', lang); await page.waitForTimeout(700);
    const heights = [], texts = {};
    for (const i of [1, 4, 8, 20]) { await select(page, i); await page.waitForTimeout(60); heights.push(await page.locator('#cloudHHour').evaluate(e => e.offsetHeight)); texts[i] = await lines(page); }
    ok(`phone, ${lang}: the lines in the language, the same height at every hour`, inside.test(texts[1].rh[0]) && none.test(texts[20].om[0]) && new Set(heights).size === 1, { heights, t: texts[1].rh[0], n: texts[20] });
    // The longest texts a line can have, at the highest flight altitude (nothing may grow or be cut).
    const worst = await I(() => {
      const min = [], grow = [];
      for (const src of CLOUDH_SOURCES) {
        const el = document.querySelector(`[data-cloudh-line="${src.key}"]`), was = el.innerHTML, names = src.models.map(cloudModelName);
        const ceil = t('cloudHBaseLower', { base: 1500 });
        el.children[1].textContent = t('cloudHMax', { h: 1500, values: names.map(n => `${n} 100% (${t('flightHeightOption', { m: 1500 })})`).join(', ') });
        for (const key of ['cloudHBlocked', 'cloudHAbove', 'cloudHNoFlight']) {
          el.children[0].lastElementChild.textContent = t(key, { h: 1500, ceil });
          if (el.offsetHeight > parseFloat(getComputedStyle(el).minHeight)) grow.push([src.key, key, el.offsetHeight]);
        }
        el.innerHTML = was;
      }
      return grow;
    });
    ok(`phone, ${lang}: room for the longest lines`, !worst.length, worst);
    for (const i of [0, 23]) {
      await select(page, i);
      const c = Object.values(await columns(page));
      ok(`phone, ${lang}: values beside hour ${i} inside the grids`, c.every(g => g.inside && g.side === (i ? 'left' : 'right') && g.fits), c);
    }
    const w = await I(() => { const c = document.getElementById('chartWrap-cloud_cover_low').getBoundingClientRect(); return { doc: document.documentElement.scrollWidth, view: document.getElementById('forecastView').scrollWidth, win: window.innerWidth, inside: [...document.querySelectorAll('#cloudH *')].filter(e => e.offsetWidth).every(e => { const r = e.getBoundingClientRect(); return r.left >= c.left && r.right <= c.right + 1; }) }; });
    ok(`phone, ${lang}: no horizontal scroll, everything inside the card`, w.doc <= w.win && w.view <= w.win && w.inside, w);
    const miss = await I(l => Object.keys(translations.en).filter(k => k.startsWith('cloudH') && (!translations[l][k] || (l !== 'en' && translations[l][k] === translations.en[k] && !/^cloudH(Base|Line_om|Line_mf)$/.test(k)))), lang);
    ok(`${lang}: every string of the block translated, the header too`, !miss.length && await I(() => document.getElementById('btnCloudH').innerText.includes(t('cloudHTitle')) && document.getElementById('cloudHInfo').textContent.includes(t('cloudHInfoLimits'))), miss);
  }
  ok('changing the language asks nothing', reqs() === 1, reqs());
  await ctx.close();
}
const real = errors.filter(e => !/tailwind is not defined/.test(e));
ok('no page errors', !real.length, real);
await b.close();
