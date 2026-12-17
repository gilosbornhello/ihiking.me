"""Build Suzhou selections from audited, ordered OSM way and node intervals."""
import hashlib
import json
import math

from wufeng_eagle import coord, fetch, write

BOUNDS = {
    'shushan': '120.429,31.336,120.493,31.384',
    'guangfu': '120.32,31.235,120.41,31.305',
    'lingbai': '120.457,31.247,120.51,31.316',
    'qionglong': '120.405,31.218,120.457,31.271',
}

# The first node and every (way, end node) pair specify an exact OSM interval.
ROUTES = [
    # classics[31]
    ('shushan', 'shushan', '树山云泉寺小环线', '苏州虎丘',
     '从树山村登上大石山一带的林径，经云泉寺附近返回村边。翡翠湖小环线只展示村边一段，未到湖畔。',
     2370, 3512344963, [
         (981546036, 9079028704), (981546066, 9079028708), (981546038, 9079067948),
         (981546064, 3512344959), (344501211, 3512344963),
     ]),
    # classics[32]
    ('guangfu', 'miduishan', '米堆山小环线', '苏州吴中',
     '从米堆山东南麓沿太湖一侧的山径上行，越过山脊，再沿东坡的盘山路回到起点。',
     3820, 8940165819, [
         (966332312, 8940148477), (966332311, 8940148461), (966332315, 8940153178),
         (966332313, 8940148501), (966332315, 8940165819),
     ]),
    # classics[34]
    ('qionglong', 'qionglongheart', '穹窿山爱心线望湖园段', '苏州吴中',
     '从上真观旁的御碑亭经望湖楼，沿山腰向西到孙武苑。选段未到宁邦寺，也未走完整心形。',
     2030, 3021690170, [
         (298259068, 3021690196), (298244282, 3021551472), (298244354, 3021684755),
     ]),
    # classics[40]
    ('lingbai', 'huashanbone', '花山鱼骨线莲花峰段', '苏州吴中',
     '从花山北侧登上莲花峰，转向天池山南面的山脊，止于五峰山东侧。只展示鱼骨线中段。',
     3380, 11766541376, [
         (1568323504, 11766541347), (1535079667, 11766533965), (1266829501, 11766541264),
         (1266829502, 11766541277), (1568323505, 11766542184),
     ]),
    # classics[52]
    ('shushan', 'dayangrabbit', '大阳山兔子线树山段', '苏州虎丘',
     '从树山村东侧向南，沿林径爬升至大阳山北坡的盘山路。选取兔子线所在的树山登山段，未复现兔形。',
     1150, 4427437944, [
         (525587008, 4427437940), (981546044, 9079060155),
     ]),
    # classics[53]
    ('guangfu', 'guangfuqi', '光福小七尖邓尉山段', '苏州吴中',
     '从香雪村东侧上邓尉山，循山脊朝玄墓山方向走，到南麓山路为止。只展示七尖东段。',
     2380, 4685396864, [
         (965535141, 8932213326), (474621962, 4685353324), (1535081746, 4685353330),
         (965535140, 8932213238), (972810395, 9009494350), (973448206, 9003569684),
     ]),
    # classics[54]
    ('lingbai', 'wuzhongshi', '吴中十峰谢宴山段', '苏州吴中',
     '从谢宴山北麓登至仓雪亭，向南穿过寒山岭，抵达天平山顶附近。只展示十峰东段。',
     3090, 11904422474, [
         (1282890717, 11904422630), (1266829489, 11766521341), (852567617, 7952883981),
         (852567618, 7953039434),
     ]),
    # classics[55]
    ('shushan', 'lingshu', '灵树线大阳山至树山段', '苏州虎丘',
     '从山神湾路旁起步，越过南阳山、箭阙峰和秦余积雪一带，向北下至树山村。选取灵树线末段。',
     5290, 3512345418, [
         (981546014, 9079068082), (981546067, 9079062907), (981546043, 9079060140),
         (981546067, 9079060151), (981546065, 9079028710), (981546066, 9079028704),
         (981546036, 3512344963),
     ]),
    # classics[57]
    ('guangfu', 'penhuolong', '喷火龙线光福西段', '苏州吴中',
     '从西碛山南坡沿山脊向东，经铜井山天寿禅寺一带，止于司徒庙对面的香雪海。未延伸至穹窿山。',
     4290, 5132884349, [
         (965535156, 8932213418), (528107757, 5132884320), (972810377, 9003554511),
         (966332308, 8940165625), (474827625, 4686956291), (972810376, 8931926461),
         (965510467, 8931926456), (965510466, 8931934033), (474827625, 8931926470),
         (965510469, 8931926477), (965510470, 8931926478), (1364265052, 12633327524),
         (965510468, 9009494383), (973448211, 9009489106), (973448212, 9009489107),
         (973448213, 9009489109),
     ]),
]


def build(area, slug, name, place, description, distance, start, steps):
    nodes, ways, date = fetch(area, BOUNDS[area])
    path = [start]
    for wid, end in steps:
        tags = ways[wid]['tags']
        if (tags.get('highway') not in ('footway', 'path', 'steps', 'service', 'track', 'unclassified')
                and not (tags.get('highway') == 'cycleway' and tags.get('foot') == 'designated')):
            raise ValueError(f'{slug}: review highway type for {wid}')
        ids = ways[wid]['nodes']
        a, b = ids.index(path[-1]), ids.index(end)
        if a == b or tags.get('oneway:foot') == ('yes' if a > b else '-1'):
            raise ValueError(f'{slug}: recheck direction on {wid}')
        arc = ids[a:b+1] if a < b else ids[b:a+1][::-1]
        for t in [tags, *(nodes[n].get('tags', {}) for n in arc)]:
            if t.get('foot') in ('no', 'private') or t.get('access') in ('no', 'private'):
                raise ValueError(f'{slug}: recheck access on {wid}')
        path.extend(arc[1:])
    loop = slug in ('shushan', 'miduishan')
    if (path[-1] == start) != loop or len(path) != len(set(path)) + int(loop):
        raise ValueError(f'{slug}: invalid endpoint or repeated node')
    points = [[coord(nodes[n]['lon']), coord(nodes[n]['lat'])] for n in path]
    lengths = [111195 * math.hypot((x-u) * math.cos(math.radians((y+v)/2)), y-v)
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


if __name__ == '__main__':
    write('suzhou2.json', [build(*route) for route in ROUTES])
