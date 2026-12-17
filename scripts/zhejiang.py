"""Export continuous trail sections from the Zhejiang pages of the regional list."""
import hashlib
import json
import math
from pathlib import Path

from trails import CACHE, fetch, restricted

OUTPUT = Path(__file__).resolve().parents[1] / 'data/zhejiang.json'

# For each region the map extract retains the exact OSM nodes, in WGS84.
# Each (way, end node) pair starts at the previous endpoint. No spatial snapping.
SECTIONS = [
    ('qingshanhu', '青山湖绿道', '临安',
     '水上森林东侧的绿道沿青山湖北岸伸向八百里，只展示临水的一段。',
     'qingshanhu', (119.746, 30.206, 119.831, 30.268), 7232611823,
     [(775225892, 7232611760), (775225888, 7232611749)]),
    ('changle', '长乐林场', '余杭',
     '从甘岭水库南侧沿林间小径向西，绕过山坳再折回库边，起终点相隔约二十米。',
     'changle', (119.805, 30.273, 119.912, 30.352), 4569074662,
     [(461408798, 4569074576), (461408799, 4569074610)]),
    ('xianghu', '湘湖徒步线', '萧山',
     '沿湘湖东侧的山脊向西南，石阶串起柴岭山和石岩山两处山头。',
     'xianghu', (120.187, 30.117, 120.245, 30.178), 8432513806,
     [(603877148, 5568278746), (582139418, 5568278784)]),
    ('kaolaoshan', '栲栳山国家步道', '慈溪',
     '从上林湖南侧沿栲栳山的溪谷入山，步道穿过山坳，折向上滩头一带。',
     'kaolao', (121.325, 30.09, 121.365, 30.145), 14235703868,
     [(1563892760, 14235698838), (1563892751, 14235704662), (1563892759, 14235702084),
      (1563892761, 14235704124), (1563892756, 14235698839), (1563892765, 14235703974),
      (1563892755, 14235703867)]),
    ('tianmu-dashuwang', '西天目山大树王', '临安',
     '从禅源寺上方进入大树王景区，林中古道经过四大王、二大王，止于开山老殿附近。',
     'tianmu', (119.38, 30.315, 119.468, 30.404), 5138689237,
     [(636022166, 5138689266)]),
    ('dongbaishan', '东白山环线', '诸暨',
     '环线从诸暨一侧登上东白山，经太白峰观景台，在高山草甸和风机之间转向北坡。',
     'dongbai', (120.317, 29.426, 120.449, 29.56), 12492221711,
     [(1350351661, 12492221711)]),
    ('taizijian-maxiaoling', '太子尖至马啸岭', '临安',
     '仅展示太子尖经上马啸岭至中马啸岭附近的山脊段，不含回程。管控期间请勿进入。',
     'linan', (118.83, 30.15, 119.045, 30.293), 5480472583,
     [(587371293, 5480472196), (1465514960, 5480472170), (1465514959, 5480472820)]),
    ('feiyun', '飞云古道', '长兴',
     '这一段古道从乌头山东南坡向北爬升，临近山顶时折向西侧的山岭。',
     'guzhu', (119.722, 31.081, 119.834, 31.195), 11172239921,
     [(1205533413, 11172239842)]),
    ('badu-wulong', '八都岕乌龙古道', '长兴',
     '从八都岕的银杏谷地向西南攀升，沿乌龙古道穿过层层山坳。',
     'badu', (119.741, 30.931, 119.858, 31.052), 4454884071,
     [(1178347293, 11375456042)]),
    ('west-lake-heart', '西湖爱心线宝石山段', '杭州',
     '爱心线北侧的山路经过保俶塔、宝石山和葛岭，隔着北山街俯瞰西湖。',
     'baoshi', (120.112, 30.252, 120.159, 30.271), 6642625045,
     [(589666433, 5586466191), (584423052, 5586466263), (277309779, 5586466268),
      (587415802, 3891307092)]),
    ('xinchang-tianmu', '天姥山青云梯', '新昌',
     '天姥山西侧的青云梯顺山势拾级而上，接入太白山庄附近的砾石栈道。',
     'xinchang', (120.928, 29.29, 121.018, 29.42), 9551296283,
     [(1361444453, 12612353850), (1362255501, 12612353948)]),
    ('biaoyi', '标毅线凤凰山段', '杭州',
     '从老玉皇宫一侧沿标毅线向东北，经凤凰山、九华山，顺石阶下至万松书院一带。',
     'wushan', (120.13, 30.21, 120.165, 30.244), 4536391770,
     [(1566536108, 2907226712), (287057866, 3502918016), (343460285, 11292629604),
      (1566536096, 2907226770)]),
    ('fengzhe', '风浙线老和山段', '杭州',
     '风浙线末段从北高峰附近过桃源岭、灵峰山，沿老和山游步道下到西溪路一侧。',
     'laoheshan', (120.083, 30.243, 120.12, 30.276), 28784780,
     [(587415781, 9217825992), (1496276808, 1519536076), (587415785, 1519536191),
      (1566536102, 1519536437), (587415790, 4627773833)]),
]


