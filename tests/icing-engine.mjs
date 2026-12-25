// Icing engine (icing.js): unit tests with synthetic Open-Meteo responses.
// Node only (no browser); prints PASS / FAIL lines like the other suites.
//   node icing-engine.mjs
import { createRequire } from 'module';
import fs from 'fs';
import vm from 'vm';

const require = createRequire(import.meta.url);
const I = require('../icing.js');
const ok = (name, cond, extra) => console.log(cond ? 'PASS' : 'FAIL', name, extra !== undefined ? JSON.stringify(extra) : '');
const near = (a, b, tol = 0.01) => Number.isFinite(a) && Math.abs(a - b) <= tol;

// Lowland atmosphere like Kyiv in winter: elevation 169 m; level heights
// above the ground (1000 hPa just below it).
const ELEV = 169;
const AGL = { 1000: -20, 975: 180, 950: 380, 925: 590, 900: 865, 850: 1320, 800: 1800, 700: 2840 };
const TWO = ['icon_seamless', 'ukmo_seamless'];

// A response shaped like Open-Meteo's. `level(model, i, p)` may override
// { z, t, rh } of a level (null drops it: no data); `sfc(model, i)` the
// surface values. Default: cold, dry air — no icing signs.
function makeBody({ hours = 6, models = TWO, elevation = ELEV, agl = AGL, level = () => ({}), sfc = () => ({}) } = {}) {
    const hourly = { time: Array.from({ length: hours }, (_, i) => `2026-01-10T${String(i).padStart(2, '0')}:00`) };
    const put = (name, m, i, v) => {
        const key = models.length > 1 ? `${name}_${m}` : name;
        (hourly[key] || (hourly[key] = Array(hours).fill(null)))[i] = v;
    };
    models.forEach(m => {
        for (let i = 0; i < hours; i++) {
            I.LEVELS.forEach(p => {
                const o = level(m, i, p);
                const v = o === null ? { z: null, t: null, rh: null } : { z: elevation + agl[p], t: -4 - agl[p] * 0.005, rh: 60, ...o };
                put(`geopotential_height_${p}hPa`, m, i, v.z);
                put(`temperature_${p}hPa`, m, i, v.t);
                put(`relative_humidity_${p}hPa`, m, i, v.rh);
            });
            const s = sfc(m, i);
            const v = s === null ? { t2: null, rh2: null, code: null, vis: null, precip: null, ps: null, rain: null, low: null }
                : { t2: -3, rh2: 80, code: 3, vis: 20000, precip: 0, ps: null, rain: null, low: null, ...s };
            put('temperature_2m', m, i, v.t2);
            put('relative_humidity_2m', m, i, v.rh2);
            put('weather_code', m, i, v.code);
            put('visibility', m, i, v.vis);
            put('precipitation', m, i, v.precip);
            put('surface_pressure', m, i, v.ps);
            put('rain', m, i, v.rain);
            put('cloud_cover_low', m, i, v.low);
        }
    });
    return { latitude: 50.45, longitude: 30.52, elevation, hourly };
}
const WET = { t: -4, rh: 96 };      // sub-zero, near saturation: red
const run = (body, opts) => I.evaluate(body, opts);
const h0 = (body, opts) => run(body, opts).hours[0];

// ---- Request and cost
{
    const p = I.requestParams({ latitude: 50.45, longitude: 30.52, elevation: ELEV });
    const vars = p.hourly.split(',');
    ok('request: ICON + UKMO by default', p.models === 'icon_seamless,ukmo_seamless', p.models);
    ok('request: levels 1000–850 hPa with T and RH (no heights: they come from the surface pressure), plus T at 700 hPa', ['1000', '975', '950', '925', '900', '850'].every(l => vars.includes(`temperature_${l}hPa`) && vars.includes(`relative_humidity_${l}hPa`)) && !vars.some(v => v.startsWith('geopotential_height')) && vars.includes('temperature_700hPa') && !vars.includes('temperature_800hPa'));
    ok('request: surface variables incl. surface pressure, rain and low cloud', ['surface_pressure', 'temperature_2m', 'relative_humidity_2m', 'weather_code', 'visibility', 'precipitation', 'rain', 'cloud_cover_low'].every(v => vars.includes(v)));
    ok('request: 21 variables × 2 models = 4.2 calls', near(I.requestCost(p), 4.2), I.requestCost(p));
    const high = I.requestParams({ latitude: 0, longitude: 0, heightM: 1500, elevation: ELEV }).hourly.split(',');
    ok('request: 1500 m above takeoff asks up to 800 hPa', high.includes('relative_humidity_800hPa'));
    const mtn = I.requestParams({ latitude: 0, longitude: 0, elevation: 2025 }).hourly.split(',');
    ok('request: high ground asks 800 and 700 hPa only (levels inside the terrain left out), 700 hPa once', mtn.includes('relative_humidity_700hPa') && mtn.filter(v => v === 'temperature_700hPa').length === 1 && !mtn.includes('temperature_850hPa') && !mtn.includes('temperature_1000hPa'), mtn.filter(v => v.endsWith('hPa')));
    ok('request: 400 m ground leaves 1000 hPa out', !I.requestParams({ latitude: 0, longitude: 0, elevation: 400 }).hourly.includes('temperature_1000hPa'));
    ok('request: same timezone as the forecast (auto)', p.timezone === 'auto' && p.forecast_days === 8);
    ok('cost: 16 locations × 2 variables = 16 (Phase 0)', I.requestCost({ latitude: Array(16).fill(50).join(','), hourly: 'a,b', forecast_days: 2 }) === 16);
    ok('cost: 1 location × 15 variables = 1.5 (Phase 0)', near(I.requestCost({ latitude: 50, hourly: Array(15).fill('x').join(','), forecast_days: 8 }), 1.5));
    ok('cost: 27 variables × 8 models, 31 days = 47.83 (Phase 0)', near(I.requestCost({ latitude: 50, hourly: Array(27).fill('x').join(','), models: Object.keys(I.MODELS).join(','), forecast_days: 31 }), 47.83, 0.01));
}

