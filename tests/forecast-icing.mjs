// Icing indicator in the forecast view: its request, the "Can I fly now?" row and
// layer line, the icing strip and the selected hour's details, the icing profile, planner notes, the flight
// profile settings, the indicator off / on, "Include icing in the flight verdict" (both modes),
// the "Icing risk" flag, the fade beyond 3 days and one-model stripes, the Open-Meteo usage line,
// failures and the stored copy, Ukrainian. The mock's icing scenario: lib/mock.mjs icingScenario().
import { routeAll, icingSfcScenario } from './lib/mock.mjs';
import { launch, BASE_URL, ok, newContext, pastHourChange } from './lib/env.mjs';
const b = await launch();
// These checks address the hours by their place in the data the mock stamps (k = hours from now), and the
// suite takes about two minutes: with a full hour due inside that, start just after it instead.
await pastHourChange(150000);
const mobile = process.argv.includes('--mobile');
const ctxOpts = mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' };
const KYIV = { name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine', elevation: 179 };

const ctx = await newContext(b, ctxOpts);
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const opts = {};
const { log } = await routeAll(page, opts);
await page.goto(BASE_URL);
await page.evaluate(k => { localStorage.clear(); localStorage.setItem('flysky_last_location', JSON.stringify(k)); }, KYIV);
await page.reload(); await page.waitForTimeout(5000);
const I = (fn, arg) => page.evaluate(fn, arg);
const reqs = () => (log.icingReq || []).length;
// The icing summary (as in the breakdown), and the selected hour's details from the opened section (left as it was).
const row = () => I(() => { const key = 'flysky_icing_profile_open', was = state.icingOpen, kept = localStorage.getItem(key), r = document.querySelector('[data-now-icing]'), hr = icingHour(processed.flight.hours[nowIndex()].time); if (!was) setIcingOpen(true);
  const s = r ? `${t('icingTitle')}: ${hr ? icingSummary(hr) : ''} | ${document.getElementById('icingHour').innerText}`.replace(/\s*\n\s*/g, ' | ') : ''; if (!was) { setIcingOpen(false); if (kept === null) localStorage.removeItem(key); } return s; });
// The details' table: per model the climb, cruise and descent cells (state and text), and the layers.
const cells = () => I(() => ({ m: Object.fromEntries([...document.querySelectorAll('#icingHour [data-icing-model]')].map(m => [m.dataset.icingModel, [...m.querySelectorAll('[data-icing-phase]')].map(c => `${c.dataset.phaseState}: ${c.innerText.replace(/\s*\n\s*/g, ' ').trim()}`)])), layers: [...document.querySelectorAll('#icingHour [data-icing-layers] .ice-chip')].map(e => e.innerText.trim()) }));
const at = async k => { await I(k => selectHour(k), k); await page.waitForTimeout(150); return row(); };
const drawer = async open => { const isOpen = await I(() => !document.getElementById('settingsDrawer').classList.contains('-translate-x-full')); if (isOpen !== open) { await page.click(open ? '#btnSettings' : '#btnSettingsClose'); await page.waitForTimeout(350); } };

// ---- The request
const u = new URL((log.icingReq || [''])[0] || 'http://x/');
const vars = (u.searchParams.get('hourly') || '').split(',');
ok('one icing request: ICON + UKMO, levels, surface pressure (heights worked out from it), surface values, same timezone as the forecast', reqs() === 1 && u.searchParams.get('models') === 'icon_seamless,ukmo_seamless'
    && ['temperature_950hPa', 'relative_humidity_950hPa', 'temperature_850hPa', 'temperature_700hPa', 'surface_pressure', 'temperature_2m', 'relative_humidity_2m', 'weather_code', 'visibility', 'precipitation', 'rain', 'cloud_cover_low'].every(v => vars.includes(v))
    && !vars.some(v => /geopotential/.test(v)) && !vars.includes('relative_humidity_700hPa') && vars.length === 21
    && u.searchParams.get('timezone') === 'auto' && u.searchParams.get('forecast_days') === '8', { n: reqs(), models: u.searchParams.get('models'), vars });
await page.click('#windowButtons button:nth-child(4)'); await page.waitForTimeout(500);
await page.click('#windowButtons button:nth-child(3)'); await page.waitForTimeout(500);
ok('window switch: no new icing request', reqs() === 1);

// ---- Batch 1h: a new user (empty storage) has "Include icing in the flight verdict" off
const nu = await I(() => ({ def: DEFAULT_FLIGHT_PROFILE.icingVerdict, on: state.flightProfile.icingVerdict, checked: document.getElementById('icingVerdictToggle').checked, bars: [...document.querySelectorAll('#flightFactorBars [data-flight-bar]')].map(e => e.dataset.flightBar), checks: [...new Set(processed.flight.hours.flatMap(h => Object.keys(h.checks)))], saved: localStorage.getItem('flysky_flight_profile') }));
ok('new user: icing in the verdict is off, its switch unchecked, no icing bar, no icing check in any hour', nu.def === false && nu.on === false && !nu.checked && nu.bars.length === 5 && !nu.bars.includes('icing') && !nu.checks.includes('icing'), nu);

// ---- "Can I fly now?" row: what, where, how many models; the layer line
let r = await at(0);
ok('now: potential icing at the flight altitude, both models', /Icing.*Potential icing at 400 m \(−4\.0 °C, RH 96 %\) · 2 of 2 models/.test(r), r);
ok('now: the layer, clear below, dry above', /dry or warmer above ~810 m \| layer ~380–590 m \(−4\.0 °C\) \| no signs below ~180 m/.test(r), r);
ok('no "experimental" in the page', !/experimental|експеримент/i.test(await I(() => document.body.textContent.replace(/[\s\S]*<script/, ''))) && !/experiment/i.test(await I(() => Object.values(translations.en).join(' '))));
r = await at(3);
ok('+3 h: one model only, the layer of that model named', /Potential icing at 400 m \(−4\.0 °C, RH 96 %\) · DWD ICON only/.test(r) && /\| DWD ICON \| dry or warmer above/.test(r), r);
r = await at(6);
ok('+6 h: a layer below the flight altitude — climb and descent only, with what icing does', /Potential icing on the climb or descent only — ≈ 6 min in the layer \(0–380 m\); propeller thrust and airspeed readings can be lost within 1–3 min · 2 of 2 models/.test(r), r);
r = await at(9);
ok('+9 h: no icing signs (never "safe"), no layer up to the top of the data', /No icing signs in the forecast data .*· 2 of 2 models/.test(r) && /no icing layer up to ~1240 m/.test(r) && !/safe/i.test(r), r);
r = await at(10);
ok('+10 h: freezing fog at the ground when landing', /Potential icing: freezing fog at the ground · 2 of 2 models/.test(r), r);
r = await at(15);
ok('+15 h: flight clear, the layer above it shown', /No icing signs/.test(r) && /dry or warmer above ~1250 m \| layer at ~800 m \(−4\.0 °C\) \| no signs below ~590 m/.test(r), r);
const rowColor = await I(() => document.querySelector('#nowIcing [data-icing-state]').style.color);
const short = {}; for (const k of [0, 3, 6, 9, 10]) { await at(k); short[k] = await I(() => document.getElementById('nowIcing').innerText.trim()); }
ok('the line under the verdict says it in a few words; what and where stays in the details', short[0] === 'Potential icing · not counted in the verdict' && short[3] === short[0] && short[6] === short[0] && short[9] === 'No icing signs in the forecast data' && short[10] === 'Potential icing: freezing fog at the ground · not counted in the verdict', short);
await at(15);
ok('row coloured by the state (neutral grey for no signs — not green)', /rgb\(203, 213, 225\)/.test(rowColor), rowColor);

// ---- The "Icing risk" flag next to the verdict; with the verdict option off, a line saying the verdict does not count it
const flag = async k => { await at(k); return I(() => { const l = document.querySelector('#nowIcing [data-icing-notcounted]'); return { flag: icingStrongAt(processed.flight.hours[nowIndex()].time), line: l ? l.innerText.trim() : '', warn: icingStrongAt(processed.flight.hours[nowIndex()].time) ? document.querySelector('#nowIcing button').title : '', state: document.querySelector('#nowIcing [data-icing-state]').dataset.icingState, badges: document.querySelectorAll('[data-icing-flag]').length }; }); };
let fl = await flag(0);
ok('flag: both models with potential icing at the flight altitude → said once, not counted by the verdict, no badge', fl.flag === 'cruise' && /Both icing models show potential icing at the flight altitude/.test(fl.warn) && fl.state === 'red' && !fl.badges && fl.line === '· not counted in the verdict', fl);
fl = await flag(3);
ok('one model only: not a strong signal; the line still says it is not counted', fl.flag === null && !fl.warn && !!fl.line, fl);
await at(0);

// ---- "Icing details" and "Temperature 2 m": folded panels like the planner's; the icing summary is said once
const fold = await I(() => ({ rows: ['btnIcing', 'btnTemp', 'btnPlanner', 'btnFlightDetails'].map(id => { const b = document.getElementById(id), r = b.getBoundingClientRect(); return [b.innerText.replace(/\s+/g, ' ').trim(), b.getAttribute('aria-expanded'), document.getElementById(b.getAttribute('aria-controls')).offsetHeight, Math.round(r.height), Math.round(b.querySelector('.fa-chevron-down').getBoundingClientRect().left), Math.round(r.top)]; }), said: (document.getElementById('nowCard').innerText.match(/Potential icing/g) || []).length }));
ok('icing and temperature are folded panels like the planner: title rows of one kind, in order; the temperature row with the hour\'s value', /^Icing details$/i.test(fold.rows[0][0]) && fold.rows[1][0] === 'Temperature 2 m −3.0 °C' && fold.rows.every(x => x[1] === 'false' && x[2] === 0 && x[3] < 32 && x[4] === fold.rows[0][4]) && fold.rows.every((x, i) => !i || x[5] > fold.rows[i - 1][5]) && !(await I(() => localStorage.getItem('flysky_icing_profile_open'))), fold);
ok('the icing summary stands once in the card', fold.said === 1, fold.said);
await I(() => setIcingOpen(true)); await page.waitForTimeout(300);
const wide = await I(() => { const r = id => { const b = document.getElementById(id).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.width)].join(); }, s = document.getElementById('icingStrip'), seps = s.parentElement.querySelector('[data-day-seps]').innerHTML; return { strip: r('icingStrip'), bar: r('nowStrip'), seps: seps === document.querySelector('#nowStrip [data-bar-seps]').innerHTML && /dotted/.test(seps), said: (document.getElementById('nowCard').innerText.match(/2 of 2 models/g) || []).length }; });
ok('open: the strip as wide as the hour bar, the same day separators; the summary sentence only in the text version', wide.strip === wide.bar && wide.seps && wide.said === 1, wide);
await I(() => setIcingOpen(false));
const strip = await I(() => { const cells = [...document.querySelectorAll('#icingStrip [data-icing-hour]')]; return { n: cells.length, hours: processed.flight.hours.length, c0: cells[0] && cells[0].style.background, c9: cells[9] && cells[9].style.background, title: cells[0] && cells[0].title }; });
ok('icing strip: one cell per hour, red now, grey at +9 h, the state in its title', strip.n === strip.hours && /rgb\(208, 59, 59\)/.test(strip.c0) && /rgb\(100, 116, 139\)/.test(strip.c9) && /Icing: Potential icing$/.test(strip.title), strip);
// The ⓘ: the short note (what it shows, what it is not, the colours) instead of the strip's legend and the long note.
await page.click('#btnIcingInfo'); await page.waitForTimeout(200);
const info = await I(() => ({ shown: !document.getElementById('icingInfo').classList.contains('hidden'), expanded: document.getElementById('btnIcingInfo').getAttribute('aria-expanded'), text: document.getElementById('icingInfo').innerText.replace(/\s*\n\s*/g, ' ') }));
ok('ⓘ: what the indicator shows, that it is not an icing forecast, the platform it assumes', info.shown && info.expanded === 'true' && /based on DWD ICON and UK Met Office forecasts\. These include sub-zero, near-saturated air/.test(info.text) && /not an icing forecast or safety assessment\. “No signs” does not mean safe/.test(info.text) && /fixed-wing drone without ice protection/.test(info.text) && /remain on the aircraft\. Avoid icing conditions/.test(info.text), info);
ok('ⓘ: the colours — red potential icing, yellow marginal, grey no signs, hatched no data; striped one model; faded beyond 3 days; the profile', /Red = potential icing; yellow = marginal; grey = no signs detected; hatched = no data\. Striped = only one of the two models has data\. Faded = forecast more than 3 days ahead/.test(info.text) && /Profile: Each row represents a model pressure level at its typical local altitude\. The dashed line marks your selected flight altitude/.test(info.text), info.text);
await page.click('#btnIcingInfo'); await page.waitForTimeout(200);
ok('ⓘ: a second click closes it', await I(() => document.getElementById('icingInfo').classList.contains('hidden') && document.getElementById('btnIcingInfo').getAttribute('aria-expanded') === 'false'));
// More than 3 days ahead: faded; past UKMO's range (+100 h): one model only, striped.
await page.click('#windowButtons [data-window="168"]'); await page.waitForTimeout(800);
const far = await I(() => { const cells = [...document.querySelectorAll('#icingStrip [data-icing-hour]')]; const c = i => cells[i] && { bg: cells[i].style.background, op: cells[i].style.opacity }; return { n: cells.length, near: c(50), mid: c(80), one: c(120) }; });
ok('1 week: cells beyond 3 days faded, past UKMO\'s range striped (one model only)', far.n >= 160 && !far.near.op && far.mid.op === '0.45' && !/repeating/.test(far.mid.bg) && /repeating-linear-gradient/.test(far.one.bg) && far.one.op === '0.45', far);
r = await at(120);
ok('+120 h: "beyond 3 days", one model named', /beyond 3 days: less reliable/.test(r) && /only DWD ICON forecasts this hour/.test(r), r);
await page.click('#windowButtons [data-window="24"]'); await page.waitForTimeout(800);
await at(0);

