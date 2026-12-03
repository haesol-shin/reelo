"""Prepare the pinned model files, and say which models a job needs first.

The models of the runtime lock (`model-` items) are too big for the installer, so the app
downloads them in the background once the server is up. They are prepared in groups, in
the order a user needs them: `voice` (speech synthesis, Korean alignment and the sentence
splitter) when the app starts, `transcribe` when the first reference video arrives and
`align_en` when the first English project is made. `scripts/dev_setup.py` calls the same
`prepare_models`, so an item has exactly one way to be installed.

Every file, a Hugging Face one included, goes through `download.fetch`, which resumes from
its `.part` file, times out a silent socket and checks the locked size and SHA-256 before
the file replaces the one in place, so a bad download never damages a good file. A model
item is ready once its journal record names the locked revision and every file has the
locked size; the hash is only computed while downloading.
"""

from __future__ import annotations

import contextlib
import os
import shutil
import stat
import threading
import zipfile
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

from app.ports import AppError, CancelToken
from app.runtime import archive, download, fsutil, journal
from app.runtime.lock import (
    Item,
    Target,
    host_files,
    host_platform,
    relative_install_path,
)
from app.runtime.prepare import STAGING_DIR, Hooks, active, model_state
from app.schemas.api import RuntimeItemState

VOICE = "voice"
TRANSCRIBE = "transcribe"
ALIGN_EN = "align_en"
GROUP_MODELS: dict[str, tuple[str, ...]] = {
    VOICE: ("model-tts-supertonic-3", "model-align-ko", "model-nltk-punkt-tab"),
    TRANSCRIBE: ("model-asr-small",),
    ALIGN_EN: ("model-align-en",),
}
"""Model items of each need group, in the order they are prepared. The group order is the
order of this table; a model item of the lock that is in no group is a test failure. The
name avoids the `_ITEMS` suffix, which the lock preflight reads as a list of lock IDs."""
GROUP_ORDER = tuple(GROUP_MODELS)
GROUP_PACKAGES: dict[str, tuple[str, ...]] = {}
"""Wheels a group needs besides its models. The installer build installs them; they are
checked, never downloaded, so a missing one fails the group instead of waiting forever."""

FREE_MARGIN = 256 << 20
_HF_CACHE = (".cache", "huggingface")
"""Folder the retired Hugging Face client path kept below an item's staging folder."""


def group_items(items: Sequence[Item], group: str) -> list[Item]:
    """The lock items of one group, in the group's order; items the lock lacks are skipped."""
    by_id = {str(item["id"]): item for item in items}
    return [by_id[name] for name in GROUP_MODELS[group] if name in by_id]


def group_bytes(items: Sequence[Item], group: str, target: Target | None = None) -> int:
    """The bytes of every file of the group for this host."""
    target = target or host_platform()
    return sum(
        int(entry["bytes"])
        for item in group_items(items, group)
        for entry in host_files(item, target)
    )


def fetch_locked_file(
    entry: dict[str, Any],
    final: Path,
    *,
    cancel: CancelToken,
    transport: download.Transport | None = None,
    on_progress: Callable[[int], None] | None = None,
) -> bool:
    """Make `final` hold the locked file; False when it already did.

    The resumable downloader fetches it from the locked URL, whatever the host. The locked
    size and SHA-256 are checked before `final` is touched.
    """
    return download.fetch(
        str(entry["url"]),
        final,
        size=int(entry["bytes"]),
        sha256=str(entry["sha256"]),
        transport=transport or download.HttpsTransport(),
        cancel=cancel,
        on_progress=on_progress,
    )


def _install_base(model_root: Path, item: Item) -> Path:
    """The folder of one item below the model root, checked to stay inside it."""
    base = model_root.joinpath(*relative_install_path(item).parts)
    _inside(model_root, base)
    return base


def _member(base: Path, relative: str) -> Path:
    path = base.joinpath(*archive.safe_parts(relative))
    _inside(base, path)
    return path


def _inside(root: Path, path: Path) -> None:
    if root.resolve() not in path.resolve().parents:
        raise AppError("download_blocked", detail={"reason": "path_escape"})