// ---- Response parsing
{
    const s = I.splitModels({ time: ['t'], temperature_950hPa_icon_seamless: [1], temperature_950hPa_ukmo_seamless: [2], temperature_2m_icon_seamless: [3] }, TWO);
    ok('split: columns go to their model', s.icon_seamless.temperature_950hPa[0] === 1 && s.ukmo_seamless.temperature_950hPa[0] === 2 && s.icon_seamless.temperature_2m[0] === 3);
    const one = I.splitModels({ time: ['t'], temperature_950hPa: [5] }, ['icon_seamless']);
    ok('split: one model keeps plain names', one.icon_seamless.temperature_950hPa[0] === 5);
}

// ---- Evidence rules
{
    ok('level: −4 °C, 96 % → red', I.levelState(-4, 96) === 'red');
    ok('level: −5 °C, 85 % → marginal', I.levelState(-5, 85) === 'marginal');
    ok('level: +0.5 °C, 95 % → marginal (temperature margin)', I.levelState(0.5, 95) === 'marginal');
    ok('level: −25 °C, 95 % → red (well above ice saturation)', I.levelState(-25, 95) === 'red');
    ok('level: −35 °C, 95 % → none', I.levelState(-35, 95) === 'none');
    ok('level: +1.5 °C, 95 % → marginal, +2.5 °C → none', I.levelState(1.5, 95) === 'marginal' && I.levelState(2.5, 95) === 'none');
    ok('level: −5 °C, 70 % → none', I.levelState(-5, 70) === 'none');
    ok('level: +3 °C, 99 % → none', I.levelState(3, 99) === 'none');
    ok('level: missing RH → unknown', I.levelState(-5, null) === 'unknown');
    ok('RH: ECMWF 95 % at −15 °C is ≈ 84 % over water', near(I.rhOverWater(95, -15, 'ecmwf'), 83.6, 0.5), I.rhOverWater(95, -15, 'ecmwf'));
    ok('RH: over ice at −10 °C × 0.907 over water', near(I.rhOverWater(100, -10, 'ice'), 90.7, 0.3));
    ok('RH: water convention unchanged', I.rhOverWater(95, -15, 'water') === 95);
    ok('dew point: 10 °C, 50 % ≈ 0 °C', near(I.dewPoint(10, 50), 0, 0.5), I.dewPoint(10, 50));
}

