"""Paired loopback requests use a simulated Maxar service throughout."""
import http.client
import io
import json
import os
from pathlib import Path
import ssl
import struct
import sys
import tempfile
import threading
import unittest
from unittest import mock
from urllib.parse import parse_qs, urlsplit
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from usbf_engine import Engine, worldview
from usbf_engine.server import serve


KEY = "fake-WorldView-test-key"
TILE = "/v1/imagery/worldview/13/1709/3100.png"


def png():
    def chunk(name, body):
        return struct.pack(">I", len(body)) + name + body + struct.pack(">I", zlib.crc32(name + body))
    header = struct.pack(">IIBBBBB", 256, 256, 8, 0, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(bytes(257 * 256))) + chunk(b"IEND", b""))


def response(status=200, body=b"", mime="image/png", length=None):
    result = io.BytesIO(body)
    result.status = status
    result.headers = http.client.HTTPMessage()
    result.headers["Content-Type"] = mime
    if length is not None:
        result.headers["Content-Length"] = str(length)
    return result


class WorldViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory(dir=os.environ.get("USBF_ENGINE_TEST_DIR"))
        cls.addClassCleanup(folder.cleanup)
        cls.engine = Engine(folder.name, allow_install=False, autostart=False)
        cls.addClassCleanup(cls.engine.close)
        cls.engine._runtime_info = {}  # These requests do not use DuckDB Spatial.
        cls.token = cls.engine.pair(cls.engine.pairing_code())["token"]
        cls.server = serve(cls.engine, port=0)
        cls.addClassCleanup(cls.server.server_close)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.addClassCleanup(cls.server.shutdown)

    def setUp(self):
        environ = mock.patch.dict(os.environ, USBF_MAXAR_API_KEY=KEY)
        environ.start()
        self.addCleanup(environ.stop)
        upstream = mock.patch.object(http.client, "HTTPSConnection")
        self.https = upstream.start()
        self.addCleanup(upstream.stop)
        self.conn = self.https.return_value

    def fetch(self, path=TILE, paired=True, origin="https://feng96.github.io", method="GET"):
        headers = {"Origin": origin}
        if paired:
            headers["Authorization"] = "Bearer " + self.token
        conn = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        try:
            conn.request(method, path, headers=headers)
            with conn.getresponse() as reply:
                data = reply.read()
                self.assertEqual(reply.headers["Cache-Control"], "no-store")
                self.assertNotIn(KEY.encode(), data)
                self.assertNotIn(KEY, str(reply.headers))
                if origin == "https://feng96.github.io":
                    self.assertEqual(reply.headers["Access-Control-Allow-Origin"], origin)
                return reply.status, reply.headers.get_content_type(), data
        finally:
            conn.close()

    def test_desktop_session_override(self):
        with mock.patch.object(worldview, "_session_key", None):
            self.assertTrue(worldview.configured())
            worldview.set_session_key("")
            self.assertFalse(worldview.configured())
            worldview.set_session_key("temporary-local-fixture")
            self.assertEqual(worldview._key(), "temporary-local-fixture")
            with self.assertRaises(ValueError):
                worldview.set_session_key("bad\nvalue")
            self.assertEqual(os.environ["USBF_MAXAR_API_KEY"], KEY)
            self.assertNotIn(b"temporary-local-fixture", self.fetch("/v1/status")[2])
            self.assertEqual(worldview._key(), "temporary-local-fixture")
        self.assertEqual(worldview._key(), KEY)

    def test_pairing_capability_and_coordinates(self):
        self.assertEqual(self.fetch(paired=False)[0], 401)
        self.assertEqual(self.fetch(origin="https://example.org")[0], 403)
        self.assertEqual(self.fetch(method="POST")[0], 404)
        self.assertNotIn("worldview", json.loads(self.fetch("/v1/health", paired=False)[2]))
        for suffix in ["22/0/0.png", "0/1/0.png", "4/0/16.png", "1/-1/0.png", "9/1/2.jpg",
                       "1/0/0.png?source=foo", "1/0/0.png/extra", "2/888888888/0.png"]:
            self.assertEqual(self.fetch("/v1/imagery/worldview/" + suffix)[0], 400, suffix)
        for key in ["", " ", "malformed\r\nkey", KEY]:
            os.environ["USBF_MAXAR_API_KEY"] = key
            status = json.loads(self.fetch("/v1/status")[2])
            self.assertIs(status["capabilities"]["worldview"], key == KEY)
            if key != KEY:
                self.assertEqual(self.fetch()[0], 412)
        self.https.assert_not_called()

    def test_wmts_single_host_header_and_no_cache(self):
        tile = png()
        self.conn.getresponse.side_effect = [response(body=tile, length=len(tile)), response(body=tile)]
        for _ in range(2):
            self.assertEqual(self.fetch(), (200, "image/png", tile))
        self.assertEqual(self.https.call_count, 2)
        self.assertEqual(self.https.call_args.args, ("api.maxar.com",))
        self.assertEqual(self.https.call_args.kwargs["timeout"], 12)
        context = self.https.call_args.kwargs["context"]
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(context.check_hostname)
        method, url = self.conn.request.call_args.args
        self.assertEqual(method, "GET")
        self.assertNotIn(KEY, url)
        self.assertEqual(self.conn.request.call_args.kwargs["headers"], {"maxar-api-key": KEY, "Accept": "image/png"})
        parsed = urlsplit(url)
        self.assertEqual(parsed.path, "/streaming/v1/ogc/gwc/service/wmts")
        self.assertEqual(parse_qs(parsed.query), {
            "service": ["WMTS"], "request": ["GetTile"], "version": ["1.0.0"],
            "layer": ["Maxar:Imagery"], "styles": ["raster"], "format": ["image/png"],
            "tileMatrixSet": ["EPSG:3857"], "tileMatrix": ["EPSG:3857:13"],
            "tileCol": ["1709"], "tileRow": ["3100"],
            "cql_filter": ["(source LIKE 'WV%' OR source LIKE 'LG%')"],
        })
        self.assertEqual(self.conn.close.call_count, 2)
        self.assertEqual(self.engine.jobs(), [])

    def test_provider_failures_are_redacted_and_never_unpair(self):
        for provider, expected in [(401, 403), (403, 403), (402, 429), (429, 429),
                                   (302, 502), (500, 502), (504, 504)]:
            reply = response(provider, KEY.encode(), "text/plain")
            reply.headers["Location"] = "https://example.org/" + KEY
            self.conn.getresponse.return_value = reply
            self.assertEqual(self.fetch()[0], expected)
        self.assertEqual(self.conn.request.call_count, 7)
        for error, expected in [(TimeoutError(KEY), 504), (OSError(KEY), 502),
                                (http.client.HTTPException(KEY), 502), (ValueError(KEY), 502)]:
            self.conn.getresponse.side_effect = error
            self.assertEqual(self.fetch()[0], expected)
        self.assertEqual(self.fetch("/v1/status")[0], 200)

    def test_wrong_type_truncation_bounds_and_concurrency(self):
        for reply in [response(body=KEY.encode(), mime="text/xml"), response(body=KEY.encode()),
                      response(body=png()[:-1]), response(body=png(), length=10),
                      response(body=png(), length=worldview._MAX_BYTES + 1),
                      response(body=bytes(worldview._MAX_BYTES + 1))]:
            self.conn.getresponse.return_value = reply
            self.assertEqual(self.fetch()[0], 502)
        with mock.patch.object(worldview, "_SLOTS", threading.BoundedSemaphore(1)):
            with worldview._SLOTS:
                self.assertEqual(self.fetch()[0], 503)
            self.conn.getresponse.return_value = response(body=png())
            self.assertEqual(self.fetch("/v1/imagery/worldview/21/2097151/2097151.png")[0], 200)


if __name__ == "__main__":
    unittest.main()
