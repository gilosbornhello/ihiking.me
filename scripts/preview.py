"""Loopback-only preview for the static export or an extracted site package."""
import argparse
import errno
import functools
import http.server
from pathlib import Path
import webbrowser

parser = argparse.ArgumentParser()
parser.add_argument("--directory", type=Path, default=Path(__file__).resolve().parents[1] / "dist")
parser.add_argument("--port", type=int, default=4186)
parser.add_argument("--open", action="store_true")
args = parser.parse_args()
base = args.directory.resolve()
if not (base / "catalog.json").is_file() or not (base / "index.html").is_file():
    parser.error("找不到已构建的站点，请先运行 npm run build。")

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(base))
try:
    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler)
except OSError as err:
    if err.errno != errno.EADDRINUSE:
        raise
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
with server:
    url = f"http://127.0.0.1:{server.server_port}/"
    print(f"iHiking.me · {url}   按 Ctrl+C 结束预览", flush=True)
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
