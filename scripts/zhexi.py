"""Rebuild three contiguous Zhejiang walks directly from OSM way and node records."""
import hashlib
import json
import math
from pathlib import Path

from trails import CACHE, fetch, restricted

OUTPUT = Path(__file__).resolve().parents[1] / 'data/zhexi.json'
# A minus sign follows the original OSM path in reverse. Each endpoint is
# explicit, including the last vertex before the map continues beyond a summit.
SECTIONS = [
    ('baizhangling', '百丈岭古道', '临安',
     '从上溪村一侧的山道翻过百丈岭，沿古道下到双石村西侧。',
     [577238030, 577238029, 569980865, 1462324397],
     4829228055, 5484215582, 5480471589),
    ('xingmeijian', '杏梅尖', '富阳',
     '从瑶坞村东南侧进入龙门山，沿龙门瀑布旁的石径攀至杏梅尖峰顶附近。',
     [-1039603590, 1039603591, 989342081, 1569763396],
     9572938213, 14299904884, 9572982751),
    ('taizijian', '太子尖', '临安',
     '临安三尖西段从浪广村东北侧经太子尖驿站通向峰顶附近。开放与预约以当地公告为准。',
     [908132578, 569980902, 1465514956, 1450702520, 1465514955, 587371293],
     8432440253, 5480472583, 5480472594),
]


def collect(slug, name, place, description, ways, start, stop, via):
    path = []
    dates = []
    for index, signed in enumerate(ways):
        wid = abs(signed)
        doc, date = fetch(f'way-{wid}', f'https://api.openstreetmap.org/api/0.6/way/{wid}/full.json')
        dates.append(date)
        nodes = {e['id']: (e['lon'], e['lat']) for e in doc['elements'] if e['type'] == 'node'}
        way = next(e for e in doc['elements'] if e['type'] == 'way' and e['id'] == wid)
        tags = way['tags']
        if (restricted(way) or '封' in tags.get('name', '')
                or tags.get('highway') not in ('path', 'steps', 'track', 'footway')):
            raise ValueError(f'{slug}: recheck access on {wid}')
        ids = way['nodes'] if signed > 0 else way['nodes'][::-1]
        if index == len(ways) - 1:
            ids = ids[:ids.index(stop) + 1]
        if path and path[-1] != (ids[0], nodes[ids[0]]):
            raise ValueError(f'{slug}: disconnected OSM way {wid}')
        path.extend((node, nodes[node]) for node in (ids[1:] if path else ids))
    ids = [n for n, _ in path]
    if ids[0] != start or ids[-1] != stop or via not in ids or len(set(ids)) != len(ids):
        raise ValueError(f'{slug}: recheck route landmarks and node order')
    points = [[round(x, 6), round(y, 6)] for _, (x, y) in path]
    lengths = [111195 * math.hypot((x - u) * math.cos(math.radians((y + v) / 2)), y - v)
               for (x, y), (u, v) in zip(points, points[1:])]
    if min(lengths) <= 0 or max(lengths) > 450 or not 2500 <= sum(lengths) <= 8000:
        raise ValueError(f'{slug}: check length and point spacing')
    digest = hashlib.sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest()
    return dict(id=slug, name=name, country='中国', region='浙江', place=place, description=description,
                source=f'https://www.openstreetmap.org/way/{abs(ways[0])}', license='ODbL-1.0',
                crs='WGS84', sha256=digest, retrievedAt=min(dates), coverage='选段',
                sourceWays=list(map(abs, ways)), points=points)


if __name__ == '__main__':
    CACHE.mkdir(exist_ok=True, parents=True)
    rows = [collect(*section) for section in SECTIONS]
    OUTPUT.write_text('[\n' + ',\n'.join(json.dumps(row, ensure_ascii=False, separators=(',', ':'))
                                      for row in rows) + '\n]\n', encoding='utf-8')