def cleanup_legacy_model_caches(model_root: Path, items: Sequence[Item]) -> None:
    """Remove only old cache directories, without traversing linked staging paths."""
    for item in items:
        parts = archive.safe_parts(str(item["id"]))
        if len(parts) != 1:
            continue
        if shutil.rmtree.avoids_symlink_attacks:
            # Pin each parent while opening its child, so swapping a directory for a
            # symlink cannot redirect the deletion between validation and use.
            try:
                with contextlib.ExitStack() as stack:
                    parent = os.open(model_root, os.O_RDONLY | os.O_DIRECTORY)
                    stack.callback(os.close, parent)
                    for part in (STAGING_DIR, parts[0], *_HF_CACHE[:-1]):
                        parent = os.open(
                            part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent
                        )
                        stack.callback(os.close, parent)
                    shutil.rmtree(_HF_CACHE[-1], dir_fd=parent, ignore_errors=True)
            except OSError:
                continue
        else:
            # Windows has no directory descriptors; refuse junctions and other
            # reparse points as well as symlinks at every level.
            path = model_root
            try:
                for part in (STAGING_DIR, parts[0], *_HF_CACHE):
                    path /= part
                    info = path.lstat()
                    if not stat.S_ISDIR(info.st_mode) or (
                        getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
                    ):
                        break
                else:
                    shutil.rmtree(path, ignore_errors=True)
            except OSError:
                continue


def _zip_ready(zipped: Path, target: Path) -> bool:
    """True when every member of the zip is already extracted at its recorded size."""
    try:
        with zipfile.ZipFile(zipped) as bundle:
            for info in bundle.infolist():
                if info.is_dir():
                    continue
                member = target.joinpath(*archive.safe_parts(info.filename))
                if not member.is_file() or member.stat().st_size != info.file_size:
                    return False
    except (zipfile.BadZipFile, OSError):
        return False
    return True


def _members_ready(entries: Sequence[dict[str, Any]], base: Path) -> bool:
    """True when each zip file of the item has all its members extracted beside it."""
    return all(
        _zip_ready(_member(base, str(entry["file"])), base)
        for entry in entries
        if str(entry["file"]).endswith(".zip")
    )


def _extract_members(
    zipped: Path, target: Path, scratch: Path, *, size: int, cancel: CancelToken
) -> None:
    """Extract the zip beside its own file, replacing members that are missing or damaged."""
    fsutil.remove_tree(scratch)
    try:
        archive.extract(zipped, scratch, archive_bytes=size, cancel=cancel)
        for source in sorted(path for path in scratch.rglob("*") if path.is_file()):
            destination = target / source.relative_to(scratch)
            destination.parent.mkdir(parents=True, exist_ok=True)
            os.replace(source, destination)
    finally:
        fsutil.remove_tree(scratch)


def _private_data_tree(root: Path) -> None:
    """Remove group and other write bits; NLTK refuses a data path they can write."""
    for path in [root, *root.rglob("*")]:
        path.chmod(0o700 if path.is_dir() else 0o644)


_journal_lock = threading.Lock()


def _record(model_root: Path, item: Item, entries: Sequence[dict[str, Any]]) -> None:
    with _journal_lock:
        records = journal.read(model_root)
        records[str(item["id"])] = {
            "version": item["version"],
            "revision": item["revision"],
            "install_path": item["install_path"],
            "files": {
                str(entry["file"]): {"bytes": entry["bytes"], "sha256": entry["sha256"]}
                for entry in entries
            },
        }
        journal.write(model_root, records)


class _Progress:
    """Bytes in place over all files of a run, from the files already there and a live one."""

    def __init__(self, total: int, done: int, hook: Callable[[int, int], None] | None) -> None:
        self.total = total
        self.done = done
        self._hook = hook

    def report(self, have: int = 0) -> None:
        if self._hook is not None:
            self._hook(min(self.done + have, self.total), self.total)


def _size_matches(path: Path, size: int) -> bool:
    try:
        return path.is_file() and path.stat().st_size == size
    except OSError:
        return False


def _check_space(model_root: Path, needed: int) -> None:
    model_root.mkdir(parents=True, exist_ok=True)
    free = fsutil.disk_free(model_root)
    if needed and free < needed + FREE_MARGIN:
        raise AppError("disk_full", detail={"needed": needed, "free": free})


