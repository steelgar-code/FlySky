// The map's time bar: two large arrows over the newest images, the 3 before it loaded by themselves,
// the full history (slider, play, speed, 6 / 12 h) behind the film button.
import { routeAll } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext } from './lib/env.mjs';
const b = await launch();
const errors = [];
async function open({ size = [390, 844], lang = 'en', saver = false, delay = 0, map = {} } = {}) {
  const ctx = await newContext(b, { serviceWorkers: 'block', viewport: { width: size[0], height: size[1] }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); page.on('pageerror', e => { if (!/tailwind/.test(e.message)) errors.push(e.message); });
  if (saver) await ctx.addInitScript(() => Object.defineProperty(navigator, 'connection', { get: () => ({ saveData: true }) }));
  const { log } = await routeAll(page, { wmsDelay: delay });
  await page.goto(BASE_URL);
  await page.evaluate(([lang, map]) => { const s = (k, v) => localStorage.setItem(k, JSON.stringify(v)); s('flysky_last_location', { name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine' }); s('flysky_view', 'map'); s('flysky_map_settings', { product: 'fog', productAt: Date.now(), wind: { on: false }, ...map }); localStorage.setItem('flysky_lang', lang); }, [lang, map]);
  await page.reload(); await page.waitForFunction(() => window.FlySkyMap && FlySkyMap._internals.R.frames.length > 5, null, { timeout: 20000 });
  const see = () => page.evaluate(() => { const { R, cache } = FlySkyMap._internals, $ = s => document.querySelector('#mapBar ' + s), box = s => { const e = $(s); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
    return { i: R.index - R.frames.length + 1, n: R.frames.length, time: $('#mapTime').textContent, line: $('#mapProgress').innerText.trim(), ticks: [...document.querySelectorAll('#mapTicks span')].map(x => x.hasAttribute('data-current') ? 'X' : '-').join(''),
      prev: !$('[data-map-prev]').disabled, next: !$('[data-map-next]').disabled, hist: !!$('#mapSlider'), play: !!$('[data-map-play]'), ok: R.frames.map((f, k) => (cache.get(f.key) || {}).status === 'ok' ? k - R.frames.length + 1 : null).filter(x => x !== null).join(),
      shown: (cache.get(R.frames[R.index].key) || {}).status, sizePrev: box('[data-map-prev]'), sizeNext: box('[data-map-next]'), sizeHist: box('[data-map-hist]'), playing: R.playing }; });
  const fog = () => log.getmap.filter(g => /rgb_fog/.test(g.layer) && g.w > 200).length;
  const tap = async (s, ms = 150) => { await page.click(`#mapBar ${s}`); await page.waitForTimeout(ms); };
  return { ctx, page, see, fog, tap, log };
}
const main = async () => {
  const x = await open(); await x.page.waitForTimeout(2500);
  let s = await x.see();
  ok('opens with two arrows, no slider or play', !s.hist && !s.play && s.i === 0, s);
  ok('time and "newest"; 4 ticks, the last one shown', /^\d\d:\d\d$/.test(s.time) && /^newest · \d+ min old$/.test(s.line) && s.ticks === '---X', s);
  ok('arrows are large (at least 80 × 56 on a 390 px phone)', s.sizePrev[0] >= 80 && s.sizePrev[1] >= 56 && s.sizeNext.join() === s.sizePrev.join(), [s.sizePrev, s.sizeHist]);
  ok('the newest and the 3 before it are loaded, no more', s.ok === '-3,-2,-1,0' && x.fog() === 4, [s.ok, x.fog()]);
  ok('"next" is off on the newest image', s.prev && !s.next);
  await x.page.keyboard.press('ArrowRight'); await x.page.waitForTimeout(150);
  ok('the right arrow key does not wrap to the oldest either', (await x.see()).i === 0 && x.fog() === 4);
  for (let k = 1; k <= 3; k++) { await x.tap('[data-map-prev]', 60); s = await x.see(); ok(`step back ${k}: at once, nothing asked`, s.i === -k && s.shown === 'ok' && x.fog() === 4 && s.line === `${k * 15} min before newest` && s.next, s); }
  await x.tap('[data-map-prev]', 700); s = await x.see();
  ok('a 4th step loads just that image; one more tick', s.i === -4 && x.fog() === 5 && s.ticks === 'X----' && s.line === '60 min before newest', s);
  await x.tap('[data-map-next]'); ok('forward', (await x.see()).i === -3);
  await x.tap('[data-map-latest]'); s = await x.see();
  ok('a tap on the time: the newest image', s.i === 0 && /newest/.test(s.line) && x.fog() === 5, s);
  await x.tap('[data-map-hist="1"]', 800); s = await x.see();
  ok('film button: slider, play and all the images, nothing loaded for it', s.hist && s.play && s.ticks.length === s.n && x.fog() === 5 && /frame 25 of 25/.test(s.line), s);
  await x.tap('[data-map-hist="0"]', 300); s = await x.see();
  ok('✕ without playing: the two arrows again', !s.hist && !s.play && s.ticks.length <= 5 && s.sizePrev[1] >= 56 && s.i === 0, s);
  await x.tap('[data-map-hist="1"]', 300); await x.page.locator('#mapSlider').fill('10'); await x.page.waitForTimeout(300); await x.tap('[data-map-hist="0"]', 300); s = await x.see();
  ok('✕ from an earlier image: the two arrows, on the newest image', !s.hist && s.i === 0 && s.ticks === '---X', s);
  await x.tap('[data-map-hist="1"]', 300);
  await x.page.selectOption('[data-map-windowsel]', '12'); await x.page.waitForTimeout(1200); s = await x.see();
  ok('12 h: more images, still on the newest, history stays open', s.n > 40 && s.i === 0 && s.hist && await x.page.evaluate(() => FlySkyMap._internals.S.windowH) === 12, s);
  await x.page.selectOption('[data-map-windowsel]', '6'); await x.page.waitForTimeout(800);
  await x.page.locator('#mapSlider').fill('0'); await x.page.waitForTimeout(400); s = await x.see();
  ok('at the oldest image "previous" is off', !s.prev && s.next && s.i === -24, s);
  await x.tap('[data-map-play]', 400); ok('play', (await x.see()).playing);
  await x.tap('[data-map-hist="0"]', 300); s = await x.see();
  ok('✕: stops, back to the arrows and the newest image', !s.hist && !s.playing && s.i === 0, s);
  await x.page.evaluate(() => document.activeElement && document.activeElement.blur()); await x.page.keyboard.press(' '); await x.page.waitForTimeout(300);
  ok('space plays, with the history open', (s = await x.see()).playing && s.hist, s);
  await x.page.evaluate(() => { FlySkyMap.hide(); FlySkyMap.show(); }); await x.page.waitForTimeout(800);
  ok('the map opens with the arrows again', !(await x.see()).hist);
  await x.tap('[data-map-hist="1"]', 200); await x.page.evaluate(() => FlySkyMap.hide());
  ok('… also when it was left without playing', !(await x.see()).hist);
  await x.ctx.close();
};
const slow = async () => {
  const x = await open({ delay: 900 }); await x.page.waitForFunction(() => { const { R, cache } = FlySkyMap._internals; const e = cache.get(R.frames.at(-1).key); return e && e.status === 'ok'; }, null, { timeout: 15000 });
  ok('slow server: the newest image comes alone, the others only after it', x.fog() === 1, x.fog());
  await x.page.waitForTimeout(500); await x.tap('[data-map-prev]', 100); const s = await x.see();
  ok('stepping back before it is there: a loading sign beside the age', s.i === -1 && s.shown !== 'ok' && await x.page.evaluate(() => !!document.querySelector('#mapProgress .fa-spin')) && /15 min before newest/.test(s.line), s);
  await x.page.waitForTimeout(2500); ok('… then it shows', (await x.see()).shown === 'ok');
  await x.ctx.close();
};
const once = async () => {
  const x = await open({ map: { probe: true } }); await x.page.waitForTimeout(2500);
  const icon = () => x.page.evaluate(() => { const e = document.getElementById('mapOnce'); return !!e && e.getClientRects().length > 0; });
  const title = () => x.page.getAttribute('#mapBar [data-map-latest]', 'title');
  ok('on the newest image: a play sign beside the time', await icon() && await title() === 'Play the last images once', await title());
  await x.tap('[data-map-prev]'); ok('one back: no play sign, a tap goes to the newest', !(await icon()) && await title() === 'Latest frame');
  await x.tap('[data-map-latest]'); let s = await x.see(); ok('… without playing', s.i === 0 && !s.playing && await icon(), s);
  const card = await x.page.innerText('#mapProbe'), before = x.fog();
  await x.page.evaluate(() => { const { R } = FlySkyMap._internals; window.seen = []; window.iv = setInterval(() => { const i = R.index - R.frames.length + 1; if (seen.at(-1) !== i) seen.push(i); }, 20); });
  await x.tap('[data-map-latest]', 900); s = await x.see();
  ok('a tap on the newest plays, still with the two arrows', s.playing && !s.hist && s.i < 0 && !(await icon()), s);
  ok('the readout stays meanwhile', await x.page.innerText('#mapProbe') === card);
  await x.page.waitForTimeout(3000); s = await x.see();
  ok('one pass over the last 4, then it stops on the newest; nothing asked', JSON.stringify(await x.page.evaluate(() => seen.slice(seen.indexOf(-3)))) === '[-3,-2,-1,0]' && !s.playing && s.i === 0 && await icon() && x.fog() === before, { s, seen: await x.page.evaluate(() => seen) });
  await x.tap('[data-map-latest]', 900); await x.tap('[data-map-latest]', 100); s = await x.see();
  ok('a tap while it plays: stops on the newest', !s.playing && s.i === 0, s);
  await x.tap('[data-map-latest]', 800); await x.tap('[data-map-prev]', 100); s = await x.see(); const at = s.i; await x.page.waitForTimeout(900);
  ok('an arrow while it plays: stops and steps from there', !s.playing && at < 0 && (await x.see()).i === at, s);
  // Two more steps back load two more images: they are played too.
  await x.tap('[data-map-latest]', 200); while ((await x.see()).i > -6) await x.tap('[data-map-prev]', 60);
  await x.page.waitForTimeout(900); await x.tap('[data-map-latest]', 200); await x.page.evaluate(() => { seen.length = 0; });
  const f0 = x.fog(); await x.tap('[data-map-latest]', 1500); const mid = await x.see(); await x.page.waitForTimeout(4200); s = await x.see();
  ok('earlier images loaded by stepping back are played too', JSON.stringify(await x.page.evaluate(() => seen.slice(seen.indexOf(-6)))) === '[-6,-5,-4,-3,-2,-1,0]' && !s.playing && x.fog() === f0, await x.page.evaluate(() => seen));
  ok('… and the ticks stay the same while it plays', mid.playing && mid.ticks.length === 7 && s.ticks === '---X', [mid.ticks, s.ticks]);
  await x.tap('[data-map-hist="1"]', 200); await x.page.locator('#mapSlider').fill('0'); await x.page.waitForTimeout(2500); await x.tap('[data-map-hist="0"]', 300);
  await x.page.evaluate(() => { seen.length = 0; window.t0 = performance.now(); }); await x.tap('[data-map-latest]', 100); await x.page.waitForFunction(() => !FlySkyMap._internals.R.playing, null, { timeout: 15000 });
  const all = await x.page.evaluate(() => [new Set(seen).size, seen.indexOf(-24) >= 0, Math.round(performance.now() - t0)]);
  ok('all 25 loaded: all played, within about 8 s', all[0] === 25 && all[1] && all[2] < 10500, all);
  await x.tap('[data-map-hist="1"]', 200); await x.tap('[data-map-latest]', 300);
  ok('in the full history "latest" only goes there', !(await x.see()).playing && (await x.see()).i === 0);
  await x.ctx.close();
};
const saver = async () => { const x = await open({ saver: true }); await x.page.waitForTimeout(2000); ok('data saver: only the newest image', x.fog() === 1, x.fog()); await x.tap('[data-map-latest]', 5000); const s = await x.see(); ok('… a tap on the time loads the 3 before it and plays them', x.fog() === 4 && !s.playing && s.i === 0, s); await x.ctx.close(); };
const phone = async (size, lang) => {
  const x = await open({ size, lang, map: { product: 'auto' } }); await x.page.waitForTimeout(2200);
  const fits = () => x.page.evaluate(() => { const bar = document.getElementById('mapBar'), r = bar.getBoundingClientRect(), side = document.getElementById('mapSide').getBoundingClientRect(), kids = [...bar.querySelectorAll('button, select, input')].map(e => e.getBoundingClientRect());
    return { inside: kids.every(k => k.left >= r.left && k.right <= r.right + 0.5), screen: r.left >= 0 && r.right <= innerWidth, clear: side.height === 0 || side.bottom <= r.top || side.left >= r.right, cut: [...bar.querySelectorAll('.fs-now span')].filter(e => e.scrollWidth > e.clientWidth + 1).length, line: document.getElementById('mapProgress').innerText, bar: Math.round(r.height) }; });
  const a = await fits(); await x.tap('[data-map-prev]', 300); const c = await fits(); await x.tap('[data-map-hist="1"]', 300); const d = await fits();
  ok(`${size.join('×')} ${lang}: everything fits, nothing cut or covered`, [a, c, d].every(v => v.inside && v.screen && v.clear) && !a.cut && !c.cut, { a, c, d });
  await x.ctx.close();
};
await Promise.all([main(), slow(), once(), saver(), phone([360, 740], 'uk'), phone([390, 844], 'pt-BR'), phone([800, 380], 'en')]);
await Promise.all([phone([390, 844], 'uk'), phone([320, 640], 'en'), phone([1280, 800], 'uk')]);
ok('no page errors', !errors.length, errors);
await b.close();
