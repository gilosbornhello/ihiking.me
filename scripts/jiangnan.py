"""Rebuild three Jiangnan walks from explicitly oriented OpenStreetMap ways."""
import hashlib
import json
import math
from pathlib import Path

from trails import CACHE, fetch, restricted

OUTPUT = Path(__file__).resolve().parents[1] / 'data/jiangnan.json'

# A negative ID means read that way backwards. The two node IDs anchor the
# reviewed endpoints. Any split or disconnection calls for a fresh review.
ROUTES = [
    ('jiuxi', '九溪十八涧', '浙江', '杭州',
     '从九溪烟树旁沿石径溯溪，多次穿过溪流，走到龙井村南侧的上龙井路口。',
     2897125261, 2897125212, [-981902545, -981902551, -981902549]),
    ('sheshan', '东佘山乾隆古道', '上海', '松江',
     '从东佘山南大门一带起步，沿368登山道上山，经乾隆古道和南高峰一带，抵达北高峰。',
     4176693113, 4176693123, [-1210317259, -1210317262, -1210317261,
                             -1210317260, -417031876, 417031884]),
    ('zijinshan', '紫金山蒋王庙登山道', '江苏', '南京',
     '从蒋王庙登山口拾级而上，穿过紫金山西北坡的林地，抵达头陀岭东侧的山脊路口。',
     2867961559, 6639670409, [972522875, 972522877, 257377405, -255491188]),
]


def collect(slug, name, region, place, description, start, end, ways, limits=None):
    points, dates = [], []
    current = start
    for signed in ways:
        wid = abs(signed)
        doc, date = fetch(f'way-{wid}', f'https://api.openstreetmap.org/api/0.6/way/{wid}/full.json')
        dates.append(date)
        nodes = {e['id']: (e['lon'], e['lat']) for e in doc['elements'] if e['type'] == 'node'}
        way = next(e for e in doc['elements'] if e['type'] == 'way' and e['id'] == wid)
        tags = way['tags']
        reverse = signed < 0
        if (restricted(way) or tags.get('highway') not in ('footway', 'steps', 'path')
                or tags.get('oneway:foot') == ('yes' if reverse else '-1')):
            raise ValueError(f'{slug}: recheck access and path type for {wid}')
        ids = way['nodes'][::-1] if reverse else way['nodes']
        if limits and wid in limits:
            a, b = limits[wid]
            ids = ids[ids.index(a):ids.index(b) + 1]
            if len(ids) < 2:
                raise ValueError(f'{slug}: invalid source interval on {wid}')
        if ids[0] != current or (points and points[-1] != nodes[current]):
            raise ValueError(f'{slug}: disconnected way {wid}')
        points.extend(nodes[n] for n in (ids[1:] if points else ids))
        current = ids[-1]
    if current != end:
        raise ValueError(f'{slug}: endpoint changed')
    points = [[round(x, 6), round(y, 6)] for x, y in points]
    lengths = [111195 * math.hypot((x - u) * math.cos(math.radians((y + v) / 2)), y - v)
               for (x, y), (u, v) in zip(points, points[1:])]
    if (not lengths or min(lengths) <= 0 or max(lengths) > 450 or not 1000 <= sum(lengths) <= 75000
            or any(not (118 < x < 122 and 30 < y < 33) for x, y in points)):
        raise ValueError(f'{slug}: recheck coordinates and distance')
    digest = hashlib.sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest()
    print(f'{slug}: {len(points)} points, {sum(lengths):.1f} m')
    return dict(id=slug, name=name, region=region, place=place, country='中国',
                description=description, source=f'https://www.openstreetmap.org/way/{abs(ways[0])}',
                license='ODbL-1.0', crs='WGS84', sha256=digest, retrievedAt=min(dates),
                coverage='选段', sourceWays=list(map(abs, ways)), points=points)


def write_catalog(routes, output):
    CACHE.mkdir(exist_ok=True, parents=True)
    data = [collect(*route) for route in routes]
    output.write_text('[\n' + ',\n'.join(json.dumps(t, ensure_ascii=False, separators=(',', ':'))
                                      for t in data) + '\n]\n', encoding='utf-8')


if __name__ == '__main__':
    write_catalog(ROUTES, OUTPUT)
