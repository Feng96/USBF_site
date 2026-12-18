"""Authenticated, display-only Maxar WorldView tiles for the paired local client."""
from __future__ import annotations

import http.client
import os
import threading
import time
from contextlib import closing
from urllib.parse import urlencode

from .security import https_context


_HOST = "api.maxar.com"
_PATH = "/streaming/v1/ogc/gwc/service/wmts"
_CQL = "(source LIKE 'WV%' OR source LIKE 'LG%')"
_TIMEOUT = 12
_MAX_BYTES = 1024 * 1024
_SLOTS = threading.BoundedSemaphore(8)
_PNG_HEADER = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x01\x00\x00\x00\x01\x00"
_PNG_END = b"\x00\x00\x00\x00IEND\xaeB\x60\x82"


class WorldViewError(Exception):
    """Only locally defined messages may cross the loopback API."""

    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


# None inherits the startup environment. Empty disables access for this run.
_session_key: str | None = None


def _valid(value: str) -> bool:
    return 0 < len(value) <= 2048 and value.isascii() and value.isprintable() and " " not in value


def set_session_key(value: str) -> None:
    """Desktop-only control. Do not put the key in the environment or workspace."""
    global _session_key
    if value and not _valid(value):
        raise ValueError("Invalid WorldView key format.")
    _session_key = value


def _key():
    value = _session_key
    if value is None:
        value = os.environ.get("USBF_MAXAR_API_KEY", "")
    return value if _valid(value) else None


def configured():
    return bool(_key())


def _read_png(response, deadline):
    if response.status in (401, 403):
        raise WorldViewError(403, "Maxar denied access. Check the local key and imagery entitlement.")
    if response.status in (402, 429):
        raise WorldViewError(429, "Maxar request limit or quota reached.")
    if response.status in (408, 504):
        raise TimeoutError
    if response.status != 200 or response.headers.get_content_type() != "image/png":
        raise WorldViewError(502, "Maxar did not return a WorldView PNG tile.")
    size = response.headers.get("Content-Length")
    if size is not None and not 0 < int(size) <= _MAX_BYTES:
        raise WorldViewError(502, "Invalid WorldView tile size.")
    data = bytearray()
    while len(data) <= _MAX_BYTES:
        chunk = response.read1(min(65536, _MAX_BYTES + 1 - len(data)))
        if time.monotonic() >= deadline:
            raise TimeoutError
        if not chunk:
            break
        data.extend(chunk)
    # Some OGC exceptions arrive as HTTP 200. Only pass through bounded 256px PNGs.
    if (len(data) > _MAX_BYTES or (size is not None and len(data) != int(size))
            or not data.startswith(_PNG_HEADER) or not data.endswith(_PNG_END)):
        raise WorldViewError(502, "Invalid WorldView tile.")
    return bytes(data)


def tile(z, x, y):
    if not (0 <= z <= 21 and 0 <= x < 1 << z and 0 <= y < 1 << z):
        raise ValueError("Invalid WorldView tile coordinates.")
    key = _key()
    if not key:
        raise WorldViewError(412, "Configure USBF_MAXAR_API_KEY in the local engine.")
    if not _SLOTS.acquire(blocking=False):
        raise WorldViewError(503, "The local engine is busy fetching WorldView tiles.")
    try:
        params = urlencode({
            "service": "WMTS", "request": "GetTile", "version": "1.0.0",
            "layer": "Maxar:Imagery", "styles": "raster", "format": "image/png",
            "tileMatrixSet": "EPSG:3857", "tileMatrix": f"EPSG:3857:{z}",
            "tileCol": x, "tileRow": y, "cql_filter": _CQL,
        })
        # HTTPSConnection never follows redirects. The browser cannot supply an
        # upstream address, query parameters or any forwarded request headers.
        deadline = time.monotonic() + _TIMEOUT
        with closing(http.client.HTTPSConnection(_HOST, timeout=_TIMEOUT, context=https_context())) as conn:
            conn.request("GET", _PATH + "?" + params, headers={"maxar-api-key": key, "Accept": "image/png"})
            with conn.getresponse() as response:
                return _read_png(response, deadline)
    except TimeoutError:
        raise WorldViewError(504, "Maxar did not respond in time.") from None
    except (OSError, http.client.HTTPException, ValueError):
        raise WorldViewError(502, "The local engine could not fetch the WorldView tile.") from None
    finally:
        _SLOTS.release()
