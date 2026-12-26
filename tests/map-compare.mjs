// Crosshair readout, satellite vs models: every selected model is counted, green / amber only by a
// majority, never with a low satellite quality; light rain, low cloud, missing data, units, languages.
import { routeAll } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext } from './lib/env.mjs';
const b = await launch();
// Day microphysics (the test time is 10:30 UTC): the colour key's fog / low cloud and sea.
const LOW = [180, 216, 120], CLEAR = [93, 158, 186];
const errors = [];
// rain / cloud: one value per model (in the order of the models in use), or (time) → value.
async function read({ rain, cloud, props = { Instantaneous_rain_rate: 0, Quality_index: 80 }, dry = true, rgb = LOW, lang = 'en', set = {}, n = 8 }) {
  const ctx = await newContext(b, { serviceWorkers: 'block', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  let ids = null;
  const opts = { rainProps: props, rainDry: dry, dayRgb: rgb, pointValue: (v, time, id) => {
    if (!id || !ids) return undefined; const list = v === 'precipitation' ? rain : v === 'cloud_cover_low' ? cloud : null; if (!list) return undefined;
    const x = list[ids.indexOf(id)]; return typeof x === 'function' ? x(time) : x; } };
  await routeAll(page, opts);
  page.on('request', r => { const u = new URL(r.url()); if (u.searchParams.get('past_days') && u.searchParams.get('models')) ids = u.searchParams.get('models').split(','); });
  await page.goto(BASE_URL);
  await page.evaluate(([lang, set, n]) => { const s = (k, v) => localStorage.setItem(k, JSON.stringify(v)); s('flysky_last_location', { name: 'Lviv', latitude: 49.84, longitude: 24.03, country: 'Ukraine' }); s('flysky_view', 'map'); s('flysky_map_settings', { product: 'dayMicro', productAt: Date.now() }); localStorage.setItem('flysky_lang', lang); state.modelsByMode.deterministic = MODES.deterministic.models.map(m => m.id).slice(0, n); saveSettings(); Object.entries(set).forEach(([k, v]) => s(k, v)); }, [lang, set, n]);
  await page.reload(); await page.waitForFunction(() => document.querySelector('[data-vs]'), null, { timeout: 9000 }).catch(() => {});
  await page.waitForTimeout(300);
  const out = await page.evaluate(() => { const o = { n: state.modelsByMode.deterministic.length, over: document.getElementById('mapProbe').scrollWidth > document.getElementById('mapProbe').clientWidth + 1 }; document.querySelectorAll('[data-vs]').forEach(e => { o[e.dataset.vs] = { v: e.dataset.vsVerdict, t: e.innerText.replace(/\s+/g, ' ').trim(), green: !!e.querySelector('.text-emerald-300'), amber: !!e.querySelector('.text-amber-300') }; }); return o; });
  await ctx.close(); return out;
}
const eight = (...a) => a;
const cases = [
  ['the owner\'s case: 2 without rain, 6 with light rain, quality 17%', { rain: eight(0.1, 0, 0.2, 0, 0.4, 0.3, 0.6, 0.85), props: { Instantaneous_rain_rate: 0, Quality_index: 17 } },
    o => o.rain.v === 'differ' && !o.rain.green && !o.rain.amber && /^satellite: no rain seen, low quality · models differ · no rain: 2 of 8 \(.+, .+\) · light rain: 6 \(0\.1–0\.9 mm\)$/.test(o.rain.t) && !o.over],
  ['the same with a good quality: still not green', { rain: eight(0.1, 0, 0.2, 0, 0.4, 0.3, 0.6, 0.85) }, o => o.rain.v === 'differ' && !o.rain.green && /no rain within 15 km · models differ/.test(o.rain.t)],
  ['all dry', { rain: Array(8).fill(0) }, o => o.rain.v === 'all' && o.rain.green && o.rain.t === 'satellite: no rain within 15 km · all 8 models agree'],
  ['all dry, low quality: counted, not green', { rain: Array(8).fill(0), props: { Instantaneous_rain_rate: 0, Quality_index: 29 } }, o => o.rain.v === '' && !o.rain.green && /low quality · no rain: 8 of 8$/.test(o.rain.t)],
  ['quality 30% counts', { rain: Array(8).fill(0), props: { Instantaneous_rain_rate: 0, Quality_index: 30 } }, o => o.rain.v === 'all'],
  ['5 of 8 dry: most agree', { rain: eight(0, 0, 0, 0, 0, 0.3, 0.3, 2) }, o => o.rain.v === 'most' && o.rain.green && /most models agree · no rain: 5 of 8 · light rain: 2 \(.+ 0\.3 mm\) · rain: 1 \(.+ 2\.0 mm\)/.test(o.rain.t)],
  ['4 of 8 dry: no majority', { rain: eight(0, 0, 0, 0, 0.3, 0.3, 0.3, 2) }, o => o.rain.v === 'differ'],
  ['5 of 8 with 1 mm or more, satellite dry: most disagree', { rain: eight(0, 0, 0, 1, 1.5, 2, 3, 4) }, o => o.rain.v === 'not' && o.rain.amber && /most models disagree · no rain: 3 of 8 · rain: 5 \(1\.0–4\.0 mm\)/.test(o.rain.t)],
  ['all light rain, satellite dry: no verdict', { rain: Array(8).fill(0.2) }, o => o.rain.v === '' && /15 km · light rain: 8 of 8 \(0\.2 mm\)$/.test(o.rain.t)],
  ['rain near by: light rain and rain both agree', { rain: eight(0, 0, 0.1, 0.2, 0.3, 1, 2, 3), props: { Instantaneous_rain_rate: 1.2, Quality_index: 80 }, dry: false }, o => o.rain.v === 'most' && /rain within 10 km · most models agree · no rain: 2 of 8/.test(o.rain.t)],
  ['rain near by, most models dry', { rain: eight(0, 0, 0, 0, 0, 0, 2, 3), props: { Instantaneous_rain_rate: 1.2, Quality_index: 80 }, dry: false }, o => o.rain.v === 'not' && o.rain.amber],
  ['rain near by, low quality', { rain: Array(8).fill(2), props: { Instantaneous_rain_rate: 1.2, Quality_index: 12 }, dry: false }, o => o.rain.v === '' && !o.rain.green && /rain within 10 km, low quality · rain: 8 of 8/.test(o.rain.t)],
  ['a model without data is counted as such, not as agreeing', { rain: eight(0, 0, 0, 0, 0, 0, 0, null) }, o => o.rain.v === 'most' && /no rain: 7 of 8 · no data: 1 \(/.test(o.rain.t)],
  ['no data at all: no line', { rain: Array(8).fill(null) }, o => !o.rain && !!o.cloud],
  ['one model: its group, no majority wording', { rain: [0], n: 1 }, o => o.n === 1 && !/models|most/.test(o.rain.t) && /15 km · no rain: 1 of 1$/.test(o.rain.t)],
  ['low cloud on the image: in-between models are counted', { cloud: eight(10, 20, 45, 50, 59, 60, 80, 100) }, o => o.cloud.v === 'differ' && /likely fog \/ low cloud · models differ · cloud <30%: 2 of 8 \(.+\) · 30–59%: 3 · ≥60%: 3$/.test(o.cloud.t)],
  ['low cloud: most agree', { cloud: eight(10, 45, 70, 80, 90, 60, 80, 100) }, o => o.cloud.v === 'most' && o.cloud.green && /≥60%: 6/.test(o.cloud.t)],
  ['low cloud: most disagree', { cloud: eight(10, 0, 0, 5, 29, 60, 80, 100) }, o => o.cloud.v === 'not' && o.cloud.amber],
  ['no low cloud on the image: little cloud agrees, much disagrees', { rgb: CLEAR, cloud: eight(0, 5, 10, 20, 25, 45, 80, 100) }, o => o.cloud.v === 'most' && /satellite: no low cloud · most models agree · cloud <30%: 5 of 8 · 30–59%: 1 \(.+\) · ≥60%: 2/.test(o.cloud.t)],
  ['no low cloud on the image, most models have much', { rgb: CLEAR, cloud: eight(0, 5, 45, 70, 80, 90, 100, 100) }, o => o.cloud.v === 'not' && o.cloud.amber],
  ['rain an hour later counts, two hours later does not', { rain: eight(...Array(7).fill(0), t => ({ 10: 0, 11: 0, 12: 0.5 })[+t.slice(11, 13)] ?? 5) }, o => /no rain: 7 of 8 · light rain: 1 \(.+ 0\.5 mm\)/.test(o.rain.t)],
  ['inches', { rain: eight(0, 0, 0, 0, 12.7, 12.7, 25.4, 25.4), set: { flysky_precip_unit: 'inch' } }, o => /rain: 4 \(0\.50–1\.00 in\)/.test(o.rain.t)],
  ['Ukrainian', { rain: eight(0, 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.9), props: { Instantaneous_rain_rate: 0, Quality_index: 17 }, lang: 'uk' }, o => /^супутник: опадів не видно, низька якість · моделі розходяться · без опадів: 2 з 8 \(.+\) · слабкі опади: 6 \(0,1–0,9 mm\)$/.test(o.rain.t) && !o.over],
  ['Portuguese', { rain: Array(8).fill(0), lang: 'pt-BR' }, o => /todos os 8 modelos concordam/.test(o.rain.t)]
];
// Side by side, five at a time: each case has its own page and mock.
const res = []; let next = 0;
await Promise.all(Array.from({ length: 5 }, async () => { while (next < cases.length) { const i = next++; res[i] = await read(cases[i][1]); } }));
cases.forEach(([name, , test], i) => { let pass = false; try { pass = !!test(res[i]); } catch (e) { /* a missing line */ } ok(name, pass, res[i]); });
ok('nothing wider than the phone\'s card', res.every(o => !o.over));
ok('no page errors', !errors.filter(e => !/tailwind/.test(e)).length, errors);
await b.close();