// ---- Mode A, one model's flight
{
    const dry = h0(makeBody());
    ok('cold and dry: no icing signs', dry.state === 'none' && dry.models.icon_seamless.flight.state === 'none', dry.state);
    ok('cold and dry: both models known', dry.combined.known === 2 && dry.combined.total === 2);
    ok('cold and dry: clear up to 800 hPa (the ~1 km gap to 700 hPa is not "clear")', dry.models.icon_seamless.layers.clearToAgl === AGL[800] && dry.models.icon_seamless.layers.topOfDataAgl === AGL[700] && !dry.models.icon_seamless.layers.layers.length);
    const fl = dry.models.icon_seamless.flight;
    ok('climb: 400 m at 2 m/s = 3.33 min', near(Object.values(fl.climb.minutes).reduce((a, b) => a + b, 0), 400 / 2 / 60));
    ok('cruise: 2 h = two hourly slots, 120 min', fl.cruise.slots.length === 2 && fl.cruise.minutes.none === 120);
    ok('descent at the hour the flight ends', fl.descent.index === 2);
    ok('flight height 400 m above takeoff → 569 m above sea level', fl.targetAsl === ELEV + 400);
}
{
    // Layer at the flight altitude: 950 and 925 hPa saturated, −4 °C.
    const body = makeBody({ level: (m, i, p) => (p === 950 || p === 925 ? WET : {}) });
    const h = h0(body), f = h.models.icon_seamless.flight, L = h.models.icon_seamless.layers;
    ok('layer at flight altitude: red, cruise red', h.state === 'red' && f.cruise.state === 'red' && !f.climbOnly);
    ok('layer at flight altitude: cruise from 950 + 925 hPa', f.cruise.slots[0].levels.join() === '950,925' && !f.cruise.slots[0].coarse, f.cruise.slots[0]);
    ok('layer at flight altitude: climb red from 180 m (220 m at 2 m/s = 1.83 min)', near(f.climb.minutes.red, 220 / 2 / 60), f.climb.minutes);
    ok('layer report: red at 380–590 m, clear at 180 and 865 m', L.layers.length === 1 && L.layers[0].bottomAgl === 380 && L.layers[0].topAgl === 590 && L.layers[0].belowAgl === 180 && L.layers[0].aboveAgl === 865, L.layers[0]);
    ok('layer report: −4 °C, clear below 180 m', L.layers[0].tMin === -4 && L.layers[0].tMax === -4 && L.clearToAgl === 180);
}
{
    // Layer only below the flight altitude (975 hPa).
    const h = h0(makeBody({ level: (m, i, p) => (p === 975 ? WET : {}) }));
    const f = h.models.icon_seamless.flight;
    ok('layer below only: red, climb only', h.state === 'red' && f.climbOnly && f.cruise.state === 'none');
    ok('layer below only: 380 m of climb in it (worse of the levels around)', near(f.climb.minutes.red, 380 / 2 / 60), f.climb.minutes);
    ok('layer below only: descent red too', f.descent.state === 'red');
}
{
    // Layer above the flight altitude only (900 hPa).
    const h = h0(makeBody({ level: (m, i, p) => (p === 900 ? WET : {}) }));
    const L = h.models.icon_seamless.layers;
    ok('layer above only: no icing signs on the flight', h.state === 'none');
    ok('layer above only: reported at 865 m, clear to 590 m', L.layers.length === 1 && L.layers[0].bottomAgl === 865 && L.clearToAgl === 590);
}
{
    // Two layers separated by moist (marginal) air; warm above the upper one.
    const h = h0(makeBody({ level: (m, i, p) => (p === 975 || p === 900 ? WET : p === 950 ? { rh: 85 } : p === 850 ? { t: 2, rh: 50 } : {}) }));
    const L = h.models.icon_seamless.layers.layers;
    ok('two layers', L.length === 2 && L[0].bottomAgl === 180 && L[1].bottomAgl === 865, L.map(l => [l.bottomAgl, l.topAgl]));
    ok('upper layer: dry or warm above', L[1].dryOrWarmAbove === true && L[0].dryOrWarmAbove === false);
}

// ---- Surface cues
{
    const fog = h0(makeBody({ sfc: () => ({ code: 48, t2: -2 }) })).models.icon_seamless;
    ok('rime fog code 48: red, climb only, source code', fog.flight.state === 'red' && fog.flight.climbOnly && fog.flight.cues.start.fog.source === 'code');
    ok('fog: nothing clear from the ground', fog.layers.clearToAgl === 0);
    const vis = h0(makeBody({ sfc: () => ({ t2: -2, vis: 500 }) })).models.icon_seamless.flight;
    ok('fog: −2 °C and 500 m visibility', vis.state === 'red' && vis.cues.start.fog.source === 'visibility');
    const hum = h0(makeBody({ sfc: () => ({ t2: -2, rh2: 98, vis: null }) })).models.icon_seamless.flight;
    ok('fog: −2 °C and 98 % without visibility data', hum.state === 'red' && hum.cues.start.fog.source === 'humidity');
    const mist = h0(makeBody({ sfc: () => ({ t2: -2, rh2: 92 }) })).models.icon_seamless.flight;
    ok('2 m at −2 °C, 92 %: no fog, and the 2 m layer never takes the 90 % rule', mist.state === 'none' && !mist.cues.start.fog);
    const warm = h0(makeBody({ sfc: () => ({ t2: 2, vis: 300 }) })).models.icon_seamless.flight;
    ok('fog above 0 °C: no cue', warm.state === 'none');
}
{
    const fzra = h0(makeBody({ sfc: () => ({ code: 66, t2: -1, precip: 0.4 }) })).models.icon_seamless.flight;
    ok('freezing rain code 66: red, also in the cruise', fzra.state === 'red' && fzra.cruise.state === 'red' && fzra.cues.start.freezingPrecip.source === 'code');
    const nose = h0(makeBody({ level: (m, i, p) => (p === 850 ? { t: 2, rh: 95 } : {}), sfc: () => ({ t2: -1, precip: 0.5 }) })).models.icon_seamless.flight;
    ok('warm nose: rain, −1 °C at 2 m, +2 °C at 850 hPa → freezing precipitation', nose.state === 'red' && nose.cues.start.freezingPrecip.source === 'profile' && nose.cues.start.freezingPrecip.warmLevel === 850, nose.cues.start);
    const dryNose = h0(makeBody({ level: (m, i, p) => (p === 850 ? { t: 2 } : {}), sfc: () => ({ t2: -1, precip: 0 }) })).models.icon_seamless.flight;
    ok('warm layer without precipitation: no cue', dryNose.state === 'none');
    const warmGround = h0(makeBody({ level: (m, i, p) => (p === 850 ? { t: 2 } : {}), sfc: () => ({ t2: 1, precip: 1 }) })).models.icon_seamless.flight;
    ok('rain with +1 °C at 2 m: no freezing cue', warmGround.state === 'none');
}