// ---- The header opens the section on the selected hour
await page.click('#btnIcing'); await page.waitForTimeout(900);
const sec0 = await I(() => { const el = document.getElementById('icingHour'), sec = document.getElementById('icingSection').getBoundingClientRect(), v = document.getElementById('forecastView').getBoundingClientRect();
    return { time: el.dataset.icingTime, want: processed.flight.hours[0].time, text: el.innerText.replace(/\n/g, ' | '), open: JSON.parse(localStorage.getItem('flysky_icing_profile_open')), inView: sec.top >= v.top - 1 && sec.top < v.bottom - 100, selected: [...document.querySelectorAll('#icingStrip [data-icing-hour]')].findIndex(c => c.hasAttribute('data-selected')) }; });
ok('"Icing details" opens the section (remembered) on the selected hour', sec0.open === true && sec0.time === sec0.want && sec0.selected === 0, sec0);
ok('icing section, selected hour: the label has the date (weekday, day number, month) and time', await I(() => { const l = document.getElementById('icingHour').querySelector('.font-semibold').innerText; return l === formatDateHour(processed.flight.hours[0].time) && /^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, \d\d:\d\d$/.test(l); }), sec0.text);
const tab0 = await cells();
ok('icing section, selected hour: each model\'s climb, cruise and descent as cells', JSON.stringify(tab0.m) === JSON.stringify(Object.fromEntries(['icon_seamless', 'ukmo_seamless'].map(m => [m, ['red: ≈ 1.9 min 180–400 m', 'red: ≈ 120 min −4.0 °C RH 96 %', 'red: ≈ 1.9 min 180–400 m']]))), tab0);
ok('icing section, selected hour: the state, the flight described over the cells, the layers from the top down', /^\S+, \S+ \d+, \d\d:\d\d · Potential icing \| climb \| 0–400 m \| cruise \| 400 m · 2 h \| descent \| 400–0 m/.test(sec0.text.replace(/(\s*\|\s*)+/g, ' | ')) && tab0.layers.join(' / ') === 'dry or warmer above ~810 m / layer ~380–590 m (−4.0 °C) / no signs below ~180 m', { t: sec0.text, l: tab0.layers });
const words = await I(() => document.querySelector('#icingHour [data-icing-text]').innerText.replace(/\s*\n\s*/g, ' | '));
ok('under the table the same in words, as before', /Potential icing at 400 m \(−4\.0 °C, RH 96 %\) · 2 of 2 models \| 2 h at 400 m above takeoff, climb 2 m\/s, descent 2 m\/s \| DWD ICON: climb: ≈ 1\.9 min in potential icing \(180–400 m\) · cruise: ≈ 120 min in potential icing at 400 m \(−4\.0 °C, RH 96 %\) · descent: ≈ 1\.9 min in potential icing \(180–400 m\) \| UK Met Office: climb: ≈ 1\.9 min.* \| layer ~380–590 m \(−4\.0 °C\) · no signs below ~180 m · dry or warmer above ~810 m$/.test(words), words);
const lined = await I(() => { const g = s => [...document.querySelectorAll(s)].map(e => Math.round(e.getBoundingClientRect().left)); return { head: g('#icingHour > .ice-phases > div'), cells: g('#icingHour [data-icing-phase]') }; });
ok('the headings stand over their cells', lined.head.length === 3 && lined.cells.length === 6 && lined.cells.every((x, i) => Math.abs(x - lined.head[i % 3]) <= 1), lined);

