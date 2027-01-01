// Hours view (hours.js): the tab beside Forecast and Map, the table against the forecast's own
// values and checks, 3-hour columns showing the worst hour, the shared hour, names opening the
// charts under the table with the limit lines, the borrowed blocks given back, icing line, nothing extra asked, the forecast view intact after coming back, widths.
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
const seen = () => { const vis = id => document.getElementById(id).getClientRects().length > 0; return { hours: vis('hoursView'), now: vis('nowCard'), charts: vis('chartsContainer'), stats: vis('statsCard'), map: vis('mapView'), members: vis('btnMembers'), view: JSON.parse(localStorage.getItem('flysky_view')) }; };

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
  for (const lang of ['uk', 'pt-BR', 'en']) { await page.selectOption('#langSelect', lang); await page.waitForTimeout(400);
    ok(`${lang}: the icing line's arrow stands beside its last word`, await I(() => { const i = document.querySelector('[data-hv-icingline] .fa-chevron-down'), g = document.createRange(); g.selectNode(i.previousSibling); const a = i.getBoundingClientRect(), b = [...g.getClientRects()].filter(r => r.width).pop(); return a.top < b.bottom && a.bottom > b.top && a.left >= b.right - 1; })); }
  // Icing: a few words; a tap goes to its section under the table (a second one keeps it).
  const line = await text('[data-hv-icingline]'); await tap('[data-hv-icingline] button', 900); await tap('[data-hv-icingline] button', 900);
  ok('icing line: short, not in the verdict; a tap opens the details', /^Potential icing · not counted in the verdict$/.test(line.trim()) && await I(() => document.querySelector('#hoursChart #icingHour [data-icing-phase]').getClientRects().length > 0), line);
  await tap('#btnHoursChartClose', 300);
  // The hour in the forecast view.
  await I(() => selectHour(4)); await tap('[data-view="forecast"]', 1200); s = await I(seen);
  const f = await I(() => ({ now: nowIndex(), sel: chartSelected('wind_gusts_10m'), pin: document.getElementById('nowStrip').getAttribute('aria-valuenow'), w: PARAMS.map(p => document.getElementById('chart-' + p.key).clientWidth), drawn: Object.keys(chartInstances).length }));
  ok('Forecast is on the same hour', s.now && s.charts && !s.hours && f.now === 4 && f.sel === 4 && f.pin === '4', f);
  ok('the charts have their size', f.w.every(z => z > 250) && f.drawn >= 6, f);
  ok('chips, note and source line are back in the card, in order', await I(() => [...document.getElementById('nowAlerts').children, document.getElementById('nowCard').lastElementChild].map(e => e.id).join()) === 'hazardChips,nowCheck,nowMeta');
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
  ok('Forecast caught up with the changes', await I(() => document.querySelectorAll('#nowStrip [data-flight-hour]').length === 72 && /km\/h/.test(document.getElementById('nowMain').innerText) && state.mode === 'ensemble'));
  await tap('[data-view="hours"]', 300); await page.reload(); await page.waitForTimeout(2500); s = await I(seen);
  ok('remembered: opens on Hours', s.hours && !s.now && await I(() => document.querySelectorAll('.hv-table tbody td').length > 100), s);
  await tap('[data-view="map"]', 1500); s = await I(seen); ok('Map from Hours', s.map && !s.hours, s);
  await tap('[data-view="hours"]', 1200); s = await I(seen); c = await I(compare); ok('… and back', s.hours && !s.map && !c.bad.length, s);
  ok('no page errors', !x.errors.length, x.errors); await x.ctx.close();
};
// What is under the table: the forecast's own blocks, borrowed and given back.
const parts = async () => {
  const x = await open({ size: [1000, 900] }), { I, tap, page } = x;
  await I(() => { state.chartOrder = ['visibility', 'wind_gusts_10m', 'precipitation', 'wind_speed_10m', 'cloud_cover_low', 'wind_aloft']; state.plannerOpen = true; saveSettings(); renderAll(); }); await page.waitForTimeout(400);
  const home = () => { const v = document.getElementById('forecastView'); return { ids: [...v.querySelectorAll('[id]')].filter(e => !e.closest('#hoursView') && !e.closest('#hazardChips')).map(e => e.id).join(), text: ['nowCard', 'chartsContainer'].map(k => document.getElementById(k).innerText).join('\n'), notes: v.innerHTML.split('in the Hours view').length - 1, w: PARAMS.map(p => document.getElementById('chart-' + p.key).clientWidth), limits: PARAMS.reduce((n, p) => n + chartLimits(p).length, 0) }; };
  const before = await I(home), asked = x.reqs.length;
  await tap('[data-view="hours"]', 600);
  const under = () => { const q = s => document.querySelector(s), open = q('#hoursChart'); return { open: open.getClientRects().length > 0, in: [...q('#hoursChartSlot').children].map(e => e.id).join(), below: open.getBoundingClientRect().top >= q('#hoursTableCard').getBoundingClientRect().bottom, on: [...document.querySelectorAll('.hv-table th button[aria-expanded="true"]')].map(e => e.innerText.split(' ')[0]).join(), limits: q('#hoursLimits').getClientRects().length > 0, members: q('#btnMembers').getClientRects().length > 0, canvas: [...document.querySelectorAll('#hoursChartSlot canvas')].map(c => c.clientWidth > 300 && c.clientHeight > 100).join(), arrows: [...document.querySelectorAll('#hoursChartSlot [data-chart-move]')].filter(e => e.getClientRects().length).length, now: nowIndex() }; };
  let s = await I(under);
  ok('nothing open at first', !s.open && !s.on && !s.members, s);
  ok('the names are plain text with an arrow at the end, still 28 px high to tap', await I(() => { const n = [...document.querySelectorAll('.hv-table tbody th button')]; return n.length === 8 && n.every(e => e.querySelector('.fa-chevron-down') && getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(e).boxShadow === 'none' && e.getBoundingClientRect().height >= 28); }));
  await tap('[data-hv-chart="wind_gusts_10m"]', 900); s = await I(under);
  ok('a tap on Gusts opens its chart under the table', s.open && s.in === 'chartWrap-wind_gusts_10m' && s.below && s.on === 'Gusts' && s.canvas === 'true' && !s.arrows && s.members, s);
  ok('it is in view', await I(() => { const r = document.getElementById('hoursChart').getBoundingClientRect(), d = document.getElementById('modeDock').getBoundingClientRect(); return r.top >= 0 && r.bottom <= d.top + 1; }));
  ok('with the limits', s.limits && await I(() => { const c = chartInstances.wind_gusts_10m, y = c.scales.y, l = chartLimits(PARAMS.find(p => p.key === 'wind_gusts_10m')); return l.map(k => k.v).join() === '8,14' && y.max >= 8; }));
  ok('the lines are drawn', await I(() => { const c = chartInstances.wind_gusts_10m, k = devicePixelRatio, y = Math.round(c.scales.y.getPixelForValue(8) * k), a = c.chartArea, px = c.ctx.getImageData(Math.round(a.left * k), y - 2, Math.round((a.right - a.left) * k), 5).data; let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 200 && px[i + 1] > 140 && px[i + 1] < 210 && px[i + 2] < 90) n++; return n > 200; }));
  // One hour for everything: a click selects, the mouse only previews.
  const at = i => I(i => { const c = chartInstances.wind_gusts_10m, r = c.canvas.getBoundingClientRect(); return [r.left + c.scales.x.getPixelForValue(i), r.top + (c.chartArea.top + c.chartArea.bottom) / 2]; }, i);
  let [px, py] = await at(6); await page.mouse.move(px - 3, py); await page.mouse.move(px, py); await page.waitForTimeout(150);
  ok('the mouse over the chart previews', await I(() => chartSelected('wind_gusts_10m') === 6 && nowIndex() === 0));
  await page.mouse.move(px, 5); await page.waitForTimeout(200); ok('… and leaving it goes back', await I(() => chartSelected('wind_gusts_10m') === 0));
  await page.mouse.click(px, py); await page.waitForTimeout(200);
  ok('a click on the chart selects the hour everywhere', await I(() => nowIndex() === 6 && document.querySelector('thead .hv-sel button').innerText === '18' && /18:00/.test(document.getElementById('chartValues-wind_gusts_10m').innerText)));
  const top = () => I(() => Math.round(document.getElementById('hoursTableCard').getBoundingClientRect().top)), t0 = await top(), tops = [];
  for (const i of [0, 3, 5, 7]) { await I(i => selectHour(i), i); tops.push(await top()); }
  ok('the table stays in place from hour to hour', tops.every(v => Math.abs(v - t0) <= 1), [t0, tops]);
  await tap('#btnMembers', 400); ok('"Per model" works here', await I(() => state.showMembers && document.querySelectorAll('#chartLegend-wind_gusts_10m [data-legend-model]').length === 8));
  await tap('[data-hv-chart="precipitation"]', 600); s = await I(under);
  ok('another name takes its place; per model, rain has no limit lines', s.in === 'chartWrap-precipitation' && s.on === 'Rain' && s.canvas === 'true' && !s.limits, s);
  await tap('#btnMembers', 400); ok('… and with the chance axis it has', (await I(under)).limits);
  await tap('[data-hv-chart="precipitation"]', 300); ok('the same name again closes it', !(await I(under)).open);
  // Icing.
  await tap('[data-hv="icing"] [data-hv-icing]', 900); s = await I(under);
  ok('Icing opens its section, unfolded', s.in === 'icingSection' && await I(() => document.getElementById('icingBody').getClientRects().length > 0 && document.querySelectorAll('#icingProfile [data-icing-cell]').length > 8 && document.querySelector('#hoursChart [data-daynight]').style.background.includes('gradient') && document.querySelector('#hoursChart [data-flight-axis]').children.length > 1), s);
  await I(() => { document.querySelectorAll('#icingStrip [data-icing-hour]')[2].click(); }); ok('a tap on its strip selects the hour everywhere', await I(() => nowIndex() === 2 && document.getElementById('icingHour').dataset.icingTime === processed.flight.hours[2].time));
  await tap('[data-hv-icing="temp"]', 900); s = await I(under);
  ok('Temp. opens the temperature panel, icing goes back to Forecast', s.in === 'tempSection' && await I(() => document.getElementById('icingTempBox').offsetHeight > 90 && chartInstances.icingTemp.$hour === 2 && document.getElementById('nowCard').contains(document.getElementById('icingSection')) && [...document.querySelectorAll('[data-hv-icing]')].map(b => b.getAttribute('aria-expanded')).join() === 'false,true'), s);
  await tap('#btnHoursChartClose', 300); ok('✕ closes', !(await I(under)).open);
  // Folded blocks.
  const vis = sel => I(sel => document.querySelector(sel).getClientRects().length > 0, sel);
  ok('flight windows folded here though open in Forecast', !(await vis('#plannerBody')) && await I(() => state.plannerOpen));
  await tap('#btnPlanner', 200); ok('… and open with a tap', await vis('#hoursPlans #plannerBody') && await I(() => document.querySelectorAll('#plannerDays li').length > 0));
  await tap('#btnPlanner', 200); await tap('[data-hv-next] button', 900);
  ok('the next window leads to the flight windows: opened and in view', await vis('#hoursPlans #plannerBody') && await I(() => { const r = document.getElementById('hoursPlans').getBoundingClientRect(); return r.top >= -2 && r.top < innerHeight - 60 && !!document.querySelector('[data-hv-next] button .fa-chevron-down') && !document.querySelector('#hoursMain [data-now-hour] button'); }));
  ok('cloud by height folded', await vis('#hoursClouds #btnCloudH') && !(await vis('#cloudHBody')));
  await tap('#btnCloudH', 1500); ok('… opens, with hours under its grids', await I(() => { const a = [...document.querySelectorAll('#cloudHGrids .cloudh-axis')]; return a.length >= 2 && a.every(e => e.querySelectorAll('span').length >= 4) && document.querySelectorAll('#cloudHHour > .on').length === 1; }));
  await I(() => document.querySelector('[data-cloudh-hour="5"]').click()); ok('a tap on a cloud cell selects the hour everywhere', await I(() => nowIndex() === 5));
  await tap('#btnCloudH', 200); await I(() => selectHour(0));
  // Staying right through a rebuild, a language change, the map.
  await tap('[data-hv-chart="cloud_cover_low"]', 600); await I(() => rebuildAllCharts()); await page.waitForTimeout(400); s = await I(under); ok('rebuilt after the app was in the background', s.canvas === 'true' && await I(() => !!chartInstances.cloud_cover_low), s);
  await page.selectOption('#langSelect', 'uk'); await page.waitForTimeout(400); s = await I(under); ok('language changed with a chart open', s.open && s.on === 'Низькі' && /пороги/.test(await page.innerText('#hoursLimits')), s); await page.selectOption('#langSelect', 'en'); await page.waitForTimeout(400);
  ok('nothing asked for but the cloud by height, once', x.reqs.length - asked === 1 && /cloud_cover_1/.test(x.reqs[asked]), x.reqs.slice(asked).map(u => u.slice(0, 90)));
  await tap('[data-view="map"]', 1200); await tap('[data-view="hours"]', 1200); s = await I(under); ok('the map and back: still open', s.open && s.canvas === 'true', s);
  await tap('[data-view="forecast"]', 1200); const after = await I(home);
  ok('Forecast got every block back, in its place and order', after.ids === before.ids && after.notes === 0, [before.ids.length, after.ids.length, after.notes]);
  ok('… with the same content and sizes, and no limit lines', after.text === before.text && after.w.join() === before.w.join() && !after.limits && !before.limits, after.text === before.text ? after.w : after.text.split('\n').filter((l, i) => l !== before.text.split('\n')[i]).slice(0, 5));
  ok('no page errors (3)', !x.errors.length, x.errors); await x.ctx.close();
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
await Promise.all([main(), parts(), layers(), width([320, 640], 'uk', 8), width([360, 740], 'pt-BR', 24), width([390, 844], 'uk', 168, 'ensemble'), width([800, 380], 'uk', 8), width([1280, 800], 'en', 24)]);
await b.close();
