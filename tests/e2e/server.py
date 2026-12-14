"""In-process ThreadingHTTPServer mounting docs/ strictly at /Hermes-Agent-Test3/."""

from __future__ import annotations

import functools
import http.server
import mimetypes
import os
import posixpath
import threading
import urllib.parse
from pathlib import Path
from typing import Optional

MOUNT_PREFIX = "/Hermes-Agent-Test3/"
MOUNT_BARE = "/Hermes-Agent-Test3"

EXPLICIT_MIME_TYPES: dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".mp3": "audio/mpeg",
    ".wasm": "application/wasm",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".txt": "text/plain; charset=utf-8",
}


def init_mime_map() -> dict[str, str]:
    """Build deterministic MIME lookup table independent of host /etc/mime.types."""
    mimetypes.init()
    for ext, mime in EXPLICIT_MIME_TYPES.items():
        mimetypes.add_type(mime, ext, strict=True)
    return dict(EXPLICIT_MIME_TYPES)


def resolve_safe_doc_path(
    docs_root: Path,
    raw_request_path: str,
    mount_prefix: str = MOUNT_PREFIX,
) -> tuple[str, Optional[Path]]:
    """Resolve an HTTP request target against docs_root under mount_prefix.

    Returns a tuple `(action, file_path)`:
    - `("redirect", None)` when raw path matches `mount_prefix.rstrip("/")`
    - `("file", Path)` when path is validly inside `mount_prefix` and resolves to a readable file
    - `("not_found", None)` for anything outside `mount_prefix`, traversal attempts, or missing files
    """
    split = urllib.parse.urlsplit(raw_request_path)
    decoded_path = urllib.parse.unquote(split.path)

    bare_prefix = mount_prefix.rstrip("/")
    if decoded_path == bare_prefix and bare_prefix != "":
        return ("redirect", None)

    if not decoded_path.startswith(mount_prefix):
        return ("not_found", None)

    if "\x00" in decoded_path or "\\" in decoded_path:
        return ("not_found", None)

    rel_raw = decoded_path[len(mount_prefix) :]
    # Guard explicitly against raw '..' segments before normalization.
    raw_segments = [seg for seg in rel_raw.split("/") if seg != ""]
    if any(seg in ("..", ".") for seg in raw_segments):
        # Allow bare '.' only if nothing escapes, but disallow '..' outright.
        if any(seg == ".." for seg in raw_segments):
            return ("not_found", None)

    normalized = posixpath.normpath("/" + rel_raw).lstrip("/")
    if normalized.startswith(".."):
        return ("not_found", None)

    if normalized == "" or normalized == ".":
        candidate = docs_root / "index.html"
    else:
        candidate = docs_root / normalized

    try:
        docs_real = docs_root.resolve(strict=True)
        target_real = candidate.resolve(strict=True)
    except OSError:
        return ("not_found", None)

    if not target_real.is_relative_to(docs_real):
        return ("not_found", None)

    if target_real.is_dir():
        index_candidate = target_real / "index.html"
        if index_candidate.is_file() and index_candidate.resolve().is_relative_to(docs_real):
            return ("file", index_candidate)
        return ("not_found", None)

    if not target_real.is_file():
        return ("not_found", None)

    return ("file", target_real)


