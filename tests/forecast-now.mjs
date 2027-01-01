// "Can I fly now?" card, wind aloft as a flight factor, models in the side menu,
// Open-Meteo request budget (no refetch on window switch, limits), the
// confidence text naming its group ("90% of members: suitable"); one card with the hour bar, icing,
// flight windows and causes (order, what is folded, hours per verdict, the ⓘ panel, its height on a phone).
import { routeAll } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext } from './lib/env.mjs';
const b = await launch();
const mobile = process.argv.includes('--mobile');
const ctx = await newContext(b, mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const forecastReqs = [];
page.on('request', r => { const u = r.url(); if (/open-meteo\.com/.test(u) && /models=/.test(u) && !/past_days/.test(u) && !/surface_pressure/.test(u)) forecastReqs.push(u); /* not the icing request */ });
const opts = {};
await routeAll(page, opts);
await page.goto(BASE_URL);
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem('flysky_last_location', JSON.stringify({ name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine' }));
});
await page.reload(); await page.waitForTimeout(5000);
const I = fn => page.evaluate(fn);

// "Can I fly now?" card
const card = await I(() => {
  const c = document.getElementById('nowCard');
  return { visible: !c.classList.contains('hidden'), aboveCharts: c.getBoundingClientRect().bottom <= document.getElementById('chartsContainer').getBoundingClientRect().top,
    tiles: document.querySelectorAll('#nowMain .grid > button').length, text: document.getElementById('nowMain').innerText };
});
ok('now card above the charts', card.visible && card.aboveCharts);
ok('now card: verdict, 6 factor tiles, next window', /Can I fly now\?/.test(card.text) && card.tiles === 6 && /(Suitable now until|Next suitable|No suitable window)/.test(card.text), card.text.replace(/\n/g, ' | ').slice(0, 160));
ok('now card: tiles coloured by their own check', await I(() => [...document.querySelectorAll('#nowMain .grid > button')].every(d => /rgba?\(|#/.test(d.getAttribute('style')))));

// Models in the side menu
ok('model chips in the side menu, not the forecast view', !(await page.$('#forecastView #modelChips')) && !!(await page.$('#drawerForecast #modelChips')));
await page.click('#nowMeta [data-open-settings]'); await page.waitForTimeout(400);
ok('"Models" opens the menu with the models', await page.isVisible('#drawerForecast #modelChips [data-model]'));
ok('cost of an update shown', /≈ \d+ Open-Meteo calls/.test(await page.locator('#modelCost').innerText()));
ok('old "wind for flight rules" choice gone, wind aloft thresholds there', !(await page.$('#flightWindSourceSelect')) && await page.locator('[data-threshold="aloftGood"]').count() === 1);

// Wind aloft is its own factor: low aloft limits make every hour not suitable because of it
for (const [f, v] of [['aloftGood', '1'], ['aloftBad', '2']]) {
  const input = page.locator(`[data-threshold="${f}"]`);
  await input.fill(v); await input.dispatchEvent('change'); await page.waitForTimeout(300);
}
await page.click('#btnSettingsClose'); await page.waitForTimeout(500);
const h0 = await I(() => { const h = processed.flight.hours[0]; return { status: h.status, reasons: h.reasons }; });
ok('wind aloft limits the verdict', h0.status === 'bad' && h0.reasons.includes('aloft'), h0);
ok('now card names wind aloft', /wind aloft/i.test(await page.locator('#nowMain').innerText()));
ok('breakdown has a wind-aloft bar', await page.locator('[data-flight-bar="aloft"]').count() === 1);
ok('rules legend lists wind aloft', /wind aloft ≥ 2/.test(await I(() => document.getElementById('flightLegend').innerText)));
await page.click('#btnSettings'); await page.waitForTimeout(300);
await page.click('#btnResetSettings'); await page.waitForTimeout(500);
await page.click('#btnSettingsClose'); await page.waitForTimeout(300);

// Request budget: 8 days asked once; switching windows needs no new request
const n0 = forecastReqs.length;
ok('8 days requested', /forecast_days=8/.test(forecastReqs.at(-1)), forecastReqs.at(-1).match(/forecast_days=\d+/));
for (const w of ['48', '72', '168', '24']) { await page.click(`#windowButtons [data-window="${w}"]`); await page.waitForTimeout(600); }
ok('window switches: no new requests', forecastReqs.length === n0, forecastReqs.length - n0);

// Daily limit: one request, no per-model retries, one toast, forecast kept
opts.forecastLimit = { n: 99, reason: 'Daily API request limit exceeded. Please try again tomorrow.' };
const n1 = forecastReqs.length;
await page.click('#btnRefresh'); await page.waitForTimeout(2500);
ok('daily limit: one request only', forecastReqs.length - n1 === 1, forecastReqs.length - n1);
const toasts = await page.locator('#toastContainer > div').allInnerTexts();
ok('daily limit: one toast', toasts.filter(x => /limit/i.test(x)).length === 1, toasts);
ok('daily limit: forecast kept', await I(() => !!processed && state.forecastFromCache && document.querySelectorAll('#nowStrip [data-flight-hour]').length > 0));
opts.forecastLimit = null;

// Confidence with a factor some models lack: 8 models, wind aloft from 5 of them (one series
// per model, as in Models mode: the wind aloft is computed and named after its parameter).
const conf = await page.evaluate(() => {
    const ms = Array.from({ length: 8 }, (_, k) => `m${k + 1}`);
    const param = (variable, models, valueOf) => ({ members: models.map(m => ({ model: m, variable, key: variable, values: [valueOf(m)] })),
        stats: { median: [models.map(valueOf).sort((x, y) => x - y)[Math.floor(models.length / 2)]] } });
    const run = (aloft, wind = () => 5) => {
        const save = state.windUnit; state.windUnit = 'ms';
        const r = computeFlight({ times: ['2030-01-01T10:00'], params: { wind_speed_10m: param('wind_speed_10m', ms, wind), wind_aloft: param('wind_aloft', ms.slice(0, 5), aloft) } });
        state.windUnit = save;
        const a = r.hours[0].agree;
        return { status: r.hours[0].status, top: a.top, conf: Math.round(a.conf * 1000) / 1000, level: a.level, aloft: Math.round(a.checkConf.aloft * 1000) / 1000 };
    };
    return {
        allStrong: run(() => 16),                                  // the 5 agree: too strong
        split: run(m => (['m1', 'm2', 'm3'].includes(m) ? 16 : 5)),   // 3 strong, 2 calm
        ownBad: run(m => (['m1', 'm2', 'm3'].includes(m) ? 16 : 5), m => (m === 'm8' ? 15 : 5))
    };
});
console.log('    confidence:', JSON.stringify(conf));
ok('models without wind aloft take it as the others see it: all 5 strong → 100% high', conf.allStrong.top === 'bad' && conf.allStrong.conf === 1 && conf.allStrong.level === 'high');
ok('split among the 5 (3 strong, 2 calm) → 60% not suitable, medium', conf.split.top === 'bad' && conf.split.conf === 0.6 && conf.split.level === 'medium' && conf.split.aloft === 0.6);
ok('a model that is not suitable on its own stays so', conf.ownBad.conf === 0.65, conf.ownBad);

// The confidence names the group it counts. Ensemble: 10 members per model, one of them wet in
// the current hour (rain is stamped one hour ahead), everything else fine → the median verdict
// "Uncertain" (any chance of rain), the largest group "suitable" with 90 %.
const calm = (v, k) => (v === 'wind_speed_10m' ? 3 : /hPa|gust/.test(v) ? 4 : v === 'visibility' ? 20000 : v === 'cloud_cover_low' ? 0 : undefined);
opts.forecastMembers = 10;
opts.forecastValue = (v, k, m, member) => (v === 'precipitation' ? (k === 1 && member === 0 ? 2 : 0) : calm(v, k));
await page.click('#btnRefresh'); await page.waitForTimeout(2500);
let nowText = await page.locator('#nowMain').innerText();
ok('10 % of members wet: "Uncertain" and "90% of members: suitable"', /Uncertain/.test(nowText) && /90% of members: suitable/.test(nowText), nowText.split('\n').slice(0, 3).join(' | '));
ok('hour bar cell title names the group too', await I(() => [...document.querySelectorAll('#nowStrip [data-flight-hour][title]')].some(e => /90% of members: suitable/.test(e.title))));
// Models mode: one of the five default models wet → 80 % of models suitable.
opts.forecastValue = (v, k, m) => (v === 'precipitation' ? (k === 1 && m === 'icon_seamless' ? 2 : 0) : calm(v, k));
await page.click('[data-mode="deterministic"]'); await page.waitForTimeout(3500);
nowText = await page.locator('#nowMain').innerText();
ok('Models mode: "80% of models: suitable"', /Uncertain/.test(nowText) && /80% of models: suitable/.test(nowText), nowText.split('\n').slice(0, 3).join(' | '));
await page.selectOption('#langSelect', 'uk'); await page.waitForTimeout(800);
nowText = await page.locator('#nowMain').innerText();
ok('Ukrainian: "80% моделей: придатно"', /80% моделей: придатно/.test(nowText), nowText.split('\n').slice(0, 3).join(' | '));
await page.selectOption('#langSelect', 'en'); await page.waitForTimeout(500);
opts.forecastMembers = null; opts.forecastValue = undefined;

// Batch 1e: the Map button in the title row, the short source line, the Models button, the zone
// on the sun line. A 390 px phone, another hour selected so that Now and Map are both there.
await page.setViewportSize({ width: 390, height: 844 });
await I(() => selectHour(2)); await page.waitForTimeout(500);
const lay = await I(() => {
  const lines = el => { const r = el.getBoundingClientRect(), lh = parseFloat(getComputedStyle(el).lineHeight) || 16; return Math.round(r.height / lh); };
  const row = document.querySelector('#nowMain [data-flight-map]').closest('div'), verdict = document.querySelector('#nowMain span.rounded-xl').parentElement;
  const rects = ['[data-now-back]', '[data-flight-map]'].map(s => document.querySelector('#nowMain ' + s).getBoundingClientRect());
  return { titleH: Math.round(row.getBoundingClientRect().height), tops: rects.map(r => Math.round((r.top + r.bottom) / 2 / 6)), order: rects[0].right <= rects[1].left + 1,
    verdictLines: new Set([...verdict.children].map(c => { const r = c.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2 / 12); })).size, mapInVerdict: !!verdict.querySelector('[data-flight-map]'), scroll: document.documentElement.scrollWidth };
});
ok('390 px: Now, Map in one line of the title row, in that order', lay.order && Math.max(...lay.tops) - Math.min(...lay.tops) <= 1 && lay.titleH < 30 && lay.scroll <= 390, lay);
ok('…and the verdict row has at most two lines, no Map in it', lay.verdictLines <= 2 && !lay.mapInVerdict, lay);
const hourSel = await I(() => { const h = processed.flight.hours[nowIndex()].time; const orig = openMapAt; window.__mapAt = null; openMapAt = t => { window.__mapAt = t; orig(t); }; return h; });
await page.click('#nowMain [data-flight-map]'); await page.waitForTimeout(800);
ok('Map in the title row opens the map at the selected hour', await I(() => !document.getElementById('mapView').classList.contains('hidden')) && await I(() => window.__mapAt) === hourSel, { hourSel, at: await I(() => window.__mapAt) });
await I(() => setView('forecast')); await page.waitForTimeout(500);
const src = await I(() => { const m = document.getElementById('forecastMeta'); const b = document.getElementById('modelsButton'); return { text: m.innerText, lines: Math.round(m.getBoundingClientRect().height / parseFloat(getComputedStyle(m).lineHeight)), label: b.innerText, title: b.title, aria: b.getAttribute('aria-label'), names: modeModels().filter(x => state.forecast.models[x.id]).map(x => x.name), sun: document.getElementById('flightSun').innerText.replace(/\s+/g, ' ') }; });
ok('source line: one line, "Updated <time>", no model name', src.lines === 1 && /^Updated (\d\d:\d\d|\w{3} \d\d:\d\d)$/.test(src.text) && !src.names.some(n => src.text.includes(n)), src);
ok('Models button: the count, the title and the label list the models with data', src.names.length > 1 && src.label === `Models · ${src.names.length}` && src.title === src.names.join(', ') && src.aria.endsWith(src.names.join(', ')), src);
ok('sun line ends with the time zone', /Sunset \d\d:\d\d · ?EET \(UTC\+2\)$|Sunset \d\d:\d\d\s*EET \(UTC\+2\)$/.test(src.sun), src.sun);
await page.selectOption('#langSelect', 'uk'); await page.waitForTimeout(800);
const srcUk = await I(() => ({ text: document.getElementById('forecastMeta').innerText, label: document.getElementById('modelsButton').innerText }));
ok('Ukrainian: "Оновлено …" and "Моделі · N"', /^Оновлено \d\d:\d\d$|^Оновлено \S+ \d\d:\d\d$/.test(srcUk.text) && /^Моделі · \d+$/.test(srcUk.label), srcUk);
await page.selectOption('#langSelect', 'en'); await page.waitForTimeout(500);
ok('English again: the Models label is not overwritten by the static string', /^Models · \d+$/.test(await page.locator('#modelsButton').innerText()));

// The merged card (was "Can I fly now?" and "Flight Conditions"). A 390 px phone with touch, the
// mock's icing scenario. Before, the charts began at 2,350 px (the same phone, data and 24 h).
{
  const ctx2 = await newContext(b, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', e => errors.push(e.message));
  await routeAll(p2, {});
  await p2.goto(BASE_URL);
  await p2.evaluate(() => { localStorage.clear(); localStorage.setItem('flysky_planner_open', 'true'); localStorage.setItem('flysky_last_location', JSON.stringify({ name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine', elevation: 179 })); });
  await p2.reload(); await p2.waitForTimeout(5000);
  const J = (fn, arg) => p2.evaluate(fn, arg);

  const one = await J(() => { const top = id => document.getElementById(id).getBoundingClientRect().top, seen = id => document.getElementById(id).getClientRects().length > 0, order = ['nowMain', 'nowScrub', 'flightDetailsSection', 'icingSection', 'tempSection', 'plannerSection', 'nowMeta'];
    return { gone: ['flightCard', 'flightStrip', 'flightConf', 'flightDetail', 'btnFlightSplit'].filter(id => document.getElementById(id)), order: order.every((id, i) => !i || top(id) > top(order[i - 1])), folded: !seen('plannerBody') && !seen('flightDetailsBody') && !seen('icingBody') && !seen('tempBody') && !seen('statsCard'),
      h: document.getElementById('nowCard').offsetHeight, charts: Math.round(top('chartsContainer') + document.getElementById('forecastView').scrollTop), sw: document.documentElement.scrollWidth, bars: document.querySelectorAll('#nowCard [data-now-verdict]').length === processed.flight.hours.length, icing: document.querySelectorAll('#nowCard [data-now-icing]').length }; });
  ok('one card: the answer, the bar, causes, icing, temperature, flight windows, source; the old card\'s parts gone', !one.gone.length && one.order && one.bars && one.icing === 1, one);
  ok('flight windows (also where the old card had them open), causes, icing and temperature folded, no summary', one.folded, one);
  ok('on a phone the card is within 880 px and the charts begin within 1,150 px; no sideways scroll', one.h <= 880 && one.charts <= 1150 && one.sw <= 390, one);

  // Hours per verdict add up to the window, on one line; the names in the titles.
  const cnt = await J(() => { const c = [...document.querySelectorAll('#flightCounts [data-flight-count]')]; return { n: c.map(e => [e.dataset.flightCount, parseInt(e.innerText), processed.flight.hours.filter(h => h.status === e.dataset.flightCount).length]), sum: c.reduce((a, e) => a + parseInt(e.innerText), 0), hours: processed.flight.hours.length, h: document.getElementById('flightCounts').offsetHeight, titles: c.map(e => e.title).join() }; });
  ok('hours per verdict above the bar', cnt.sum === cnt.hours && cnt.n.every(([, a, b]) => a === b) && cnt.h < 24 && /\d+ h (suitable|uncertain|not suitable)/.test(cnt.titles), cnt);

  // The ⓘ panel: touch, mouse, keyboard; Escape; the settings drawer keeps its own Escape.
  const panel = () => J(() => ({ open: !document.getElementById('flightInfo').classList.contains('hidden'), expanded: document.getElementById('btnFlightInfo').getAttribute('aria-expanded'), controls: document.getElementById('btnFlightInfo').getAttribute('aria-controls'), text: document.getElementById('flightInfo').innerText.replace(/\s*\n\s*/g, ' '), focus: document.activeElement && document.activeElement.id }));
  await p2.tap('#btnFlightInfo'); await p2.waitForTimeout(200);
  let pn = await panel();
  ok('ⓘ by touch: the panel opens (aria-expanded, aria-controls) and explains the bar, the confidence chart, the band, the tiles\' strips', pn.open && pn.expanded === 'true' && pn.controls === 'flightInfo' && /each hour split by the share of members per verdict.*how many of the members agree on the hour's largest verdict/.test(pn.text) && /green suitable at the bottom, then yellow uncertain, red not suitable on top/.test(pn.text) && /sky blue daylight, indigo night/.test(pn.text) && /that factor over 6 hours/.test(pn.text), pn);
  await p2.tap('#btnFlightInfo'); await p2.waitForTimeout(200);
  ok('ⓘ by touch: a second tap closes it', !(await panel()).open);
  await p2.click('#btnFlightInfo'); await p2.waitForTimeout(200);
  ok('ⓘ by mouse: opens', (await panel()).open);
  await p2.click('#btnIcingInfo'); await p2.waitForTimeout(200);
  ok('one ⓘ panel at a time', !(await panel()).open && await J(() => !document.getElementById('icingInfo').classList.contains('hidden')));
  await p2.click('#btnIcingInfo'); await p2.waitForTimeout(200);
  await J(() => document.getElementById('btnFlightInfo').focus());
  await p2.keyboard.press('Enter'); await p2.waitForTimeout(200);
  ok('ⓘ by keyboard: Enter opens', (await panel()).open);
  await p2.keyboard.press('Escape'); await p2.waitForTimeout(200);
  pn = await panel();
  ok('Escape closes it, the focus back on the ⓘ', !pn.open && pn.expanded === 'false' && pn.focus === 'btnFlightInfo', pn);
  await p2.keyboard.press('Space'); await p2.waitForTimeout(200);
  await J(() => setSettingsDrawer(true)); await p2.waitForTimeout(400);
  await p2.keyboard.press('Escape'); await p2.waitForTimeout(400);
  const drawerOpen = () => J(() => !document.getElementById('settingsDrawer').classList.contains('-translate-x-full'));
  ok('with the settings drawer open, Escape closes the drawer only', !(await drawerOpen()) && (await panel()).open);
  await p2.keyboard.press('Escape'); await p2.waitForTimeout(200);
  ok('…the next Escape the panel', !(await panel()).open);
  // Escape in the location search leaves an open ⓘ panel alone.
  await p2.click('#btnFlightInfo'); await p2.waitForTimeout(200);
  await J(() => setSearchPanel(true)); await p2.waitForTimeout(200);
  const inField = await J(() => document.activeElement.id);
  await p2.keyboard.press('Escape'); await p2.waitForTimeout(200);
  ok('Escape in the search field: the ⓘ panel stays open', inField === 'searchInput' && (await panel()).open, [inField, await panel()]);
  await J(() => { setSearchPanel(false); document.activeElement.blur(); }); await p2.keyboard.press('Escape'); await p2.waitForTimeout(200);
  ok('…and with the search closed, Escape closes the panel again', !(await panel()).open);

  // The icing ⓘ: the owner's text, English word for word, each part with its bold lead.
  await p2.tap('#btnIcingInfo'); await p2.waitForTimeout(200);
  const ic = await J(() => [...document.querySelectorAll('#icingInfo [data-i18n-lead]')].map(e => [e.textContent, e.querySelector('b').textContent]));
  ok('icing ⓘ: the text, English exactly', JSON.stringify(ic.map(x => x[0])) === JSON.stringify([
    'What this shows: Potential icing conditions during climb, cruise and descent, based on DWD ICON and UK Met Office forecasts. These include sub-zero, near-saturated air, freezing fog, and freezing rain or drizzle.',
    'Detection method:',
    'DWD ICON: In Ukraine and nearby areas, for approximately 2 days and up to ~1,000 m, icing is assessed using its cloud layers. Red indicates cloud cover ≥50% at temperatures ≤0°C, or any liquid water at those temperatures. Absence of liquid water does not rule out icing. “Close to icing” indicates liquid water just above freezing (up to +0.5°C). Thinner cloud, or humid air without such cloud, is classified as marginal.',
    'Humidity-based assessment: Used for DWD ICON outside these areas, beyond the time and altitude limits above, or when its cloud data is missing or over 12 hours old, and always for UK Met Office forecasts.',
    'Important: This is a potential icing hazard screen, not an icing forecast or safety assessment. “No signs” does not mean safe. It assumes a fixed-wing drone without ice protection. Ice can rapidly affect thrust and airspeed readings and remain on the aircraft. Avoid icing conditions.',
    'Colours: Red = potential icing; yellow = marginal; grey = no signs detected; hatched = no data. Striped = only one of the two models has data. Faded = forecast more than 3 days ahead.',
    'Profile: Each row represents a model pressure level at its typical local altitude. The dashed line marks your selected flight altitude.']), ic);
  ok('icing ⓘ: each part begins with its name in bold', ic.map(x => x[1]).join('|') === 'What this shows:|Detection method:|DWD ICON:|Humidity-based assessment:|Important:|Colours:|Profile:', ic.map(x => x[1]));
  await p2.tap('#btnIcingInfo'); await p2.waitForTimeout(200);

  // The lines at the top lead to their sections: the hour's to the breakdown, the next window to the flight windows.
  for (const [line, body, sec] of [['[data-now-hour]', 'flightDetailsBody', 'flightDetailsSection'], ['#nowNext', 'plannerBody', 'plannerSection']]) {
    const look = () => J(([line, body, sec]) => { const e = document.querySelector('#nowMain ' + line), b = e.querySelector('button'), a = b.querySelector('.fa-chevron-down'), v = document.getElementById('forecastView').getBoundingClientRect(), s = document.getElementById(sec).getBoundingClientRect();
      return { text: b.innerText.trim(), title: b.title, arrow: !!a && a.parentElement.innerText.trim().length > 0 && a.parentElement.getClientRects().length === 1, open: document.getElementById(body).getClientRects().length > 0, seen: s.top >= v.top - 2 && s.top < v.bottom - 60 }; }, [line, body, sec]);
    const was = await look(); await p2.tap(`#nowMain ${line} button`); await p2.waitForTimeout(900); const now = await look();
    await p2.tap(`#nowMain ${line} button`); await p2.waitForTimeout(900); const again = await look();
    ok(`${line}: a text with an arrow opens #${sec} and brings it into view; a second tap does not close it`, was.arrow && was.text.length > 5 && !was.open && now.open && now.seen && again.open && again.seen, { was, now, again });
    await J(sec => document.querySelector(`#${sec} button`).click(), sec);
  }
  await J(() => document.getElementById('forecastView').scrollTo(0, 0));

  // The breakdown: how each model votes in the selected hour. Ensemble mode: a bar per model.
  await p2.tap('#btnFlightDetails'); await p2.waitForTimeout(300);
  for (const i of [1, 4]) {
    await J(i => selectHour(i), i);
    const c = await J(i => { const d = document.getElementById('confDetail'), h = processed.flight.hours[i], rows = [...d.querySelectorAll('[data-vote-model]')].map(e => ({ id: e.dataset.voteModel, name: e.innerText, w: Object.fromEntries([...e.nextElementSibling.children].map(x => [x.dataset.vote, parseFloat(x.style.width)])), end: e.nextElementSibling.nextElementSibling }));
      return { head: d.innerText.split('\n')[0], time: formatDayHour(h.time), n: h.agree.models.length, rows: rows.map(r => ({ name: r.name, w: r.w, end: [r.end.dataset.voteTop, r.end.innerText.trim()] })), mean: ['good', 'marginal', 'bad'].every(st => Math.abs(rows.reduce((s, r) => s + (r.w[st] || 0), 0) / rows.length - h.agree.shares[st] * 100) < 0.2), wide: d.scrollWidth <= d.clientWidth }; }, i);
    ok(`breakdown, hour ${i}: a bar per model with its members by verdict, its largest group at the end; together they make the hour's split`, c.head === `${c.time} · how each model's members vote` && c.rows.length === c.n && c.n > 1 && c.mean && c.wide && c.rows.every(r => { const top = Math.max(...Object.values(r.w)); return Math.abs(Object.values(r.w).reduce((a, b) => a + b, 0) - 100) < 0.3 && r.w[r.end[0]] === top && r.end[1] === `${Math.round(top)}%`; }) && c.rows.every((r, k) => !k || (r.w.bad || 0) <= (c.rows[k - 1].w.bad || 0)), c);
  }
  // Models mode: the models under their own verdict, with what limits each.
  await J(() => document.querySelector('[data-mode="deterministic"]').click()); await p2.waitForTimeout(2500);
  for (const i of [1, 4, 9]) {
    await J(i => selectHour(i), i);
    const c = await J(i => { const d = document.getElementById('confDetail'), h = processed.flight.hours[i]; return { head: d.innerText.split('\n')[0], groups: [...d.querySelectorAll('[data-vote-group]')].map(g => ({ st: g.dataset.voteGroup, text: g.innerText.replace(/\s*\n\s*/g, ' | '), n: g.querySelectorAll('[data-vote-model]').length })), models: h.agree.models, pct: /%/.test(d.innerText), sw: document.documentElement.scrollWidth }; }, i);
    ok(`breakdown in Models mode, hour ${i}: each model once, under its verdict, with its reason and no percentages`, /each model's own verdict and what limits it$/.test(c.head) && c.groups.map(g => g.st).join() === 'bad,marginal,good' && c.groups.reduce((s, g) => s + g.n, 0) === c.models.length && c.groups.every(g => g.n === c.models.filter(m => m.vote === g.st).length && g.text.includes(`${g.n} of ${c.models.length} models`)) && c.models.every(m => m.shares[m.vote] === Math.max(...Object.values(m.shares)) && (m.vote === 'good' ? !m.limits.length : m.limits.length > 0)) && !c.pct && c.sw <= 390, c);
  }
  await J(() => document.querySelector('[data-mode="ensemble"]').click()); await p2.waitForTimeout(2000);
  await p2.tap('#btnFlightDetails'); await J(() => selectHour(0));

  // Three languages: the ⓘ text.
  for (const [lang, re] of [['uk', /Смуга: кожна година поділена за часткою членів ансамблю.* скільки членів ансамблю згодні/], ['pt-BR', /A barra: cada hora dividida pela fração dos membros.* quantos dos membros/]]) {
    await p2.selectOption('#langSelect', lang); await p2.waitForTimeout(600);
    const tx = await J(() => ({ info: document.getElementById('flightInfo').textContent, counts: document.querySelector('#flightCounts [data-flight-count]').title, h: document.getElementById('flightCounts').offsetHeight, label: document.getElementById('btnFlightInfo').getAttribute('aria-label'), sw: document.documentElement.scrollWidth, icing: [...document.querySelectorAll('#icingInfo [data-i18n-lead]')].map(e => e.textContent.trim()) }));
    ok(`${lang}: the ⓘ panel, its label, the counts on one line`, re.test(tx.info) && /придатно|невизначено|adequado|incerto/.test(tx.counts) && tx.h < 24 && tx.sw <= 390 && tx.label === (lang === 'uk' ? 'Що показує смуга' : 'O que a barra mostra'), tx);
    ok(`${lang}: the icing note has its seven parts, none empty`, tx.icing.length === 7 && tx.icing.every((x, i) => x.length > (i === 1 ? 10 : 40)) && (lang !== 'uk' || /^Важливо:/.test(tx.icing[4])), tx.icing);
  }
  await ctx2.close();
}

ok('no page errors', !errors.filter(e => !/tailwind/.test(e)).length, errors.filter(e => !/tailwind/.test(e)));
await b.close();
