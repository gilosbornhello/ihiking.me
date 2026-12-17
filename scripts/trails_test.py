"""Offline checks for the China source snapshot and route import safeguards."""
import hashlib
import json
import unittest
from unittest.mock import patch

import trails


class ChinaData(unittest.TestCase):
    def test_snapshot(self):
        data = json.loads(trails.OUTPUT.read_bytes())
        self.assertEqual(len(data), 50)
        self.assertEqual(len({x['region'] for x in data}), 24)
        self.assertEqual(len({x['sha256'] for x in data}), len(data))
        for row, t in zip(trails.SELECTION, data):
            number, direction, slug, name, region, place, description = row.split()
            with self.subTest(slug=slug):
                self.assertEqual([t[k] for k in ('id', 'name', 'region', 'place', 'description')],
                                 [slug, name, region, place, description])
                self.assertIn(direction, ('+', '-'))
                self.assertEqual(t['country'], '中国')
                self.assertEqual(t['crs'], 'WGS84')
                self.assertEqual(t['license'], 'ODbL-1.0')
                self.assertIn(t['coverage'], ('选段', '全线'))
                if number == 'way':
                    self.assertEqual(t['sourceWays'], trails.WAYS[slug])
                    path = f'way/{t["sourceWays"][0]}'
                else:
                    self.assertGreater(t['relationVersion'], 0)
                    path = f'relation/{number}'
                self.assertEqual(t['source'], f'https://www.openstreetmap.org/{path}')
                raw = json.dumps(t['points'], separators=(',', ':')).encode()
                self.assertEqual(t['sha256'], hashlib.sha256(raw).hexdigest())
                self.assertTrue(all(73 < x < 135 and 18 < y < 54 for x, y in t['points']))

    def test_contiguous_part_only(self):
        def way(wid, a, b, **tags):
            return dict(id=wid, geometry=dict(coordinates=[[a, 0], [b, 0]]), tags=tags)

        ways = [way(1, 0, 2), way(2, 2, 4), way(3, 4, 7, foot='no'),
                way(4, 7, 10), way(5, 11, 13)]
        relation = dict(id=1, route=dict(main=[dict(route_type='linear', ways=ways)]))
        self.assertEqual(trails.main_path(relation), ([[0, 0], [2, 0], [4, 0]], '选段'))

    def test_equal_coordinates_cannot_bridge_disconnected_nodes(self):
        doc = {'elements': [
            dict(type='node', id=i, lon=x, lat=20) for i, x in enumerate([110, 111, 111, 112])
        ] + [
            dict(type='way', id=1, tags={}, nodes=[0, 1]),
            dict(type='way', id=2, tags={}, nodes=[2, 3]),
            dict(type='relation', id=10, version=1,
                 members=[dict(type='way', ref=1), dict(type='way', ref=2)])
        ]}
        with patch.object(trails, 'fetch', return_value=(doc, None)):
            path = [[110, 20], [111, 20], [112, 20]]
            with self.assertRaisesRegex(ValueError, 'no contiguous'):
                trails.check_relation(10, path)
            doc['elements'][-2]['nodes'] = [3, 1]
            self.assertEqual(trails.check_relation(10, path), 1)


if __name__ == '__main__':
    unittest.main()