// ---- Heights: masking, missing levels, high ground
{
    // 1000 hPa is 20 m below ground in AGL: masked even if saturated.
    const h = h0(makeBody({ level: (m, i, p) => (p === 1000 ? WET : {}) }));
    ok('level below ground is masked', h.state === 'none' && !h.models.icon_seamless.layers.layers.length);
    // A model without 975 / 950 hPa (like ECMWF IFS): 925 hPa only, flagged coarse; 2 m never used.
    const ifs = h0(makeBody({ models: ['ecmwf_ifs025'], level: (m, i, p) => ([975, 950, 900, 800].includes(p) ? null : {}), sfc: () => ({ t2: -2, rh2: 95 }) }), { models: ['ecmwf_ifs025'] });
    const slot = ifs.models.ecmwf_ifs025.flight.cruise.slots[0];
    ok('missing levels: 925 hPa used, coarse, not the 2 m layer', slot.levels.join() === '925' && slot.coarse === true && slot.state === 'none', slot);
    // ECMWF RH: 95 % at −15 °C is marginal after conversion, red for ICON.
    const conv = h0(makeBody({ models: ['ecmwf_ifs025', 'icon_seamless'], level: (m, i, p) => (p === 950 || p === 925 ? { t: -15, rh: 95 } : {}) }), { models: ['ecmwf_ifs025', 'icon_seamless'] });
    ok('RH normalisation: same reported RH, ECMWF marginal, ICON red', conv.models.ecmwf_ifs025.flight.cruise.state === 'marginal' && conv.models.icon_seamless.flight.cruise.state === 'red');
    // High ground: every level up to 800 hPa below the terrain.
    const mtnAgl = Object.fromEntries(Object.entries(I.STD_HEIGHT).map(([p, z]) => [p, z - 2025]));
    const mtn = h0(makeBody({ elevation: 2025, agl: mtnAgl, level: () => WET }));
    const f = mtn.models.icon_seamless.flight;
    ok('high ground: levels inside the terrain ignored, flight unknown (no level near 2425 m)', mtn.state === 'unknown' && f.cruise.slots[0].reason === 'no-level-near', f.cruise.slots[0]);
    const dryMtn = h0(makeBody({ elevation: 2025, agl: mtnAgl })).models.icon_seamless.layers;
    ok('high ground: not "clear" over a gap of ~1 km without a level', dryMtn.clearToAgl === 0 && dryMtn.topOfDataAgl > 900, dryMtn);
    // Route point where the ground is higher than the flight height.
    const cols = I.splitModels(makeBody({ models: ['icon_seamless'], elevation: 600 }).hourly, ['icon_seamless']).icon_seamless;
    const pt = I.pointState(cols, 0, 600, ELEV + 400, 'icon_seamless');
    ok('route point below ground: unknown, below-ground', pt.state === 'unknown' && pt.reason === 'below-ground', pt);
    const cols2 = I.splitModels(makeBody({ models: ['icon_seamless'], level: (m, i, p) => (p === 950 ? WET : {}) }).hourly, ['icon_seamless']).icon_seamless;
    const pt2 = I.pointState(cols2, 0, ELEV, ELEV + 400, 'icon_seamless');
    ok('route point: layer at the flight height → red, 400 m above the ground', pt2.state === 'red' && pt2.agl === 400);
}

