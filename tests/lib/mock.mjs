// Shared mock for FlySky tests: CDN files from node_modules, Open-Meteo,
// map tiles and a fake EUMETView WMS (shaped like GeoServer 1.3.0 output).
import fs from 'fs';
import { PNG } from 'pngjs';
import { testNow } from './env.mjs';
const nm = p => fs.readFileSync(new URL('../node_modules/' + p, import.meta.url));

export function png(w, h, rgba) {
  const p = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) p.data.set(rgba(i % w, Math.floor(i / w)), i * 4);
  return PNG.sync.write(p);
}
const tilePng = png(256, 256, () => [20, 24, 40, 255]);
const labelPng = png(256, 256, (x, y) => (x % 64 < 2 ? [255, 255, 255, 200] : [0, 0, 0, 0]));

const iso = ms => new Date(ms).toISOString().replace('.000Z', 'Z');
const floor = (ms, step) => Math.floor(ms / step) * step;

export function makeWms(opts = {}) {
  // opts.now: pretend it is this time (ms), e.g. to get daytime images.
  const now = opts.now ?? testNow();
  const s15 = 15 * 60e3, s10 = 10 * 60e3;
  const fogEnd = floor(now - 20 * 60e3, s15);
  const microTimes = []; for (let k = 0; k < 60; k++) microTimes.push(iso(fogEnd - k * s15 - (k % 7 === 3 ? 5 * 60e3 : 0)));
  const precipEnd = floor(now - 30 * 60e3, s10);
  const precipTimes = []; for (let k = 0; k < 80; k++) precipTimes.push(iso(precipEnd - k * s10));
  const layers = [
    { name: 'msg_fes:rgb_fog', title: 'Fog/Low Clouds RGB - MSG - 0 degree', bbox: [-77, -77, 77, 77], time: `${iso(fogEnd - 48 * 3600e3)}/${iso(fogEnd)}/PT15M` },
    { name: 'msg_fes:rgb_microphysics', title: 'Day Microphysics RGB - MSG - 0 degree', bbox: [-77, -77, 77, 77], time: microTimes.reverse().join(',') },
    { name: 'msg_fes:rgb_naturalenhncd', title: 'Natural Colour Enhanced RGB - MSG - 0 degree', bbox: [-77, -77, 77, 77], time: `${iso(fogEnd - 24 * 3600e3)}/${iso(fogEnd)}/PT15M` },
    { name: 'msg_fes:ir108', title: 'IR 10.8 - MSG - 0 degree', bbox: [-77, -77, 77, 77], time: `${iso(fogEnd - 24 * 3600e3)}/${iso(fogEnd)}/PT15M` },
    { name: 'mtg_fd:rgb_fog', title: 'Fog RGB - MTG - 0 degree', bbox: [-80, -80, 80, 80], time: `${iso(fogEnd - 12 * 3600e3)}/${iso(fogEnd)}/PT10M` },
    { name: 'mtg_fd:blended_precip', title: 'Blended FCI IR + LEO MW Precipitation rate at ground - MTG', bbox: [-60, -60, 60, 60], time: precipTimes.reverse().join(','),
      styles: [{ name: 'precip_rate', legend: 'https://view.eumetsat.int/geoserver/wms?request=GetLegendGraphic&layer=mtg_fd:blended_precip&format=image/png' }] },
    { name: 'backgrounds:ne_boundary_lines_land', title: 'Boundary lines (land)', bbox: [-180, -90, 180, 90] },
    { name: 'mtg_fd:rgb_geocolour', title: 'Geo Colour RGB - MTG-I - 0 degree', bbox: [-80, -80, 80, 80], time: `${iso(fogEnd - 12 * 3600e3)}/${iso(fogEnd)}/PT10M` },
    { name: 'mtg_fd:rgb_cloudtype', title: 'Cloud Type RGB - MTG-I - 0 degree', bbox: [-80, -80, 80, 80], time: `${iso(fogEnd - 12 * 3600e3)}/${iso(fogEnd)}/PT10M` },
    { name: 'mtg_fd:rgb_cloudphase', title: 'Cloud Phase RGB - MTG-I - 0 degree', bbox: [-80, -80, 80, 80], time: `${iso(fogEnd - 12 * 3600e3)}/${iso(fogEnd)}/PT10M` },
    { name: 'msg_fes:clm', title: 'Cloud Mask - MSG - 0 degree', bbox: [-77, -77, 77, 77], time: `${iso(fogEnd - 12 * 3600e3)}/${iso(fogEnd)}/PT15M` },
    { name: 'mtg_fd:li_afa', title: 'LI Accumulated Flash Area - MTG-I - 0 degree', bbox: [-80, -80, 80, 80], time: `${iso(floor(now - 10 * 60e3, 5 * 60e3) - 24 * 3600e3)}/${iso(floor(now - 10 * 60e3, 5 * 60e3))}/PT5M`,
      styles: [{ name: 'mtg_li_afa', legend: 'https://view.eumetsat.int/geoserver/ows?service=WMS&request=GetLegendGraphic&format=image%2Fpng&width=640&height=80&layer=mtg_fd%3Ali_afa' }] },
    { name: 'mtg_fd:frp', title: 'Fire Radiative Power (FRP)', bbox: [-80, -80, 80, 80], time: `${iso(fogEnd - 24 * 3600e3)}/${iso(fogEnd)}/PT10M` },
    { name: 'msg_fes:fire', title: 'Active Fire Monitoring (GRIB) - MSG - 0 degree', bbox: [-77, -77, 77, 77], time: `${iso(fogEnd - 24 * 3600e3)}/${iso(fogEnd)}/PT15M` },
    { name: 'mtg_fd:rgb_firetemperature', title: 'Fire Temperature RGB - MTG-I - 0 degree', bbox: [-80, -80, 80, 80], time: `${iso(fogEnd - 12 * 3600e3)}/${iso(fogEnd)}/PT10M` },
    { name: 'copernicus:sentinel3a_slstr_level2_frp', title: 'SLSTR Level 2 Fire Radiative Power (FRP) - Sentinel-3A', bbox: [-180, -90, 180, 90], time: `${iso(fogEnd - 24 * 3600e3)}/${iso(fogEnd)}/PT1H40M` },
    { name: 'msg_fes:rgb_dust', title: 'Dust RGB - MSG - 0 degree', bbox: [-77, -77, 77, 77], time: `${iso(fogEnd - 6 * 3600e3)}/${iso(fogEnd)}/PT15M` },
  ];
  if (opts.noPrecip) layers.splice(5, 1);
  // opts.rainCell: the alert's rain product, with a cell NW of Kyiv closing in at 30 km/h.
  const rainEnd = floor(now - 10 * 60e3, s10);
  if (opts.rainCell) layers.push({ name: 'mtg_fd:h40b', title: 'Precipitation rate - MTG', bbox: [-60, -60, 60, 60], time: `${iso(rainEnd - 12 * 3600e3)}/${iso(rainEnd)}/PT10M` });
  const layerXml = (l, local) => `<Layer queryable="1"><Name>${local ? l.name.split(':')[1] : l.name}</Name><Title>${l.title}</Title><Abstract>abstract</Abstract>
    <EX_GeographicBoundingBox><westBoundLongitude>${l.bbox[0]}</westBoundLongitude><eastBoundLongitude>${l.bbox[2]}</eastBoundLongitude><southBoundLatitude>${l.bbox[1]}</southBoundLatitude><northBoundLatitude>${l.bbox[3]}</northBoundLatitude></EX_GeographicBoundingBox>
    ${l.time ? `<Dimension name="time" default="current" units="ISO8601">${l.time}</Dimension>` : ''}
    ${(l.styles || [{ name: 'default' }]).map(s => `<Style><Name>${s.name}</Name><Title>${s.name}</Title>${s.legend ? `<LegendURL width="20" height="20"><Format>image/png</Format><OnlineResource xmlns:xlink="http://www.w3.org/1999/xlink" xlink:type="simple" xlink:href="${s.legend.replace(/&/g, '&amp;')}"/></LegendURL>` : ''}</Style>`).join('')}</Layer>`;
  const caps = (ls, local) => `<?xml version="1.0" encoding="UTF-8"?><WMS_Capabilities version="1.3.0" xmlns="http://www.opengis.net/wms" xmlns:xlink="http://www.w3.org/1999/xlink">
    <Service><Name>WMS</Name><Title>EUMETView</Title></Service><Capability><Request/><Layer><Title>EUMETView</Title><CRS>EPSG:4326</CRS><CRS>EPSG:3857</CRS><CRS>CRS:84</CRS>
    ${ls.map(l => layerXml(l, local)).join('')}</Layer></Capability></WMS_Capabilities>`;
  return { layers, caps, fogEnd, precipEnd, now };
}

