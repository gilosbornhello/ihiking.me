"""Rebuild and check the local China scenery catalogue against OpenStreetMap."""
from collections import defaultdict
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile
import time

OUTPUT = Path(__file__).resolve().parents[1] / 'data/china.json'
CACHE = Path(os.getenv('OSSTACK_SCRATCH_ROOT', Path(tempfile.gettempdir()) / 'osstack')) / 'ihiking-cn'

# Relation, orientation from source (or reverse), slug, title, province, locality, caption
SELECTION = """\
18731549 - tiger-leaping-gorge 虎跳峡高路 云南 迪庆 高路受管控，请勿擅入。峡谷两侧是哈巴雪山与玉龙雪山，金沙江从中穿过。
19700005 + yubeng 雨崩冰湖线 云南 德钦 从雨崩村沿山谷向西，穿过林带，走近梅里雪山脚下的冰湖。2026年12月24日起用景区官方二维码实名预约，每日限量。
11815656 + maclehose 麦理浩径第二段 香港 西贡 从浪茄湾翻过山坳，白沙滩与伸向海面的岬角交替出现。
18952585 + li-river 漓江山水步道 广西 桂林 沿漓江的曲流穿行，喀斯特峰林在江湾两岸层层展开。
17841828 + three-gorges 三峡之巅 重庆 奉节 从白帝城一带向东，在瞿塘峡北岸俯瞰长江穿过夔门。
12390304 + wugong 武功山草甸线 江西 萍乡 草甸顺着山脊起伏，越过金顶，天际线一路向西延伸。
18970848 + huangshan 黄山西海步道 安徽 黄山 山路绕过西海大峡谷的花岗岩峰丛，经过横跨两崖的步仙桥。
17822607 - changping 四姑娘山长坪沟 四川 小金 从长坪沟的木栈道望向四姑娘山，溪流和林地在谷底相伴。
17213433 - badaling 八达岭长城 北京 延庆 关城两侧，敌楼和城墙沿燕山山脊起伏，勾勒出险峻的关隘。
20617414 + kalajun 喀拉峻草原 新疆 伊犁 深沟切开天山北坡的高山草甸，远处是雪峰。沿线有管控区域，请勿擅入。
19818868 - taishan 泰山十八盘 山东 泰安 云步桥上方，登山石阶沿狭长的山谷陡升，直指十八盘。
12389867 + huihang 徽杭古道绩溪段 安徽 绩溪 古时徽商往返浙皖的山路，在溪谷里留下逍遥津一段石阶。
18970781 + sanqing 三清山栈道 江西 上饶 西海岸的栈道沿峭壁绕行，转到阳光海岸，峰林又换了角度。
19309089 + wutai 五台山大朝台 山西 忻州 五座台顶环抱台怀镇，台顶开阔平缓，台间的沟谷却很深。
11814648 + dragons-back 港岛径龙脊段 香港 石澳 山脊如龙背起伏，山坡之下是石澳半岛的沙滩和海湾。
13567762 + emei 峨眉山一线天 四川 乐山 从山麓向西，沿溪谷穿过一线天，山路逐渐攀入林海。
7292787 + ninghai 宁海国家登山步道 浙江 宁波 茶山与水库之间，沿海丘陵的山脊和山坳交错相接。
17848224 + jinniu 古蜀道金牛道 四川 广元 剑阁一带的古道顺山势弯折，山梁间留有蜀道古柏。
21583093 + west-lake 五云山经十里琅珰 浙江 杭州 从五云山横路口沿山脊向北，经十里琅珰，止于北高峰附近。
11816210 + lantau 凤凰径第三段 香港 大屿山 从伯公坳向西，越过凤凰山高处，俯瞰大屿山南岸。
19933008 + jizu 鸡足山步道 云南 宾川 山脚到峰顶的路径由东南转向西北，穿过林间寺院所在的山谷。
20436158 + qingdao 青岛滨海步道 山东 青岛 海岸线绕过团岛的岬角，老城区的街巷一直延伸到海边。
18731586 + nanjiluo 南极洛湖群 云南 迪庆 高山湖泊散落在碗状山坳里，一段环线将湖岸和山脊串在一起。
16465432 - qiniang 七娘山科考线 广东 深圳 从大鹏半岛的林间向主峰一带攀升，山海相接的轮廓渐渐显露。
20121922 + banshanya 半山崖步道 重庆 鹅岭 平顶山与鹅岭之间，步道沿山腰穿城而过，楼房和坡坎层层叠起。
way + huashan 华山古道 陕西 华阴 “自古华山一条路”，狭窄石阶在千尺幢和百尺峡一带接连折转。
way - zhangjiajie 张家界金鞭溪 湖南 张家界 溪流绕过高耸的砂岩峰柱，步道在峡谷底部贴水延伸。
way + yading 稻城亚丁长线 四川 稻城 从冲古草甸沿河谷向洛绒牛场延伸，雪峰从两侧林梢间露出。
way + kailash 冈仁波齐转山西段 西藏 阿里 古道沿冈仁波齐西侧的河谷向北，逐渐转到雪峰北坡。
way + wuyi 武夷山绿野仙踪 福建 南平 丹霞岩壁与茶园相间，这条慢游道经过虎啸岩一带。
way + wudang 武当山明神道 湖北 十堰 南岩一带的山道折向西南，经明神道靠近天柱峰上的太和宫。
way - fanjing 梵净山东线 贵州 铜仁 石阶贴着武陵山脉的东南坡攀升，山林渐渐让位于峰顶岩壁。
way + jiuzhai 九寨沟日则沟 四川 阿坝 从箭竹海一带沿谷底向北，湖泊由一道道钙华堤分隔。
way + changbai 长白山北坡步道 吉林 延边 步道沿二道白河上游的谷地向小天池延伸，两侧山脊夹出一道狭缝。
way + lushan 庐山好汉坡 江西 九江 从庐山北麓进入林间，石道一折又一折，通向牯岭一带。
way + hengshan 衡山曾国藩古道 湖南 衡阳 山径从南岳西北坡向东南爬升，临近祝融峰时弯道愈加密集。
way + songshan 嵩山观香峰 河南 登封 从永泰寺一侧起，石阶沿山势向东伸展至观香峰一带。
way + qianshan 千山登山步道 辽宁 鞍山 石峰与古松点缀山谷，步道沿千山北部的山梁向西蜿蜒。
way + jiuhua 九华山天台花台线 安徽 池州 从天台向北，曲折的山路穿过莲台峰附近的花岗岩峰林。
way + putuo 普陀山梵音洞步道 浙江 舟山 从法雨寺一带向东，越过岛上的低矮山脊，接近梵音洞海崖。
way + qingcheng 青城山天师洞 四川 都江堰 林道顺前山西侧的沟谷向北，转入天师洞附近的古木之间。
19703103 + bonan 博南古道 云南 永平 永平与保山之间，驿道翻过博南山，绕入澜沧江谷地。
17606656 + kunpeng 鲲鹏径第一段 广东 深圳 从凤凰山飞云顶沿山脊南行，山脚下的城市街区逐渐靠近。
10930191 + xianshan 岘山绿道 湖北 襄阳 襄阳古城以南，绿道在汉江右岸的低山间穿行。
12336480 + daming 大明山步道 浙江 临安 顺浙西山涧深入大明山，山路在狭谷与高处的缓坡之间起落。
20078189 + xijing 西京古道乳源段 广东 韶关 古时岭南北上的驿路经过乳源，在南岭的山林里盘旋。
11815077 + wilson 卫奕信径第一段 香港 赤柱 从赤柱峡一带翻过孖岗山，港岛南岸的海湾渐渐退到身后。
12232386 + suzhou-creek 苏州河长宁步道 上海 长宁 步道沿苏州河南岸向东，城市街区的边缘随着河道左右弯曲。
16221253 + santaishan 三台山森林步道 江苏 宿迁 山湖路与雾森栈道连起林间缓坡和镜湖岸边。
19361716 + qiyun 齐云山山脊线 江西 赣州 赣湘交界处，连续山脊在罗霄山脉南段起伏，溪谷向两侧分开。
""".strip().splitlines()


