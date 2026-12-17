"""Extract audited Zhejiang trails and explicitly marked approaches from OSM."""
from hashlib import sha256
import json
from math import cos, hypot, radians
from pathlib import Path

from trails import CACHE, fetch

OUTPUT = Path(__file__).resolve().parents[1] / 'data/zhejiang2.json'
# region label -> OSM bounding box (west, south, east, north)
AREAS = {
    'tianchi': (118.951, 30.272, 119.122, 30.416),
    'zhuji': (120.368, 29.587, 120.549, 29.743),
    'xinchangb': (120.792, 29.323, 120.942, 29.457),
    'zhanglicun': (119.288, 30.401, 119.439, 30.55),
    'hugou': (119.944, 29.741, 120.163, 29.923),
    'qingliang': (118.767, 30.039, 118.925, 30.177),
    'tianmu': (119.38, 30.315, 119.468, 30.404),
    'jiulong': (121.461, 29.974, 121.581, 30.083),
    'genglou2': (120.543, 29.384, 120.715, 29.575),
    'luniao': (119.664, 30.409, 119.773, 30.509),
    'miaoxi': (119.902, 30.699, 120.049, 30.878),
    'nanhuang': (120.906, 28.991, 121.064, 29.113),
}
# Every tuple (way ID, first node, last node) must be an unbroken OSM subpath.
# Access to any site depends on current public notices, irrespective of map tags.
TRAILS = [
    ('zhexi-tianchi', '浙西天池堤岸段', '临安',
     '仅展示浙西天池南侧至西侧的堤岸公路，不含环湖步道。严禁擅入保护区核心区和缓冲区。',
     'tianchi', [(490737482, 4829255022, 4829255348)]),
    ('zoumagang', '走马岗小环线', '诸暨',
     '黄坑村一侧的小环线绕过溪涧上的网红桥和走马岗山腰的巨石，回到原来的岔口。',
     'zhuji', [(1343715064, 12432999548, 12432999548)]),
    ('shuiniubei', '水牛背丁村溪谷段', '新昌',
     '仅展示丁村南侧沿潜溪入谷的山径，不含水牛背山脊和石狗洞回环。',
     'xinchangb', [(724776071, 13712972015, 6797287138), (724776070, 6797287138, 6797282423)]),
    ('zhangli', '章里古道瀑布段', '安吉',
     '从章里村一侧沿古道经过水滴石穿和大石屋两处瀑布，不含大环线北侧的回程。',
     'zhanglicun', [(1331868557, 12322934983, 12322942295)]),
    ('hugouya', '呼狗崖', '诸暨',
     '呼狗崖小环线的山径掠过祖师岩和安基坪茶场，不含闭环接驳。崖壁险峻，请勿攀爬。',
     'hugou', [(1344484407, 12438162174, 12438162150)]),
    ('qingliangfeng', '清凉峰北坡', '临安',
     '严禁擅入保护区核心区和缓冲区。仅展示野猪塘至清凉峰附近的北坡地形，不含龙塘山段。',
     'qingliang', [(82227040, 957294687, 957294280), (855642130, 957294280, 4059545790),
                    (913018526, 4059545790, 957294667)]),
    ('longwangshan', '龙王山北坡', '安吉',
     '仅展示安吉一侧北坡至龙王山峰顶附近的旧径，不含往返。请勿擅入自然保护区。',
     'tianmu', [(1184281633, 3826467818, 7742646037)]),
    ('jiulong-peak', '九龙之巅达蓬山段', '宁波',
     '九龙湖北侧山脊从佛迹洞附近经达蓬山一带延伸至三界亭，不含五上五下全程。',
     'jiulong', [(1344519110, 12438472201, 12388051777)]),
    ('tianmu-seven', '天目七尖山脊段', '临安',
     '严禁擅入保护区核心区和缓冲区。仅展示千亩田、药王峰与龙王山之间的山脊，不含七尖全程。',
     'tianmu', [(913052441, 4166803734, 4166803808), (1184281633, 4166803808, 7742646037)]),
    ('genglou-approach', '更楼古道贵门接驳段', '嵊州',
     '仅展示南山水库东侧通往贵门村的长宅线公路，不含鹿门书院至南山湖的石板古道。',
     'genglou2', [(255025521, 3900577739, 3900577530)]),
    ('luniao-approach', '鸬鸟山泗溪接驳段', '余杭',
     '仅展示从泗溪下村一带进入鸬鸟山北麓的盘山公路，不含登顶石阶和山脊草甸。',
     'luniao', [(931898762, 9013271964, 9013272024), (973939770, 9013272024, 9013271989)]),
    ('luyu-xiamu', '陆羽古道霞幕山段', '吴兴',
     '妙西镇茶经绿道旁的山径经沐光之地，沿茶山通向霞幕云顶，不含稍康村一侧的环线。',
     'miaoxi', [(1331867310, 6639798656, 12322932660)]),
    ('nanhuang', '南黄古道前杨村段', '天台',
     '仅展示前杨村南侧经过石桥一带的入山村道，不含山上的枫林石阶和临海黄坦段。',
     'nanhuang', [(1285406795, 11924095249, 11924095276)]),
]
# These explicit exceptions represent road geometry only. They are described
# accordingly, without claiming a public right of way or filling a missing path.
ROADS = {490737482: 'tertiary', 1331868557: 'unclassified', 255025521: 'secondary',
         931898762: 'tertiary', 973939770: 'unclassified', 1285406795: 'unclassified'}
