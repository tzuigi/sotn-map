#!/usr/bin/env python3
"""Tiny cross-device sync backend for the SotN Ultimate map tracker.

Single file, Python standard library only (no pip dependencies).

Protocol
--------
One state blob per sync token. The server never stores the token itself:
the file name is ``sha256(token).hexdigest() + ".json"`` inside the data
directory. The blob is stored exactly as submitted; the shipped client
sends its token only in the X-Sync-Token header and blanks
``settings.syncToken`` in the outbound blob, so in practice the secret is
not present in the stored files either.

    GET  /state   Header: X-Sync-Token: <secret, min 8 chars>
                  -> 200 {revision, updatedAt, state}
                  -> 404 when this token has no stored state yet
                  -> 401 when the token is missing / too short

    PUT  /state   Header: X-Sync-Token: <secret>
                  Body:   {revision, updatedAt, state}
                  -> 200 {revision, updatedAt, state} when stored
                  -> 409 {revision, updatedAt, state} (the current stored
                     blob) when the incoming timestamp is older than the
                     stored one -- the client resolves last-write-wins by
                     ``updatedAt`` and applies the remote blob
                  -> 400 on malformed JSON / payload, 413 if oversized

Paths are also accepted with an ``/api`` prefix (``/api/state``) so the
same server works behind the Nginx ``location /api/`` reverse proxy and
standalone. ``GET /healthz`` (optionally ``/api/healthz``) returns 200.

Conflict semantics: last-write-wins by the client-supplied ``updatedAt``
millisecond timestamp (``revision`` is the same value; either field is
accepted). An equal-timestamp PUT is accepted so a retried push whose
response was lost is idempotent.

Writes are atomic: the payload goes to a temp file in the data directory,
is fsynced, then ``os.replace``d over the target. A lock serialises the
compare-and-store step of PUTs.

Run standalone:
    python sync_server.py --host 127.0.0.1 --port 8791 --data-dir ./sync-data
Environment equivalents: HOST, PORT, SYNC_DATA_DIR.
In production it runs in its own container (see ../sync/Dockerfile and the
``sync`` service in ../docker-compose.yml) and is only reachable through
the web container's Nginx reverse proxy on ``/api/``.
"""

import argparse
import hashlib
import json
import os
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

MIN_TOKEN_LENGTH = 8
MAX_TOKEN_LENGTH = 512
MAX_BODY_BYTES = 2 * 1024 * 1024  # tracker state is ~50-200 KB; 2 MB is ample

_lock = threading.Lock()
DATA_DIR = ""  # set in main()


def _token_path(token: str) -> str:
    digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
    return os.path.join(DATA_DIR, digest + ".json")


def _read_stored(path: str):
    """Return the stored payload dict, or None when there is no file."""
    try:
        with open(path, "r", encoding="utf-8") as handle:
            payload = json.load(handle)
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as exc:  # corrupt file: fail loudly, don't guess
        raise RuntimeError(f"stored state is unreadable: {exc}") from exc
    if not isinstance(payload, dict) or not isinstance(payload.get("state"), dict):
        raise RuntimeError("stored state is malformed")
    return payload


def _write_stored(path: str, payload: dict) -> None:
    """Atomically replace the stored payload (temp file + rename)."""
    fd, tmp_path = tempfile.mkstemp(dir=DATA_DIR, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, path)
    except BaseException:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise


