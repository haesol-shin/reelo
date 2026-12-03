"""Resumable, verified download of one runtime file.

The file is written under a temporary name next to its final name and renamed only
after the byte count and the SHA-256 both match the lock. An interrupted download keeps
its partial file and the next call resumes it with a Range request; a server that does
not honour the range makes the download start over. A hash mismatch deletes the partial
file, because resuming cannot repair it.
"""

from __future__ import annotations

import contextlib
import http.client
import os
import urllib.error
import urllib.request
from collections.abc import Callable, Iterator, Mapping
from concurrent.futures import Future, wait
from pathlib import Path
from queue import SimpleQueue
from threading import Thread
from typing import IO, Protocol, TypeVar
from urllib.parse import urlsplit

from app.ports import AppError, CancelToken
from app.runtime import fsutil

READ_SIZE = 256 * 1024
TIMEOUT_S = 30.0
_CANCEL_POLL_S = 0.1
_SHARING_VIOLATION = 32  # Windows ERROR_SHARING_VIOLATION, not access denied.
_T = TypeVar("_T")
PART_SUFFIX = ".part"


class Response(Protocol):
    """The part of an HTTP response the downloader reads."""

    status: int
    headers: Mapping[str, str]

    def read(self, size: int) -> bytes: ...

    def close(self) -> None: ...


class Transport(Protocol):
    def open(self, url: str, *, start: int, timeout: float) -> Response:
        """Open the URL from byte `start` or raise a transport error."""


class _HttpsOnly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[no-untyped-def]
        if urlsplit(newurl).scheme != "https":
            raise urllib.error.URLError("redirect leaves https")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class HttpsTransport:
    """urllib transport for https URLs. Redirects must stay on https."""

    def __init__(self) -> None:
        self._opener = urllib.request.build_opener(_HttpsOnly())

    def open(self, url: str, *, start: int, timeout: float) -> Response:
        if urlsplit(url).scheme != "https":
            raise AppError("download_blocked", detail={"reason": "not_https"})
        request = urllib.request.Request(url, headers={"User-Agent": "runtime-prepare"})
        if start:
            request.add_header("Range", f"bytes={start}-")
        try:
            return self._opener.open(request, timeout=timeout)  # type: ignore[return-value]
        except urllib.error.HTTPError as error:
            with contextlib.closing(error):
                raise _http_error(error.code) from error
        except (OSError, http.client.HTTPException) as error:
            raise AppError("download_failed", detail={"reason": "connect"}) from error


def _http_error(status: int) -> AppError:
    permanent = 400 <= status < 500 and status not in (408, 429)
    code = "model_missing" if permanent else "download_failed"
    return AppError(code, detail={"reason": "http", "status": status})


def _await(future: Future[_T], cancel: CancelToken) -> _T:
    while not wait((future,), timeout=_CANCEL_POLL_S).done:
        cancel.raise_if_set()
    cancel.raise_if_set()
    return future.result()


@contextlib.contextmanager
def _network_response(
    transport: Transport, url: str, have: int, timeout: float, cancel: CancelToken
) -> Iterator[tuple[Response, Callable[[int], bytes]]]:
    """Only the network worker can block on the socket; it never touches the partial file."""
    opened: Future[Response] = Future()
    reads: SimpleQueue[tuple[int, Future[bytes]] | None] = SimpleQueue()

    def serve() -> None:
        try:
            response = transport.open(url, start=have, timeout=timeout)
        except BaseException as error:  # noqa: BLE001 - hand back to the caller
            opened.set_exception(error)
            return
        with contextlib.closing(response):
            opened.set_result(response)
            while (request := reads.get()) is not None:
                size, result = request
                try:
                    result.set_result(response.read(size))
                except BaseException as error:  # noqa: BLE001 - hand back to the caller
                    result.set_exception(error)
                    return

    def read(size: int) -> bytes:
        result: Future[bytes] = Future()
        reads.put((size, result))
        return _await(result, cancel)

    cancel.raise_if_set()
    Thread(target=serve, name="runtime-download", daemon=True).start()
    try:
        try:
            response = _await(opened, cancel)
        except AppError as error:
            status = error.detail.get("status")
            if error.code == "download_failed" and isinstance(status, int):
                raise _http_error(status) from error
            raise
        except (OSError, http.client.HTTPException) as error:
            raise AppError("download_failed", detail={"reason": "connect"}) from error
        yield response, read
    finally:
        # A cancelled DNS/connect/read may still be unwinding. It cannot write to disk or
        # block a retry, and the response is closed by its owner when the operation returns.
        reads.put(None)