# For well-known paths without a suitable route relation, use the explicit
# sequence of adjacent OSM ways. Shared node IDs are mandatory at every join.
WAYS = {
    'huashan': [85319935, 1375471428, 1375559795, 1375559796, 1098409337],
    'wuyi': [1582308844, 724692798, 724692797],
    'changbai': [1033243459],
    'kailash': [121528386, 279940751, 279940750, 1042346260, 516365109],
    'wudang': [135158669, 635856139],
    'fanjing': [800911943],
    'zhangjiajie': [843045620, 843045619, 843045622, 1350846934, 1350846933, 1350846932,
                    1350846931, 843045621, 1350846935, 1350846936, 160090133, 843045626,
                    843045625, 843045630, 843045629],
    'lushan': [126504948],
    'jiuzhai': [294543720, 1414032922],
    'yading': [414150467, 1262478161, 1262478162, 1262478163, 1262478160, 1111021546,
               1227478423, 1227478422, 1227478419, 1227478418, 1111021549, 1111021551],
    'qingcheng': [1578091400, 1578091402],
    'qianshan': [596958039],
    'hengshan': [477617993],
    'songshan': [942634626],
    'jiuhua': [541481612],
    'putuo': [658229259],
}


def fetch(key, url):
    path = CACHE / f'{key}.json'
    if not path.exists():
        time.sleep(1)
        data = subprocess.check_output(['curl', '-fsSL', '--compressed', '--max-time', '60',
                                        '--retry', '2', '-A', 'iHiking/1.0 local atlas', url])
        json.loads(data)
        path.write_bytes(data)
    retrieved = datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).date().isoformat()
    return json.loads(path.read_bytes()), retrieved


