// "?city=" in the address: the most populated place of that name opens instead of the last one, with
// nothing asked for the last place; the languages asked; the parameter removed; not found and failures.
import { routeAll } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext } from './lib/env.mjs';
const b = await launch();
const P = (name, latitude, longitude, population, admin1 = '') => ({ id: latitude * 1000, name, latitude, longitude, population, admin1, country: 'Ukraine', country_code: 'UA', elevation: 60 });
const DATA = {
  'Zaporizhzhya|en': [P('Zaporizhzhya', 47.15, 35.74, 1073), P('Zaporizhzhya', 47.85, 35.12, 710052, 'Zaporizhzhia Oblast'), P('Zaporizhzhya-Live', 47.87, 35.21, 9e6)],
  'Zaporizhzhia|uk': [P('Zaporizhzhia', 47.6, 33.4, 203)],
  'Запоріжжя|uk': [P('Запоріжжя', 47.85, 35.12, 710052)], 'Запорожье|ru': [P('Запорожье', 47.85, 35.12, 710052)],
  'Sao Paulo|en': [P('São Paulo', -23.55, -46.64, 12400232), P('Sao Paulo de Olivenca', -3.4, -68.9, 2e7)], 'Köln|en': [P('Cologne', 50.93, 6.95, 963395)]
};
const errors = [];
let fail = false;
async function open(search, saved = true) {
  const ctx = await newContext(b, { serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  const asked = []; page.on('request', r => { if (/ensemble-api/.test(r.url())) asked.push(new URL(r.url()).searchParams.get('latitude')); });
  const { log } = await routeAll(page, { places: (n, l) => (fail ? null : DATA[`${n}|${l}`] || []) });
  if (saved) await ctx.addInitScript(() => { if (!localStorage.getItem('flysky_last_location')) localStorage.setItem('flysky_last_location', JSON.stringify({ name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine' })); });
  await page.goto(BASE_URL + search); await page.waitForTimeout(3500);
  const see = () => page.evaluate(() => ({ name: state.location && state.location.name, lat: state.location && state.location.latitude, saved: (JSON.parse(localStorage.getItem('flysky_last_location')) || {}).name, url: location.search + location.hash, toast: document.getElementById('toastContainer').innerText.trim(), hours: processed ? processed.flight.hours.length : 0, loading: state.loading }));
  return { ctx, page, asked, geo: () => log.geoReq || [], see };
}
{
  const x = await open('?city=Zaporizhzhya&x=1#a'); let s = await x.see();
  ok('the most populated place of exactly that name opens and is kept, with its forecast', s.name === 'Zaporizhzhya' && s.lat === 47.85 && s.saved === 'Zaporizhzhya' && s.hours === 24 && !s.toast && !s.loading, s);
  ok('nothing asked for the last place', x.asked.length >= 1 && x.asked.every(l => Math.abs(l - 47.85) < 0.01), x.asked);
  ok('looked up in English only; the parameter removed, the rest of the address kept', x.geo().join() === 'Zaporizhzhya|en' && s.url === '?x=1#a', [x.geo(), s.url]);
  await x.page.evaluate(() => selectLocation({ name: 'Lviv', latitude: 49.84, longitude: 24.02, country: 'Ukraine' }));
  await x.page.reload(); await x.page.waitForTimeout(2500); s = await x.see();
  ok('a place picked later survives a reload', s.name === 'Lviv' && x.geo().length === 1, s);
  await x.ctx.close();
}
for (const [q, name, geo] of [['Запоріжжя', 'Запоріжжя', 'Запоріжжя|uk'], ['Запорожье', 'Запорожье', 'Запорожье|uk,Запорожье|ru'], ['Sao+Paulo', 'São Paulo', 'Sao Paulo|en'], ['Köln', 'Cologne', 'Köln|en']]) {
  const x = await open('?city=' + (q.includes('+') ? q : encodeURIComponent(q)), false), s = await x.see();
  ok(`${q}, without a last place`, s.name === name && x.geo().join() === geo && s.hours === 24, { s, geo: x.geo() });
  await x.ctx.close();
}
{
  let x = await open('?city=Zaporizhzhia'), s = await x.see();
  ok('not found: the last place stays, said; never the village the Ukrainian search has', s.name === 'Kyiv' && s.hours === 24 && s.toast === 'No places found: Zaporizhzhia' && s.url === '' && x.geo().join() === 'Zaporizhzhia|en', { s, geo: x.geo() });
  await x.ctx.close();
  fail = true; x = await open('?city=Zaporizhzhya'); s = await x.see(); fail = false;
  ok('the search fails: the last place, said, and the parameter stays for a reload', s.name === 'Kyiv' && s.hours === 24 && s.toast === 'Location search failed: Zaporizhzhya' && s.url === '?city=Zaporizhzhya', s);
  await x.ctx.close();
  x = await open('?city='); s = await x.see();
  ok('an empty parameter: as without it', s.name === 'Kyiv' && !s.toast && !x.geo().length, s);
  await x.ctx.close();
}
ok('no page errors', !errors.filter(e => !/tailwind/.test(e)).length, errors);
await b.close();