def partial_path(final: Path) -> Path:
    return final.with_name(final.name + PART_SUFFIX)


def verified(path: Path, size: int, sha256: str, cancel: CancelToken | None = None) -> bool:
    """True when the file has exactly the locked size and SHA-256."""
    return (
        path.is_file() and path.stat().st_size == size and fsutil.sha256_of(path, cancel) == sha256
    )


def _mismatch(reason: str) -> AppError:
    return AppError("model_hash_mismatch", detail={"reason": reason})


def _answers_range(response: Response, have: int) -> bool:
    """True when the response continues at `have`; False when it is the whole file."""
    if response.status == 206:
        if response.headers.get("Content-Range", "").startswith(f"bytes {have}-"):
            return True
        raise AppError("download_failed", detail={"reason": "range"})
    if response.status == 200:
        return False
    raise _http_error(response.status)


def _copy(
    read: Callable[[int], bytes],
    handle: IO[bytes],
    have: int,
    size: int,
    cancel: CancelToken,
    on_progress: Callable[[int], None] | None,
) -> int:
    """Write the response to the partial file and return the bytes the file holds."""
    while True:
        cancel.raise_if_set()
        try:
            chunk = read(READ_SIZE)
        except (OSError, http.client.HTTPException) as error:
            raise AppError("download_failed", detail={"reason": "interrupted"}) from error
        if not chunk:
            return have
        if have + len(chunk) > size:
            raise _mismatch("size_exceeded")
        handle.write(chunk)
        have += len(chunk)
        if on_progress is not None:
            on_progress(have)


def _download_rest(
    url: str,
    part: Path,
    have: int,
    size: int,
    transport: Transport,
    cancel: CancelToken,
    on_progress: Callable[[int], None] | None,
    timeout: float,
) -> int:
    with _network_response(transport, url, have, timeout, cancel) as (response, read):
        if have:
            if not _answers_range(response, have):
                have = 0
        elif response.status != 200:
            raise _http_error(response.status)
        if on_progress is not None:
            on_progress(have)
        try:
            with part.open("ab" if have else "wb") as handle:
                try:
                    return _copy(read, handle, have, size, cancel, on_progress)
                finally:
                    handle.flush()
                    os.fsync(handle.fileno())
        except AppError as error:
            if error.code == "model_hash_mismatch":
                part.unlink(missing_ok=True)
            raise


def _replace(part: Path, final: Path, cancel: CancelToken) -> None:
    for attempt in range(fsutil.REPLACE_TRIES):
        cancel.raise_if_set()
        try:
            os.replace(part, final)
            return
        except OSError as error:
            if (
                getattr(error, "winerror", None) != _SHARING_VIOLATION
                or attempt == fsutil.REPLACE_TRIES - 1
            ):
                raise
            if cancel.wait(fsutil.REPLACE_RETRY_S):
                cancel.raise_if_set()


def fetch(
    url: str,
    final: Path,
    *,
    size: int,
    sha256: str,
    transport: Transport,
    cancel: CancelToken,
    on_progress: Callable[[int], None] | None = None,
    timeout: float = TIMEOUT_S,
) -> bool:
    """Make `final` hold the locked file. Return False when it was already there.

    `on_progress` receives the number of bytes the partial file holds, counting the
    bytes of a resumed partial file, so a caller can show progress against `size`.
    """
    cancel.raise_if_set()
    try:
        if verified(final, size, sha256, cancel):
            return False
        final.parent.mkdir(parents=True, exist_ok=True)
        part = partial_path(final)
        have = part.stat().st_size if part.is_file() else 0
        if have > size:
            part.unlink()
            have = 0
        if have < size:
            have = _download_rest(url, part, have, size, transport, cancel, on_progress, timeout)
        if have != size:
            raise AppError("download_failed", detail={"reason": "truncated"})
        if fsutil.sha256_of(part, cancel) != sha256:
            part.unlink(missing_ok=True)
            raise _mismatch("sha256")
        _replace(part, final, cancel)
        fsutil.fsync_dir(final.parent)
    except OSError as error:
        raise fsutil.file_error(error) from error
    return True
