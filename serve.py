#!/usr/bin/env python3
"""
本地开发服务器：在 web/ 目录启动 HTTP 服务，方便预览
"""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = 8089
WEB_DIR = Path(__file__).resolve().parent / "web"


def main():
    # 分片、字体和模块会并行请求。指定目录可避免改变调用方的工作目录。
    handler = partial(SimpleHTTPRequestHandler, directory=str(WEB_DIR))
    with ThreadingHTTPServer(("", PORT), handler) as httpd:
        print(f"[OK] 服务器已启动: http://localhost:{PORT}")
        print("     按 Ctrl+C 停止")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n[INFO] 服务器已停止")


if __name__ == "__main__":
    main()
