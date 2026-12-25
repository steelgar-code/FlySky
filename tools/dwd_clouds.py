#!/usr/bin/env python3
"""Cloud, temperature and liquid water by layer from DWD ICON-EU, cut out for one region.

Reads the newest complete run of DWD's open data (one GRIB2 file per layer and
hour, all of Europe), takes the cells nearest to a 0.1 degree grid and writes
small JSON tiles a browser can read:

  <out>/meta.json          run, hours, region, layers, number format
  <out>/t/<lat>_<lon>.json one degree by one degree (south-west corner)

A tile: { "run", "h", "c", "q", "t" }, each but the run per point, row by row from
the south-west corner to the east, then north.
  h: the layers' edges in m above the ground, lowest first (layers + 1 numbers)
  c: hours x layers characters (lowest layer first); the character's place in
     meta.digits times meta.step is the cover in %; "-" is no data
  q: the same for the liquid cloud water of the lowest meta.icingLayers layers,
     in meta.waterStep g/m3 (the last digit: that much or more)
  t: the temperature of those layers in tenths of a degree C, every
     meta.tempHours hours: steps x layers numbers; null is no data

Usage: dwd_clouds.py OUT [--have RUN] [--hours N]
  --have: the run already published; nothing is written when it is the newest.
Prints the run on success. Needs numpy and eccodes.
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import eccodes
import numpy as np

BASE = 'https://opendata.dwd.de/weather/nwp/v1/m/icon-eu/p'
# Model layers, lowest first: 74 touches the ground, 61 reaches ~1,670 m above it.
LAYERS = list(range(74, 60, -1))
HOURS = 51                          # every run has these hourly
ICING_LAYERS = LAYERS[:10]          # up to ~970 m: temperature and liquid water, for the icing check
TEMP_HOURS = 3                      # the files are large and the temperature changes slowly
WATER_STEP = 0.02                   # g/m3
SOUTH, NORTH, WEST, EAST = 44, 53, 22, 41
PER_DEGREE = 10
STEP = 2                            # %
DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxy'   # 0..50
WORKERS = 6


def fetch(path, tries=4):
    for k in range(tries):
        try:
            with urllib.request.urlopen(f'{BASE}/{path}', timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404 or k == tries - 1:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if k == tries - 1:
                raise
        time.sleep(3 * 2 ** k)


def listing(path):
    return [h for h in re.findall(r'href="([^"]+)"', fetch(path).decode()) if not h.startswith('.')]


def values(path):
    """One field; missing cells are NaN."""
    msg = eccodes.codes_new_from_message(fetch(path))
    try:
        v = eccodes.codes_get_values(msg)
        missing = eccodes.codes_get_double(msg, 'missingValue')
    finally:
        eccodes.codes_release(msg)
    return np.where(v == missing, np.nan, v)


def path_of(field, layer, run, hour):
    return f'{field}/lvt1/150/lv1/{layer}/r/{run}s/PT{hour:03d}H00M.grib2'


def newest_run(hours):
    """The newest run whose last needed hour is there for every layer."""
    last = f'PT{hours:03d}H00M.grib2'
    for run in sorted(listing(f'CLC/lvt1/150/lv1/{LAYERS[0]}/r/'), reverse=True):
        try:
            if all(last in listing(f'{f}/lvt1/150/lv1/{n}/r/{run}s/') for f, ns in (('CLC', LAYERS), ('T', ICING_LAYERS), ('QC', ICING_LAYERS)) for n in ns):
                return run
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
    sys.exit('No complete run on the server')


def constant(path):
    """A field that does not change with time: its only or newest file."""
    while path.endswith('/'):
        path += sorted(listing(path))[-1]
    return values(path)


def nearest_cells(clat, clon):
    """For each point of the region's grid, the index of the nearest cell."""
    lats = SOUTH + np.arange((NORTH - SOUTH) * PER_DEGREE) / PER_DEGREE
    lons = WEST + np.arange((EAST - WEST) * PER_DEGREE) / PER_DEGREE
    near = np.flatnonzero((clat > SOUTH - 0.3) & (clat < NORTH + 0.3) & (clon > WEST - 0.3) & (clon < EAST + 0.3))
    out = np.empty((len(lats), len(lons)), dtype=np.int64)
    for i, lat in enumerate(lats):
        band = near[np.abs(clat[near] - lat) < 0.2]
        dx = (clon[band][None, :] - lons[:, None]) * np.cos(np.radians(lat))
        d2 = dx ** 2 + (clat[band] - lat)[None, :] ** 2
        out[i] = band[np.argmin(d2, axis=1)]
        assert np.sqrt(d2.min(axis=1)).max() < 0.1, 'the region is outside the model grid'
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--have', default='')
    ap.add_argument('--hours', type=int, default=HOURS)
    a = ap.parse_args()

    run = newest_run(a.hours)
    stamp = run.rstrip('/').replace('%3A', ':') + 'Z'
    if stamp == a.have:
        print(f'{stamp} is already published', file=sys.stderr)
        return

    clat, clon = constant('CLAT/'), constant('CLON/')
    if np.abs(clat).max() < 2:      # radians
        clat, clon = np.degrees(clat), np.degrees(clon)
    cells = nearest_cells(clat, clon)

    # Edge n is the top of layer n; the edge under the lowest layer is the ground.
    with ThreadPoolExecutor(WORKERS) as pool:
        edges = np.stack(list(pool.map(lambda n: constant(f'HHL/lvt1/150/lv1/{n}/')[cells], [LAYERS[0] + 1] + LAYERS)))
    heights = np.rint(edges - edges[0]).astype(int)
    assert (np.diff(heights, axis=0) > 0).all(), 'layer heights are not in order'

    hours = range(a.hours + 1)
    digits = np.frombuffer((DIGITS + '-').encode(), dtype=np.uint8)

    def one(job):
        hour, layer = job
        v = values(path_of('CLC', layer, run, hour))[cells]
        k = np.where(np.isnan(v), len(DIGITS), np.rint(np.clip(np.nan_to_num(v), 0, 100) / STEP)).astype(int)
        return digits[k]
    with ThreadPoolExecutor(WORKERS) as pool:
        cover = np.stack(list(pool.map(one, [(h, n) for h in hours for n in LAYERS])))   # hours x layers, lat, lon

    # Temperature (deg C), then liquid water as g/m3: kg/kg times the air's density,
    # from the layer's height above sea level (standard pressure) and its temperature.
    steps = range(0, a.hours + 1, TEMP_HOURS)
    with ThreadPoolExecutor(WORKERS) as pool:
        temp = np.stack(list(pool.map(lambda j: values(path_of('T', j[1], run, j[0]))[cells] - 273.15, [(h, n) for h in steps for n in ICING_LAYERS])))
    temp = temp.reshape(len(steps), len(ICING_LAYERS), *cells.shape)

    def water(job):
        hour, i = job
        s = hour // TEMP_HOURS
        t = temp[s, i] + (temp[min(s + 1, len(steps) - 1), i] - temp[s, i]) * (hour % TEMP_HOURS) / TEMP_HOURS
        pressure = 101325 * (1 - 2.25577e-5 * (edges[i] + edges[i + 1]) / 2) ** 5.25588
        v = values(path_of('QC', ICING_LAYERS[i], run, hour))[cells] * 1000 * pressure / (287.05 * (t + 273.15))
        k = np.where(np.isnan(v), len(DIGITS), np.floor(np.clip(np.nan_to_num(v) / WATER_STEP + 0.5, 0, len(DIGITS) - 1))).astype(int)
        return digits[k]
    with ThreadPoolExecutor(WORKERS) as pool:
        liquid = np.stack(list(pool.map(water, [(h, i) for h in hours for i in range(len(ICING_LAYERS))])))
    tenths = np.rint(temp * 10).reshape(-1, *cells.shape)

    def numbers(column):
        return [None if np.isnan(x) else int(x) for x in column]

    os.makedirs(os.path.join(a.out, 't'), exist_ok=True)
    n = PER_DEGREE
    for i in range(NORTH - SOUTH):
        for j in range(EAST - WEST):
            pts = [(y, x) for y in range(i * n, i * n + n) for x in range(j * n, j * n + n)]
            tile = {'run': stamp, 'h': [heights[:, y, x].tolist() for y, x in pts], 'c': [cover[:, y, x].tobytes().decode() for y, x in pts],
                    'q': [liquid[:, y, x].tobytes().decode() for y, x in pts], 't': [numbers(tenths[:, y, x]) for y, x in pts]}
            with open(os.path.join(a.out, 't', f'{SOUTH + i}_{WEST + j}.json'), 'w') as f:
                json.dump(tile, f, separators=(',', ':'))
    meta = {'format': 3, 'run': stamp, 'hours': a.hours + 1, 'layers': len(LAYERS), 'south': SOUTH, 'north': NORTH, 'west': WEST, 'east': EAST,
            'perDegree': PER_DEGREE, 'step': STEP, 'digits': DIGITS,
            'icingLayers': len(ICING_LAYERS), 'tempHours': TEMP_HOURS, 'waterStep': WATER_STEP, 'source': 'Deutscher Wetterdienst, ICON-EU'}
    with open(os.path.join(a.out, 'meta.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    print(stamp)


if __name__ == '__main__':
    main()
