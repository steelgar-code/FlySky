// The verdict and the confidence: computeFlight() against a separate calculation from the rules over random
// forecasts (both modes, missing factors, ICON's layers), the planner's slots, one model alone, the card's bar.
import { routeAll } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext } from './lib/env.mjs';
const b = await launch(); const ctx = await newContext(b, { serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => { if (!/tailwind/.test(e.message)) errors.push(e.message); }); await routeAll(page, {});
await page.goto(BASE_URL);
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('flysky_last_location', JSON.stringify({ name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine', elevation: 179 })); });
await page.reload(); await page.waitForTimeout(4500);
const out = await page.evaluate(() => {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const R = state.flightRules, S = ['good', 'marginal', 'bad'], rk = { good: 0, marginal: 1, bad: 2 };
  const q = a => { a = a.filter(Number.isFinite).sort((x, y) => x - y); if (!a.length) return null; const p = (a.length - 1) / 2; return (a[Math.floor(p)] + a[Math.ceil(p)]) / 2; };
  const lv = (v, g, bd) => v === null || !Number.isFinite(v) ? null : v >= bd ? 'bad' : v >= g ? 'marginal' : 'good';
  const realLayers = cloudToAltitude, realBackup = lowCloudBackup;
  const bad = [], n = { hours: 0, slots: 0, slotOther: 0, slotWrong: 0, roundLevel: 0 };
  const T = 24, times = processed.times.slice(0, T);
  for (let run = 0; run < 400; run++) {
    const mode = state.mode = run % 2 ? 'deterministic' : 'ensemble';
    const ensCloud = mode === 'ensemble' && run % 4 === 0;   // two of the three ensembles have low cloud, ICON-EU not
    const models = mode === 'ensemble' ? [['b', 9], ['icon_eu_eps', 5], ['c', 3]] : MODES.deterministic.defaults.map(m => [m, 1]);
    const base = { precipitation: 0, wind_speed_10m: 4 + rnd() * 8, wind_gusts_10m: 5 + rnd() * 8, wind_aloft: 4 + rnd() * 9, cloud_cover_low: rnd() * 80, visibility: 2 + rnd() * 15 };
    const params = {}, lack = {};
    Object.keys(base).forEach(k => { const members = [];
      models.forEach(([m, c]) => { if ((rnd() < 0.15 && m !== models[0][0]) || (k === 'cloud_cover_low' && m === 'icon_eu_eps')) return; for (let j = 0; j < c; j++) members.push({ key: k + (j ? '_member0' + j : ''), model: m, variable: k, values: times.map(() => k === 'precipitation' ? (rnd() < 0.15 ? 1 : 0) : Math.max(0, base[k] * (0.6 + rnd() * 0.8))) }); });
      if (k === 'cloud_cover_low' && mode === 'ensemble' && !ensCloud) { params[k] = { members: [], stats: {} }; return; }
      const at = i => members.map(x => x.values[i]);
      params[k] = { members, stats: { median: times.map((_, i) => q(at(i))), chance: times.map((_, i) => at(i).filter(v => v >= 0.1).length / members.length * 100) } }; });
    const L = times.map(() => rnd() < 0.3 ? { check: rnd() < 0.5 ? 'bad' : 'marginal', state: '', base: 100, v: 55 } : null); L.forEach(x => { if (x) { x.state = x.check === 'bad' ? 'ceiling' : 'partial'; x.v = x.check === 'bad' ? 70 : 25; } });
    const B = mode === 'ensemble' ? CLOUDH_ICING_MODELS.map(model => ({ model, values: times.map(() => rnd() * 90) })) : [];
    window.cloudToAltitude = tm => L[times.indexOf(tm)]; window.lowCloudBackup = () => B;
    const f = computeFlight({ times, params });
    f.hours.forEach((h, i) => {
      n.hours++;
      const P = params, low = mode === 'ensemble' && !ensCloud ? q(B.map(x => x.values[i])) : P.cloud_cover_low.stats.median[i];
      const rain = P.precipitation.stats.chance[i], vis = P.visibility.stats.median[i], vl = v => v === null || v === undefined ? null : v < R.visBad ? 'bad' : v <= R.visGood ? 'marginal' : 'good';
      let cl = lv(low, R.cloudGood, R.cloudBad); if (L[i] && (!cl || rk[L[i].check] > rk[cl])) cl = L[i].check;
      const C = { rain: rain >= R.rainBad ? 'bad' : rain > R.rainGood ? 'marginal' : 'good', wind: lv(P.wind_speed_10m.stats.median[i], R.windGood, R.windBad), gust: lv(P.wind_gusts_10m.stats.median[i], R.windGood, R.windBad), aloft: lv(P.wind_aloft.stats.median[i], R.aloftGood, R.aloftBad), cloud: cl, vis: vl(vis) };
      const st = S[Math.max(...Object.values(C).filter(Boolean).map(x => rk[x]))];
      if (JSON.stringify(C) !== JSON.stringify(h.checks) || st !== h.status) bad.push(['check', mode, i, C, h.checks]);
      // member votes: distribution of each factor per member, own value or the others' shares
      const key = { rain: 'precipitation', wind: 'wind_speed_10m', gust: 'wind_gusts_10m', aloft: 'wind_aloft', cloud: 'cloud_cover_low', vis: 'visibility' };
      const vote = (k, m, v) => { let s = k === 'rain' ? (v >= 0.1 ? 'bad' : 'good') : k === 'vis' ? vl(v) : k === 'cloud' ? lv(v, R.cloudGood, R.cloudBad) : k === 'aloft' ? lv(v, R.aloftGood, R.aloftBad) : lv(v, R.windGood, R.windBad); if (k === 'cloud' && m === 'icon_seamless' && L[i] && rk[L[i].check] > rk[s]) s = L[i].check; return s; };
      const dist = {}; Object.keys(key).forEach(k => { const by = {}; (k === 'cloud' && mode === 'ensemble' && !ensCloud ? B.map(x => ({ model: x.model, key: k, values: x.values })) : P[key[k]].members).forEach(m => { (by[m.model] = by[m.model] || []).push(vote(k, m.model, m.values[i])); }); if (k === 'cloud' && ensCloud && L[i]) by.icon_eu_eps = [L[i].check]; const ms = Object.values(by); dist[k] = S.map(s => ms.reduce((a, v) => a + v.filter(x => x === s).length / v.length, 0) / ms.length); });
      const per = models.map(([m, c]) => { const w = [0, 0, 0]; for (let j = 0; j < c; j++) { let d = [1, 0, 0]; Object.keys(key).forEach(k => { const me = P[key[k]].members.find(x => x.model === m && x.key === key[k] + (j ? '_member0' + j : '')); const o = me ? S.map(s => +(vote(k, m, me.values[i]) === s)) : k === 'cloud' && ensCloud && m === 'icon_eu_eps' && L[i] ? S.map(s => +(L[i].check === s)) : dist[k]; const r = [0, 0, 0]; d.forEach((a, x) => o.forEach((bb, y) => { r[Math.max(x, y)] += a * bb; })); d = r; }); d.forEach((x, y) => { w[y] += x / c; }); } return w; });
      const sh = S.map((_, y) => per.reduce((a, w) => a + w[y], 0) / per.length);
      if (S.some((s, y) => Math.abs(sh[y] - h.agree.shares[s]) > 1e-9)) bad.push(['shares', mode, i, sh, h.agree.shares]);
      const a = h.agree; if (Math.abs(a.shares.good + a.shares.marginal + a.shares.bad - 1) > 1e-9) bad.push(['sum']);
      if (a && Math.abs(a.conf - Math.max(...sh)) > 1e-9) bad.push(['conf']);
      const pct = Math.round(a.conf * 100); if ((pct >= 80 ? 'high' : pct >= 60 ? 'medium' : 'low') !== a.level) n.roundLevel++;
    });
    computePlan(f.hours, 1).forEach(sl => { if (!sl.confidence) return; n.slots++; const hs = f.hours.slice(sl.start, sl.end + 1), m = S.map(s => hs.reduce((x, h) => x + h.agree.shares[s], 0) / hs.length), c = sl.confidence;
      if (Math.abs(m[rk[c.top]] - Math.max(...m)) > 1e-9 || Math.abs(c.conf - Math.max(...m)) > 1e-9) n.slotWrong++;
      if (c.top !== sl.status) n.slotOther++;
      if (/confidence/.test(confShort(c, sl.status)) !== (c.top === sl.status)) n.slotWrong++; });
  }
  { const ms = MODES.deterministic.defaults, mk = (k, v) => ({ members: ms.map(m => ({ key: k, model: m, variable: k, values: [v] })), stats: { median: [v], chance: [0] } });
    state.mode = 'deterministic'; window.cloudToAltitude = () => ({ check: 'bad', state: 'ceiling', base: 130, v: 80 }); window.lowCloudBackup = () => [];
    const h = computeFlight({ times: times.slice(0, 1), params: { precipitation: mk('precipitation', 0), wind_speed_10m: mk('wind_speed_10m', 3), wind_gusts_10m: mk('wind_gusts_10m', 4), wind_aloft: mk('wind_aloft', 4), cloud_cover_low: mk('cloud_cover_low', 10), visibility: mk('visibility', 12) } }).hours[0]; n.calmCeiling = [h.status, h.agree.shares]; }
  // one model only
  state.mode = 'deterministic'; window.cloudToAltitude = () => null; window.lowCloudBackup = () => [];
  const one = computeFlight({ times: times.slice(0, 1), params: { wind_speed_10m: { members: [{ key: 'wind_speed_10m', model: 'icon_seamless', variable: 'wind_speed_10m', values: [3] }], stats: { median: [3] } } } });
  return { bad: bad.length, first: bad.slice(0, 2), n, one: { status: one.hours[0].status, agree: one.hours[0].agree } };
});
ok(`${out.n.hours} random hours: every check, verdict and share equals a separate calculation from the rules`, out.n.hours === 9600 && !out.bad, out);
ok('confidence level by the percent shown', out.n.roundLevel === 0, out.n);
ok('slots: the group named has the largest share, "confidence" words only for the slot\'s own verdict', out.n.slots > 1000 && out.n.slotWrong === 0 && out.n.slotOther > 100, out.n);
ok('Models mode with one model: a verdict, but no confidence', out.one.status === 'good' && out.one.agree === null, out.one);
ok('only ICON sees a ceiling: not suitable, while 80 % of the models say suitable', out.n.calmCeiling[0] === 'bad' && out.n.calmCeiling[1].good === 0.8, out.n.calmCeiling);
// The card's bar: each hour split by share, under it the confidence chart, both one cell per hour.
await page.reload(); await page.waitForTimeout(4500);
const bar = await page.evaluate(() => { const H = processed.flight.hours, v = [...document.querySelectorAll('#nowStrip [data-now-verdict]')], s = [...document.querySelectorAll('#nowConf [data-conf-level]')], x = e => Math.round(e.getBoundingClientRect().left * 10);
  const shares = v.every((e, i) => { const a = H[i].agree.shares, p = (e.style.background.match(/[\d.]+(?=%)/g) || []).map(Number); return p.length >= 4 && Math.abs(p[0] - a.good * 100) < 0.01 && Math.abs(p[2] - (a.good + a.marginal) * 100) < 0.01; }), count = {}; H.forEach(h => { count[h.agree.level] = (count[h.agree.level] || 0) + 1; });
  return { shares, n: H.length, v: v.length, s: s.length, same: v.every((e, i) => e.dataset.nowVerdict === H[i].status && e.offsetHeight === 18), aligned: v.every((e, i) => Math.abs(x(e) - x(s[i])) <= 2),
    conf: s.every((e, i) => e.dataset.confLevel === H[i].agree.level && Math.abs(parseFloat(e.firstElementChild.style.height) - H[i].agree.conf * 100) < 0.06), count, shown: Object.fromEntries([...document.querySelectorAll('[data-conf-count]')].map(e => [e.dataset.confCount, Number(e.innerText.match(/\d+/)[0])])), words: document.getElementById('flightCounts').innerText + document.getElementById('flightConfCounts').innerText }; });
ok('scrubber: the shares, and the confidence chart under them, hour by hour', bar.shares && bar.v === bar.n && bar.s === bar.n && bar.same && bar.aligned && bar.conf, bar);
ok('both are named, with their hours counted', /Verdict:/.test(bar.words) && /Confidence:/.test(bar.words) && ['high', 'medium', 'low'].every(k => bar.count[k] === bar.shown[k]), bar);
const words = await page.evaluate(() => { const a = { shares: {}, conf: 0.85, top: 'bad', level: 'high' }; state.mode = 'ensemble'; return [confShort(a, 'marginal'), confShort({ ...a, top: 'marginal' }, 'marginal')]; });
ok('words beside a verdict', words[0] === '85% of members: not suitable' && words[1] === 'high confidence', words);
ok('no page errors', !errors.length, errors);
await b.close();