const exc = msg => `<?xml version="1.0" encoding="UTF-8"?><ServiceExceptionReport version="1.3.0" xmlns="http://www.opengis.net/ogc"><ServiceException code="InvalidDimensionValue">${msg}</ServiceException></ServiceExceptionReport>`;

// Standard-atmosphere height (m above sea level) of the pressure levels the app asks.
const STD_HEIGHT = { 1000: 110, 975: 320, 950: 540, 925: 760, 900: 990, 850: 1460, 800: 1950 };
// A wind-arrow grid column the base series doesn't have: wind at another
// height (like 925 hPa unless opts.levelWind names it) or a level's height.
function levelSeries(v, o, opts) {
  const m = v.match(/^(wind_speed|wind_direction|geopotential_height)_(.+)$/);
  if (!m) return o.time.map(() => null);
  if (m[1] === 'geopotential_height') return o.time.map(() => STD_HEIGHT[parseInt(m[2], 10)] ?? null);
  const lw = opts.levelWind && opts.levelWind[m[2]];
  if (m[1] === 'wind_speed') return lw ? o.time.map(() => lw.speed) : o.wind_speed_925hPa;
  return lw ? o.time.map(() => lw.from) : o.wind_direction_925hPa;
}

// Icing mock: ground 179 m; pressure levels at these heights above it (1000 hPa just below ground).
const ICING_GROUND = 179;
const ICING_AGL = { 1000: -20, 975: 180, 950: 380, 925: 590, 900: 865, 850: 1320, 800: 1800, 700: 2840 };
const ICING_WET = { temperature: -4, relative_humidity: 96 };
// Default scenario, k = hours from now: both models saturated at −4 °C at 950 + 925 hPa (the 400 m
// flight altitude) for k 0–2; only ICON for k 3–5; a layer below it (975 hPa) for both at k 6–8;
// freezing fog at the ground at k 12; a layer above it (900 hPa, ~800 m) for both at k 15–17; UKMO's forecast ends at k 100; cold and dry otherwise.
export function icingScenario(m, k, p) {
  if (m === 'ukmo_seamless' && k >= 100) return null;
  if (k >= 0 && k < 3 && (p === 950 || p === 925)) return ICING_WET;
  if (k >= 3 && k < 6 && m === 'icon_seamless' && (p === 950 || p === 925)) return ICING_WET;
  if (k >= 6 && k < 9 && p === 975) return ICING_WET;
  if (k >= 15 && k < 18 && p === 900) return ICING_WET;
  return {};
}
export function icingSfcScenario(m, k) {
  if (m === 'ukmo_seamless' && k >= 100) return null;
  if (k === 12) return { temperature_2m: -2, visibility: 400 };
  return {};
}

