"""Build the Chamonix Cascade du Dard to Lac Bleu segment from OSM."""
import hashlib
import json
import math
import os
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path

CACHE = Path(os.getenv('OSSTACK_SCRATCH_ROOT', Path(tempfile.gettempdir())/'osstack')) / 'ihiking-planet360'
BBOX = '6.856,45.896,6.895,45.911'
ORDER = [-1249449915, -74203535, -309731938, -25930586, 357371219]


def build():
    CACHE.mkdir(parents=True, exist_ok=True)
    raw = CACHE/'dard.json'
    if not raw.is_file():
        raw.write_bytes(subprocess.check_output([
            'curl', '-fsSL', '--retry', '2', '--max-time', '90', '-A', 'iHiking/1.0 local atlas',
            'https://api.openstreetmap.org/api/0.6/map.json?bbox=' + BBOX]))
    elements = json.loads(raw.read_bytes())['elements']
    nodes, ways = [{el['id']: el for el in elements if el['type'] == kind}
                   for kind in ('node', 'way')]
    path = []
    anchors = [877676849]
    for wid in ORDER:
        way = ways[abs(wid)]
        tags = way['tags']
        if tags.get('foot') != 'yes' or tags.get('highway') != 'path':
            raise ValueError(f'Recheck access on way {wid}')
        ids = way['nodes'][::-1] if wid < 0 else way['nodes']
        if ids[0] != anchors[-1]:
            raise ValueError(f'Check junction before way {wid}')
        anchors.append(ids[-1])
        path.extend(ids[1:] if path else ids)
    if len(set(path)) != len(path) or path[-1] != 4317060311:
        raise ValueError('Recheck endpoints')
    points = [[round(nodes[i]['lon'], 6), round(nodes[i]['lat'], 6)] for i in path]
    lengths = [111195*math.hypot((x-u)*math.cos(math.radians((y+v)/2)), y-v)
               for (x, y), (u, v) in zip(points, points[1:])]
    if min(lengths) <= 0 or max(lengths) > 100 or not 6700 < sum(lengths) < 7000:
        raise ValueError('Recheck route length')
    return dict(id='plan-aiguille', name='霞慕尼蓝湖登山道', region='阿尔卑斯山', place='霞慕尼', country='法国',
                description='从达尔瀑布旁穿过针叶林，沿折返山径爬升至南针峰缆车中站，再穿过高山草甸和岩地抵达蓝湖。',
                source='https://www.openstreetmap.org/way/1249449915',
                sourceWays=list(map(abs, ORDER)),
                sourceWayVersions=[ways[abs(wid)]['version'] for wid in ORDER], sourceNodes=anchors,
                license='ODbL-1.0', crs='WGS84',
                sha256=hashlib.sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest(),
                retrievedAt=datetime.fromtimestamp(raw.stat().st_mtime, timezone.utc).date().isoformat(),
                coverage='选段', points=points)


if __name__ == '__main__':
    print(json.dumps([build()], separators=(',', ':'), ensure_ascii=False))
