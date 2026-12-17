"""Rebuild the Jiangsu additions from reviewed OSM way intervals, without snapping."""
import hashlib
import json
import math
from pathlib import Path

from trails import CACHE, fetch

OUTPUT = Path(__file__).resolve().parents[1] / 'data/jiangsu2.json'

# Each entry is (signed way ID, first node, last node). Negative means reverse
# the OSM order before cutting. Original endpoints must coincide at every join.
ROUTES = [
    ('changshanao', '十里长山凹矿坑湖环段', '南京',
     '从佘村西北的山径岔口绕矿坑湖一周，经东西两侧山坡回到岔口。含非正式土径，未计村口接驳。',
     [(1359868502, 12587749904, 12587749943),
      (1359868503, 12587749943, 12585642263),
      (-1359667997, 12585642263, 9785412157),
      (-1065513610, 9785412157, 9785412143),
      (-1065513609, 9785412143, 9784388290),
      (1065396227, 9784388290, 9784388343),
      (-1065396230, 9784388343, 12587749904)]),
    ('chuishan', '圌山报恩塔步道', '镇江',
     '从圌山东南山脚沿石阶登至报恩塔附近，山北是长江。按塔名和江景推定对应原表“岱山”，仅收上山段。',
     [(-1432291851, 13165221168, 13165221003),
      (1432291850, 13165221003, 13165221025)]),
    ('gaolishan', '高骊山韦岗段', '镇江',
     '从新四军韦岗战斗纪念馆旁向西，沿山脊登至高骊山主峰附近，仅收往返线的去程。',
     [(1175993492, 10926958322, 10933660485)]),
    ('junzhang-baojie', '军嶂古道宝界山段', '无锡',
     '从宝界山林公园东侧沿山径向南，至山水西路交会处。小环线沿蠡湖返回的路段未收录。',
     [(802766648, 7509220587, 7509220590),
      (802766649, 7509220590, 7601401718),
      (801017934, 7601401718, 614952237)]),
    ('maoshan', '茅山三茅峰步道', '句容',
     '从茅墓路旁沿石阶曲折向东，止于三茅峰西南侧。仅收一峰的登山段，未串联二茅峰和大茅峰。',
     [(537044805, 5201277290, 5205448746)]),
    ('dingshan', '定山峰顶公路段', '江阴',
     '从定山主峰东侧岔口越过峰顶，沿公路下至西南侧岔口。仅展示峰顶道路，与神马线的具体重合范围待核。',
     [(-841184355, 10935385298, 7848759040)]),
    ('yixing-longji', '宜兴龙脊线黄塔顶段', '宜兴',
     '从冒龙池东侧沿山脊向西北，经苏浙交界一带抵达黄塔顶。仅收主峰附近一段。',
     [(1205556709, 11172464929, 7010742435),
      (749711620, 7010742435, 7010742431)]),
    ('huishan-flower', '惠山一枝花三茅峰段', '无锡',
     '从三茅峰沿北坡石阶下行，经隐风石、白云观附近到山脚路口。仅收一段下坡，不含其余花瓣。',
     [(-221015128, 2300699208, 2300688401)]),
    ('laoshan-east', '老山穿越东线', '南京',
     '从猪头山东北坡沿山径西行，经二顶山和望月台一带到浦口烈士纪念碑附近，未延伸至西线。',
     [(842561520, 7860213407, 1726743587)]),
]


def collect(slug, title, place, description, intervals):
    vertices, dates, ways = [], [], []
    for signed, start, end in intervals:
        wid = abs(signed)
        doc, date = fetch(f'way-{wid}', f'https://api.openstreetmap.org/api/0.6/way/{wid}/full.json')
        elements = doc['elements']
        nodes = {n['id']: (n['lon'], n['lat']) for n in elements if n['type'] == 'node'}
        way = next(w for w in elements if w['type'] == 'way' and w['id'] == wid)
        tags = way['tags']
        # The reviewed Gaolishan footway excludes general traffic but explicitly
        # allows walkers. No other way may override a general access restriction.
        foot_exception = wid == 1175993492 and tags.get('foot') == 'yes' and tags.get('access') == 'no'
        allowed = ('residential',) if wid == 841184355 else ('steps', 'footway', 'path')
        if (tags.get('highway') not in allowed
                or tags.get('foot') in ('no', 'private')
                or (tags.get('access') in ('no', 'private') and not foot_exception)
                or tags.get('oneway:foot') == ('yes' if signed < 0 else '-1')):
            raise ValueError(f'{slug}: review access to {wid}')
        order = way['nodes'][::-1] if signed < 0 else way['nodes']
        ids = order[order.index(start):order.index(end)+1]
        if len(ids) < 2 or (vertices and vertices[-1] != (start, nodes[start])):
            raise ValueError(f'{slug}: disconnected interval on {wid}')
        vertices.extend((i, nodes[i]) for i in (ids[1:] if vertices else ids))
        dates.append(date)
        ways.append(wid)
    if (vertices[0] == vertices[-1]) != (slug == 'changshanao'):
        raise ValueError(f'{slug}: unexpected loop status')
    points = [[round(x, 6), round(y, 6)] for _, (x, y) in vertices]
    lengths = [111195 * math.hypot((x-u)*math.cos(math.radians((y+v)/2)), y-v)
               for (x, y), (u, v) in zip(points, points[1:])]
    minimum = 300 if slug == 'dingshan' else 800
    if (min(lengths) <= 0 or max(lengths) > 450 or not minimum <= sum(lengths) <= 7500
            or any(not (118 < x < 121 and 31 < y < 33) for x, y in points)):
        raise ValueError(f'{slug}: review coordinates or length')
    digest = hashlib.sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest()
    print(f'{slug}: {len(points)} points, {sum(lengths):.1f} m')
    return dict(id=slug, name=title, region='江苏', place=place, country='中国',
                description=description, source=f'https://www.openstreetmap.org/way/{ways[0]}',
                license='ODbL-1.0', crs='WGS84', sha256=digest, retrievedAt=min(dates),
                coverage='选段', sourceWays=ways, points=points)


if __name__ == '__main__':
    CACHE.mkdir(exist_ok=True, parents=True)
    routes = [collect(*args) for args in ROUTES]
    OUTPUT.write_text('[\n' + ',\n'.join(json.dumps(t, ensure_ascii=False, separators=(',', ':'))
                                         for t in routes) + '\n]\n', encoding='utf-8')