// Default cloud cover per level (cloud by height): cloud at 950 + 925 hPa (~380–590 m) for k 0–5, none otherwise;
// Météo-France has no 975 hPa and ends at k 90, UKMO at k 100 (like its icing data).
export function cloudLevelScenario(m, k, p) {
  if (m === 'meteofrance_seamless' && (p === 975 || k >= 90)) return null;
  if (m === 'ukmo_seamless' && k >= 100) return null;
  return k >= 0 && k < 6 && (p === 950 || p === 925) ? 90 : 0;
}

export async function routeAll(page, opts = {}) {
  const wms = makeWms(opts);
  const log = { caps: 0, layerCaps: [], getmap: [], tiles: 0, legend: 0 };
  const cors = opts.noCors ? {} : { 'Access-Control-Allow-Origin': '*' };
  await page.route('**/*', async route => {
    const url = route.request().url();
    if (url.includes('cdn.jsdelivr.net/npm/chart.js')) return route.fulfill({ body: nm('chart.js/dist/chart.umd.js'), contentType: 'text/javascript' });
    if (url.includes('cdn.tailwindcss.com')) return route.fulfill({ body: nm('@tailwindcss/browser/dist/index.global.js'), contentType: 'text/javascript' });
    if (url.includes('font-awesome')) { const f = url.split('/font-awesome/6.4.0/')[1]; return route.fulfill({ body: nm('@fortawesome/fontawesome-free/' + f) }); }
    if (url.includes('/leaflet/1.9.4/leaflet.min.css')) return route.fulfill({ body: nm('leaflet/dist/leaflet.css'), contentType: 'text/css' });
    if (url.includes('/leaflet/1.9.4/leaflet.min.js')) return opts.leafletFail ? route.abort() : route.fulfill({ body: nm('leaflet/dist/leaflet.js'), contentType: 'text/javascript' });
    if (url.includes('basemaps.cartocdn.com') || url.includes('tile.openstreetmap.org')) { log.tiles++; return route.fulfill({ body: url.includes('only_labels') ? labelPng : tilePng, contentType: 'image/png' }); }
    // DWD's cloud layers: opts.dwdTile(name) → the file's body (default: 404, no layers). Logged in log.dwdReq.
    if (url.includes('raw.githubusercontent.com') && url.includes('/cloud-data/t/')) {
      const name = url.split('/').pop().replace('.json', ''), body = opts.dwdTile && opts.dwdTile(name);
      log.dwdReq = (log.dwdReq || []).concat(name);
      return body ? route.fulfill({ json: body, headers: { 'Access-Control-Allow-Origin': '*' } }) : route.fulfill({ status: 404, body: '404: Not Found', headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    // opts.places(name, language) → the results, or null: an error. Logged in log.geoReq.
    if (url.includes('geocoding-api') && opts.places) {
      const q = new URL(url).searchParams, r = opts.places(q.get('name'), q.get('language'));
      log.geoReq = (log.geoReq || []).concat(`${q.get('name')}|${q.get('language')}`);
      return r ? route.fulfill({ json: { results: r } }) : route.fulfill({ status: 500, json: { error: true } });
    }
    if (url.includes('geocoding-api')) return route.fulfill({ json: { results: [{ id: 1, name: 'Kyiv', latitude: 50.45, longitude: 30.52, country: 'Ukraine' }] } });
    if (url.includes('api.open-meteo.com/v1/forecast') && url.includes('past_days')) {
      const u = new URL(url);
      const lats = u.searchParams.get('latitude').split(','), lons = u.searchParams.get('longitude').split(',');
      const start = Math.floor(testNow() / 86400e3) * 86400e3 - 86400e3;
      const series = (lat, lon, id) => { const time = [], c = [], v = [], pr = [], ws = [], wd = [], wg = [], ws9 = [], wd9 = [];
        for (let i = 0; i < 72; i++) { time.push(new Date(start + i * 3600e3).toISOString().slice(0, 16)); c.push(85); v.push(400); pr.push(0.2);
          ws.push(+(3 + Math.abs(lat - 48) * 1.5).toFixed(1)); wd.push(225); wg.push(9.5); ws9.push(+(8 + Math.abs(lon - 30)).toFixed(1)); wd9.push(270);
          // opts.pointValue(variable, time) → a value for that timestamp (undefined: the default; null: no data);
          // with several models also (…, model id), low cloud included.
          if (opts.pointValue) [['precipitation', pr], ['wind_gusts_10m', wg], ['cloud_cover_low', c]].forEach(([n, a]) => { const x = opts.pointValue(n, time[i], id); if (x !== undefined) a[i] = x; }); }
        return { time, cloud_cover_low: c, visibility: v, precipitation: pr, wind_speed_10m: ws, wind_direction_10m: wd, wind_gusts_10m: wg, wind_speed_925hPa: ws9, wind_direction_925hPa: wd9 }; };
      // Wind-arrow grid (no models: best_match); the crosshair readout names its models.
      if (lats.length > 1 || !u.searchParams.get('models')) {
        log.windReq = (log.windReq || 0) + 1; log.windPts = (log.windPts || 0) + lats.length;
        if (opts.windFail) return route.fulfill({ status: 500, json: { error: true, reason: 'boom' } });
        // 10 m as in the series; any other height like 925 hPa unless
        // opts.levelWind = { '950hPa': { speed, from }, … }; pressure levels at
        // their standard height; the ground at opts.windElevation(lat, lon) or 179 m.
        const asked = (u.searchParams.get('hourly') || '').split(',');
        log.windVars = (log.windVars || []).concat(u.searchParams.get('hourly'));
        const withLevels = (la, lo) => { const o = series(la, lo); asked.forEach(v => { if (!o[v]) o[v] = levelSeries(v, o, opts); }); return o; };
        const list = lats.map((la, i) => ({ latitude: +la, longitude: +lons[i], elevation: opts.windElevation ? opts.windElevation(+la, +lons[i]) : 179, hourly: withLevels(+la, +lons[i]) }));
        return route.fulfill({ json: list.length === 1 ? list[0] : list });
      }
      log.model = (log.model || 0) + 1; log.modelUrls = (log.modelUrls || []).concat(url);
      // Several models → one column per variable and model, like the real API.
      const ids = (u.searchParams.get('models') || '').split(',').filter(Boolean);
      if (ids.length > 1) {
        const hourly = { time: series(+lats[0], +lons[0]).time };
        ids.forEach((id, k) => { const one = series(+lats[0], +lons[0], id); Object.keys(one).forEach(v => { if (v !== 'time') hourly[`${v}_${id}`] = one[v].map(x => (v === 'cloud_cover_low' && !opts.pointValue ? x + (k - 2) * 2 : x)); }); });
        return route.fulfill({ json: { hourly } });
      }
      return route.fulfill({ json: { hourly: series(+lats[0], +lons[0], ids[0]) } });
    }
    if (url.includes('api.open-meteo.com/v1/forecast') && url.includes('models=') && url.includes('surface_pressure')) {
      // Icing requests (icing.js): the forecast view's (one location, the app's time zone) and the flight
      // time calculator's (route points and the column at A, GMT). Surface pressure 997 hPa over a 179 m
      // ground (opts.routeElevation(lat, lon) for other points; the app works the level heights out from
      // it: ~180 m at 975 hPa, ~380 m at 950, ~590 m at 925); geopotential heights only if asked.
      // opts.icing(model, k, p, lat, lon) → { temperature, relative_humidity } overrides of level p (null: no
      // data), opts.icingSfc(model, k, lat, lon) → surface overrides (null: no data), k = hours from the
      // current hour; default icingScenario(). opts.icingFail = reason: an error. Logged in log.icingReq
      // (the calculator's also in log.routeIcingReq).
      const u = new URL(url);
      log.icingReq = (log.icingReq || []).concat(url);
      const gmt = u.searchParams.get('timezone') === 'GMT';
      if (gmt) log.routeIcingReq = (log.routeIcingReq || []).concat(url);
      if (opts.icingFail) return route.fulfill({ status: 500, json: { error: true, reason: opts.icingFail } });
      const models = u.searchParams.get('models').split(','), vars = u.searchParams.get('hourly').split(',');
      const lats = u.searchParams.get('latitude').split(',').map(Number), lons = u.searchParams.get('longitude').split(',').map(Number);
      const days = +(u.searchParams.get('forecast_days') || 8), start = Math.floor(testNow() / 86400e3) * 86400e3;
      const time = []; for (let i = 0; i < days * 24; i++) time.push(new Date(start + i * 3600e3).toISOString().slice(0, 16));
      // The current hour's index: the app's (UTC+2, like the forecast mock) or UTC.
      const offset = gmt ? 0 : 7200;
      const now = Math.floor((testNow() + offset * 1000 - start) / 3600e3);
      const level = opts.icing || icingScenario, sfc = opts.icingSfc || icingSfcScenario;
      const one = (la, lo) => {
        const ground = opts.routeElevation ? opts.routeElevation(la, lo) : ICING_GROUND;
        const hourly = { time };
        models.forEach(m => vars.forEach(v => {
          hourly[models.length > 1 ? `${v}_${m}` : v] = time.map((_, i) => {
            const k = i - now;
            const lm = v.match(/^(temperature|relative_humidity|geopotential_height)_(\d+)hPa$/);
            if (lm) {
              const p = +lm[2], o = level(m, k, p, la, lo);
              if (o === null) return null;
              return { geopotential_height: ground + ICING_AGL[p], temperature: -4 - ICING_AGL[p] * 0.005, relative_humidity: 60, ...o }[lm[1]];
            }
            const o = sfc(m, k, la, lo);
            if (o === null) return null;
            // Surface pressure for the ground height (≈ 8.3 m per hPa near the ground).
            return { surface_pressure: +(997 - (ground - ICING_GROUND) / 8.3).toFixed(1), temperature_2m: -3, relative_humidity_2m: 80, weather_code: 3, visibility: 20000, precipitation: 0, rain: 0, cloud_cover_low: 20, ...o }[v] ?? null;
          });
        }));
        return { latitude: la, longitude: lo, elevation: ground, utc_offset_seconds: offset, timezone: gmt ? 'GMT' : 'Europe/Kyiv', hourly };
      };
      const list = lats.map((la, i) => one(la, lons[i]));
      return route.fulfill({ json: list.length === 1 ? list[0] : list });
    }
    if (url.includes('api.open-meteo.com/v1/forecast') && url.includes('cloud_cover_950hPa')) {
      // Cloud by height (forecast view): cloud cover per pressure level and model, 8 days.
      // opts.cloudLevels(model, k, p) → the cover in % (null: no data; undefined: the default), k = hours from
      // the current hour; default cloudLevelScenario(). opts.cloudMissing(model, p) → true: the answer has no such
      // column. opts.cloudFail = { status, reason } (429 for a limit; 'network': the connection fails), read at
      // each request; opts.cloudDelay (ms). Logged in log.cloudReq.
      log.cloudReq = (log.cloudReq || []).concat(url);
      const fail = opts.cloudFail;
      if (opts.cloudDelay) await new Promise(r => setTimeout(r, opts.cloudDelay));
      if (fail === 'network') return route.abort('failed');
      if (fail) return route.fulfill({ status: fail.status || 500, json: { error: true, reason: fail.reason } });
      const u = new URL(url), models = u.searchParams.get('models').split(','), vars = u.searchParams.get('hourly').split(',');
      const start = Math.floor(testNow() / 86400e3) * 86400e3, now = Math.floor((testNow() + 7200e3 - start) / 3600e3);
      const time = []; for (let i = 0; i < +(u.searchParams.get('forecast_days') || 7) * 24; i++) time.push(new Date(start + i * 3600e3).toISOString().slice(0, 16));
      const hourly = { time };
      models.forEach(m => vars.forEach(v => {
        const p = +v.match(/^cloud_cover_(\d+)hPa$/)[1];
        if (opts.cloudMissing && opts.cloudMissing(m, p)) return;
        hourly[models.length > 1 ? `${v}_${m}` : v] = time.map((_, i) => {
          const o = opts.cloudLevels ? opts.cloudLevels(m, i - now, p) : undefined;
          return o === undefined ? cloudLevelScenario(m, i - now, p) : o;
        });
      }));
      return route.fulfill({ json: { latitude: +u.searchParams.get('latitude'), longitude: +u.searchParams.get('longitude'), elevation: 179, utc_offset_seconds: 7200, timezone: 'Europe/Kyiv', hourly } });
    }
    if ((url.includes('ensemble-api.open-meteo.com') || url.includes('api.open-meteo.com/v1/forecast')) && url.includes('models=')) {
      // Forecast mock: every requested model / variable, ensemble members for the ensemble API.
      // opts.forecastLimit = { n, reason }: the next n requests get Open-Meteo's 429 "limit exceeded".
      // opts.forecastValue(variable, k, model, member) → a value (undefined: the default), k = the
      // timestamp's hours from the current hour. Logged in log.forecastReq.
      // opts.forecastModelFail = { model, reason, status }: any request naming that model fails
      // (so a combined request fails too). opts.forecastMembers: members per ensemble model (6).
      // Pressure levels' geopotential height: their standard height (STD_HEIGHT, m above sea
      // level) unless forecastValue says otherwise; null there: a level the model lacks.
      // opts.forecastElevation: the ground in the answer (default 179 m).
      log.forecastReq = (log.forecastReq || []).concat(url);
      if (opts.forecastLimit && opts.forecastLimit.n > 0) { opts.forecastLimit.n--; return route.fulfill({ status: 429, json: { error: true, reason: opts.forecastLimit.reason } }); }
      const u = new URL(url); const ens = url.includes('ensemble-api');
      const models = u.searchParams.get('models').split(','); const vars = u.searchParams.get('hourly').split(',');
      const mf = opts.forecastModelFail;
      if (mf && models.includes(mf.model)) return route.fulfill({ status: mf.status || 400, json: { error: true, reason: mf.reason } });
      const days = +(u.searchParams.get('forecast_days') || 2); const start = Math.floor(testNow() / 86400e3) * 86400e3;
      const time = []; for (let i = 0; i < days * 24; i++) time.push(new Date(start + i * 3600e3).toISOString().slice(0, 16));
      const hourly = { time };
      const nowIdx = Math.floor((testNow() + 7200e3 - start) / 3600e3);
      models.forEach((m, mi) => {
        const suffix = models.length > 1 ? '_' + m : '';
        const n = ens ? opts.forecastMembers || 6 : 1;
        for (let k = 0; k < n; k++) {
          const mem = k ? `_member${String(k).padStart(2, '0')}` : '';
          const ph = (mi * 7 + k) * 0.37;
          vars.forEach(v => {
            // Low cloud of the ensembles: opts.ensembleCloud = { model: % } (the live API, 2026-12: AIFS and
            // WeatherNext 2 have it, ICON-EU and IFS answer with empty columns); default: none has it.
            if (ens && v === 'cloud_cover_low') { if (opts.ensembleCloud) hourly[v + mem + suffix] = time.map(() => opts.ensembleCloud[m] ?? null); return; }
            hourly[v + mem + suffix] = time.map((_, i) => {
              const o = opts.forecastValue && opts.forecastValue(v, i - nowIdx, m, k);
              if (o !== undefined) return o;
              const w = Math.sin(i / 9 + ph);
              if (v === 'precipitation') return i % 24 > 14 && i % 24 < 19 && (k + mi) % 3 === 0 ? +(0.4 + w).toFixed(1) > 0 ? +(0.4 + Math.abs(w)).toFixed(1) : 0 : 0;
              if (v === 'cloud_cover_low') return Math.round(45 + 40 * w);
              if (v === 'visibility') return Math.round(9000 + 7000 * w);
              if (/gust/.test(v)) return +(9 + 5 * w + (i % 24 > 11 && i % 24 < 17 ? 4 : 0)).toFixed(1);
              if (v.startsWith('geopotential_height_')) return STD_HEIGHT[parseInt(v.slice(20), 10)] ?? null;
              // Wind aloft a bit above the 10 m wind (it is a flight factor of its own).
              return +(5 + 3 * w + (i % 24 > 11 && i % 24 < 17 ? 3 : 0) + (/hPa/.test(v) ? 2 : 0)).toFixed(1);
            });
          });
        }
      });
      return route.fulfill({ json: { latitude: +u.searchParams.get('latitude'), longitude: +u.searchParams.get('longitude'), utc_offset_seconds: 7200, timezone: 'Europe/Kyiv', timezone_abbreviation: 'EET', elevation: opts.forecastElevation ?? 179, hourly } });
    }
    if (url.includes('api.open-meteo.com/v1/forecast') && /hourly=wind_speed_/.test(url) && !url.includes('models=')) {
      // Flight time calculator: wind at the route's points, for any height asked.
      // opts.routeWind = { speed (m/s), from (deg), ramp (m/s more per hour ahead) } — default 6 m/s from the west.
      const u = new URL(url);
      const lats = u.searchParams.get('latitude').split(','), lons = u.searchParams.get('longitude').split(',');
      // Every wind variable asked gets opts.routeWind; pressure levels sit at their
      // standard height; the ground at opts.routeElevation(lat, lon) or 179 m.
      const asked = u.searchParams.get('hourly').split(',');
      const w = opts.routeWind || { speed: 6, from: 270 };
      log.routeReq = (log.routeReq || []).concat(u.searchParams.get('hourly'));
      const start = Math.floor(testNow() / 86400e3) * 86400e3;
      const time = []; for (let i = 0; i < 48; i++) time.push(new Date(start + i * 3600e3).toISOString().slice(0, 16));
      const one = v => v.startsWith('wind_speed_') ? time.map(x => w.speed + (w.ramp || 0) * Math.max(0, (Date.parse(x + 'Z') - testNow()) / 3600e3))
        : v.startsWith('wind_direction_') ? time.map(() => w.from)
        : v.startsWith('geopotential_height_') ? time.map(() => STD_HEIGHT[parseInt(v.slice(20), 10)] ?? null) : time.map(() => null);
      const list = lats.map((la, i) => ({ latitude: +la, longitude: +lons[i], elevation: opts.routeElevation ? opts.routeElevation(+la, +lons[i]) : 179,
        hourly: Object.fromEntries([['time', time], ...asked.map(v => [v, one(v)])]) }));
      return route.fulfill({ json: list.length === 1 ? list[0] : list });
    }
    if (url.includes('open-meteo.com')) return route.fulfill({ status: 503, json: { error: true, reason: 'offline in test' } });
    if (url.startsWith('https://view.eumetsat.int/')) {
      // Playwright-fulfilled responses skip CORS checks, so a server without
      // CORS headers is simulated by failing script (fetch/XHR) requests.
      if (opts.noCors && ['fetch', 'xhr'].includes(route.request().resourceType())) return route.abort('failed');
      const u = new URL(url);
      const p = Object.fromEntries([...u.searchParams].map(([k, v]) => [k.toUpperCase(), v]));
      if (opts.wmsDelay) await new Promise(r => setTimeout(r, opts.wmsDelay));
      if (p.REQUEST === 'GetCapabilities') {
        const m = u.pathname.match(/^\/geoserver\/([^/]+)\/([^/]+)\/wms$/);
        if (m) {
          log.layerCaps.push(`${m[1]}:${m[2]}`);
          if (opts.noLayerCaps) return route.fulfill({ status: 404, body: 'not found', headers: cors });
          const l = wms.layers.filter(x => x.name === `${m[1]}:${m[2]}`);
          return route.fulfill({ body: wms.caps(l, true), contentType: 'application/vnd.ogc.wms_xml', headers: cors });
        }
        log.caps++;
        if (opts.capsFail) return route.fulfill({ status: 500, body: 'boom', headers: cors });
        return route.fulfill({ body: wms.caps(wms.layers, false), contentType: 'application/vnd.ogc.wms_xml', headers: cors });
      }
      if (p.REQUEST === 'GetLegendGraphic' || /GetLegendGraphic/i.test(url)) { log.legend++; return route.fulfill({ body: png(120, 30, x => [x * 2, 80, 255 - x * 2, 255]), contentType: 'image/png', headers: cors }); }
      if (p.REQUEST === 'GetFeatureInfo') {
        log.gfi = (log.gfi || []).concat({ layer: p.QUERY_LAYERS, time: p.TIME, bbox: p.BBOX });
        const props = /precip/.test(p.QUERY_LAYERS) ? opts.rainProps || { Instantaneous_rain_rate: 1.24, Quality_index: 60 }
          : /clm/.test(p.QUERY_LAYERS) ? { RED_BAND: 1, GREEN_BAND: 192, BLUE_BAND: 1 }
          : /fog/.test(p.QUERY_LAYERS) ? (opts.gfiRgb ? { RED_BAND: opts.gfiRgb[0], GREEN_BAND: opts.gfiRgb[1], BLUE_BAND: opts.gfiRgb[2] } : { RED_BAND: 160, GREEN_BAND: 205, BLUE_BAND: 214 })
          : /microphysics/.test(p.QUERY_LAYERS) && opts.dayRgb ? { RED_BAND: opts.dayRgb[0], GREEN_BAND: opts.dayRgb[1], BLUE_BAND: opts.dayRgb[2] }
          : { RED_BAND: 121, GREEN_BAND: 121, BLUE_BAND: 121 };
        return route.fulfill({ json: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: props }] }, headers: cors });
      }
      if (p.REQUEST === 'GetMap') {
        log.getmap.push({ layer: p.LAYERS, time: p.TIME, crs: p.CRS, bbox: p.BBOX, w: +p.WIDTH, h: +p.HEIGHT, styles: p.STYLES });
        if (opts.badTime && p.TIME === opts.badTime) return route.fulfill({ body: exc(`Time ${p.TIME} not available`), contentType: 'application/vnd.ogc.se_xml', headers: cors });
        const ms = Date.parse(p.TIME || new Date().toISOString());
        const shade = Math.floor((ms / 60e3) % 256);
        const w = Math.min(+p.WIDTH, 400), hgt = Math.min(+p.HEIGHT, 400);
        const isPrecip = /precip/.test(p.LAYERS);
        const [bx0, by0, bx1, by1] = p.BBOX.split(',').map(Number);
        const toPx = (lat, lon) => { const X = lon * 20037508.34 / 180, Y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 20037508.34 / Math.PI; return [(X - bx0) / (bx1 - bx0) * w, (by1 - Y) / (by1 - by0) * hgt]; };
        if (/h40b/.test(p.LAYERS)) {
          // 30 km NW of Kyiv now (latest image), 0.5 km further per minute earlier; 4 km across.
          log.rain = (log.rain || []).concat({ time: p.TIME, w: +p.WIDTH });
          const d = 30 + (wms.now - 10 * 60e3 - ms) / 60e3 * 0.5;
          const lat = 50.45 + d / 111.32 * Math.SQRT1_2, lon = 30.52 - d / (111.32 * Math.cos(50.45 * Math.PI / 180)) * Math.SQRT1_2;
          const c = toPx(lat, lon), r = 2 / ((bx1 - bx0) / w / 1000 * Math.cos(50.45 * Math.PI / 180));
          const body = png(w, hgt, (x, y) => ((x + 0.5 - c[0]) ** 2 + (y + 0.5 - c[1]) ** 2 <= Math.max(1, r) ** 2 ? [102, 204, 102, 255] : [0, 0, 0, 0]));
          return route.fulfill({ body, contentType: 'image/png', headers: cors });
        }
        if (/li_afa|frp|:fire/.test(p.LAYERS)) {
          log.marks = (log.marks || []).concat({ layer: p.LAYERS, time: p.TIME });
          const age = (wms.now - ms) / 3600e3;
          // Lightning NW of Kyiv only in the latest 20 min; a fire SW of Kyiv only 3–5 h ago.
          const spot = /li_afa/.test(p.LAYERS) ? (age < 0.6 ? [50.6, 30.3] : null) : (age > 3 && age < 5 ? [50.2, 30.1] : null);
          const c = spot ? toPx(...spot) : null;
          const body = png(w, hgt, (x, y) => (c && x === Math.floor(c[0]) && y === Math.floor(c[1]) ? (/li_afa/.test(p.LAYERS) ? [255, 230, 80, 255] : [255, 0, 0, 255]) : [0, 0, 0, 0]));
          return route.fulfill({ body, contentType: 'image/png', headers: cors });
        }
        const body = png(w, hgt, (x, y) => isPrecip
          ? (!opts.rainDry && (x - w / 2) ** 2 + (y - hgt / 2) ** 2 < (w / 6) ** 2 ? [30, 120, 255, 200] : [0, 0, 0, 0])
          : [shade, 200 - shade / 2, 255 - shade, 255]);
        return route.fulfill({ body, contentType: 'image/png', headers: cors });
      }
      return route.fulfill({ status: 400, body: exc('bad request'), contentType: 'application/vnd.ogc.se_xml', headers: cors });
    }
    return url.startsWith(new URL(process.env.BASE_URL || 'http://localhost:8765/').origin) ? route.continue() : route.abort();
  });
  return { wms, log };
}