def way_path(slug):
    path = []
    dates = []
    end = None
    for wid in WAYS[slug]:
        doc, retrieved = fetch(f'way-{wid}', f'https://api.openstreetmap.org/api/0.6/way/{wid}/full.json')
        dates.append(retrieved)
        nodes = {n['id']: (n['lon'], n['lat']) for n in doc['elements'] if n['type'] == 'node'}
        way = next(w for w in doc['elements'] if w['type'] == 'way' and w['id'] == wid)
        if restricted(way) or way['tags'].get('highway') not in ('path', 'footway', 'steps', 'track'):
            raise ValueError(f'{slug}: recheck access or type on way {wid}')
        edge = way['nodes']
        if path and (end != edge[0] or path[-1] != nodes[edge[0]]):
            raise ValueError(f'{slug}: discontinuity at way {wid}')
        path.extend(nodes[n] for n in (edge[1:] if path else edge))
        end = edge[-1]
    return path, min(dates)


def check_relation(number, path):
    """Check every Waymarked Trails vertex and transition against the original OSM graph."""
    doc, _ = fetch(f'relation-{number}', f'https://api.openstreetmap.org/api/0.6/relation/{number}/full.json')
    items = doc['elements']
    relation = next(e for e in items if e['type'] == 'relation' and e['id'] == int(number))
    members = {m['ref'] for m in relation['members'] if m['type'] == 'way'}
    nodes = {n['id']: (n['lon'], n['lat']) for n in items if n['type'] == 'node'}
    edges = defaultdict(set)
    for way in items:
        if way['type'] == 'way' and way['id'] in members and not restricted(way):
            for a, b in zip(way['nodes'], way['nodes'][1:]):
                edges[a].add(b)
                edges[b].add(a)
    candidates = set(edges)
    for index, point in enumerate(path):
        # 1e-6° allows rounding of 3857 centimetres and six decimal places,
        # never a jump between ways with different node IDs.
        matches = {n for n in candidates if math.dist(nodes[n], point) <= 1e-6}
        if not matches:
            raise ValueError(f'{number}: no contiguous OSM match at vertex {index}')
        candidates = {v for n in matches for v in edges[n]}
    return relation['version']


