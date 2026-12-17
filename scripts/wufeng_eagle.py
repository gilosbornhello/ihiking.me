"""Rebuild the two Suzhou loops from OSM nodes. No interpolation across ways."""
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile

DATA = Path(__file__).resolve().parents[1] / 'data'
CACHE = Path(os.getenv('OSSTACK_SCRATCH_ROOT', Path(tempfile.gettempdir()) / 'osstack')) / 'ihiking-suzhou'

# Each step ends on a specific shared node, including where a junction is mid-way.
WUFENG = [
    (1266829542, 13987245110), (1535104097, 11766541982), (1535104098, 11766542080),
    (1266829537, 11766541242), (1266829500, 11766541264), (1266829502, 11766541277),
    (1568323505, 11766542184), (1266829541, 11766542187), (1535104099, 11766542220),
]
EAGLE = [
    (1360928669, 8493613501), (361093646, 3656140053), (1360928670, 3656140059),
    (361093650, 3656139756), (361093640, 3656139785), (1360928678, 6718591601),
    (714776410, 6718591640), (714776417, 6718591563), (714776408, 6718591647),
    (714776407, 6718591546), (714776406, 3656139843), (361093641, 3656139822),
    (361093640, 3656139613), (361093637, 3656139581), (361093634, 3656139589),
    (1569748423, 14299794550), (1569748424, 3656139637), (361093638, 14299858738),
    (1569753656, 14299842030), (361093640, 3656139766), (361093654, 3656140224),
    (361093650, 3656140157), (361093651, 3656140186), (914321152, 7771726178),
    (832431884, 7771726182), (1212471826, 12598646057),
]


def fetch(area, bbox):
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f'{area}.json'
    if not path.is_file():
        raw = subprocess.check_output([
            'curl', '-fsSL', '--retry', '2', '--max-time', '90', '-A', 'iHiking/1.0 local atlas',
            'https://api.openstreetmap.org/api/0.6/map.json?bbox=' + bbox])
        if not json.loads(raw).get('elements'):
            raise ValueError(f'No OSM data for {area}')
        path.write_bytes(raw)
    elements = json.loads(path.read_bytes())['elements']
    date = datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).date().isoformat()
    return ({t['id']: t for t in elements if t['type'] == 'node'},
            {t['id']: t for t in elements if t['type'] == 'way'}, date)


def coord(x):
    n = round(x, 6)
    return int(n) if n.is_integer() else n


def route(area, bbox, slug, name, place, description, start, steps, distance, *, connectors=()):
    nodes, ways, date = fetch(area, bbox)
    path = [start]
    for wid, end in steps:
        tags = ways[wid]['tags']
        if (tags.get('highway') not in ('path', 'track', 'footway', 'steps', 'unclassified',
                                        'residential', 'service', 'pedestrian')
                and (wid, path[-1], end, tags.get('highway')) not in connectors):
            raise ValueError(f'{slug}: recheck way type {wid}')
        ids = ways[wid]['nodes']
        a, b = ids.index(path[-1]), ids.index(end)
        if a == b:
            raise ValueError(f'{slug}: redundant way {wid}')
        edge = ids[a:b+1] if a < b else ids[b:a+1][::-1]
        for tag in [tags, *(nodes[n].get('tags', {}) for n in edge)]:
            if tag.get('foot') in ('no', 'private') or tag.get('access') in ('no', 'private'):
                raise ValueError(f'{slug}: recheck access on {wid}')
        path.extend(edge[1:])
    if path[0] != path[-1] or len(set(path)) != len(path) - 1:
        raise ValueError(f'{slug}: unclosed loop or repeated node')
    points = [[coord(nodes[n]['lon']), coord(nodes[n]['lat'])] for n in path]
    lengths = [111195 * math.hypot((x-u)*math.cos(math.radians((y+v)/2)), y-v)
               for (x, y), (u, v) in zip(points, points[1:])]
    if min(lengths) <= 0 or max(lengths) > 250 or abs(sum(lengths) - distance) > distance*.03:
        raise ValueError(f'{slug}: recheck shape, {sum(lengths):.0f} m')
    digest = hashlib.sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest()
    print(f'{slug}: {len(points)} points, {sum(lengths):.0f} m, max edge {max(lengths):.0f} m')
    return dict(id=slug, name=name, region='江苏', place=place, country='中国', description=description,
                source=f'https://www.openstreetmap.org/way/{steps[0][0]}',
                sourceWays=[wid for wid, _ in steps],
                sourceWayVersions=[ways[wid]['version'] for wid, _ in steps],
                sourceNodes=[start] + [v for _, v in steps],
                license='ODbL-1.0', crs='WGS84', sha256=digest,
                retrievedAt=date, coverage='选段', points=points)


def write(name, data):
    (DATA/name).write_text('[\n' + ',\n'.join(json.dumps(row, ensure_ascii=False, separators=(',', ':'))
                                            for row in data) + '\n]\n', encoding='utf-8')


if __name__ == '__main__':
    write('wufeng-eagle.json', [
        route('mudu', '120.405,31.250,120.485,31.31', 'wufengshan', '五峰山白象湾环线', '苏州吴中',
              '从五峰山东南麓绕行大山头、白象湾和银顶山，沿东坡返回。取“中国地图线”所在山域的短环线。',
              11766542220, WUFENG, 7900),
        route('changshu', '120.64,31.648,120.73,31.708', 'xiongying', '虞山雄鹰线', '苏州常熟',
              '从龙殿出发，沿虞山西翼绕到剑门，折向东翼后再回龙殿。连起的山径勾勒出展翅的雄鹰。',
              12598646057, EAGLE, 10930),
    ])