// ---- Icing profile (open)
const prof = await I(() => {
    const rows = [...document.querySelectorAll('#icingProfile > div')];
    const labels = rows.map(r => r.innerText.trim());
    const cellAt = (label, i) => { const r = rows.find(x => x.innerText.trim() === label); return r && r.querySelectorAll('[data-icing-cell]')[i].style.background; };
    return { labels, red950: cellAt('~380 m', 0), dry950: cellAt('~380 m', 9), red975: cellAt('~180 m', 6), red900: cellAt('~800 m', 15), open: document.getElementById('btnIcing').getAttribute('aria-expanded') };
});
ok('profile: model levels by height, the flight altitude line between ~590 and ~380 m', prof.labels.join(',') === '~1240 m,~800 m,~590 m,✈ 400 m,~380 m,~180 m', prof.labels);
ok('profile: cells coloured by the worse model (layers at the expected hours and heights)', /208, 59, 59/.test(prof.red950) && /100, 116, 139/.test(prof.dry950) && /208, 59, 59/.test(prof.red975) && /208, 59, 59/.test(prof.red900) && prof.open === 'true', prof);
await page.locator('#icingProfile [data-icing-cell]').first().hover(); await page.waitForTimeout(200);
ok('profile: a cell\'s values per model', /~1240 m \(850 hPa\) · No icing signs in the forecast data · DWD ICON −10\.6 °C 60 % · UK Met Office −10\.6 °C 60 %/.test(await page.locator('#icingCell').innerText()), await page.locator('#icingCell').innerText());
// Selected hour: a tap in the profile or the strip; a pin (hour bar or the "Can I fly now?" card) moves it too.
const selAt = () => I(() => { const t = document.getElementById('icingHour').dataset.icingTime; return { i: processed.flight.hours.findIndex(h => h.time === t), strip: [...document.querySelectorAll('#icingStrip [data-icing-hour]')].findIndex(c => c.hasAttribute('data-selected')), text: document.getElementById('icingHour').innerText.replace(/\n/g, ' | ') }; });
await page.locator('#icingProfile > div').nth(4).locator('[data-icing-cell]').nth(6).click(); await page.waitForTimeout(200);
await page.mouse.move(5, 5); await page.waitForTimeout(200);
let sel = await selAt();
ok('a tap in the profile selects that hour (climb and descent only at +6 h)', sel.i === 6 && sel.strip === 6 && (await cells()).m.icon_seamless.map(c => c.split(':')[0]).join() === 'red,none,red', [sel, await cells()]);
await page.locator('#icingStrip [data-icing-hour="10"]').click(); await page.waitForTimeout(200);
await page.mouse.move(5, 5); await page.waitForTimeout(200);
sel = await selAt();
ok('a tap in the strip selects that hour (+10 h: freezing fog)', sel.i === 10 && sel.strip === 10 && /freezing fog at the ground/.test(sel.text) && (await cells()).m.icon_seamless[1] === 'none: no signs', sel);
await I(() => selectHour(15)); await page.waitForTimeout(200);
sel = await selAt();
ok('the hour pinned on the "Can I fly now?" card is the one detailed (shared pin)', sel.i === 15 && sel.strip === 15, sel);
await I(() => selectHour(0)); await page.waitForTimeout(200);
// Folded again, "Icing details" from another pinned hour opens it on that hour; a tap on the folded strip opens it too.
await page.click('#btnIcing'); await page.waitForTimeout(300);
ok('folding the section: remembered', await I(() => JSON.parse(localStorage.getItem('flysky_icing_profile_open')) === false && document.getElementById('icingBody').offsetHeight === 0));
await I(() => document.getElementById('forecastView').scrollTo(0, 0));
await page.click('#nowStrip [data-flight-hour="3"]'); await page.waitForTimeout(300);
await page.click('#nowIcing button'); await page.waitForTimeout(1200);
ok('a tap on the line under the verdict goes down to the details: the section opens and is in view', await I(() => { const s = document.getElementById('icingSection').getBoundingClientRect(), v = document.getElementById('forecastView').getBoundingClientRect(), h = document.getElementById('icingHour').getBoundingClientRect(); return s.top >= v.top - 1 && h.top < v.bottom - 100; }));
sel = await selAt();
ok('on +3 h: the section opens on +3 h (one model)', await I(() => state.icingOpen) && sel.i === 3 && (await cells()).m.icon_seamless[0].startsWith('red') && (await cells()).m.ukmo_seamless.every(c => c === 'none: no signs'), await cells());
await page.locator('#icingStrip [data-icing-hour="9"]').click(); await page.waitForTimeout(300);
sel = await selAt();
ok('a tap on the strip selects that hour', await I(() => state.icingOpen && document.getElementById('icingBody').offsetHeight > 0 && nowIndex() === 9) && sel.i === 9, sel);
await I(() => selectHour(0)); await page.waitForTimeout(200);