class _MountedDocsHandler(http.server.BaseHTTPRequestHandler):
    """HTTP request handler serving static docs strictly from MOUNT_PREFIX."""

    protocol_version = "HTTP/1.1"

    def __init__(
        self,
        *args: object,
        docs_root: Path,
        mount_prefix: str,
        mime_map: dict[str, str],
        quiet: bool = True,
        **kwargs: object,
    ) -> None:
        self.docs_root = docs_root
        self.mount_prefix = mount_prefix
        self.mime_map = mime_map
        self.quiet = quiet
        super().__init__(*args, **kwargs)  # type: ignore[arg-type]

    def log_message(self, format: str, *args: object) -> None:
        if not self.quiet:
            super().log_message(format, *args)

    def do_HEAD(self) -> None:
        self._serve(send_body=False)

    def do_GET(self) -> None:
        self._serve(send_body=True)

    def _guess_mime(self, file_path: Path) -> str:
        ext = file_path.suffix.lower()
        if ext in self.mime_map:
            return self.mime_map[ext]
        guessed, _ = mimetypes.guess_type(str(file_path))
        return guessed or "application/octet-stream"

    def _serve(self, send_body: bool) -> None:
        action, target = resolve_safe_doc_path(
            self.docs_root, self.path, mount_prefix=self.mount_prefix
        )

        if action == "redirect":
            split = urllib.parse.urlsplit(self.path)
            location = self.mount_prefix + (f"?{split.query}" if split.query else "")
            self.send_response(301)
            self.send_header("Location", location)
            self.send_header("Content-Length", "0")
            self.send_header("Connection", "close")
            self.end_headers()
            return

        if action != "file" or target is None:
            body = b"404 Not Found\n"
            self.send_response(404)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Connection", "close")
            self.end_headers()
            if send_body:
                self._safe_write(body)
            return

        try:
            data = target.read_bytes()
        except OSError:
            body = b"404 Not Found\n"
            self.send_response(404)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Connection", "close")
            self.end_headers()
            if send_body:
                self._safe_write(body)
            return

        mime = self._guess_mime(target)
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Accept-Ranges", "none")
        self.send_header("Connection", "close")
        self.end_headers()
        if send_body:
            self._safe_write(data)

    def _safe_write(self, payload: bytes) -> None:
        try:
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            pass


class _MountedHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class MountedDocsServer:
    """Thread-backed local HTTP server mounting `docs_dir` at `mount_prefix`."""

    def __init__(
        self,
        docs_dir: str | os.PathLike[str],
        mount_prefix: str = MOUNT_PREFIX,
        quiet: bool = True,
    ) -> None:
        self.docs_dir = Path(docs_dir).resolve()
        if not self.docs_dir.is_dir():
            raise FileNotFoundError(f"docs directory does not exist: {self.docs_dir}")

        if not mount_prefix.startswith("/"):
            mount_prefix = "/" + mount_prefix
        if not mount_prefix.endswith("/"):
            mount_prefix = mount_prefix + "/"
        self.mount_prefix = mount_prefix
        self.quiet = quiet
        self.mime_map = init_mime_map()
        self._httpd: Optional[_MountedHTTPServer] = None
        self._thread: Optional[threading.Thread] = None

    @property
    def port(self) -> int:
        if self._httpd is None:
            raise RuntimeError("MountedDocsServer is not running")
        return int(self._httpd.server_address[1])

    @property
    def origin(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    @property
    def base_url(self) -> str:
        return f"{self.origin}{self.mount_prefix}"

    def url_for(self, subpath: str = "") -> str:
        cleaned = subpath.lstrip("/")
        return f"{self.base_url}{cleaned}"

    def start(self) -> "MountedDocsServer":
        if self._httpd is not None:
            return self
        handler_cls = functools.partial(
            _MountedDocsHandler,
            docs_root=self.docs_dir,
            mount_prefix=self.mount_prefix,
            mime_map=self.mime_map,
            quiet=self.quiet,
        )
        self._httpd = _MountedHTTPServer(("127.0.0.1", 0), handler_cls)
        self._thread = threading.Thread(
            target=self._httpd.serve_forever,
            name="MountedDocsServer",
            daemon=True,
        )
        self._thread.start()
        return self

    def stop(self) -> None:
        if self._httpd is not None:
            try:
                self._httpd.shutdown()
            finally:
                self._httpd.server_close()
                self._httpd = None
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None

    def __enter__(self) -> "MountedDocsServer":
        return self.start()

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        self.stop()