def _prepare_item(
    model_root: Path,
    item: Item,
    entries: list[dict[str, Any]],
    progress: _Progress,
    *,
    cancel: CancelToken,
    transport: download.Transport | None,
    hooks: Hooks,
) -> None:
    base = _install_base(model_root, item)
    finals = [_member(base, str(entry["file"])) for entry in entries]
    missing = sum(
        int(entry["bytes"])
        for entry, final in zip(entries, finals, strict=True)
        if not _size_matches(final, int(entry["bytes"]))
    )
    _check_space(model_root, missing)
    fetched_files: set[str] = set()
    with hooks.scope("download"):
        for entry, final in zip(entries, finals, strict=True):
            cancel.raise_if_set()
            size = int(entry["bytes"])
            if _size_matches(final, size):
                if download.verified(final, size, str(entry["sha256"]), cancel):
                    continue
                progress.done -= size
            if fetch_locked_file(
                entry,
                final,
                cancel=cancel,
                transport=transport,
                on_progress=progress.report,
            ):
                fetched_files.add(str(entry["file"]))
            progress.done += size
            progress.report()
    with hooks.scope("verify"):
        for entry, final in zip(entries, finals, strict=True):
            name = str(entry["file"])
            if not name.endswith(".zip"):
                continue
            if name in fetched_files or not _zip_ready(final, base):
                scratch = model_root / STAGING_DIR / f"{item['id']}-members"
                _inside(model_root, scratch)
                _extract_members(final, base, scratch, size=int(entry["bytes"]), cancel=cancel)
                with contextlib.suppress(OSError):
                    scratch.parent.rmdir()
            if base.parent != model_root:
                _private_data_tree(base.parent)
        _record(model_root, item, entries)


def prepare_models(
    model_root: Path,
    items: Sequence[Item],
    *,
    cancel: CancelToken,
    transport: download.Transport | None = None,
    hooks: Hooks | None = None,
    target: Target | None = None,
) -> list[str]:
    """Download, verify and record every model item that is not ready; return all ids.

    Raises `AppError` with a job error code (`download_failed`, `model_hash_mismatch`,
    `disk_full`, `download_blocked`, `download_too_large`, `model_missing`) or `Cancelled`.
    Cancelling or losing the connection keeps partial files for servers that support
    Range. A file that fails the lock's size or hash is dropped and never replaces the
    file already in place.
    """
    target = target or host_platform()
    hooks = hooks or Hooks()
    cleanup_legacy_model_caches(model_root, items)
    todo: list[tuple[Item, list[dict[str, Any]]]] = []
    total = done = 0
    for item in items:
        entries = host_files(item, target)
        if not entries:
            raise AppError("model_missing", detail={"item": str(item["id"]), "reason": "no_file"})
        base = _install_base(model_root, item)
        size = sum(int(entry["bytes"]) for entry in entries)
        total += size
        state = model_state(
            model_root, item, entries, journal.read(model_root).get(str(item["id"]))
        )
        if state is RuntimeItemState.ready and _members_ready(entries, base):
            done += size
            continue
        done += sum(
            int(entry["bytes"])
            for entry in entries
            if _size_matches(_member(base, str(entry["file"])), int(entry["bytes"]))
        )
        todo.append((item, entries))
    progress = _Progress(total, done, hooks.progress)
    progress.report()
    for item, entries in todo:
        identifier = str(item["id"])
        try:
            with active(model_root, identifier):
                _prepare_item(
                    model_root,
                    item,
                    entries,
                    progress,
                    cancel=cancel,
                    transport=transport,
                    hooks=hooks,
                )
        except OSError as error:
            raise fsutil.file_error(error) from error
    return [str(item["id"]) for item in items]


__all__ = [
    "ALIGN_EN",
    "GROUP_MODELS",
    "GROUP_ORDER",
    "GROUP_PACKAGES",
    "TRANSCRIBE",
    "VOICE",
    "cleanup_legacy_model_caches",
    "fetch_locked_file",
    "group_bytes",
    "group_items",
    "prepare_models",
]