// ---- Planner notes
const notes = await I(() => { const hs = processed.flight.hours; return { red: icingSlotNote(hs, { start: 0, end: 4 }), next: icingSlotNote(hs, { start: 9, end: 9 }), above: icingSlotNote(hs, { start: 15, end: 16 }), none: icingSlotNote(hs, { start: 20, end: 20 }) }; });
ok('planner: icing signs in a slot, a layer above to stay below, nothing otherwise', notes.red && notes.red.red && /^Icing signs \d\d:\d\d–\d\d:\d\d$/.test(notes.red.text) && notes.above && /^Icing layer above — no signs up to ~590 m; stay below$/.test(notes.above.text) && notes.none === null, notes);
ok('planner: icing signs the hour before the slot count (a late or early take-off)', notes.next && notes.next.red, notes);

// ---- Flight profile settings (no new request: the same data, evaluated again)
const climb2 = await I(() => icingHour(processed.flight.hours[0].time).models.icon_seamless.flight.climb.minutes.red);
await drawer(true);
const usage = await I(() => ({ text: document.querySelector('[data-om-meters] [role=meter]').getAttribute('aria-valuetext'), h: omUsed(3600e3), d: omUsed(86400e3), f: omUsed(3600e3, 'f'), e: omUsed(3600e3, 'e'), line: document.querySelector('[data-om-meters] [role=meter]').parentElement.querySelector('p').innerText }));
ok('side menu: the usage meter counts the icing request (the forecast API) and the others', /^[\d,]+ used · [\d,]+ left of 5,000$/.test(usage.text) && usage.f >= 4 && usage.e > 0 && Math.abs(usage.h - usage.f - usage.e) < 1e-6 && usage.d === usage.h && usage.line.includes('forecast ' + Math.round(usage.f).toLocaleString('en')), usage);
ok('flight profile: climb, descent, duration, icing switches and thresholds', await page.inputValue('#climbRateSelect') === '2' && await page.inputValue('#descentRateSelect') === '2' && await page.inputValue('#durationSelect') === '120' && await page.isChecked('#icingToggle') && !(await page.isChecked('#icingVerdictToggle')) && await page.inputValue('#icingRhRed') === '90');
await page.selectOption('#climbRateSelect', '4'); await page.waitForTimeout(300);
await page.selectOption('#durationSelect', '30'); await page.waitForTimeout(300);
const f0 = await I(() => { const f = icingHour(processed.flight.hours[0].time).models.icon_seamless.flight; return { climb: f.climb.minutes.red, slots: f.cruise.slots.length, saved: JSON.parse(localStorage.getItem('flysky_flight_profile')) }; });
ok('climb 4 m/s, 30 min: the same data evaluated again, saved, no request', Math.abs(f0.climb - climb2 / 2) < 0.01 && f0.slots === 1 && f0.saved.climbMs === 4 && f0.saved.durationMin === 30 && reqs() === 1, f0);
await page.selectOption('#flightHeightSelect', '300'); await page.waitForTimeout(400);
ok('300 m: the same levels (no request), the row follows', reqs() === 1 && /Potential icing at 300 m/.test(await row()), await row());
await page.selectOption('#flightHeightSelect', '1500'); await page.waitForTimeout(1200);
ok('1500 m: other levels needed → one request (800 / 700 hPa in full)', reqs() === 2 && /relative_humidity_800hPa/.test(log.icingReq.at(-1)) && /relative_humidity_700hPa/.test(log.icingReq.at(-1)), log.icingReq.at(-1));
await page.selectOption('#flightHeightSelect', '400'); await page.waitForTimeout(600);
ok('back to 400 m: the earlier answer, no request', reqs() === 2 && /Potential icing at 400 m/.test(await row()));
await page.click('#icingThresholds summary'); await page.waitForTimeout(200);
await page.fill('#icingRhRed', '97'); await page.dispatchEvent('#icingRhRed', 'change'); await page.waitForTimeout(400);
ok('threshold RH 97 %: 96 % is no longer potential icing', /Marginal at 400 m/.test(await row()), await row());
await page.fill('#icingRhMarginal', '98'); await page.dispatchEvent('#icingRhMarginal', 'change'); await page.waitForTimeout(200);
ok('marginal above potential icing: refused with a note', /marginal below potential icing/.test(await page.locator('#icingThresholdsNote').innerText()) && await I(() => state.flightProfile.icingRhMarginal === 80));
await page.click('#btnResetSettings'); await page.waitForTimeout(400);
ok('reset to defaults: icing thresholds back to 90 / 80 %', await I(() => state.flightProfile.icingRhRed === 90 && state.flightProfile.icingRhMarginal === 80) && /Potential icing at 400 m/.test(await row()));
ok('reset to defaults: icing in the verdict stays off', await I(() => state.flightProfile.icingVerdict === false && !document.getElementById('icingVerdictToggle').checked && !('icing' in processed.flight.hours[0].checks)));
await page.selectOption('#climbRateSelect', '2'); await page.selectOption('#durationSelect', '120'); await page.waitForTimeout(300);

