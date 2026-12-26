// Low clouds in the flight verdict: DWD ICON's own layers from the ground to the flight altitude make
// the check stricter (a ceiling: not suitable, partial cloud: at least uncertain), never milder; in
// Ensemble mode the check itself comes from the icing check's models. The tile, the reason, the legend,
// the confidence (ICON's layers are ICON's vote only), the planner, without icing, old run, languages.
import { routeAll } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext, testNow, pastHourChange } from './lib/env.mjs';
const b = await launch();
await pastHourChange(75000);
const KYIV = { name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine', elevation: 179 };
const EDGES = [0, 20, 64, 127, 206, 299, 407, 528, 662, 809, 967, 1137, 1318, 1510, 1713], DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxy';
const errors = [];
// cover(k, layer) in %, k = hours from now; the run is `age` hours old and 52 h long.
function tile(cover, age = 2) {
  const run = Math.floor(testNow() / 3600e3) * 3600e3 - age * 3600e3;
  const c = Array.from({ length: 52 * 14 }, (_, i) => DIGITS[cover(Math.floor(i / 14) - age, i % 14) / 2]).join('');
  return { run: new Date(run).toISOString().slice(0, 16) + 'Z', h: Array(100).fill(EDGES), c: Array(100).fill(c) };
}
// k 0: ceiling at 130 m; 1: partial; 2: cloud only above 600 m; 3: 8 %; 4: ceiling in the layer of the flight
// altitude (528–662 m); 5: two thin layers that make a ceiling together; 6: fog; later: none.
const COVER = { 0: { 3: 80 }, 1: { 4: 20 }, 2: { 9: 100 }, 3: { 3: 8 }, 4: { 7: 90 }, 5: { 1: 40, 7: 40 }, 6: { 0: 100 } };
const cover = (k, l) => (COVER[k] && COVER[k][l]) || 0;
async function open(opts, { mode = 'ensemble', icing = true, heightM = 600, window = 24, loc = KYIV } = {}) {
  const ctx = await newContext(b, { serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  const { log } = await routeAll(page, { icing: () => ({}), ...opts });
  await page.goto(BASE_URL);
  await page.evaluate(([k, mode, icing, heightM, window]) => {
    localStorage.clear();
    const set = (n, v) => localStorage.setItem(n, JSON.stringify(v));
    set('flysky_last_location', k); set('flysky_mode', mode); set('flysky_window', window); set('flysky_flight_profile', { icing, heightM });
    // Everything but low clouds always suitable.
    set('flysky_flight_rules', { rainGood: 99, rainBad: 100, windGood: 90, windBad: 99, aloftGood: 90, aloftBad: 99, visGood: 0.002, visBad: 0.001 });
  }, [loc, mode, icing, heightM, window]);
  await page.reload(); await page.waitForTimeout(4500);
  const hour = async k => { await page.evaluate(k => selectHour(k), k); await page.waitForTimeout(100); return page.evaluate(k => {
    const h = processed.flight.hours[k], tile = document.querySelector('#nowMain [data-goto-chart="cloud_cover_low"]');
    const plain = s => s.replace(/\u00a0/g, ' ');
    return { check: h.checks.cloud || null, status: h.status, low: h.lowCloud, shares: h.agree && h.agree.shares, tile: tile.innerText.replace(/\s*\n\s*/g, ' '), tip: plain(tile.title), main: plain(document.getElementById('nowMain').innerText).replace(/\s*\n\s*/g, ' | ') };
  }, k); };
  const legend = () => page.evaluate(() => document.getElementById('flightLegend').innerText.replace(/\u00a0/g, ' '));
  return { ctx, page, log, hour, legend };
}
const near = (a, b) => Math.abs(a - b) < 0.001;

// ---- Ensemble mode (the mock's icing data: ICON and UK Met Office 20 % low cloud)
{
  const { ctx, page, log, hour, legend } = await open({ dwdTile: () => tile(cover) }, { window: 72 });
  let h = await hour(0);
  ok('ceiling below the altitude: not suitable, the reason and the tile say so', h.check === 'bad' && h.status === 'bad' && /Limited by cloud ceiling ~130 m, flight altitude 600 m \(DWD ICON\)/.test(h.main) && /^~130 m Cloud ceiling/.test(h.tile) && /cloud ceiling ~130 m/.test(h.tip), h);
  ok('confidence: ICON\'s layers are one of the two models\' votes; the tie is told by the hour\'s verdict', near(h.shares.bad, 0.5) && near(h.shares.good, 0.5) && /50% of members: not suitable/.test(h.main), h);
  h = await hour(1);
  ok('partial cloud below it: uncertain, with the cover to the altitude', h.check === 'marginal' && h.status === 'marginal' && /Limited by cloud from the ground to 600 m: 20% \(DWD ICON\)/.test(h.main) && /^20% Low cloud/.test(h.tile), h);
  h = await hour(2);
  ok('cloud only above the altitude: nothing added, the 20 % low cloud decides', h.check === 'good' && h.low.v === 20 && /^20% Low cloud/.test(h.tile), h);
  h = await hour(3); ok('under 10 %: nothing added', h.check === 'good', h);
  h = await hour(4); ok('a ceiling in the altitude\'s own layer counts', h.check === 'bad' && /ceiling ~530 m/.test(h.main), h);
  h = await hour(5); ok('thin layers added up make a ceiling, at the layer that completes it', h.check === 'bad' && /ceiling ~530 m/.test(h.main), h);
  h = await hour(6); ok('fog: the ceiling at the ground', h.check === 'bad' && /ceiling ~0 m \(fog\)/.test(h.main) && /^~0 m/.test(h.tile), h);
  h = await hour(60); ok('past the run\'s end: the low cloud alone', h.check === 'good' && h.low.v === 20, h);
  const L = await legend();
  ok('legend: where low clouds come from, the layers\' rule, nothing missing', /Low clouds here are from DWD ICON \+ UK Met Office/.test(L) && new RegExp(`layers from the ground to 600 m, until (${[1, 2].map(d => new Date(testNow() + (d * 24 + 2) * 3600e3).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })).join('|')})[^:]*\\d\\d:00: from 50% \\(a ceiling\\) not suitable`).test(L) && !/Not included/.test(L), L);
  ok('the file asked once', (log.dwdReq || []).length === 1, log.dwdReq);
  const d = await page.evaluate(() => { const f = FLIGHT_FACTORS.find(x => x.key === 'cloud'), e = document.createElement('div'); e.innerHTML = factorDetailHtml(f, 0); return e.innerText.replace(/\s+/g, ' '); });
  ok('breakdown: the low cloud with its models, and the ceiling', /Low Cloud Cover \(DWD ICON \+ UK Met Office\): 20%/.test(d) && /cloud ceiling ~130 m/.test(d), d);
  const plan = await page.evaluate(() => { const s = computePlan(processed.flight.hours, 1); return s.slice(0, 2).map(x => [x.start, x.status, planReasonText(x)]); });
  ok('planner: starts after the ceiling, partial cloud named', plan[0][0] === 1 && plan[0][1] === 'marginal' && /low clouds up to 20%/.test(plan[0][2]) && plan[1][1] === 'good', plan);
  await page.evaluate(() => setFlightProfile({ heightM: 120 })); await page.waitForTimeout(1500);
  h = await hour(0); ok('a lower altitude, under the cloud: the ceiling no longer counts', h.check === 'good', h);
  await page.evaluate(() => setFlightProfile({ heightM: 600 })); await page.waitForTimeout(1500);
  for (const [lang, re, tileRe] of [['uk', /нижня межа хмар ~130 м, висота польоту 600 м \(DWD ICON\)/, /^~130 м Нижня межа хмар/], ['pt-BR', /teto de nuvens ~130 m, altitude de voo 600 m \(DWD ICON\)/, /^~130 m Teto de nuvens/]]) {
    await page.selectOption('#langSelect', lang); await page.waitForTimeout(500);
    h = await hour(0); ok(`${lang}: the reason and the tile`, re.test(h.main) && tileRe.test(h.tile), h);
  }
  await ctx.close();
}
// ---- As the live ensembles are: AIFS and WeatherNext 2 have low cloud, ICON-EU and IFS do not
{
  const { ctx, page, hour, legend } = await open({ dwdTile: () => tile(cover), ensembleCloud: { ecmwf_aifs025: 10, google_weathernext2_ensemble: 80 } });
  const votes = () => page.evaluate(() => { const o = {}; processed.flight.hours[nowIndex()].agree.models.forEach(m => { o[m.model] = m.share; }); return o; });
  let h = await hour(0), v = await votes(), L = await legend();
  ok('low cloud from the ensembles\' own members, no other source named, nothing missing', h.low.v === 45 && !/Low clouds here are from/.test(L) && !/Not included/.test(L), { h, L: L.slice(-300) });
  ok('ceiling: ICON-EU votes by its layers, AIFS and WeatherNext 2 by their own, IFS as the three see it', h.check === 'bad' && /ceiling ~130 m/.test(h.main) && near(v.icon_eu_eps, 1) && near(v.google_weathernext2_ensemble, 1) && near(v.ecmwf_aifs025, 0) && near(v.ecmwf_ifs_europe_ensemble, 2 / 3) && near(h.shares.bad, 2 / 3), { v, shares: h.shares });
  h = await hour(6 + 2);
  ok('no cloud in ICON\'s layers: ICON-EU takes it as the others see it', h.check === 'marginal' && near(h.shares.bad, 0.5) && near(h.shares.good, 0.5), h);
  await ctx.close();
}
// ---- Only stricter: 100 % low cloud stays not suitable with ICON clear below the altitude; missing data
{
  const { ctx, hour } = await open({ dwdTile: () => tile(cover), icingSfc: m => ({ cloud_cover_low: m === 'icon_seamless' ? 100 : 60 }) });
  const h = await hour(2);
  ok('never milder: 80 % low cloud, all above the altitude, is still not suitable', h.check === 'bad' && h.low.v === 80 && /^80% Low cloud/.test(h.tile) && /low clouds 80%/.test(h.main), h);
  await ctx.close();
}
{
  const { ctx, page, log, hour, legend } = await open({ dwdTile: () => tile(cover) }, { icing: false });
  let h = await hour(0);
  ok('icing indicator off: ICON\'s layers still count, no icing request', h.check === 'bad' && (log.icingReq || []).length === 0 && (log.dwdReq || []).length === 1, h);
  h = await hour(3);
  ok('…without cloud there: no check, no value, and the card says so', h.check === null && /^– Low cloud/.test(h.tile) && /What was checked is within your limits\. Not checked: Low cloud\./.test(h.main), h);
  const L = await legend(); ok('…and the legend says it is missing in some hours', /Not included \(no data\): low clouds \(in some hours\)/.test(L), L);
  await ctx.close();
}
for (const [name, body] of [['no file for the place', null], ['a run over 12 h old', () => tile((k, l) => (l === 3 ? 100 : 0), 13)]]) {
  const { ctx, hour, legend } = await open({ dwdTile: body });
  const h = await hour(0);
  ok(`${name}: the low cloud alone`, h.check === 'good' && h.low.v === 20 && !/layers from the ground/.test(await legend()), h);
  ok(`${name}: said on the card and in the legend`, (body ? /Not checked: DWD ICON's cloud layers \(the last run is 13 h old\)/ : /Not checked: DWD ICON's cloud layers \(could not be read\)/).test(h.main) && !/Everything is within/.test(h.main) && /Not used for low clouds: DWD ICON's cloud layers/.test(await legend()), h.main);
  await ctx.close();
}
// ---- Models mode: the forecast's own low cloud, made stricter; ICON's vote only
{
  const { ctx, page, hour, legend } = await open({ dwdTile: () => tile((k, l) => (k === 0 && l === 3 ? 100 : 0)) }, { mode: 'deterministic' });
  const h = await hour(0), v = await page.evaluate(() => ({ shares: processed.flight.hours[0].agree.shares, icon: processed.flight.hours[0].agree.models.find(m => m.model === 'icon_seamless'), n: processed.flight.hours[0].agree.models.length, top: processed.flight.hours[0].agree.top, median: processed.params.cloud_cover_low.stats.median[0] }));
  ok('ceiling: not suitable by ICON\'s layers, the median beside it', h.check === 'bad' && h.status === 'bad' && h.low.v === v.median && /ceiling ~130 m/.test(h.main), { h, v });
  ok('confidence: at least ICON says not suitable, not all because of it', v.shares.bad >= 1 / v.n - 0.001 && (h.low.check === 'bad' || v.shares.bad < 1), v);
  ok('legend: no other source named', !/Low clouds here are from/.test(await legend()));
  await ctx.close();
}
// ---- Clear sky with a fresh run: the rule is still named, nothing "not checked"; outside the region: neither
for (const [name, loc, re] of [['clear sky', KYIV, /Low clouds are also checked by DWD ICON's layers/], ['outside the region', { ...KYIV, latitude: 40.4, longitude: -3.7 }, null]]) {
  const { ctx, hour, legend } = await open({ dwdTile: () => tile(() => 0) }, { loc });
  const h = await hour(0), L = await legend();
  ok(`${name}: ${re ? 'the layers are named in the legend' : 'no word of the layers'}`, /Everything is within your limits/.test(h.main) && (re ? re.test(L) : !/DWD ICON's/.test(L)), { L: L.slice(-300), main: h.main.slice(0, 200) });
  await ctx.close();
}
ok('no page errors', !errors.filter(e => !/tailwind/.test(e)).length, errors);
await b.close();