def collect(slug, name, place, description, area, bounds, start, sections):
    box = ','.join(map(str, bounds))
    data, retrieved = fetch(f'map-{area}', f'https://api.openstreetmap.org/api/0.6/map.json?bbox={box}')
    nodes = {e['id']: e for e in data['elements'] if e['type'] == 'node'}
    ways = {e['id']: e for e in data['elements'] if e['type'] == 'way'}
    path = [start]
    for wid, end in sections:
        way = ways[wid]
        tags = way['tags']
        shared = tags.get('highway') == 'cycleway' and tags.get('foot') in ('yes', 'designated')
        if (restricted(way) or any(s in tags.get('name', '') for s in ['封', '废弃'])
                or not (shared or tags.get('highway') in ('footway', 'path', 'steps', 'track'))):
            raise ValueError(f'{slug}: recheck access on {wid}')
        ids = way['nodes']
        if path[-1] == end:
            if ids[0] != end or ids[-1] != end:
                raise ValueError(f'{slug}: expected a complete loop')
            path.extend(ids[1:])
        else:
            i, j = ids.index(path[-1]), ids.index(end)
            path.extend(ids[i+1:j+1] if i < j else reversed(ids[j:i]))
    loop = path[0] == path[-1]
    if len(set(path)) != len(path) - int(loop):
        raise ValueError(f'{slug}: repeated nodes')
    if any(restricted(nodes[n]) for n in path if 'tags' in nodes[n]):
        raise ValueError(f'{slug}: check node restrictions')
    points = [[round(nodes[n][key], 6) for key in ('lon', 'lat')] for n in path]
    lengths = [111195 * math.hypot((x - u) * math.cos(math.radians((y + v) / 2)), y - v)
               for (x, y), (u, v) in zip(points, points[1:])]
    if min(lengths) <= 0 or max(lengths) > 450 or not 1000 <= sum(lengths) <= 15000:
        raise ValueError(f'{slug}: check length and point spacing')
    digest = hashlib.sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest()
    print(f'{slug}: {len(points)} nodes, {sum(lengths)/1000:.2f} km')
    return dict(id=slug, name=name, country='中国', region='浙江', place=place, description=description,
                source=f'https://www.openstreetmap.org/way/{sections[0][0]}', license='ODbL-1.0',
                crs='WGS84', sha256=digest, retrievedAt=retrieved, coverage='全线' if loop else '选段',
                sourceWays=[wid for wid, _ in sections], points=points)


if __name__ == '__main__':
    CACHE.mkdir(exist_ok=True, parents=True)
    rows = [collect(*section) for section in SECTIONS]
    OUTPUT.write_text('[\n' + ',\n'.join(json.dumps(row, ensure_ascii=False, separators=(',', ':'))
                                      for row in rows) + '\n]\n', encoding='utf-8')