// ---- Indicator off / on
await page.locator('label:has(#icingToggle)').click(); await page.waitForTimeout(400);
ok('indicator off: no row, no icing section (strip, profile); the verdict option greyed', await I(() => !document.getElementById('nowIcing') && ['icingSection', 'tempSection'].every(id => document.getElementById(id).classList.contains('hidden')) && document.getElementById('icingVerdictToggle').disabled));
await page.click('#btnSettingsClose'); await page.waitForTimeout(300);
await page.click('#btnRefresh'); await page.waitForTimeout(1500);
ok('indicator off: Refresh asks no icing data', reqs() === 2);
await drawer(true);
await page.locator('label:has(#icingToggle)').click(); await page.waitForTimeout(600);
ok('indicator on again: back from the data already read', reqs() === 2 && /Potential icing at 400 m/.test(await row()));

// ---- Include icing in the flight verdict
const before = await I(() => { const h = processed.flight.hours[0]; return { members: h.agree && h.agree.members, status: h.status, bars: document.querySelectorAll('#flightFactorBars [data-flight-bar]').length }; });
await page.locator('label:has(#icingVerdictToggle)').click(); await page.waitForTimeout(500);
await drawer(false);
const on = await I(() => { const hs = processed.flight.hours; const h = hs[0]; return { flag: !!document.querySelector('#nowIcing [data-icing-state="red"]'), flagline: !!document.querySelector('#nowIcing [data-icing-notcounted]'), members: h.agree && h.agree.members, status: h.status, check: h.checks.icing, check9: hs[9].checks.icing, reasons: h.reasons, conf: h.agree && h.agree.checkConf.icing, bars: document.querySelectorAll('#flightFactorBars [data-flight-bar]').length, limit: document.getElementById('nowMain').innerText }; });
ok('verdict option: icing red → not suitable, named as the cause', on.status === 'bad' && on.check === 'bad' && on.check9 === 'good' && on.reasons.includes('icing') && /Limited by icing/.test(on.limit), on);
ok('verdict option: the line stays, "not counted" goes', on.flag && !on.flagline, on);
ok('verdict option: an Icing bar in the breakdown', on.bars === before.bars + 1 && await page.locator('#flightFactorBars [data-flight-bar="icing"]').count() === 1);
const fd = await I(() => { renderFactorDetail({ key: 'icing', i: 0 }); const el = document.getElementById('factorDetail'); return { text: el.innerText.replace(/\n/g, ' | '), link: !!el.querySelector('[data-icing-details]') }; });
ok('verdict option: the icing bar\'s detail is the one-line summary with "Icing details"', /Icing: Potential icing at 400 m \(−4\.0 °C, RH 96 %\) · 2 of 2 models/.test(fd.text) && fd.link && !/climb/.test(fd.text), fd);
// Each tile takes its own check's colour — yellow rain / wind aloft / cloud next to red icing — not
// the hour's verdict colour. (Rain: 1 of 10 members wet.)
opts.forecastMembers = 10;
opts.forecastValue = (v, k, m, member) => (v === 'precipitation' ? (k === 1 && member === 0 ? 2 : 0) : v === 'wind_speed_10m' ? 3 : /gust/.test(v) ? 4 : v.startsWith('wind_speed_') ? 10 : v === 'visibility' ? 20000 : v === 'cloud_cover_low' ? 50 : undefined);
await page.click('#btnRefresh'); await page.waitForTimeout(3000);
const hourValues = () => I(() => {
  const h = processed.flight.hours[nowIndex()], tiles = [...document.querySelectorAll('#nowMain .grid > button')];
  return { status: h.status, checks: h.checks, c: Object.fromEntries(NOW_TILES.map((x, i) => [x.key, tiles[i].querySelector('i').style.color])), icing: document.querySelector('#nowIcing [data-icing-state]').innerText };
});
const YEL = 'rgb(250, 178, 25)', RED = 'rgb(208, 59, 59)', GRN = 'rgb(12, 163, 12)';
let ov = await hourValues();
ok('tiles, icing in the verdict: yellow rain and wind aloft keep the yellow, suitable values green, under a red verdict',
    ov.status === 'bad' && ov.checks.icing === 'bad' && ov.checks.rain === 'marginal' && ov.checks.aloft === 'marginal'
    && ov.c.rain === YEL && ov.c.aloft === YEL && ov.c.wind === GRN && ov.c.gust === GRN && /^Potential icing/.test(ov.icing), ov);
