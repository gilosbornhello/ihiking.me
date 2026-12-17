"""Reproject small Sentinel-2 L2A COG windows to each DEM grid (no API key).
Run from apps/atlas. Needs rasterio, shapely, requests and numpy.
"""
import concurrent.futures
import json
import math
import sys
from pathlib import Path

import numpy as np
import rasterio
import requests
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from shapely.geometry import box, shape

folder = Path('public/sentinel')
folder.mkdir(parents=True, exist_ok=True)
search = 'https://earth-search.aws.element84.com/v1/search'


def candidates(bounds, south):
    params = {'bbox': ','.join(map(str, bounds)), 'limit': 40,
              'collections': 'sentinel-2-l2a',
              'datetime': '2024-01-01T00:00:00Z/2026-09-30T23:59:59Z',
              'sortby': '+properties.eo:cloud_cover'}
    r = requests.get(search, params=params, timeout=50)
    r.raise_for_status()
    region = box(*bounds)

    def rank(f):
        month = int(f['properties']['datetime'][5:7])
        season = math.cos((month - (1 if south else 7)) * math.pi / 6)
        return f['properties']['eo:cloud_cover'] - season * 1.5

    for f in sorted(r.json()['features'], key=rank):
        footprint = shape(f['geometry'])
        if footprint.intersection(region).area > region.area * .03:
            yield f['assets']['visual']['href'], footprint


def fetch(path):
    meta = json.loads(path.read_text())
    if 'size' not in meta:
        return
    key = path.stem
    dst = folder / f'{key}.webp'
    log = folder / f'{key}.json'
    if dst.exists() and log.exists():
        return
    x, y = meta['lon'], meta['lat']
    dy = meta['size'] / 222390
    dx = dy / math.cos(math.radians(y))
    bounds = x-dx, y-dy, x+dx, y+dy
    n = 2304 if key == 'tiger-leaping-gorge' else 1024
    grid = from_bounds(*bounds, n, n)
    mosaic = np.zeros((3, n, n), dtype='uint8')
    remain = box(*bounds)
    urls = []
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY="1",
                      GDAL_HTTP_TIMEOUT="12", GDAL_HTTP_MULTIRANGE='YES'):
        for url, footprint in candidates(bounds, y < 0):
            if footprint.intersection(remain).area < remain.area * .05:
                continue
            try:
                with rasterio.open(url, **({"overview_level": 1} if meta["size"] > 50000 else {})) as src, WarpedVRT(src, crs='EPSG:4326', transform=grid,
                        width=n, height=n, resampling=Resampling.bilinear) as vrt:
                    data = vrt.read([1, 2, 3])
            except rasterio.errors.RasterioError as err:
                print(key, err, flush=True)
                continue
            missing = (mosaic == 0).all(axis=0)
            mosaic[:, missing] = data[:, missing]
            urls.append(url)
            remain = remain.difference(footprint)
            if remain.is_empty or (mosaic == 0).all(axis=0).mean() < .001 or len(urls) >= 4:
                break
    coverage = round(1 - (mosaic == 0).all(axis=0).mean(), 4)
    if coverage < .98:
        print(key, 'incomplete', coverage, urls, flush=True)
        return
    with rasterio.open(dst, 'w', driver='WEBP', width=n, height=n, count=3, dtype='uint8',
                       quality=90 if n > 1024 else 83) as raster:
        raster.write(mosaic)
    log.write_text(json.dumps({'urls': urls, 'bounds': bounds, 'coverage': coverage}, indent=2)+'\n')
    print(key, coverage, urls, flush=True)


if __name__ == '__main__':
    inputs = sorted(Path('public/terrain').glob('*.json'))
    if sys.argv[1:]:
        inputs = [p for p in inputs if p.stem in sys.argv[1:]]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for job in concurrent.futures.as_completed(pool.submit(fetch, p) for p in inputs):
            if job.exception():
                print('ERROR', job.exception())