APPROACHES = {'zhexi-tianchi', 'genglou-approach', 'luniao-approach', 'nanhuang'}


def collect(slug, name, place, description, area, segments):
    bbox = ','.join(map(str, AREAS[area]))
    raw, date = fetch(f'map-{area}', 'https://api.openstreetmap.org/api/0.6/map.json?bbox=' + bbox)
    nodes = {n['id']: n for n in raw['elements'] if n['type'] == 'node'}
    ways = {w['id']: w for w in raw['elements'] if w['type'] == 'way'}
    path = []
    for wid, start, stop in segments:
        way = ways[wid]
        tags = way['tags']
        if tags['highway'] not in ('path', 'footway', 'track', 'steps') and tags['highway'] != ROADS.get(wid):
            raise ValueError(f'{slug}: check way type {wid}')
        # OSM mode-specific permissions supersede generic access (e.g. foot=yes).
        if tags.get('foot', tags.get('access')) in ('no', 'private') or '封' in tags.get('name', ''):
            raise ValueError(f'{slug}: check access {wid}')
        ids = way['nodes']
        i, j = ids.index(start), ids.index(stop)
        if start == stop:
            j = ids.index(stop, i + 1)
        part = ids[i:j + 1] if i < j else ids[j:i + 1][::-1]
        if path and part[0] != path[-1]:
            raise ValueError(f'{slug}: disconnected way {wid}')
        path.extend(part[1:] if path else part)
    loop = path[0] == path[-1]
    if len(set(path)) != len(path) - int(loop):
        raise ValueError(f'{slug}: repeated nodes')
    for n in path:
        tags = nodes[n].get('tags', {})
        if tags.get('foot', tags.get('access')) in ('no', 'private'):
            raise ValueError(f'{slug}: check node access {n}')
    # Retain all digits where OSM has distinct vertices less than 0.1 m apart.
    points = [[nodes[n]['lon'], nodes[n]['lat']] for n in path]
    gaps = [111195 * hypot((x - a) * cos(radians((y + b) / 2)), y - b)
            for (x, y), (a, b) in zip(points, points[1:])]
    if min(gaps) <= 0 or max(gaps) > 450 or not 500 <= sum(gaps) <= 15000:
        raise ValueError(f'{slug}: recheck length and spacing')
    digest = sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest()
    print(f'{slug} {sum(gaps)/1000:.2f} km, {len(points)} points, max gap {max(gaps):.1f} m')
    route = dict(id=slug, name=name, place=place, region='浙江', country='中国', description=description,
                 source=f'https://www.openstreetmap.org/way/{segments[0][0]}', license='ODbL-1.0',
                 crs='WGS84', sha256=digest, retrievedAt=date, coverage='全线' if loop else '选段',
                 sourceWays=[wid for wid, _, _ in segments], points=points)
    if slug in APPROACHES:
        route['approach'] = True
    return route


if __name__ == '__main__':
    CACHE.mkdir(exist_ok=True, parents=True)
    rows = [collect(*trail) for trail in TRAILS]
    OUTPUT.write_text('[\n' + ',\n'.join(json.dumps(row, ensure_ascii=False, separators=(',', ':'))
                                      for row in rows) + '\n]\n', encoding='utf-8')
