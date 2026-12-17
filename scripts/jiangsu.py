"""Rebuild Jiangsu selections from the same checked OSM way importer as Jiangnan."""
from pathlib import Path

from jiangnan import write_catalog

OUTPUT = Path(__file__).resolve().parents[1] / 'data/jiangsu.json'

ROUTES = [
    ('lingbai', '灵白线南段', '江苏', '苏州',
     '从穹灵路旁登上灵岩山，沿林间山径向北，止于天平山西侧的山路交会处。',
     265748898, 11766542739, [862890392, 1266829583, 1266829582],
     # Both junctions lie inside this OSM way. Retain the original nodes between them.
     {1266829583: (11904387206, 11766543057)}),
    ('huishan', '惠山沈家径', '江苏', '无锡',
     '从白沙泉附近的沈家径起步，经莲花山向北，沿台阶登至三茅峰西侧的环山路。',
     2527524270, 7183870119, [290523861, 769606196]),
    ('junzhang', '军嶂古道军嶂山段', '江苏', '无锡',
     '从军嶂山北侧的公路垭口爬上山脊，转向东南，沿石阶下到龙寺一带。',
     2330171458, 2378589665, [-1378065279, -801017944]),
    ('qionglong', '穹窿山御道', '江苏', '苏州',
     '从穹窿山北麓沿乾隆御道拾级而上，穿过林间的弯道，抵达上真观门楼旁。',
     3021688981, 3021551435, [298244280]),
]


if __name__ == '__main__':
    write_catalog(ROUTES, OUTPUT)
