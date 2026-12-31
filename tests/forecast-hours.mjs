// Hours view (hours.js): the tab beside Forecast and Map, the table against the forecast's own
// values and checks, 3-hour columns showing the worst hour, the shared hour, names opening the
// charts, icing line, nothing extra asked, the forecast view intact after coming back, widths.
import { routeAll } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext } from './lib/env.mjs';
const b = await launch();
const open = async ({ size = [390, 844], mode = 'deterministic', win = 8, view, lang = 'en', opts = {} } = {}) => {
  const ctx = await newContext(b, { viewport: { width: size[0], height: size[1] }, isMobile: size[0] < 900, hasTouch: true, serviceWorkers: 'block' }), page = await ctx.newPage();
  const errors = [], reqs = []; page.on('pageerror', e => { if (!/tailwind is not defined/.test(e.message)) errors.push(e.message); });
  page.on('request', r => { if (/open-meteo\.com/.test(r.url())) reqs.push(r.url()); });
  await routeAll(page, opts);
  await page.goto(BASE_URL);
  await page.evaluate(([mode, win, view, lang]) => {
    state.location = { name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine' }; state.mode = mode; state.window = win;
    state.modelsByMode.deterministic = MODES.deterministic.models.map(m => m.id).slice(0, 8); saveSettings();
    localStorage.setItem('flysky_last_location', JSON.stringify(state.location));
    if (view) localStorage.setItem('flysky_view', JSON.stringify(view));
  }, [mode, win, view, lang]);
  await page.reload(); await page.waitForTimeout(3000);
  if (lang !== 'en') { await page.selectOption('#langSelect', lang); await page.waitForTimeout(400); }
  return { ctx, page, errors, reqs, I: (fn, a) => page.evaluate(fn, a), tap: async (sel, ms = 250) => { await page.evaluate(s => document.querySelector(s).click(), sel); await page.waitForTimeout(ms); } };
};
// The table's cells against what the forecast worked out.
const compare = () => {
  const hours = processed.flight.hours, cols = hoursColumns(hours), bad = [], rank = { none: -1, good: 0, marginal: 1, bad: 2 };
  const cells = key => [...document.querySelectorAll(`[data-hv="${key}"] td`)];
  cells('verdict').forEach((c, k) => { const w = Math.max(...cols[k].map(i => rank[hours[i].status])); if (rank[c.dataset.st] !== w) bad.push(['verdict', k]); });
  ['rain', 'wind', 'gust', 'aloft', 'cloud', 'vis'].forEach(key => cells(key).forEach((c, k) => {
    const hs = cols[k].map(i => hours[i]), w = Math.max(...hs.map(h => rank[h.checks[key] || 'none'])), top = hs.filter(h => rank[h.checks[key] || 'none'] === w);
    const vals = top.map(h => h.values[key]).filter(Number.isFinite), v = vals.length ? (key === 'vis' ? Math.min(...vals) : Math.max(...vals)) : null;
    const ceil = top.some(h => key === 'cloud' && h.cloudLayers && h.cloudLayers.state === 'ceiling');
    const text = v === null ? '–' : nowTileValue(key, v).v.replace('%', '');
    if (rank[c.dataset.st] !== w || (!ceil && c.innerText !== text)) bad.push([key, k, c.innerText, text, c.dataset.st, w]);
  }));
  return { n: cells('verdict').length, bad, cells: document.querySelectorAll('.hv-table tbody td').length };
};
const seen = () => { const vis = id => document.getElementById(id).getClientRects().length > 0; return { hours: vis('hoursView'), now: vis('nowCard'), flight: vis('flightCard'), charts: vis('chartsContainer'), stats: vis('statsCard'), map: vis('mapView'), members: vis('btnMembers'), view: JSON.parse(localStorage.getItem('flysky_view')) }; };

const main = async () => {
  const x = await open(), { I, tap, page } = x;
  let s = await I(seen);
  ok('three tabs; the app still opens on Forecast', await page.locator('#viewSwitch [data-view]').count() === 3 && s.now && s.charts && !s.hours, s);
  const n0 = x.reqs.length; await tap('[data-view="hours"]', 700); s = await I(seen);
  ok('Hours: the answer and the table alone', s.hours && !s.now && !s.flight && !s.charts && !s.stats && !s.members && s.view === 'hours', s);
  ok('switching asks for nothing', x.reqs.length === n0, x.reqs.slice(n0));
  let c = await I(compare); ok('8 h: every cell is the forecast\'s own value and check', c.n === 8 && c.cells >= 64 && !c.bad.length, c);
  ok('the source line moved here', await I(() => document.getElementById('hoursFoot').contains(document.getElementById('forecastMeta')) && document.getElementById('hoursAnswer').contains(document.getElementById('hazardChips'))));
  // Selecting an hour: the answer follows, and says what the card in Forecast says.
  const text = sel => page.innerText(sel);
  const first = await text('#hoursMain'); await tap('[data-hv="wind"] td[data-c="5"]');
  ok('a tap on a cell selects its hour', await I(() => nowIndex()) === 5 && /17:00–18:00/.test(await text('#hoursMain')) && await I(() => document.querySelector('thead .hv-sel button').innerText) === '17', await text('#hoursMain'));
  const mine = await I(() => processed.flight.hours.map((h, i) => { selectHour(i); return document.querySelector('#hoursMain').innerText.split('\n').map(z => z.trim()).filter(Boolean)[0]; }));
  ok('every hour: the answer is the hour\'s verdict', await I(m => processed.flight.hours.every((h, i) => t(FLIGHT_STATUS[h.status].labelKey) === m[i]), mine), mine);
  await I(() => selectHour(3)); await tap('[data-hv-now]'); ok('Now: back to the current hour', await text('#hoursMain') === first);
  await I(() => document.querySelector('thead .hv-sel button').focus()); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(100);
  ok('arrow keys move the hour', await I(() => nowIndex() === 1 && document.activeElement.parentElement.dataset.c === '1'));
  // Icing: one line, opened by a tap.
  const line = await text('[data-hv-icingline]'); await tap('[data-hv-more]'); const more = await text('[data-hv-icingline]');
  ok('icing line says it is not in the verdict; a tap shows more', /not counted in the verdict/.test(line) && more.length > line.length + 20 && /should stay out/.test(more), more);
  // The hour and the charts in the forecast view.
  await I(() => selectHour(4)); await tap('[data-hv-chart="wind_gusts_10m"]', 1500); s = await I(seen);
  const f = await I(() => { const w = document.getElementById('chartWrap-wind_gusts_10m').getBoundingClientRect(), v = document.getElementById('forecastView').getBoundingClientRect(); return { top: Math.round(w.top - v.top), sel: chartSelected('wind_gusts_10m'), now: nowIndex(), pin: [...document.querySelectorAll('#flightStrip [data-pinned]')].map(e => e.dataset.flightHour).join(), w: PARAMS.map(p => document.getElementById('chart-' + p.key).clientWidth), drawn: Object.keys(chartInstances).length }; });
  ok('a name opens its chart in Forecast, on the same hour', s.now && s.charts && !s.hours && f.top >= 0 && f.top < 120 && f.sel === 4 && f.now === 4 && f.pin === '4', f);
  ok('the charts have their size', f.w.every(z => z > 250) && f.drawn >= 6, f);
  ok('chips, note and source line are back in the card, in order', await I(() => [...document.getElementById('nowCard').children].slice(-3).map(e => e.id).join()) === 'hazardChips,nowCheck,nowMeta');
  // Window, units and mode change while the Hours view is shown.
  await tap('[data-view="hours"]', 400); await tap('[data-window="24"]', 1200); c = await I(compare); ok('24 h: one column per hour, scrolls sideways', c.n === 24 && !c.bad.length && await I(() => { const e = document.getElementById('hoursScroll'); return e.scrollWidth > e.clientWidth + 200; }), c);
  await I(() => selectHour(20)); await page.waitForTimeout(100);
  ok('the selected hour comes into view, names stay', await I(() => { const e = document.getElementById('hoursScroll'), a = e.getBoundingClientRect(), z = e.querySelector('thead .hv-sel').getBoundingClientRect(), n = e.querySelector('tbody th').getBoundingClientRect(); return e.scrollLeft > 0 && z.right <= a.right + 1 && z.left >= n.right - 1 && Math.abs(n.left - a.left) < 1; }));
  await tap('[data-window="72"]', 1500); c = await I(compare); ok('72 h: 3-hour columns, each with its worst hour', c.n >= 24 && c.n <= 25 && !c.bad.length && /3 hours/.test(await text('#hoursNote')), c);
  await tap('[data-hv="verdict"] td[data-c="6"]');
  ok('a tap on a 3-hour column selects its worst hour', await I(() => { const h = processed.flight.hours, col = hoursColumns(h)[6], i = nowIndex(); return col.includes(i) && col.every(j => FLIGHT_RANK[h[j].status] <= FLIGHT_RANK[h[i].status]); }));
  await I(() => { const e = document.getElementById('windUnitSelect'); e.value = 'kmh'; e.dispatchEvent(new Event('change', { bubbles: true })); }); await page.waitForTimeout(400);
  c = await I(compare); ok('km/h: redrawn', !c.bad.length && /km\/h/.test(await text('[data-hv="wind"] th')), c);
  await tap('[data-mode="ensemble"]', 2500); c = await I(compare); ok('Ensemble: redrawn', !c.bad.length && c.n >= 24, c);
  await tap('[data-view="forecast"]', 900);
  ok('Forecast caught up with the changes', await I(() => document.querySelectorAll('#flightStrip [data-flight-hour]').length === 72 && /km\/h/.test(document.getElementById('nowMain').innerText) && state.mode === 'ensemble'));
  await tap('[data-view="hours"]', 300); await page.reload(); await page.waitForTimeout(2500); s = await I(seen);
  ok('remembered: opens on Hours', s.hours && !s.now && await I(() => document.querySelectorAll('.hv-table tbody td').length > 100), s);
  await tap('[data-view="map"]', 1500); s = await I(seen); ok('Map from Hours', s.map && !s.hours, s);
  await tap('[data-view="hours"]', 1200); s = await I(seen); c = await I(compare); ok('… and back', s.hours && !s.map && !c.bad.length, s);
  ok('no page errors', !x.errors.length, x.errors); await x.ctx.close();
};
const layers = async () => {   // a ceiling by ICON's own layers: its height in the cell
  const x = await open({ view: 'hours' });
  await x.I(() => { const h = processed.flight.hours[2]; h.cloudLayers = { state: 'ceiling', base: 130, v: 90, check: 'bad' }; h.checks.cloud = 'bad'; h.values.cloud = 90; renderHours(); });
  ok('a cloud ceiling shows its height', await x.page.innerText('[data-hv="cloud"] td[data-c="2"]') === '130 m' && await x.page.getAttribute('[data-hv="cloud"] td[data-c="2"]', 'data-st') === 'bad');
  await x.I(() => { processed.flight.hours.forEach(h => { h.values.vis = null; h.checks.vis = null; }); renderHours(); });
  ok('a factor without data shows "–"', (await x.page.innerText('[data-hv="vis"] td[data-c="0"]')) === '–');
  await x.I(() => { state.location = null; processed = null; renderAll(); });
  ok('no place: no table, the invitation instead', await x.I(() => !document.getElementById('hoursView').getClientRects().length && document.getElementById('emptyState').getClientRects().length > 0));
  ok('no page errors (2)', !x.errors.length, x.errors); await x.ctx.close();
};
const width = async (size, lang, win, mode) => {
  const x = await open({ size, lang, win, mode, view: 'hours' });
  const r = await x.I(() => { const R = e => e.getBoundingClientRect(), h = document.getElementById('appHeader'); return {
    page: document.documentElement.scrollWidth - innerWidth, header: h.scrollWidth - h.clientWidth, right: Math.round(innerWidth - R(document.getElementById('btnRefresh')).right),
    overlap: Math.round(R(document.getElementById('viewSwitch')).left - R(h.firstElementChild).right), tap: Math.round(R(document.querySelector('.hv-hours button')).width),
    cut: [...document.querySelectorAll('.hv-table tbody td')].filter(e => e.scrollWidth > e.clientWidth + 1).length, names: [...document.querySelectorAll('.hv-table tbody th > *')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.innerText) }; });
  ok(`${size.join('×')} ${lang} ${win} h ${mode || ''}: nothing cut or overlapping`, r.page <= 0 && r.header <= 0 && r.right >= 8 && r.overlap >= 0 && r.tap >= 27 && !r.cut && !r.names.length, r); await x.ctx.close();
};
await Promise.all([main(), layers(), width([320, 640], 'uk', 8), width([360, 740], 'pt-BR', 24), width([390, 844], 'uk', 168, 'ensemble'), width([800, 380], 'uk', 8), width([1280, 800], 'en', 24)]);
await b.close();
