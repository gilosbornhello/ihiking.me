"""Precompute local elevation grids and a wider ring of distant peaks."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
import requests
from scipy.ndimage import map_coordinates, median_filter

ATLAS = Path(__file__).resolve().parents[1]
OUTPUT = ATLAS / "public"
CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "ihiking/terrarium"
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/"
GLO30 = "https://copernicus-dem-30m.s3.amazonaws.com/"
# Severe SRTM voids near Machapuchare, Putuo and Jiulong. Along the others SRTM is off by
# 10 to 50 m in places where GLO-30 agrees with a second source. Keep both layers consistent.
USE_GLO30 = {
    "annapurna", "putuo", "jiulong-peak",
    "wudang", "songshan", "qingdao", "suzhou-creek", "tianmu-dashuwang", "zhangli",
    "qingliangfeng", "chuishan", "huishan-flower", "qingshanhu", "yixing-longji",
    "huihang", "dragons-back", "jizu", "yading", "bonan", "kunpeng", "lantau",
}
# USGS bare-earth lidar, 1 m along the Mist Trail. Beside the falls the 10 m tile is up to
# 44 m off. Only the near grid: the horizon step of 70 m gains nothing from it.
USGS = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/"
USE_USGS = {"yosemite"}
LOCAL = threading.local()
LAYERS = ("terrain", "horizon")
METRES = 111195
VERSION = 1


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def layout(points, layer="terrain", source=URL):
    points = np.asarray(points, dtype=np.float64)
    if points.shape != (len(points), 2) or len(points) < 2 or not np.isfinite(points).all():
        raise ValueError("Expected at least two finite [longitude, latitude] positions")
    if np.any(np.abs(points) > [180, 85]) or np.ptp(points[:, 0]) > 180:
        raise ValueError("Outside supported Web Mercator bounds or crossing antimeridian")
    lon, lat = (points.min(axis=0) + points.max(axis=0)) / 2
    scale = math.cos(math.radians(lat))
    width, height = np.ptp(points, axis=0) * [METRES * scale, METRES]
    samples, factor, max_zoom = (256, 3, 11) if layer == "horizon" else (512, 1, 13)
    size = max(width, height, 2500) * 2.4 * factor
    step = size / (samples - 1)
    zoom = max(0, min(max_zoom, math.ceil(math.log2(156543.033928 * scale / step))))
    offset = np.linspace(-size / 2, size / 2, samples)
    east = lon + offset / (METRES * scale)
    north = lat - offset / METRES
    if np.abs(north).max() > 85.05:
        raise ValueError("Grid extends outside Web Mercator bounds")
    meta = dict(version=VERSION, lon=lon, lat=lat, size=size, samples=samples,
                step=step, source=source)
    if source == GLO30:
        if np.abs(north).max() >= 50:
            raise ValueError("GLO-30 fallback requires 1 arcsecond east-west spacing")
        return meta, east, north
    if source == USGS:
        return meta, east, north
    # Terrain tiles encode samples at raster cell centres, not cell boundaries.
    pixels = 256 * (1 << zoom)
    x = (east + 180) / 360 * pixels - 0.5
    y = (1 - np.arcsinh(np.tan(np.radians(north))) / np.pi) / 2 * pixels - 0.5
    meta["zoom"] = zoom
    return meta, x, y


def decode(data):
    with Image.open(io.BytesIO(data)) as image:
        if image.size != (256, 256) or image.mode not in ("RGB", "RGBA"):
            raise ValueError("Invalid Terrarium tile")
        rgb = np.asarray(image, dtype=np.float32)
        return rgb[:, :, 0] * 256 + rgb[:, :, 1] + rgb[:, :, 2] / 256 - 32768


def tile(key):
    dst = CACHE / key
    info = dst.with_suffix(".json")
    if dst.exists() and info.exists():
        png = dst.read_bytes()
        props = json.loads(info.read_bytes())
        if sha256(png) == props["sha256"]:
            return decode(png), props
    if not hasattr(LOCAL, "session"):
        LOCAL.session = requests.Session()
    for attempt in range(4):
        try:
            response = LOCAL.session.get(URL + key, timeout=(10, 25))
            response.raise_for_status()
            png = response.content
            elevations = decode(png)
            break
        except (requests.RequestException, OSError, ValueError):
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)
    props = dict(sha256=sha256(png), source=response.headers.get("x-amz-meta-x-imagery-sources", ""))
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(png)
    info.write_text(json.dumps(props))
    return elevations, props


def tile_range(pixels):
    return range(math.floor(pixels[0] / 256), math.floor((pixels[-1] + 1) / 256) + 1)


def verified(dst, info, meta):
    """Validate both the geographic footprint and the packed elevation samples."""
    if not dst.exists() or not info.exists():
        return False
    try:
        prev = json.loads(info.read_bytes())
    except (ValueError, UnicodeError):
        return False
    if not isinstance(prev, dict):
        return False
    data = dst.read_bytes()
    if len(data) != meta["samples"] ** 2 * 2 or prev.get("sha256") != sha256(data):
        return False
    heights = np.frombuffer(data, dtype="<i2")
    hashes = prev.get("tiles")
    return (isinstance(hashes, dict) and bool(hashes) and
            all(isinstance(h, str) and re.fullmatch("[0-9a-f]{64}", h) for h in hashes.values()) and
            all(isinstance(prev.get(k), (int, float)) and math.isclose(prev[k], v, rel_tol=1e-12)
                for k, v in meta.items() if k != "source") and
            prev.get("min") == heights.min() and prev.get("max") == heights.max() and
            prev.get("source") == meta["source"] and bool(prev.get("sources")))


def terrarium(meta, x, y, pool):
    cols, rows = tile_range(x), tile_range(y)
    zoom = meta["zoom"]
    keys = [f"{zoom}/{u % (1 << zoom)}/{v}.png" for v in rows for u in cols]
    raster = np.empty((256 * len(rows), 256 * len(cols)), dtype=np.float32)
    sources = set()
    hashes = {}
    for i, (values, props) in enumerate(pool.map(tile, keys)):
        iy, ix = divmod(i, len(cols))
        raster[iy*256:(iy+1)*256, ix*256:(ix+1)*256] = values
        hashes[keys[i]] = props["sha256"]
        sources.update(name.strip() for name in props["source"].split(",") if name.strip())
    if raster.min() < -11500 or raster.max() > 9000:
        raise ValueError("Terrarium tile contains voids")
    coords = np.meshgrid(y - rows.start*256, x - cols.start*256, indexing="ij")
    return map_coordinates(raster, coords, order=1, mode="nearest"), hashes, sorted(sources)


def glo30(east, north):
    # COP-DEM has a sample at each degree's northwest corner. S3 COGs omit
    # the duplicated last row and column, so adjacent tiles join directly.
    west = math.floor(east[0])
    top = math.ceil(north[0])
    x, y = (east - west) * 3600, (top - north) * 3600
    cols = math.ceil((x[-1] + 1) / 3600)
    rows = math.ceil((y[-1] + 1) / 3600)
    raster = np.empty((rows * 3600, cols * 3600), dtype=np.float32)
    hashes = {}
    for i in range(rows):
        for j in range(cols):
            lat, lon = top - i - 1, west + j
            pos = f'{"N" if lat >= 0 else "S"}{abs(lat):02}_00_{"E" if lon >= 0 else "W"}{abs(lon):03}_00'
            name = f"Copernicus_DSM_COG_10_{pos}_DEM"
            key = f"{name}/{name}.tif"
            dst = CACHE.parent / "glo30" / f"{name}.tif"
            if not dst.exists():
                response = requests.get(GLO30 + key, timeout=(10, 150))
                response.raise_for_status()
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(response.content)
            hashes[key] = sha256(dst.read_bytes())
            with Image.open(dst) as tile:
                if tile.size != (3600, 3600) or tile.mode != "F":
                    raise ValueError(f"Invalid GLO-30 tile {key}")
                raster[i*3600:(i+1)*3600, j*3600:(j+1)*3600] = np.asarray(tile)
    coords = np.meshgrid(y, x, indexing="ij")
    return map_coordinates(raster, coords, order=1), hashes, ["Copernicus DEM GLO-30"]


def usgs(east, north):
    # About three pixels per step. The service widens the box to keep pixels square,
    # so positions come from the file it returns, never from the request.
    dx, dy = (east[-1] - east[0]) / (len(east) - 1), (north[0] - north[-1]) / (len(north) - 1)
    box = east[0] - dx, north[-1] - dy, east[-1] + dx, north[0] + dy
    rows = round(1500 * (box[3] - box[1]) / (box[2] - box[0]))
    key = ("exportImage?bbox=" + ",".join(f"{v:.7f}" for v in box) + f"&bboxSR=4326&imageSR=4326&size=1500,{rows}"
           "&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image")
    dst = CACHE.parent / "3dep" / (sha256(key.encode())[:16] + ".tif")
    if not dst.exists():
        response = requests.get(USGS + key, timeout=(10, 150))
        response.raise_for_status()
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(response.content)
    data = dst.read_bytes()
    with Image.open(io.BytesIO(data)) as tile:
        if tile.mode != "F":
            raise ValueError("Invalid 3DEP image")
        px, py = tile.tag_v2[33550][:2]
        _, _, _, west, top, _ = tile.tag_v2[33922]
        raster = np.asarray(tile)
    # Tie point is the outer corner, samples are at pixel centres.
    x, y = (east - west) / px - 0.5, (top - north) / py - 0.5
    if min(x[0], y[0]) < 0 or x[-1] > raster.shape[1] - 1 or y[-1] > raster.shape[0] - 1:
        raise ValueError("3DEP image does not cover the grid")
    coords = np.meshgrid(y, x, indexing="ij")
    return map_coordinates(raster, coords, order=1), {key: sha256(data)}, ["3dep/ImageServer"]


def denoise_horizon(heights, step):
    # Isolated spikes and negative pits at coastlines are present in some
    # low-zoom tiles. Preserve ordinary variations and extended low areas.
    local = median_filter(heights, size=3, mode="nearest")
    spikes = np.abs(heights - local) > max(80, 0.65 * step)
    clean = np.where(spikes, local, heights)
    local = median_filter(clean, size=5, mode="nearest")
    return np.where((clean < -60) & (clean < local - 35), local, clean)


def generate(trail, pool, force, check, layer="terrain"):
    key = trail["id"]
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", key):
        raise ValueError(f"Invalid trail id {key!r}")
    source = GLO30 if key in USE_GLO30 else USGS if key in USE_USGS and layer == "terrain" else URL
    meta, x, y = layout(trail["points"], layer, source)
    dst = OUTPUT / layer / (key + ".bin")
    info = dst.with_suffix(".json")
    if not force and verified(dst, info, meta):
        return
    if check:
        raise ValueError(f"{layer}/{key}: missing or invalid terrain, regenerate this grid")
    if source == URL:
        values, hashes, sources = terrarium(meta, x, y, pool)
    else:
        values, hashes, sources = glo30(x, y) if source == GLO30 else usgs(x, y)
    if not np.isfinite(values).all() or values.min() < -11500 or values.max() > 9000:
        raise ValueError(f"{key}: source contains voids")
    if layer == "horizon" and source == URL:
        values = denoise_horizon(values, meta["step"])
    heights = np.rint(values).astype("<i2")
    data = heights.tobytes()
    output = dict(meta, min=int(heights.min()), max=int(heights.max()), sha256=sha256(data),
                  sources=sources, tiles=hashes)
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(data)
    info.write_text(json.dumps(output, indent=2) + "\n")
    if not verified(dst, info, meta):
        raise ValueError(f"{key}: output validation failed")
    print(f'{layer}/{key}: {output["min"]}–{output["max"]} m, step {meta["step"]:.1f} m, {len(hashes)} tiles', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*", type=Path, default=[ATLAS / "data" / (name + ".json") for name in json.loads((ATLAS / "data/sources.json").read_text())])
    parser.add_argument("--id", action="append", dest="ids")
    parser.add_argument("--layer", choices=LAYERS, help="Only process a single layer")
    parser.add_argument("--workers", type=int, default=8)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--force", action="store_true", help="Rebuild even if output passes checks")
    mode.add_argument("--check", action="store_true", help="Check existing files offline")
    args = parser.parse_args()
    trails = {}
    for file in args.files:
        for trail in json.loads(file.read_bytes()):
            key = trail["id"]
            if key in trails:
                parser.error(f"Duplicate id: {key}")
            trails[key] = trail
    layers = [args.layer] if args.layer else LAYERS
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        for layer in layers:
            for key in args.ids or trails:
                if key not in trails:
                    parser.error(f"Unknown id: {key}")
                generate(trails[key], pool, args.force, args.check, layer)
    print(f"{len(args.ids or trails) * len(layers)} elevation grids checked.")


if __name__ == "__main__":
    main()