def _as_timestamp(value):
    """Coerce a JSON number to an int millisecond timestamp, else None."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    value = int(value)
    return value if value > 0 else None


class SyncHandler(BaseHTTPRequestHandler):
    server_version = "SotnSync/1.0"
    protocol_version = "HTTP/1.1"

    # -- helpers ---------------------------------------------------------
    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Sync-Token")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _route(self) -> str:
        path = urlparse(self.path).path
        if len(path) > 1:
            path = path.rstrip("/")
        if path.startswith("/api/"):
            path = path[len("/api"):]
        return path or "/"

    def _token(self):
        """Return the sync token, or None if it fails the length policy."""
        token = self.headers.get("X-Sync-Token") or ""
        if not (MIN_TOKEN_LENGTH <= len(token) <= MAX_TOKEN_LENGTH):
            return None
        return token

    def _read_body(self):
        """Return (payload_dict, error_status, error_message)."""
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None, 400, "invalid Content-Length"
        if length < 0:
            return None, 400, "invalid Content-Length"
        if length > MAX_BODY_BYTES:
            return None, 413, "request body too large"
        raw = self.rfile.read(length) if length else b""
        try:
            payload = json.loads(raw.decode("utf-8")) if raw else None
        except (ValueError, UnicodeDecodeError):
            return None, 400, "body is not valid JSON"
        if not isinstance(payload, dict):
            return None, 400, "body must be a JSON object"
        return payload, None, None

    # -- verbs -----------------------------------------------------------
    def do_OPTIONS(self):  # CORS preflight for direct (non-proxied) use
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Sync-Token")
        self.send_header("Access-Control-Max-Age", "86400")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        route = self._route()
        if route in ("/", "/healthz"):
            body = b"ok\n"
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if route != "/state":
            self._send_json(404, {"error": "not found"})
            return
        token = self._token()
        if token is None:
            self._send_json(401, {"error": "missing or too-short sync token"})
            return
        try:
            with _lock:
                stored = _read_stored(_token_path(token))
        except RuntimeError as exc:
            self._send_json(500, {"error": str(exc)})
            return
        if stored is None:
            self._send_json(404, {"error": "no state for this token"})
            return
        self._send_json(200, stored)

    def do_PUT(self):
        if self._route() != "/state":
            self._send_json(404, {"error": "not found"})
            return
        token = self._token()
        if token is None:
            self._send_json(401, {"error": "missing or too-short sync token"})
            return
        payload, error_status, error_message = self._read_body()
        if payload is None:
            self._send_json(error_status, {"error": error_message})
            return
        state = payload.get("state")
        if not isinstance(state, dict):
            self._send_json(400, {"error": "state must be a JSON object"})
            return
        updated_at = _as_timestamp(payload.get("updatedAt"))
        if updated_at is None:
            updated_at = _as_timestamp(payload.get("revision"))
        revision = _as_timestamp(payload.get("revision")) or updated_at
        if updated_at is None or revision is None:
            self._send_json(400, {"error": "updatedAt/revision must be a positive number"})
            return

        incoming = {"revision": revision, "updatedAt": updated_at, "state": state}
        path = _token_path(token)
        try:
            with _lock:
                stored = _read_stored(path)
                stored_ts = _as_timestamp(stored.get("updatedAt")) if stored else None
                if stored is not None and stored_ts is not None and updated_at < stored_ts:
                    # Stale write: last-write-wins, hand back the current blob.
                    self._send_json(409, stored)
                    return
                _write_stored(path, incoming)
        except RuntimeError as exc:
            self._send_json(500, {"error": str(exc)})
            return
        except OSError as exc:
            self._send_json(500, {"error": f"could not store state: {exc}"})
            return
        self._send_json(200, incoming)

    def log_message(self, fmt, *args):  # keep container logs to one line per req
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main(argv=None) -> int:
    global DATA_DIR
    parser = argparse.ArgumentParser(description="SotN tracker sync server")
    parser.add_argument("--host", default=os.environ.get("HOST", "0.0.0.0"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8787")))
    parser.add_argument(
        "--data-dir",
        default=os.environ.get("SYNC_DATA_DIR", "sync-data"),
        help="directory holding one <sha256(token)>.json file per token",
    )
    args = parser.parse_args(argv)
    DATA_DIR = args.data_dir
    os.makedirs(DATA_DIR, exist_ok=True)

    server = ThreadingHTTPServer((args.host, args.port), SyncHandler)
    print(
        f"sotn-sync listening on http://{args.host}:{args.port} "
        f"(data dir: {os.path.abspath(DATA_DIR)})",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