// ---- Several models, time
{
    const split = h0(makeBody({ level: (m, i, p) => (m === 'icon_seamless' && (p === 950 || p === 925) ? WET : {}) }));
    ok('disagreeing models: red if either (v1)', split.state === 'red' && split.combined.red === 1 && split.combined.known === 2 && split.combined.redModels.join() === 'icon_seamless');
    const maj = h0(makeBody({ level: (m, i, p) => (m === 'icon_seamless' && (p === 950 || p === 925) ? WET : {}) }), { rule: 'majority' });
    ok('majority rule: 1 of 2 red is not red', maj.state === 'none');
    const horizon = run(makeBody({ level: (m, i, p) => (m === 'ukmo_seamless' && i >= 3 ? null : {}), sfc: (m, i) => (m === 'ukmo_seamless' && i >= 3 ? null : {}) }));
    ok('model beyond its forecast length: left out, counted', horizon.hours[3].combined.known === 1 && horizon.hours[3].combined.total === 2 && horizon.hours[3].models.ukmo_seamless.flight.state === 'unknown');
    const none = h0(makeBody({ level: () => null, sfc: () => null }));
    ok('no data at all: unknown', none.state === 'unknown' && none.combined.known === 0);
}
{
    // Layer at the flight altitude only at hours 2–3.
    const r = run(makeBody({ hours: 8, level: (m, i, p) => ((i === 2 || i === 3) && (p === 950 || p === 925) ? WET : {}) }));
    const d0 = r.hours[0].models.icon_seamless.flight, d1 = r.hours[1].models.icon_seamless.flight, d4 = r.hours[4].models.icon_seamless.flight;
    ok('time: leaving 2 h before — cruise clear, red on the descent', d0.state === 'red' && d0.cruise.state === 'none' && d0.descent.state === 'red' && d0.climbOnly);
    ok('time: leaving 1 h before — 60 min of cruise in it', d1.cruise.minutes.red === 60 && d1.cruise.minutes.none === 60);
    ok('time: leaving after it — no icing signs', d4.state === 'none');
    const last = r.hours[7].models.icon_seamless.flight;
    ok('flight running past the data: partly unknown', last.partlyUnknown && last.descent.state === 'unknown');
    const short = run(makeBody(), { profile: { durationMin: 30 } }).hours[0].models.icon_seamless.flight;
    ok('30 min flight: one slot of 30 min', short.cruise.slots.length === 1 && short.cruise.minutes.none === 30);
}
{
    const low = run(makeBody({ sfc: () => ({ t2: -1, vis: 400 }) }), { profile: { heightM: 10 } }).hours[0].models.icon_seamless.flight;
    ok('10 m flight: surface cues only (fog → red)', low.state === 'red' && !low.climb.bands.length);
    const lowOk = run(makeBody(), { profile: { heightM: 10 } }).hours[0].models.icon_seamless.flight;
    ok('10 m flight without cues: none, fully known', lowOk.state === 'none' && !lowOk.partlyUnknown, lowOk);
    const strict = run(makeBody({ level: (m, i, p) => (p === 950 ? { t: -4, rh: 92 } : {}) }), { thresholds: { rhRed: 95 } }).hours[0];
    ok('thresholds: RH 92 % is marginal with rhRed 95', strict.models.icon_seamless.flight.cruise.state === 'marginal');
}


// ---- v2: heights from the surface pressure, cues, strong signal
{
    // No geopotential height: 950 hPa above a 995 hPa surface at −5 °C, dry: 29.27 m/K × 268.15 K × ln(995/950).
    const body = makeBody({ level: (m, i, p) => ({ z: null, t: -5, rh: 0 }), sfc: () => ({ ps: 995, t2: -5, rh2: 0 }) });
    const prof = I.profileAt(I.splitModels(body.hourly, TWO).icon_seamless, 0, ELEV, 'icon_seamless');
    const l950 = prof.levels.find(l => l.p === 950), l1000 = prof.levels.find(l => l.p === 1000);
    const want = 287.05 / 9.80665 * 268.15 * Math.log(995 / 950);
    ok('heights from the surface pressure (hypsometric)', near(l950.agl, want, 0.5) && near(l950.z, ELEV + want, 0.5), { got: l950.agl, want });
    ok('a level at a higher pressure than the surface: below the ground, not used', l1000.agl < 0 && !l1000.valid);
    const mixed = I.profileAt(I.splitModels(makeBody().hourly, TWO).icon_seamless, 0, ELEV, 'icon_seamless');
    ok('geopotential height used when it is there', mixed.levels.find(l => l.p === 950).agl === AGL[950]);
}
{
    // Freezing drizzle from supercooled stratus: drizzle, −2 °C at 2 m, a red layer at 975 + 950 hPa (−4 °C), dry above, nothing above 0 °C.
    const drz = { t2: -2, precip: 0.3 };
    const layer = (m, i, p) => (p === 975 || p === 950 ? WET : {});
    const h = h0(makeBody({ level: layer, sfc: () => drz }));
    const f = h.models.icon_seamless.flight;
    ok('freezing drizzle from stratus (no warm nose): red in every phase, source drizzle', f.cues.start.freezingPrecip && f.cues.start.freezingPrecip.source === 'drizzle' && f.cruise.state === 'red' && h.strong === 'freezingPrecip', f.cues.start);
    const cold = h0(makeBody({ level: (m, i, p) => (p === 975 || p === 950 ? { t: -15, rh: 96 } : p === 925 ? { t: -16 } : {}), sfc: () => drz })).models.icon_seamless.flight;
    ok('stratus top colder than −12 °C: no drizzle cue', !cold.cues.start.freezingPrecip);
    const dry = h0(makeBody({ level: layer, sfc: () => ({ t2: -2, precip: 0 }) })).models.icon_seamless.flight;
    ok('no precipitation: no drizzle cue', !dry.cues.start.freezingPrecip);
    const moistAbove = h0(makeBody({ level: (m, i, p) => (p === 975 || p === 950 ? WET : p === 925 ? { rh: 85 } : {}), sfc: () => drz })).models.icon_seamless.flight;
    ok('moist air above the layer (not a capped deck): no drizzle cue', !moistAbove.cues.start.freezingPrecip);
}
{
    const rainy = h0(makeBody({ sfc: () => ({ t2: -1, precip: 0.4, rain: 0.4 }) }));
    ok('ICON rain at −1 °C: freezing rain / drizzle (own rain–snow split)', rainy.models.icon_seamless.flight.cues.start.freezingPrecip && rainy.models.icon_seamless.flight.cues.start.freezingPrecip.source === 'rain');
    ok('UKMO rain at −1 °C: no cue (its split follows the 2 m temperature)', !rainy.models.ukmo_seamless.flight.cues.start.freezingPrecip);
}
{
    const thin = h0(makeBody({ sfc: () => ({ t2: -2, low: 95 }) }));
    const f = thin.models.icon_seamless.flight;
    ok('much low cloud, all sub-zero, no red level: marginal (thin layer between levels)', f.state === 'marginal' && f.cues.start.thinLayer && f.cues.start.thinLayer.pct === 95, f.state);
    const warmLayer = h0(makeBody({ level: (m, i, p) => (p === 900 ? { t: 2 } : {}), sfc: () => ({ t2: -2, low: 95 }) })).models.icon_seamless.flight;
    ok('a level above 0 °C within 2 km: no thin-layer cue', !warmLayer.cues.start.thinLayer);
}
{
    const both = h0(makeBody({ level: (m, i, p) => (p === 950 || p === 925 ? WET : {}) }));
    const one = h0(makeBody({ level: (m, i, p) => (m === 'icon_seamless' && (p === 950 || p === 925) ? WET : {}) }));
    const climb = h0(makeBody({ level: (m, i, p) => (p === 975 ? WET : {}) }));
    ok('strong signal: cruise red in 2 of 2 models; not for one model or climb only', both.strong === 'cruise' && one.strong === null && climb.strong === null, [both.strong, one.strong, climb.strong]);
}