def restricted(way):
    return any(way['tags'].get(key) in ('private', 'no') for key in ('foot', 'access'))


def wgs84(point):
    x, y = point
    return [round(math.degrees(x / 6378137), 6),
            round(math.degrees(math.atan(math.sinh(y / 6378137))), 6)]


def meters(a, b):
    return math.dist(a, b) / math.cosh((a[1] + b[1]) / (2 * 6378137))


# Keep the signed boardwalk in Changping Valley, not the vehicle road or the pass.
# Huangshan omits the summit spur tagged closed in the source.
SKIP_WAYS = {60095487}
WAY_RANGES = {17822607: (640544198, 337147159)}


def lines(route):
    for part in route['main']:
        if part['route_type'] == 'route':
            yield from lines(part)
        elif part['route_type'] == 'linear':
            yield from part['ways']


def main_path(relation):
    # Use only identical source endpoints. No snapping across trail gaps.
    route = relation['route']
    ways = list(lines(route))
    if relation['id'] in WAY_RANGES:
        start, stop = WAY_RANGES[relation['id']]
        ids = [w['id'] for w in ways]
        ways = ways[ids.index(start):ids.index(stop) + 1]
    paths = []
    count = 0
    for way in ways:
        if way['id'] in SKIP_WAYS or restricted(way):
            continue
        line = way['geometry']['coordinates']
        if not paths or paths[-1][-1] != line[0]:
            paths.append(list(line))
        else:
            paths[-1].extend(line[1:])
        count += 1
    path = max(paths, key=lambda p: sum(meters(a, b) for a, b in zip(p, p[1:])))
    whole = (len(paths) == 1 and count == len(list(lines(route)))
             and all(part['route_type'] == 'linear' for part in route['main']))
    return path, '全线' if whole else '选段'


def collect(row):
    number, direction, slug, name, region, place, description = row.split()
    if number == 'way':
        path, retrieved = way_path(slug)
        coverage = '选段'
        source = f'way/{WAYS[slug][0]}'
        provenance = {'sourceWays': WAYS[slug]}
    else:
        source = f'relation/{number}'
        relation, retrieved = fetch(number, f'https://hiking.waymarkedtrails.org/api/v1/details/{source}')
        if relation['id'] != int(number) or relation['tags']['route'] not in ('foot', 'hiking'):
            raise ValueError(f'{slug}: recheck source')
        path, coverage = main_path(relation)
        path = list(map(wgs84, path))
        provenance = {'relationVersion': check_relation(number, path)}
    if direction == '-':
        path.reverse()
    points = []
    for pair in path:
        point = [int(n) if n.is_integer() else n for n in (round(c, 6) for c in pair)]
        if not points or points[-1] != point:
            points.append(point)
    lengths = [111195 * math.hypot((x - u) * math.cos(math.radians((y + v) / 2)), y - v)
               for (x, y), (u, v) in zip(points, points[1:])]
    if (not lengths or min(lengths) <= 0 or max(lengths) > 450 or not 1000 <= sum(lengths) <= 75000
            or any(not (73 < x < 135 and 18 < y < 54) for x, y in points)):
        raise ValueError(f'{slug}: recheck coordinate bounds and length')
    digest = hashlib.sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest()
    return dict(id=slug, name=name, region=region, place=place, country='中国',
                description=description, source=f'https://www.openstreetmap.org/{source}',
                license='ODbL-1.0', crs='WGS84', sha256=digest,
                retrievedAt=retrieved, coverage=coverage, **provenance, points=points)


if __name__ == '__main__':
    CACHE.mkdir(exist_ok=True, parents=True)
    data = list(map(collect, SELECTION))
    if len(data) != 50 or any(len({r[key] for r in data}) != 50 for key in ('id', 'source', 'sha256')):
        raise ValueError('Expected 50 distinct paths')
    OUTPUT.write_text('[\n' + ',\n'.join(json.dumps(row, ensure_ascii=False, separators=(',', ':'))
                                      for row in data) + '\n]\n', encoding='utf-8')
