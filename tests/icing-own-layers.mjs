// The icing check by DWD ICON's own cloud layers (cloud and temperature instead of humidity), in the
// forecast view and along the route of the flight time calculator: the reason with the layer and its
// liquid water, the temperature between the hours it is read for, humidity as before without the layers
// (old file format, a run over 12 h old, past the run's end). The rule itself: icing-engine.mjs.
import { routeAll } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext, testNow, pastHourChange } from './lib/env.mjs';
const b = await launch();
await pastHourChange(60000);
const KYIV = { name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine', elevation: 179 };
const EDGES = [0, 20, 64, 127, 206, 299, 407, 528, 662, 809, 967, 1137, 1318, 1510, 1713], DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxy';
const errors = [];

// The file: a run 2 h ago (hour k from now is its hour k + 2). cloud / water(k, layer) in % and steps of
// 0.02 g/m³; temp(hour of the run, layer) in °C, read every 3 h.
function tile({ cloud = () => 0, water = () => 0, temp = () => -3, age = 2, old = false } = {}) {
  const run = Math.floor(testNow() / 3600e3) * 3600e3 - age * 3600e3;
  const text = (n, f) => Array.from({ length: 52 * n }, (_, i) => DIGITS[f(Math.floor(i / n) - age, i % n)]).join('');
  const all = v => Array(100).fill(v);
  const t = Array.from({ length: 180 }, (_, i) => Math.round(temp(Math.floor(i / 10) * 3, i % 10) * 10));
  return { run: new Date(run).toISOString().slice(0, 16) + 'Z', h: all(EDGES), c: all(text(14, (k, l) => cloud(k, l) / 2)), ...(old ? {} : { q: all(text(10, water)), t: all(t) }) };
}
async function open(opts, view = 'forecast', heightM = 400) {
  const ctx = await newContext(b, { serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  const { log } = await routeAll(page, opts);
  await page.goto(BASE_URL);
  await page.evaluate(([k, view, heightM]) => {
    localStorage.clear();
    localStorage.setItem('flysky_last_location', JSON.stringify(k));
    localStorage.setItem('flysky_view', JSON.stringify(view));
    localStorage.setItem('flysky_flight_profile', JSON.stringify({ icing: true, heightM }));
  }, [KYIV, view, heightM]);
  await page.reload(); await page.waitForTimeout(4500);
  const row = async k => { await page.evaluate(k => selectHour(k), k); await page.waitForTimeout(150); return page.evaluate(() => { if (!state.icingOpen) setIcingOpen(true); return `${icingSummary(icingHour(processed.flight.hours[nowIndex()].time))} | ${document.getElementById('icingHour').innerText}`.replace(/\s*\n\s*/g, ' | '); }); };
  return { ctx, page, log, row };
}
const cloudAt9 = (k, l) => (k >= 9 && k < 12 && l === 5 ? 80 : 0);

// ---- Forecast view (the mock: both models humid at 380–590 m for k 0–2, only ICON for k 3–5, dry at 9)
{
  const { ctx, page, log, row } = await open({ dwdTile: () => tile({ cloud: cloudAt9, water: (k, l) => (cloudAt9(k, l) ? 6 : 0), temp: (h, l) => (l === 5 && h === 12 ? -4 : l === 5 ? -1 : -3) }) });
  ok('the file is asked for with the cloud block closed, once', (log.dwdReq || []).join() === '50_30', log.dwdReq);
  let r = await row(0);
  ok('humid, no cloud: ICON does not make it red, UK Met Office does', /Potential icing at 400 m \(−4\.0 °C, RH 96 %\) · UK Met Office only/.test(r), r);
  r = await row(3);
  ok('humid in ICON only, no cloud: marginal', /Marginal.* at 400 m \(−4\.0 °C, RH 96 %\) · DWD ICON only/.test(r), r);
  r = await row(9);
  ok('cloud in ICON\'s layer, dry by humidity: red, with the layer, its temperature between two read hours and the liquid water', /Potential icing: cloud 80 % at 300–410 m \(−3\.0 °C, liquid water confirmed by the model: 0\.12 g\/m³\) · DWD ICON only/.test(r) && /layer ~300–410 m \(−3\.0 °C\)/.test(r), r);
  const cell = await page.evaluate(() => { if (!state.icingOpen) document.getElementById('btnIcing').click(); return [...document.querySelectorAll('[data-icing-cell][data-icing-hour="9"]')].map(c => c.dataset.tip).filter(x => /☁ 80 %/.test(x)); });
  await page.selectOption('#langSelect', 'en'); const tab = (await row(9)).replace(/(\s*\|\s*)+/g, ' | ');
  ok('the hour\'s table: ICON\'s cloud and temperature in the cruise cell, its liquid water under the cells', /≈ 120 min \| cloud 80 % \| −\d\.\d °C/.test(tab) && /liquid water confirmed by the model: 0\.12 g\/m³/.test(tab), tab);
  ok('the profile shows ICON\'s cloud', cell.length >= 1 && /Potential icing/.test(cell[0]), cell);
  for (const [lang, re] of [['uk', /хмарність 80 % на 300–410 м \(−3,0 °C, модель підтверджує рідку воду: 0,12 г\/м³\)/], ['pt-BR', /nuvens 80 % a 300–410 m \(−3,0 °C, água líquida confirmada pelo modelo: 0,12 g\/m³\)/]]) {
    await page.selectOption('#langSelect', lang); await page.waitForTimeout(500);
    r = await row(9); ok(`${lang}: the reason`, re.test(r), r);
  }
  await ctx.close();
}
// ---- Liquid water: close to icing just above 0 °C, no data said, zero not mentioned; on the climb
{
  const at = (l, v) => (k, x) => (x === l ? v : 0);
  const cases = [
    ['+0.4 °C with liquid water: marginal, close to icing', { cloud: at(5, 90), water: at(5, 10), temp: () => 0.4 }, /Marginal.*: cloud 90 % at 300–410 m \(\+0\.4 °C, liquid water 0\.20 g\/m³\), close to icing · DWD ICON only/],
    ['no data on liquid water: red all the same, and said', { cloud: at(5, 70), noWater: true, temp: () => -2 }, /Potential icing: cloud 70 % at 300–410 m \(−2\.0 °C, liquid water: no data\) · DWD ICON only/],
    ['no liquid water: red, not mentioned', { cloud: at(5, 70), temp: () => -2 }, /Potential icing: cloud 70 % at 300–410 m \(−2\.0 °C\) · DWD ICON only/],
    ['little cloud with liquid water: red', { cloud: at(5, 20), water: at(5, 2), temp: () => -2 }, /Potential icing: cloud 20 % at 300–410 m \(−2\.0 °C, liquid water confirmed by the model: 0\.04 g\/m³\)/],
    ['a layer on the climb only: its liquid water said', { cloud: at(3, 90), water: at(3, 10), temp: () => -2 }, /on the climb or descent only.*\(130–210 m\).*, liquid water confirmed by the model · DWD ICON only/]
  ];
  for (const [name, o, re] of cases) {
    const { ctx, row } = await open({ dwdTile: () => { const f = tile(o); if (o.noWater) delete f.q; return f; }, icing: () => ({}) });
    const r = await row(9);
    ok(name, re.test(r), r);
    await ctx.close();
  }
}
// ---- Without usable layers: humidity, as before
for (const [name, body] of [['a file of the old format', () => tile({ old: true })], ['a run over 12 h old', () => tile({ age: 13 })]]) {
  const { ctx, row } = await open({ dwdTile: body });
  const r = await row(3);
  ok(`${name}: by humidity`, /Potential icing at 400 m \(−4\.0 °C, RH 96 %\) · DWD ICON only/.test(r), r);
  await ctx.close();
}
// ---- Along the route: A at Kyiv, B 40 km east; ICON's cloud at 300–410 m everywhere, dry air
{
  const { ctx, page, log } = await open({ dwdTile: () => tile({ cloud: (k, l) => (l === 5 ? 70 : 0), temp: () => -2 }), icing: () => ({}) }, 'map');
  await page.click('#mapRouteBtn'); await page.waitForTimeout(400);
  await page.evaluate(() => FlySkyMap._internals.R.map.setView([50.45, 31.083], FlySkyMap._internals.R.map.getZoom(), { animate: false }));
  await page.waitForTimeout(4000);
  await page.click('[data-route-ice]'); await page.waitForTimeout(300);
  const t = (await page.locator('#mapRouteIce').innerText()).replace(/\n/g, ' | ');
  ok('route: red by ICON\'s layers out, back and on the climb, with the layer', /^Potential icing: climb, out, back, descent · 1 of 2 models/.test(t) && /Out 0–40 km from A, cloud 70 % at 300–410 m \(−2\.0 °C\) · DWD ICON only/i.test(t) && /Back 0–40 km from A/i.test(t) && /Climb ≈ \d(\.\d)? min in potential icing \(300–400 m\) · DWD ICON only/i.test(t), t);
  ok('route: the files of the squares it crosses, each once', [...log.dwdReq].sort().join() === '50_30,50_31', log.dwdReq);
  await ctx.close();
}
ok('no page errors', !errors.filter(e => !/tailwind/.test(e)).length, errors);
await b.close();