// ---- Precipitation describes the hour before its timestamp
{
    const next = h0(makeBody({ sfc: (m, i) => ({ t2: -1, precip: i === 1 ? 0.4 : 0, rain: i === 1 ? 0.4 : 0 }) }));
    const same = h0(makeBody({ sfc: (m, i) => ({ t2: -1, precip: i === 0 ? 0.4 : 0, rain: i === 0 ? 0.4 : 0 }) }));
    ok('rain stamped +1 h is the departure hour\'s (ICON rain cue at hour 0)', !!next.models.icon_seamless.flight.cues.start.freezingPrecip);
    ok('rain stamped at the hour itself belongs to the hour before: no cue at hour 0', !same.models.icon_seamless.flight.cues.start.freezingPrecip);
}

// ---- Route (calculator): levels, request, points from a route-style answer, climb / descent at A
{
    ok('route levels: 975 / 950 / 925 hPa for 579 m above sea level', I.routeLevels(579).join() === '975,950,925', I.routeLevels(579));
    ok('route levels: 850 / 800 for 1679 m, 800 / 700 over the mountains (2425 m), every level between for 500–900 m',
        I.routeLevels(1679).join() === '850,800' && I.routeLevels(2425).join() === '800,700' && I.routeLevels(500, 900).join() === '975,950,925,900,850', [I.routeLevels(1679), I.routeLevels(2425), I.routeLevels(500, 900)]);
    const p = I.routeRequestParams({ latitudes: [50.5, 50.5], longitudes: [30.8, 31.1], zMin: 579, zMax: 579 });
    ok('route request: T / RH at three levels + surface pressure, 2 m temperature, weather code; GMT, 2 days, 2 points → 3.6 calls',
        p.hourly === 'temperature_975hPa,relative_humidity_975hPa,temperature_950hPa,relative_humidity_950hPa,temperature_925hPa,relative_humidity_925hPa,surface_pressure,temperature_2m,weather_code'
        && p.latitude === '50.5,50.5' && p.timezone === 'GMT' && p.forecast_days === 2 && p.models === 'icon_seamless,ukmo_seamless' && near(I.requestCost(p), 3.6), { p, cost: I.requestCost(p) });
    // A route-style answer: only the asked levels, no heights, no other surface values.
    const keep = new Set(p.hourly.split(','));
    const routeBody = o => {
        const full = makeBody(o);
        Object.keys(full.hourly).forEach(k => { if (k !== 'time' && !keep.has(k.replace(/_(icon_seamless|ukmo_seamless)$/, ''))) delete full.hourly[k]; });
        return full;
    };
    const wet = routeBody({ level: (m, i, p) => (p === 950 || p === 925 ? WET : {}), sfc: () => ({ ps: 997 }) });
    const cols = I.splitModels(wet.hourly, TWO);
    const at = I.pointState(cols.icon_seamless, 0, ELEV, ELEV + 400, 'icon_seamless');
    const l950 = I.profileAt(cols.icon_seamless, 0, ELEV, 'icon_seamless').levels.find(l => l.p === 950);
    ok('route point: heights from the surface pressure without the lower levels (950 hPa ≈ 390 m above the ground), 400 m red', at.state === 'red' && l950.agl > 350 && l950.agl < 430, { state: at.state, agl: l950 && l950.agl });
    const code = routeBody({ sfc: () => ({ ps: 997, code: 66 }) });
    const fz = I.pointState(I.splitModels(code.hourly, TWO).ukmo_seamless, 0, ELEV, ELEV + 400, 'ukmo_seamless');
    ok('route point: freezing rain code → red, source code', fz.state === 'red' && fz.freezingPrecip && fz.freezingPrecip.source === 'code', fz);
    const hill = I.pointState(cols.icon_seamless, 0, 700, 600, 'icon_seamless');
    ok('route point below the ground there: unknown, below-ground', hill.state === 'unknown' && hill.reason === 'below-ground', hill);
    // climb / descent at A from a full column
    const low = makeBody({ level: (m, i, p) => (p === 975 ? WET : {}) });
    const prof = I.profileAt(I.splitModels(low.hourly, TWO).icon_seamless, 0, ELEV, 'icon_seamless');
    const c = I.columnPhase(prof, 400, 2);
    ok('column at A: a low layer → climb red through the bands to ~380 m, minutes at the rate', c.state === 'red' && near(c.minutes.red, 380 / 2 / 60, 0.02) && c.bands[0].fromAgl === 0, c);
    const fog = I.columnPhase(I.profileAt(I.splitModels(makeBody({ sfc: () => ({ t2: -2, vis: 300 }) }).hourly, TWO).icon_seamless, 0, ELEV, 'icon_seamless'), 400, 2);
    ok('column at A: freezing fog at the ground → red', fog.state === 'red' && !!fog.fog, fog.state);
    const dry = I.columnPhase(I.profileAt(I.splitModels(makeBody().hourly, TWO).icon_seamless, 0, ELEV, 'icon_seamless'), 400, 2);
    const ten = I.columnPhase(I.profileAt(I.splitModels(makeBody().hourly, TWO).icon_seamless, 0, ELEV, 'icon_seamless'), 10, 2);
    ok('column at A: cold and dry → none; a 10 m flight: no bands, none', dry.state === 'none' && ten.state === 'none' && !ten.bands.length, [dry.state, ten.state]);
}

