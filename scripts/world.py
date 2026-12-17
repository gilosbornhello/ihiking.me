"""Build the overseas sample from connected OpenStreetMap hiking route members."""
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile
import time

OUTPUT = Path(__file__).resolve().parents[1] / 'data/world.json'
CACHE = Path(os.getenv('OSSTACK_SCRATCH_ROOT', Path(tempfile.gettempdir()) / 'osstack')) / 'ihiking-world'

# OSM relation, first/last node (anchors for direction and coverage), slug and copy.
SELECTION = """\
104369 7147755928 2025927294 tongariro 汤加里罗穿越 新西兰 北岛 汤加里罗国家公园 越过红色火山口，翡翠湖和蓝湖在黑色熔岩间相继出现。
19354640 4370567691 873521580 fuji 富士山吉田线上段 日本 山梨县 富士吉田 火山砾石坡上，密集的折返弯从东北侧攀向火山口边缘。
6436347 368912482 529399974 mont-blanc 勃朗峰环线霞慕尼段 法国 阿尔卑斯山 霞慕尼 从弗莱热经布雷旺峰下到莱苏什，隔着霞慕尼山谷望向勃朗峰。
8737292 2142573962 32059197 kilimanjaro 乞力马扎罗马兰古线 坦桑尼亚 乞力马扎罗 马兰古 林地渐渐让位于高山荒原，步道穿过两座火山锥之间的鞍部，攀向乌呼鲁峰。
6451906 1742208425 843481246 yosemite 优胜美地迷雾步道 美国 加利福尼亚州 优胜美地 石阶贴着默塞德河畔的岩壁抬升，沿途可见弗纳尔瀑布和内华达瀑布。
4485261 568242242 1237892668 fitz-roy 菲茨罗伊三峰湖步道 阿根廷 巴塔哥尼亚 埃尔查尔滕 从埃尔查尔滕向西北深入山谷，越过最后一道陡坡，菲茨罗伊峰与湖水相映。
17548991 6045306749 5375601178 annapurna 安纳普尔纳大本营线 尼泊尔 喜马拉雅山 甘达基省 狭长的莫迪河谷逐渐敞开，通往雪峰环抱的安纳普尔纳大本营。
4270259 9462897802 243077146 preikestolen 布道石去程 挪威 罗加兰郡 吕瑟峡湾 山路在湖泊与岩坡间穿过，尽头的方形石台高悬在吕瑟峡湾上方。
15703494 410892347 10799287067 inca 印加古道太阳门段 秘鲁 库斯科大区 马丘比丘 安第斯山间的石道绕过数道山脊，抵达太阳门后，马丘比丘遗址出现在下方。
3838572 179288585 30880145 kosciuszko 科修斯科山登顶步道 澳大利亚 新南威尔士州 夏洛特山口 山路从夏洛特山口向西延伸，穿过雪山山脉开阔的高地，最后绕上山顶。
2836803 3241200192 476029538 bright-angel 大峡谷光明天使步道 美国 亚利桑那州 大峡谷南缘 层层折返的山道从南缘切入彩色岩层，逐渐接近科罗拉多河。
4004229 1882882079 9802232 ben-nevis 本尼维斯山登顶道 英国 苏格兰 威廉堡 越过半山的小湖后，步道沿着西侧山坡反复折返，直到山顶高地。
""".strip().splitlines()

# Selected main ways, in traversal order. OSM 3838572 has unsorted members.
KOSCIUSZKO = [96167443, 443016865, 443016866, 96167442, 17312565, 1375213497,
              253122511, 1375213493, 1526253398, 1375213494, 289134852, 1526253397]


def load(relation_id):
    path = CACHE / f'osm-{relation_id}.json'
    if not path.exists():
        time.sleep(1)
        data = subprocess.check_output([
            'curl', '-fsSL', '--max-time', '60', '--retry', '2', '-A', 'iHiking/1.0 local atlas',
            f'https://api.openstreetmap.org/api/0.6/relation/{relation_id}/full.json'])
        if 'elements' not in json.loads(data):
            raise ValueError(f'Invalid response for {relation_id}')
        path.write_bytes(data)
    retrieved = datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).date().isoformat()
    raw = json.loads(path.read_bytes())['elements']
    items = {kind: {item['id']: item for item in raw if item['type'] == kind}
             for kind in ('node', 'way', 'relation')}
    return items['relation'][relation_id], items['way'], items['node'], retrieved


def selection(relation):
    members = [m['ref'] for m in relation['members'] if m['type'] == 'way' and m['role'] in ('', 'main')]
    rid = relation['id']
    if rid == 3838572:
        if sorted(KOSCIUSZKO) != sorted(members):
            raise ValueError('Recheck Kosciuszko summit way order')
        return KOSCIUSZKO
    if rid == 19354640:
        return members[members.index(110252436):]
    if rid == 4270259:
        return members[:members.index(712454348) + 1]
    if rid == 15703494:
        return members[members.index(1484051983):members.index(1161090053) + 1]
    if rid in (6451906, 2836803):
        return list(reversed(members))
    return members


def coord(n):
    value = round(n, 6)
    return int(value) if value.is_integer() else value


def collect(row):
    number, start, end, slug, name, country, region, place, description = row.split()
    rid = int(number)
    relation, ways, nodes, retrieved = load(rid)
    if relation['tags'].get('route') != 'hiking':
        raise ValueError(f'{slug}: recheck route type')
    path = [int(start)]
    for wid in selection(relation):
        way = ways[wid]
        if any(way['tags'].get(key) in ('no', 'private') for key in ('foot', 'access')):
            raise ValueError(f'{slug}: recheck access to way {wid}')
        edge = way['nodes']
        if edge[-1] == path[-1]:
            edge = edge[::-1]
        if edge[0] != path[-1]:
            raise ValueError(f'{slug}: path discontinuity at way {wid}')
        path.extend(edge[1:])
    if path[-1] != int(end) or len(path) != len(set(path)):
        raise ValueError(f'{slug}: recheck end node and loops')
    points = [[coord(nodes[n]['lon']), coord(nodes[n]['lat'])] for n in path]
    steps = [111195 * math.hypot((x - u) * math.cos(math.radians((y + v) / 2)), y - v)
             for (x, y), (u, v) in zip(points, points[1:])]
    if min(steps) <= 0 or max(steps) > 350 or not 4000 <= sum(steps) <= 35000:
        raise ValueError(f'{slug}: recheck geometry')
    digest = hashlib.sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest()
    return dict(id=slug, name=name, region=region, place=place, country=country, description=description,
                source=f'https://www.openstreetmap.org/relation/{number}', license='ODbL-1.0',
                crs='WGS84', sha256=digest, retrievedAt=retrieved, relationVersion=relation['version'],
                coverage='选段' if rid in (19354640, 4270259, 15703494, 6436347) else '全线', points=points)


if __name__ == '__main__':
    CACHE.mkdir(exist_ok=True, parents=True)
    data = [collect(row) for row in SELECTION]
    OUTPUT.write_text('[\n' + ',\n'.join(json.dumps(row, ensure_ascii=False, separators=(',', ':'))
                                      for row in data) + '\n]\n', encoding='utf-8')
