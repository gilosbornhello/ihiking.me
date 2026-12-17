"""Make a static hosting zip and a self-contained local preview folder."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
dest = root / "build"
dest.mkdir(exist_ok=True)
dist = root / "dist"
for local in (False, True):
    name = "ihiking.me-local.zip" if local else "ihiking.me-static.zip"
    with ZipFile(dest / name, "w", compression=ZIP_DEFLATED) as archive:
        for f in sorted(dist.rglob("*")):
            if f.is_file() and not f.name.startswith("."):
                archive.write(f, f.relative_to(root if local else dist))
        if local:
            for rel in ("打开徒步地图.command", "scripts/preview.py"):
                archive.write(root / rel, rel)
            archive.writestr("使用说明.txt", """iHiking.me · 3D 徒步地图

请将整个压缩包解压后使用。需要 Python 3.9 或更高版本。
macOS 可双击「打开徒步地图.command」。
也可以在解压目录中运行 python3 scripts/preview.py --open
Windows 使用 py -3 scripts/preview.py --open
浏览器会打开本机预览。结束时在终端按 Ctrl+C。

无需联网，全部数据已随包附带。仅供地貌观赏，不能用来判断是否开放或导航。
地图、影像和地形署名在 dist/credits.txt 与 dist/terrain/credits.txt。
""")
    with ZipFile(dest / name) as archive:
        assert archive.testzip() is None
        assert ("dist/index.html" if local else "index.html") in archive.namelist()
        print(name, len(archive.namelist()), "files")