// ---- Browser global
{
    const sandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync(new URL('../icing.js', import.meta.url), 'utf8'), sandbox);
    ok('browser: window.FlySkyIcing', sandbox.window.FlySkyIcing && typeof sandbox.window.FlySkyIcing.evaluate === 'function');
}

// ---- A model's own cloud layers (DWD ICON): cloud and temperature instead of humidity
{
    const EDGES = [0, 20, 64, 127, 206, 299, 407, 528, 662, 809, 967];
    // spec: { layer: [cloud %, °C, water] }; the rest clear at −3 °C.
    const own = (spec = {}) => EDGES.slice(1).map((hi, i) => { const [v, t, q] = spec[i] || [0, -3, 0]; return { lo: EDGES[i], hi, v, t, q: q || 0 }; });
    const evalOwn = (spec, { heightM = 600, body = makeBody(), ownOf } = {}) => run(body, { profile: { heightM, durationMin: 60 }, own: { icon_seamless: ownOf || (() => own(spec)) } }).hours[0].models;
    const icon = (spec, o) => evalOwn(spec, o).icon_seamless, st = (spec, o) => icon(spec, o).flight;
    const S = (v, t) => I.ownState({ v, t });
    ok('own layer: red from 50 % cloud at 0 °C or colder', S(50, 0) === 'red' && S(100, -30) === 'red' && S(48, -5) === 'marginal' && S(50, 0.1) === 'marginal');
    ok('own layer: marginal with 10–49 % or up to +2 °C, else none; no value: unknown', S(10, -5) === 'marginal' && S(8, -5) === 'none' && S(100, 2) === 'marginal' && S(100, 2.1) === 'none' && S(null, -5) === 'unknown' && S(80, null) === 'unknown' && S(100, -31) === 'none');
    const W = (v, t, q) => I.ownState({ v, t, q });
    ok('liquid water only adds: red at 0 °C or colder with any cloud, marginal just above', W(20, -1, 0.02) === 'red' && W(0, 0, 0.02) === 'red' && W(4, 1, 0.02) === 'marginal' && W(20, 2.1, 0.5) === 'none' && W(100, -31, 0.5) === 'none');
    ok('no liquid water, or no data on it, lowers nothing', [0, null, undefined].every(q => W(60, -3, q) === 'red' && W(20, -3, q) === 'marginal' && W(60, 1, q) === 'marginal'));
    const close = (v, t, q) => { const o = st({ 7: [v, t, q] }).cruise.slots[0].own; return o ? o.close : null; };
    ok('close to icing: liquid water above 0 up to +0.5 °C', close(100, 0.5, 0.3) === true && close(100, 0.1, 0.02) === true && close(100, 0.6, 0.3) === false && close(100, 0.3, 0) === false && close(100, 0, 0.3) === false);
    const pickOf = st({ 7: [100, -1, 0], 6: [60, -1, 0.04] }, { heightM: 540 }).cruise.slots[0].own;
    ok('of two red layers the one with liquid water is named', pickOf.lo === 407, pickOf);
    const wb = st({ 3: [80, -1, 0.1], 4: [80, -1, 0] }).climb.bands.filter(b => b.state === 'red');
    ok('the climb tells the liquid water of its layers', wb.length === 1 && wb[0].wet && !wb[0].close, wb);
    const wetAll = makeBody({ level: () => WET });
    const f0 = st({}, { body: wetAll }), u = evalOwn({}, { body: wetAll }).ukmo_seamless.flight;
    ok('humid without cloud: ICON only marginal in every phase, UK Met Office red', f0.state === 'marginal' && f0.cruise.state === 'marginal' && f0.climb.state === 'marginal' && u.state === 'red', [f0.state, u.state]);
    const f1 = st({ 7: [76, -1, 0.12] });
    ok('dry by humidity, cloud in the layer flown: red, with the layer named', f1.cruise.state === 'red' && f1.cruise.slots[0].own.lo === 528 && f1.cruise.slots[0].own.q === 0.12 && f1.cruise.slots[0].t === -1, f1.cruise.slots[0]);
    const f2 = st({ 5: [80, -1] });
    ok('cloud only under the flight altitude: red on the climb for that layer only', f2.cruise.state === 'none' && f2.climb.state === 'red' && f2.climbOnly && f2.climb.bands.filter(b => b.state === 'red').map(b => [b.fromAgl, b.toAgl]).join() === '299,407' && near(f2.climb.minutes.red, 108 / 2 / 60), f2.climb.bands);
    ok('a cloud layer within 50 m of the altitude counts, farther not', st({ 8: [80, -1] }, { heightM: 620 }).cruise.state === 'red' && st({ 8: [80, -1] }, { heightM: 600 }).cruise.state === 'none');
    ok('cloud above the altitude: no signs', st({ 9: [100, -5] }).state === 'none');
    ok('just above 0 °C (Zaporizhzhia, 25 December: 75 % at +0.4 °C): marginal', st({ 5: [75, 0.4] }, { heightM: 350 }).cruise.state === 'marginal');
    const L = icon({ 5: [80, -1], 6: [60, -2] }).layers;
    ok('icing layer: the real edges, clear below', L.layers.length === 1 && L.layers[0].bottomAgl === 299 && L.layers[0].topAgl === 528 && L.clearToAgl === 299 && L.layers[0].tMin === -2 && L.layers[0].dryOrWarmAbove, L);
    const thin = makeBody({ sfc: () => ({ low: 100 }) });
    ok('the thin-layer cue does not count within the own layers, but above them', st({}, { body: thin }).state === 'none' && st({}, { body: thin, heightM: 1500 }).state === 'marginal' && run(thin, { profile: { heightM: 600 } }).hours[0].models.icon_seamless.flight.state === 'marginal');
    const above = makeBody({ level: (m, i, p) => (p <= 850 ? WET : {}) });
    ok('above the own layers: humidity as before', st({}, { body: above, heightM: 1500 }).cruise.state === 'red' && st({}, { body: above, heightM: 600 }).cruise.state === 'none');
    const fzp = makeBody({ sfc: () => ({ code: 66 }) }), fog = makeBody({ sfc: () => ({ code: 48 }) });
    ok('freezing rain and freezing fog stay red', st({}, { body: fzp }).state === 'red' && st({}, { body: fog }).state === 'red');
    const drizzle = makeBody({ level: (m, i, p) => (p === 950 || p === 925 ? WET : { rh: 50 }), sfc: () => ({ precip: 0.3 }) });
    ok('freezing drizzle from humid stratus stays red', st({}, { body: drizzle }).cruise.slots[0].freezingPrecip.source === 'drizzle');
    const some = run(makeBody({ level: () => WET }), { profile: { heightM: 600, durationMin: 60 }, own: { icon_seamless: tm => (tm < '2026-01-10T03' ? own() : null) } }).hours.map(h => h.models.icon_seamless.flight.cruise.state);
    ok('hours without layers: by humidity again', some.slice(0, 5).join() === 'marginal,marginal,marginal,red,red', some);
    const cols = I.splitModels(wetAll.hourly, TWO).icon_seamless, prof = I.profileAt(cols, 0, ELEV, 'icon_seamless', undefined, own({ 5: [80, -1] }));
    ok('route: a point and the climb by the own layers', I.pointState(cols, 0, ELEV, ELEV + 350, 'icon_seamless', {}, own({ 5: [80, -1] })).own.v === 80 && I.pointState(cols, 0, ELEV, ELEV + 700, 'icon_seamless', {}, own({ 5: [80, -1] })).state === 'marginal' && I.columnPhase(prof, 600, 2).state === 'red');
}