const fdw = await I(() => { renderFactorDetail({ key: 'aloft', i: 0 }); return document.getElementById('factorDetail').innerHTML; });
ok('breakdown detail of a yellow factor is yellow too', fdw.includes('color: rgb(250, 178, 25)') || fdw.includes('color: #fab219'), fdw.slice(0, 300));
ok('verdict option: confidence from the icing models, no extra members (Ensemble)', on.members === before.members && on.conf === 1, { before, on });
await page.click('[data-mode="deterministic"]'); await page.waitForTimeout(3000);
const det2 = await I(() => { const h = processed.flight.hours[0]; return { status: h.status, members: h.agree && h.agree.members, models: h.agree && h.agree.models.map(m => m.model), check: h.checks.icing }; });
ok('verdict option in Models mode: the same; the icing models add no models (5 stay 5)', det2.status === 'bad' && det2.check === 'bad' && det2.members === 5 && det2.models.length === 5, det2);
const h3 = await I(() => { const h = processed.flight.hours[3]; return { check: h.checks.icing, conf: h.agree && h.agree.checkConf.icing }; });
ov = await hourValues();
ok('tiles in Models mode (rain red, wind aloft and cloud yellow): each its own colour',
    ov.checks.rain === 'bad' && ov.checks.aloft === 'marginal' && ov.checks.cloud === 'marginal' && ov.c.rain === RED && ov.c.aloft === YEL && ov.c.cloud === YEL, ov);
ok('one of two icing models red: red check, confidence 50 % on icing', h3.check === 'bad' && Math.abs(h3.conf - 0.5) < 1e-9, h3);
await page.click('[data-mode="ensemble"]'); await page.waitForTimeout(3000);
await drawer(true);
await page.locator('label:has(#icingVerdictToggle)').click(); await page.waitForTimeout(400);
await drawer(false);
ok('verdict option off again: no icing check', await I(() => !('icing' in processed.flight.hours[0].checks)));
ov = await hourValues();
ok('tiles, icing not in the verdict: the same yellow values, the verdict yellow', ov.status === 'marginal' && ov.c.rain === YEL && ov.c.aloft === YEL && ov.c.wind === GRN, ov);
opts.forecastMembers = null; opts.forecastValue = undefined;
await I(() => selectHour(0));

// ---- Freezing drizzle from low stratus: precipitation from a saturated sub-zero layer under dry air → flagged
opts.icingSfc = (m, k) => (k === 1 && m === 'ukmo_seamless' ? { precipitation: 0.2 } : icingSfcScenario(m, k));   // stamped +1 h: the hour from now
await page.click('#btnRefresh'); await page.waitForTimeout(3000);
fl = await flag(0);
const fzdz = await I(() => icingHour(processed.flight.hours[0].time).models.ukmo_seamless.flight.cues.start.freezingPrecip);
ok('drizzle: the flag says freezing rain or drizzle (it outranks a red cruise)', fl.flag === 'freezingPrecip' && /freezing rain or drizzle in the forecast/i.test(fl.warn) && fzdz && fzdz.source === 'drizzle', { fl, fzdz });
opts.icingSfc = null;
await page.click('#btnRefresh'); await page.waitForTimeout(3000);
ok('back to the default scenario', (await flag(0)).flag === 'cruise');

