#!/usr/bin/env python3
"""A tiny map-tile server for tests: every tile is a plain 256 by 256 picture with a grid, so the zoomable map can be
tested without reaching the internet. Usage: python3 ci/fake_tiles.py [port]   (tiles at /{z}/{x}/{y}.png)"""
import struct, sys, zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def tile(x: int, y: int) -> bytes:
    sea, land = (190, 225, 244), (244, 240, 230)
    rows = b""
    for j in range(256):
        row = bytearray()
        for i in range(256):
            edge = i < 2 or j < 2
            row += bytes((150, 170, 190) if edge else (sea if (x + y) % 2 == 0 else land))
        rows += b"\x00" + bytes(row)
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 256, 256, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 1)) + chunk(b"IEND", b"")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            z, x, y = self.path.split("?")[0].strip("/").removesuffix(".png").split("/")
            body = tile(int(x), int(y))
        except Exception:
            self.send_error(404); return
        self.send_response(200)
        self.send_header("Content-Type", "image/png"); self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "max-age=600"); self.end_headers(); self.wfile.write(body)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", int(sys.argv[1]) if len(sys.argv) > 1 else 8099), Handler).serve_forever()
