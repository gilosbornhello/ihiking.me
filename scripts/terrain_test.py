"""Offline checks of the terrain projection, encoding, stitching and cache guard."""

import io
import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

import numpy as np
from PIL import Image, TiffImagePlugin

import terrain


class TerrainTest(unittest.TestCase):
    def test_decoding(self):
        png = io.BytesIO()
        image = Image.new("RGB", (256, 256), (127, 253, 64))
        image.putpixel((1, 0), (137, 219, 68))
        image.save(png, format="PNG")
        decoded = terrain.decode(png.getvalue())
        self.assertEqual(decoded[0, 0], -2.75)
        self.assertEqual(decoded[0, 1], 2523.265625)

    def test_local_scale(self):
        meta, x, y = terrain.layout([[9.9, 60], [10.1, 60]])
        self.assertAlmostEqual(meta["size"], 111195 * 0.2 * 0.5 * 2.4)
        self.assertAlmostEqual(meta["step"] * 511, meta["size"])
        self.assertTrue(np.all(np.diff(x) > 0))
        self.assertTrue(np.all(np.diff(y) > 0))

    def test_reject_invalid_grid(self):
        for points in ([[1, 1]], [[0, 0], [0, 91]], [[-179, 35], [179, 35]]):
            with self.assertRaises(ValueError):
                terrain.layout(points)

    def test_horizon_alignment(self):
        points = [[83.8, 28.4], [83.9, 28.6]]
        near, east, north = terrain.layout(points, "terrain", terrain.GLO30)
        far, x, y = terrain.layout(points, "horizon", terrain.GLO30)
        self.assertEqual((len(east), len(north)), (512, 512))
        self.assertEqual((len(x), len(y)), (256, 256))
        self.assertEqual(near["size"] * 3, far["size"])
        self.assertAlmostEqual(x.mean(), east.mean())
        self.assertAlmostEqual(y.mean(), north.mean())
        self.assertAlmostEqual(np.ptp(x), np.ptp(east) * 3)
        self.assertGreater(north[0], north[-1])

    def test_horizon_keeps_broad_lowlands(self):
        heights = np.full((24, 24), -100.)
        heights[4, 5] = -850
        heights[11, 10] = 1500
        clean = terrain.denoise_horizon(heights, 120)
        self.assertTrue(np.all(clean == -100))

    def test_stitch_across_equator_and_prime_meridian(self):
        # Linear source spanning four quadrants. The centre crosses two tile
        # boundaries, so a flipped axis or a half-pixel offset changes the result.
        def plane(key):
            z, x, y = map(int, key.removesuffix(".png").split("/"))
            mid = 1 << (z - 1)
            col = np.arange(256) + (x - mid) * 256 + 0.5
            row = np.arange(256) + (y - mid) * 256 + 0.5
            return 4 * row[:, None] + 2 * col, dict(source="test", sha256="0" * 64)

        trail = dict(id="test", points=[[-0.001, -0.001], [0.001, 0.001]])
        with (tempfile.TemporaryDirectory(dir=os.getenv("OSSTACK_SCRATCH_ROOT")) as tmp,
              patch.object(terrain, "OUTPUT", Path(tmp)),
              patch.object(terrain, "tile", side_effect=plane),
              ThreadPoolExecutor(max_workers=1) as pool):
            terrain.generate(trail, pool, force=False, check=False)
            dst = Path(tmp) / "terrain/test.bin"
            samples = np.fromfile(dst, "<i2").reshape((512, 512))
            extent = round(6 * 3000 * 2**21 / (360 * 111195))
            self.assertEqual(int(samples.min()), -extent)
            self.assertEqual(int(samples.max()), extent)
            self.assertTrue(np.all(np.diff(samples, axis=0) > 0))
            self.assertTrue(np.all(np.diff(samples, axis=1) > 0))
            with patch.object(terrain, "tile", side_effect=AssertionError("unexpected network")):
                terrain.generate(trail, pool, force=False, check=False)
                dst.write_bytes(b"")
                with self.assertRaises(ValueError):
                    terrain.generate(trail, pool, force=False, check=True)

    def test_3dep_uses_the_extent_of_the_returned_file(self):
        # The service widens the box to keep pixels square, so the positions must come
        # from the file. Heights here are a plane in longitude and latitude.
        points = [[-119.56, 37.72], [-119.53, 37.74]]
        meta, east, north = terrain.layout(points, "terrain", terrain.USGS)
        self.assertNotIn("zoom", meta)
        west, top, pixel = east[0] - 0.01, north[0] + 0.004, 5e-5
        cols, rows = (int(np.ptp(v) / pixel) + 500 for v in (east, north))
        lon = west + (np.arange(cols) + 0.5) * pixel
        lat = top - (np.arange(rows) + 0.5) * pixel
        plane = 20000 * (lon - west) + 30000 * (top - lat[:, None])
        tif = io.BytesIO()
        tags = TiffImagePlugin.ImageFileDirectory_v2()
        tags[33550], tags.tagtype[33550] = (pixel, pixel, 0.0), 12
        tags[33922], tags.tagtype[33922] = (0.0, 0.0, 0.0, west, top, 0.0), 12
        Image.fromarray(plane.astype(np.float32)).save(tif, format="TIFF", tiffinfo=tags)
        with (tempfile.TemporaryDirectory(dir=os.getenv("OSSTACK_SCRATCH_ROOT")) as tmp,
              patch.object(terrain, "CACHE", Path(tmp) / "terrarium"),
              patch.object(terrain.requests, "get") as get):
            get.return_value.content = tif.getvalue()
            values, hashes, sources = terrain.usgs(east, north)
            want = 20000 * (east - west) + 30000 * (top - north[:, None])
            self.assertLess(np.abs(values - want).max(), 0.1)
            self.assertEqual((len(hashes), sources[0].split("/")[0]), (1, "3dep"))
            terrain.usgs(east, north)
            self.assertEqual(get.call_count, 1)
            with self.assertRaises(ValueError):
                terrain.usgs(east + 0.05, north)


if __name__ == "__main__":
    unittest.main()