// ---- Batch 1j: 2 m temperature in the icing section (the mean of the two models, from the icing request's data)
// ICON and UKMO differ, so the mean is told from either; UKMO ends after 100 h (the mock), so the 1-week window shows ICON alone at the end.
const tIcon = k => +(2 + 5 * Math.sin(k / 6)).toFixed(1), tUkmo = k => +(1 + 4 * Math.sin(k / 6 + 0.4)).toFixed(1);
opts.icingSfc = (m, k) => (m === 'ukmo_seamless' && k >= 100 ? null : { temperature_2m: m === 'icon_seamless' ? tIcon(k) : tUkmo(k) });
await page.click('#btnRefresh'); await page.waitForTimeout(3000);
const tReqs = reqs();
const mean = k => Math.round((k < 100 ? (tIcon(k) + tUkmo(k)) / 2 : tIcon(k)) * 10) / 10;
const tfmt = v => (v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + ' °C';
const expectLine = async () => {
    const n = await I(() => processed.flight.hours.length);
    const vals = Array.from({ length: n }, (_, k) => mean(k));
    const lo = vals.indexOf(Math.min(...vals)), hi = vals.indexOf(Math.max(...vals));
    const lab = await I(([a, b]) => [formatDayHour(processed.flight.hours[a].time), formatDayHour(processed.flight.hours[b].time)], [lo, hi]);
    return { n, text: `${tfmt(vals[0])} now · min ${tfmt(vals[lo])} ${lab[0]} · max ${tfmt(vals[hi])} ${lab[1]}` };
};
const lineText = () => I(() => { const e = document.getElementById('icingTemp'); return document.getElementById('tempSection').classList.contains('hidden') ? null : e.innerText.replace(/\s+/g, ' ').trim(); });
await I(() => { setIcingOpen(false); selectHour(3); }); await page.waitForTimeout(200);
ok('folded: the selected hour\'s temperature in the row, no chart', await I(() => document.getElementById('tempHour').innerText) === tfmt(mean(3)) && await I(() => document.getElementById('tempBody').offsetHeight === 0 && !chartInstances.icingTemp));
await page.click('#btnTemp'); await page.waitForTimeout(500);
let ex = await expectLine();
ok('the temperature panel opens by itself (remembered), icing stays folded; now, min and max (with their hours) of the mean of the two models', await lineText() === ex.text && await I(() => document.getElementById('icingTempBox').offsetHeight > 90 && document.getElementById('icingBody').offsetHeight === 0 && JSON.parse(localStorage.getItem('flysky_temperature_open')) === true), { got: await lineText(), want: ex.text });
await I(() => { setIcingOpen(true); selectHour(0); }); await page.waitForTimeout(500);
await page.click('#windowButtons [data-window="168"]'); await page.waitForTimeout(800);
ex = await expectLine();
const oneModel = await I(() => { const hs = processed.flight.hours; return { n: hs.length, v120: icingTempAt(hs[120].time), v50: icingTempAt(hs[50].time) }; });
ok('1 week: past UKMO\'s end the value is ICON alone, before it the mean', oneModel.n === 168 && oneModel.v120 === tIcon(120) && oneModel.v120 !== mean(50) && oneModel.v50 === mean(50) && tIcon(50) !== mean(50), oneModel);
ok('temperature line over the 1-week window', await lineText() === ex.text, { got: await lineText(), want: ex.text });
await page.click('#windowButtons [data-window="24"]'); await page.waitForTimeout(800);
ex = await expectLine();
// The chart: aligned with the hour bar, the 0 °C line, the selected hour's marker.
const geo = () => I(() => {
    const c = chartInstances.icingTemp, cv = document.getElementById('chart-icingTemp'), r = cv.getBoundingClientRect(), bar = document.getElementById('nowStrip').getBoundingClientRect();
    const cells = document.querySelectorAll('#nowStrip [data-flight-hour]'), n = cells.length;
    const cc = i => { const b = cells[i].getBoundingClientRect(); return b.left + b.width / 2; };
    return { present: !!c && r.height > 90 && r.height < 130, n, hours: processed.flight.hours.length, left: r.left + c.scales.x.getPixelForValue(0) - cc(0), right: r.left + c.scales.x.getPixelForValue(n - 1) - cc(n - 1), boxL: r.left - bar.left, boxW: r.width - bar.width, zero: c.$zero, hour: c.$hour, h: Math.round(r.height) };
});
let g = await geo();
ok('chart in the open section: ~110 px high, its first and last hour within 2 px of the hour bar\'s cells, as wide as the bar', g.present && g.n === g.hours && Math.abs(g.left) <= 2 && Math.abs(g.right) <= 2 && Math.abs(g.boxL) <= 1 && Math.abs(g.boxW) <= 1, g);
// Its own panel after the icing one, with its own band and axis; the summary line's icons; the y labels.
const blk = await I(() => { const b = document.getElementById('tempSection'), s = document.getElementById('icingSection'); return { after: !!(s.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) && !s.contains(b), box: b.contains(document.getElementById('icingTempBox')), bandBg: !!b.querySelector('[data-daynight]').style.background, axisTicks: b.querySelectorAll('[data-flight-axis] > *').length }; });
ok('temperature: a panel of its own after the icing one, with its own day / night band and axis', blk.after && blk.box && blk.bandBg && blk.axisTicks > 0, blk);
const profBand = await I(() => {
    const p = document.getElementById('icingProfile').parentElement, band = p.nextElementSibling, h = document.getElementById('icingHour');
    const bd = band && band.querySelector('[data-daynight]'), ax = band && band.querySelector('[data-flight-axis]');
    return { band: !!bd && !!bd.style.background, axis: !!ax, labels: ax ? ax.children.length : 0, before: !!band && !!(band.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING), pairs: document.querySelectorAll('#icingBody [data-daynight]').length };
});
ok('profile: followed by its own day / night band and axis (with hour labels) before the selected hour\'s details', profBand.band && profBand.axis && profBand.labels > 0 && profBand.before && profBand.pairs === 1, profBand);
const icons = await I(() => { const g = [...document.querySelectorAll('#icingTemp [data-icing-temp-item]')]; const f = (cls, word) => { const i = document.querySelector('#icingTemp .' + cls); const grp = i && i.closest('[data-icing-temp-item]'); return !!grp && g.includes(grp) && grp.style.whiteSpace === 'nowrap' && grp.textContent.includes(word) && /°C/.test(grp.textContent); }; return { n: g.length, min: f('fa-temperature-arrow-down', 'min'), max: f('fa-temperature-arrow-up', 'max') }; });
ok('summary line: the min and max icons, each in the same nowrap group as its value', icons.n === 3 && icons.min && icons.max, icons);
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(600);
const yl = await I(() => { const c = chartInstances.icingTemp, bx = c.$yLabels || [], z = bx.find(b => b.v === 0), zy = c.scales.y.getPixelForValue(0), a = c.chartArea; return { n: bx.length, minLeft: Math.min(...bx.map(b => b.x)), top: Math.min(...bx.map(b => b.y)) - a.top, bottom: a.bottom - Math.max(...bx.map(b => b.y + b.h)), zero: !!z, clear: z ? (z.y + z.h <= zy - 1 || z.y >= zy + 1) : null, left: document.getElementById('chart-icingTemp').getBoundingClientRect().left - document.getElementById('nowStrip').getBoundingClientRect().left, w: Math.round(document.getElementById('chart-icingTemp').getBoundingClientRect().width), tw: Math.round(document.getElementById('nowStrip').getBoundingClientRect().width) }; });
ok('390 px: no y label touches the chart\'s left edge (>= 2 px), none is clipped, the "0°" label is off the 0 °C line, still as wide as the hour bar', yl.n >= 2 && yl.minLeft >= 2 && yl.top >= 0 && yl.bottom >= 0 && yl.zero && yl.clear === true && Math.abs(yl.left) <= 1 && yl.w === yl.tw, yl);
await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(600);
ok('chart: the 0 °C line is drawn when the range crosses 0', g.zero === true && await I(() => Math.min(...chartInstances.icingTemp.data.datasets[0].data) < 0), g);
const tsel = () => I(() => ({ chart: chartInstances.icingTemp.$hour, sel: icingSelIndex(processed.flight.hours), details: document.getElementById('tempHour').innerText }));
await page.locator('#icingStrip [data-icing-hour="5"]').click(); await page.waitForTimeout(300);
let sv = await tsel();
ok('marker follows a tap on the strip, and the row shows that hour\'s temperature', sv.chart === 5 && sv.sel === 5 && sv.details === tfmt(mean(5)), sv);
await page.locator('#icingProfile [data-icing-cell][data-icing-hour="9"]').first().click(); await page.waitForTimeout(300);
sv = await tsel();
ok('marker follows a tap on the profile', sv.chart === 9 && sv.sel === 9 && sv.details === tfmt(mean(9)), sv);
await I(() => document.getElementById('icingTempBox').scrollIntoView({ block: 'center' })); await page.waitForTimeout(200);
const cpos = await I(i => { const c = chartInstances.icingTemp, r = document.getElementById('chart-icingTemp').getBoundingClientRect(); return { x: r.left + c.scales.x.getPixelForValue(i), y: r.top + r.height / 2 }; }, 14);
await page.mouse.click(cpos.x, cpos.y); await page.waitForTimeout(300);
sv = await tsel();
ok('marker follows a tap on the chart (the hour selected as in the strip)', sv.chart === 14 && sv.sel === 14 && sv.details === tfmt(mean(14)), sv);
await page.mouse.move(cpos.x + 40, cpos.y); await page.waitForTimeout(200);
const hv = await tsel();
await page.mouse.move(5, 5); await page.waitForTimeout(200);
sv = await tsel();
ok('hovering the chart previews the hour, leaving returns to the selected one', hv.chart > 14 && sv.chart === 14, { hv, sv });
await I(() => rebuildAllCharts()); await page.waitForTimeout(500);
g = await geo();
ok('rebuilding the charts (back from the background): the temperature chart is drawn again on a new canvas, same hour, still aligned', g.present && g.hour === 14 && Math.abs(g.left) <= 2 && Math.abs(g.right) <= 2, g);
await page.click('#btnTemp'); await page.waitForTimeout(300);
ok('folding the temperature leaves icing open', await I(() => document.getElementById('icingTempBox').offsetHeight === 0 && document.getElementById('icingBody').offsetHeight > 0));
ok('opening the section and the temperature asked no new request', reqs() === tReqs, { n: reqs(), was: tReqs });
await page.click('#btnTemp'); await page.waitForTimeout(300);
// All above freezing: no 0 °C line.
opts.icingSfc = (m, k) => ({ temperature_2m: 6 + (k % 5) * 0.3 });
await page.click('#btnRefresh'); await page.waitForTimeout(3000);
ok('range above 0 °C: no 0 °C line', await I(() => chartInstances.icingTemp.$zero === false));
// Indicator off: nothing of it.
await drawer(true);
await page.locator('label:has(#icingToggle)').click(); await page.waitForTimeout(500);
ok('indicator off: no temperature line, no chart', await lineText() === null && await I(() => !chartInstances.icingTemp && document.getElementById('icingSection').classList.contains('hidden')));
await page.locator('label:has(#icingToggle)').click(); await page.waitForTimeout(600);
await drawer(false);
ok('indicator on again: the line and the chart are back, no new request', await lineText() !== null && await I(() => !!chartInstances.icingTemp) && reqs() === tReqs + 1, { n: reqs(), was: tReqs });
ok('the panel says where the temperature is from', await I(() => /average of DWD ICON and UK Met Office, 2 m above the ground/.test(document.getElementById('tempBody').innerText)));
opts.icingSfc = null;
await page.click('#btnRefresh'); await page.waitForTimeout(3000);

// ---- Ukrainian
await page.selectOption('#langSelect', 'uk'); await I(() => selectHour(0)); await page.waitForTimeout(600);
r = await row();
ok('Ukrainian row', /Обледеніння.*Можливе обледеніння на 400 м \(−4,0 °C, вологість 96 %\) · 2 з 2 моделей/.test(r) && /шар ~380–590 м/.test(r), r);
const tline = () => I(() => (document.querySelector('#btnTemp [data-i18n]').innerText + ': ' + document.getElementById('icingTemp').innerText).replace(/\s+/g, ' ').trim());
const tr = () => I(() => { selectHour(2); const x = document.createElement('div'); x.innerHTML = icingSummaryHtml(processed.flight.hours[2].time, true); const l = x.querySelector('[data-icing-details]'); return { info: document.getElementById('icingInfo').textContent.replace(/\s+/g, ' '), link: l ? l.textContent.trim() : '', title: document.getElementById('btnIcingInfo').getAttribute('aria-label') }; });
let tx = await tr();
ok('Ukrainian: the icing note, its ⓘ and "Icing details"', /це перевірка на можливу небезпеку обледеніння, а не прогноз обледеніння і не оцінка безпеки\. «Ознак немає» не означає «безпечно»/.test(tx.info) && tx.link === 'Деталі обледеніння' && tx.title === 'Про індикатор обледеніння', tx);
ok('Ukrainian: the temperature line and the note', /^Температура 2 м: −3,0 °C зараз · мін −3,0 °C \S+ \d\d:00 · макс −2,0 °C \S+ \d\d:00$/.test(await tline()) && /^Середнє DWD ICON і UK Met Office/.test(await I(() => document.querySelector('[data-i18n="tempNote"]').textContent)), { line: await tline(), info: tx.info });
await page.selectOption('#langSelect', 'pt-BR'); await page.waitForTimeout(600);
tx = await tr();
ok('Portuguese: the temperature line', /^Temperatura a 2 m: −3,0 °C agora · mín −3,0 °C .* · máx −2,0 °C /.test(await tline()), await tline());
ok('Portuguese: the icing note, its ⓘ and "Icing details"', /não uma previsão de gelo nem uma avaliação de segurança\. “Sem sinais” não significa seguro/.test(tx.info) && tx.link === 'Detalhes do gelo' && tx.title === 'Sobre o indicador de gelo', tx);
await I(() => selectHour(0));
await page.selectOption('#langSelect', 'en'); await page.waitForTimeout(400);
ok('no page errors', !errors.filter(e => !/tailwind/.test(e)).length, errors.filter(e => !/tailwind/.test(e)));
await ctx.close();

// ---- A failing icing request: said so, the forecast unaffected; the stored copy offline
{
    const ctx2 = await newContext(b, ctxOpts);
    const p2 = await ctx2.newPage();
    const o2 = { icingFail: 'boom' };
    const { log: log2 } = await routeAll(p2, o2);
    await p2.goto(BASE_URL);
    await p2.evaluate(k => { localStorage.clear(); localStorage.setItem('flysky_last_location', JSON.stringify(k)); }, KYIV);
    await p2.reload(); await p2.waitForTimeout(5000);
    const r2 = await p2.evaluate(() => { const r = document.querySelector('[data-now-icing]'); return { row: r ? r.innerText.replace(/\s*\n\s*/g, ' ') : '', verdict: !!document.querySelector('#nowMain [data-flight-map]'), strip: ['icingSection', 'tempSection'].every(id => !document.getElementById(id).getClientRects().length) }; });
    ok('icing request failing: "data unavailable (boom)", the forecast still shown, no empty panels', /Icing.*data unavailable \(boom\)/.test(r2.row) && r2.verdict && r2.strip, r2);
    // Now it works: read and stored; after a reload with the service failing, the stored copy (under an hour old) is used without asking.
    o2.icingFail = null;
    await p2.click('#btnRefresh'); await p2.waitForTimeout(2500);
    const n = (log2.icingReq || []).length;
    o2.icingFail = 'down';
    await p2.reload(); await p2.waitForTimeout(5000);
    const r3 = await p2.evaluate(() => document.querySelector('[data-now-icing]').innerText);
    ok('stored icing data reused after a reload (no request)', (log2.icingReq || []).length === n && /Potential icing/.test(r3), { n, after: (log2.icingReq || []).length, r3 });
    await ctx2.close();
}
await b.close();
