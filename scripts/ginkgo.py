"""Rebuild the driveable valley road from Wulong to Fangyi. Not a park entrance track."""
import hashlib
import json
import math
from pathlib import Path

from trails import CACHE, fetch, restricted

root = Path(__file__).resolve().parents[1]


def route():
    data, date = fetch('map-badu', 'https://api.openstreetmap.org/api/0.6/map.json?bbox=119.741,30.931,119.858,31.052')
    nodes = {e['id']: e for e in data['elements'] if e['type'] == 'node'}
    ways = {e['id']: e for e in data['elements'] if e['type'] == 'way'}
    assert 4454884071 in ways[1178347293]['nodes']
    assert ways[786477799]['tags']['name'] == '小柏线'
    assert nodes[12693701829]['tags']['name'] == '杏福方一站'
    ids = [4454884071]
    segments = [(786477799, 4454884029), (1308552339, 12118010266)]
    for wid, end in segments:
        way = ways[wid]
        assert not restricted(way) and way['tags']['highway'] in ('tertiary','service')
        path = way['nodes']
        i, j = path.index(ids[-1]), path.index(end)
        ids.extend(path[i+1:j+1] if i < j else reversed(path[j:i]))
    assert len(ids) == len(set(ids)) and not any(restricted(nodes[i]) for i in ids if 'tags' in nodes[i])
    points = [[round(nodes[i][key],6) for key in ('lon','lat')] for i in ids]
    lengths = [111195*math.hypot((x-u)*math.cos(math.radians(y)),y-v) for (x,y),(u,v) in zip(points,points[1:])]
    assert 0 < min(lengths) <= max(lengths) < 450
    stop = nodes[12693701829]
    x,y = points[-1]
    assert math.hypot((stop['lon']-x)*95000, (stop['lat']-y)*111195) < 65
    print('Fangyi',len(points),sum(lengths))
    return dict(id='badu-ginkgo', name='八都岕银杏长廊', country='中国', region='浙江', place='湖州长兴',
                description='从乌龙古道山脚沿小柏线向东，至方一村古银杏公园方向的杏福方一站附近。含公路，未延伸到园门。',
                source='https://www.openstreetmap.org/way/786477799',license='ODbL-1.0',crs='WGS84',
                sha256=hashlib.sha256(json.dumps(points,separators=(',',':')).encode()).hexdigest(),
                retrievedAt=date,coverage='选段',sourceWays=[w for w,_ in segments],points=points)

if __name__ == '__main__':
    CACHE.mkdir(exist_ok=True, parents=True)
    (root/'data/ginkgo.json').write_text(json.dumps([route()],ensure_ascii=False,separators=(',',':'))+'\n')
