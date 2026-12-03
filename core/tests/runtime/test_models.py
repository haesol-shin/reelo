"""Model preparation: resume, verification, paths, disk, zip repair and the need groups."""

from __future__ import annotations

import errno
import hashlib
import json
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from unittest.mock import Mock

import pytest

from app.jobs import CancelFlag
from app.ports import AppError, Cancelled
from app.runtime import download, fsutil, journal
from app.runtime.lock import all_lock_items, model_items
from app.runtime.models import (
    GROUP_MODELS,
    GROUP_ORDER,
    GROUP_PACKAGES,
    fetch_locked_file,
    group_bytes,
    group_items,
    prepare_models,
)
from app.runtime.prepare import Hooks, status
from app.schemas.api import RuntimeItemState
from app.settings import Settings
from tests.runtime.support import (
    FakeResponse,
    FakeTransport,
    Flag,
    make_settings,
    make_zip,
    model_item,
    noise,
    served,
)

ROOT = Path(__file__).resolve().parents[3]
TARGET = ("linux", "x86_64")
HF_REVISION = "a" * 40


def states(model_root: Path, items: list[dict[str, Any]]) -> list[RuntimeItemState]:
    settings = make_settings(model_root.parent, items)
    settings.model_dir = model_root
    return [row.state for row in status(settings, TARGET)]


def test_21_model_download_resumes_from_the_partial_file(tmp_path: Path) -> None:
    blobs = {"weights.bin": noise(4_000, "weights"), "config.json": b'{"k": 1}'}
    item = model_item("model-synthetic", "synthetic", blobs)
    transport = FakeTransport(served(item, blobs), fail_after=[1_500])
    root = tmp_path / "models"
    with pytest.raises(AppError) as lost:
        prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    assert lost.value.code == "download_failed"
    assert states(root, [item]) == [RuntimeItemState.missing]
    assert (root / "synthetic" / "weights.bin.part").stat().st_size == 1_500

    ready = prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    assert ready == ["model-synthetic"]
    weights, config = (entry["url"] for entry in item["files"])
    assert transport.opens == [(weights, 0), (weights, 1_500), (config, 0)]
    assert (root / "synthetic" / "weights.bin").read_bytes() == blobs["weights.bin"]
    assert states(root, [item]) == [RuntimeItemState.ready]


def test_21_a_bad_download_is_refused_and_the_file_in_place_stays(tmp_path: Path) -> None:
    good = noise(2_000, "good")
    item = model_item("model-synthetic", "synthetic", {"weights.bin": good})
    root = tmp_path / "models"
    prepare_models(
        root,
        [item],
        cancel=Flag(),
        transport=FakeTransport(served(item, {"weights.bin": good})),
        target=TARGET,
    )
    changed = model_item("model-synthetic", "synthetic", {"weights.bin": noise(2_000, "next")})
    changed["revision"] = "c" * 40
    corrupt = noise(2_000, "corrupt")
    with pytest.raises(AppError) as refused:
        prepare_models(
            root,
            [changed],
            cancel=Flag(),
            transport=FakeTransport(served(changed, {"weights.bin": corrupt})),
            target=TARGET,
        )
    assert refused.value.code == "model_hash_mismatch"
    folder = root / "synthetic"
    assert (folder / "weights.bin").read_bytes() == good
    assert sorted(path.name for path in folder.iterdir()) == ["weights.bin"]


@pytest.mark.parametrize("where", ["install_path", "file"])
def test_21_a_path_that_leaves_the_model_folder_is_refused(tmp_path: Path, where: str) -> None:
    blobs = {"weights.bin": b"synthetic"}
    item = model_item("model-synthetic", "synthetic", blobs)
    if where == "install_path":
        item["install_path"] = "../escaped"
    else:
        item["files"][0]["file"] = "../../escaped.bin"
    transport = FakeTransport({entry["url"]: b"synthetic" for entry in item["files"]})
    with pytest.raises(AppError) as refused:
        prepare_models(
            tmp_path / "models", [item], cancel=Flag(), transport=transport, target=TARGET
        )
    assert refused.value.code in ("download_blocked", "model_missing")
    assert transport.count == 0
    assert not (tmp_path / "escaped").exists()
    assert not (tmp_path / "escaped.bin").exists()


def test_21_a_full_disk_stops_before_the_download_starts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    blobs = {"weights.bin": noise(3_000, "big")}
    item = model_item("model-synthetic", "synthetic", blobs)
    transport = FakeTransport(served(item, blobs))
    monkeypatch.setattr(fsutil, "disk_free", lambda path: 1_000)
    with pytest.raises(AppError) as full:
        prepare_models(
            tmp_path / "models", [item], cancel=Flag(), transport=transport, target=TARGET
        )
    assert full.value.code == "disk_full"
    assert transport.count == 0


def test_21_a_zip_item_extracts_and_repairs_a_missing_member_without_network(
    tmp_path: Path,
) -> None:
    blob = make_zip(
        {
            "punkt_tab/english/collocations.tab": b"collocations",
            "punkt_tab/english/sent_starters.txt": b"starters",
        }
    )
    item = model_item("model-nltk-punkt-tab", "nltk_data/tokenizers", {"punkt_tab.zip": blob})
    transport = FakeTransport(served(item, {"punkt_tab.zip": blob}))
    root = tmp_path / "models"
    prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    english = root / "nltk_data" / "tokenizers" / "punkt_tab" / "english"
    assert (english / "collocations.tab").read_bytes() == b"collocations"
    if sys.platform != "win32":
        # Windows reports a fixed mode; the private-folder rule is a POSIX one.
        assert (root / "nltk_data").stat().st_mode & 0o077 == 0
    opened = transport.count

    (english / "collocations.tab").unlink()
    prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    assert transport.count == opened
    assert (english / "collocations.tab").read_bytes() == b"collocations"


def test_21_the_journal_keeps_the_shape_the_development_script_wrote(tmp_path: Path) -> None:
    blobs = {"weights.bin": noise(500, "w"), "sub/config.json": b"{}"}
    item = model_item("model-synthetic", "synthetic", blobs)
    root = tmp_path / "models"
    prepare_models(
        root,
        [item],
        cancel=Flag(),
        transport=FakeTransport(served(item, blobs)),
        target=TARGET,
    )
    record = journal.read(root)["model-synthetic"]
    assert record == {
        "version": "1",
        "revision": "b" * 40,
        "install_path": "synthetic",
        "files": {
            name: {"bytes": len(blob), "sha256": hashlib.sha256(blob).hexdigest()}
            for name, blob in blobs.items()
        },
    }

    # A folder the development script prepared earlier needs no network.
    transport = FakeTransport({})
    ready = prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    assert ready == ["model-synthetic"] and transport.count == 0


def test_21_progress_counts_the_files_already_in_place(tmp_path: Path) -> None:
    blobs = {"a.bin": noise(1_000, "a"), "b.bin": noise(3_000, "b")}
    item = model_item("model-synthetic", "synthetic", blobs)
    root = tmp_path / "models"
    folder = root / "synthetic"
    folder.mkdir(parents=True)
    (folder / "a.bin").write_bytes(blobs["a.bin"])
    seen: list[tuple[int, int]] = []
    prepare_models(
        root,
        [item],
        cancel=Flag(),
        transport=FakeTransport(served(item, blobs)),
        hooks=Hooks(progress=lambda done, total: seen.append((done, total))),
        target=TARGET,
    )
    assert seen[0] == (1_000, 4_000)
    assert seen[-1] == (4_000, 4_000)
    assert all(done >= 1_000 for done, _total in seen)


def test_21_a_model_is_downloading_while_it_is_fetched(tmp_path: Path) -> None:
    blobs = {"weights.bin": noise(2_000, "d")}
    item = model_item("model-synthetic", "synthetic", blobs)
    root = tmp_path / "models"
    during: list[RuntimeItemState] = []

    def probe(done: int, total: int) -> None:
        during.extend(states(root, [item]))

    prepare_models(
        root,
        [item],
        cancel=Flag(),
        transport=FakeTransport(served(item, blobs)),
        hooks=Hooks(progress=probe),
        target=TARGET,
    )
    assert RuntimeItemState.downloading in during
    assert states(root, [item]) == [RuntimeItemState.ready]


# --- Hugging Face files use the same downloader ----------------------------------------


def hf_item(blobs: dict[str, bytes]) -> dict[str, Any]:
    return model_item(
        "model-hf",
        "hf-model",
        blobs,
        base=f"https://huggingface.co/owner/repo/resolve/{HF_REVISION}",
    )


class StallingTransport(FakeTransport):
    """Serves `stall_at` bytes of the first request, then goes silent like a dead socket."""

    def __init__(self, blobs: dict[str, bytes], stall_at: int) -> None:
        super().__init__(blobs)
        self.stall_at = stall_at

    def open(self, url: str, *, start: int, timeout: float) -> Any:
        response = super().open(url, start=start, timeout=timeout)
        if len(self.opens) == 1:
            read = response.read
            stall_at = self.stall_at

            def read_or_time_out(size: int) -> bytes:
                if response._position >= stall_at:
                    raise TimeoutError("timed out")
                return read(min(size, stall_at - response._position))

            response.read = read_or_time_out  # type: ignore[method-assign]
        return response


def test_21_a_hugging_face_file_goes_through_the_resumable_downloader(tmp_path: Path) -> None:
    blobs = {"model.bin": noise(2_500, "hf"), "speech/config.json": b'{"a": 1}'}
    item = hf_item(blobs)
    transport = FakeTransport(served(item, blobs))
    root = tmp_path / "models"
    seen: list[tuple[int, int]] = []
    prepare_models(
        root,
        [item],
        cancel=Flag(),
        transport=transport,
        hooks=Hooks(progress=lambda done, total: seen.append((done, total))),
        target=TARGET,
    )
    model, config = (entry["url"] for entry in item["files"])
    assert model.startswith("https://huggingface.co/")
    assert transport.opens == [(model, 0), (config, 0)]
    assert (root / "hf-model" / "speech" / "config.json").read_bytes() == b'{"a": 1}'
    assert not (root / ".tmp").exists()
    assert seen[-1] == (2_508, 2_508)
    assert states(root, [item]) == [RuntimeItemState.ready]


def test_21_a_stalled_hugging_face_download_fails_with_its_cause_and_resumes(
    tmp_path: Path,
) -> None:
    blobs = {"model.bin": noise(4_000, "stall")}
    item = hf_item(blobs)
    transport = StallingTransport(served(item, blobs), stall_at=1_500)
    root = tmp_path / "models"
    with pytest.raises(AppError) as stalled:
        prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    assert stalled.value.code == "download_failed"
    assert stalled.value.detail["reason"] == "interrupted"
    assert (root / "hf-model" / "model.bin.part").stat().st_size == 1_500

    prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    url = item["files"][0]["url"]
    assert transport.opens == [(url, 0), (url, 1_500)]
    assert (root / "hf-model" / "model.bin").read_bytes() == blobs["model.bin"]


@pytest.mark.parametrize("blocked_on", ["open", "read"])
def test_21_cancel_during_network_wait_keeps_the_part_and_allows_retry(
    tmp_path: Path, blocked_on: str
) -> None:
    blob = noise(4_000, "cancel")
    item = hf_item({"model.bin": blob})
    url = item["files"][0]["url"]
    root = tmp_path / "models"
    part = root / "hf-model" / "model.bin.part"
    part.parent.mkdir(parents=True)
    part.write_bytes(blob[:500])
    waiting, release, closed = threading.Event(), threading.Event(), threading.Event()

    def block() -> None:
        waiting.set()
        release.wait()

    class BlockingResponse(FakeResponse):
        def read(self, size: int) -> bytes:
            if blocked_on == "read":
                block()
            return super().read(size)

        def close(self) -> None:
            closed.set()

    class BlockingTransport:
        def open(self, url: str, *, start: int, timeout: float) -> FakeResponse:
            if blocked_on == "open":
                block()
            return BlockingResponse(206, {"Content-Range": "bytes 500-3999/4000"}, blob[500:], None)

    flag = CancelFlag()
    retry = FakeTransport({url: blob})
    with ThreadPoolExecutor(max_workers=1) as pool:
        current = pool.submit(
            prepare_models, root, [item], cancel=flag, transport=BlockingTransport(), target=TARGET
        )
        try:
            assert waiting.wait(5)
            flag.cancel()
            with pytest.raises(Cancelled):
                current.result(timeout=5)
            assert part.read_bytes() == blob[:500]
            prepare_models(root, [item], cancel=Flag(), transport=retry, target=TARGET)
        finally:
            release.set()
        assert closed.wait(5)
    assert retry.opens == [(url, 500)]
    assert part.with_suffix("").read_bytes() == blob


def test_21_a_server_that_ignores_range_restarts_the_model_download(tmp_path: Path) -> None:
    blob = b"correct model"
    item = hf_item({"model.bin": blob})
    url = item["files"][0]["url"]
    part = tmp_path / "hf-model" / "model.bin.part"
    part.parent.mkdir(parents=True)
    part.write_bytes(b"stale")
    transport = FakeTransport({url: blob}, ranges=False)
    prepare_models(tmp_path, [item], cancel=Flag(), transport=transport, target=TARGET)
    assert transport.opens == [(url, len(b"stale"))]
    assert part.with_suffix("").read_bytes() == blob


def test_21_a_hugging_face_file_with_the_wrong_hash_is_dropped_and_refused(
    tmp_path: Path,
) -> None:
    item = hf_item({"model.bin": noise(1_000, "hf")})
    transport = FakeTransport({item["files"][0]["url"]: noise(1_000, "other")})
    root = tmp_path / "models"
    with pytest.raises(AppError) as refused:
        prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    assert refused.value.code == "model_hash_mismatch"
    assert not (root / "hf-model" / "model.bin").exists()
    assert not (root / "hf-model" / "model.bin.part").exists()
    assert not (root / ".tmp").exists()


def test_21_a_leftover_hugging_face_lock_folder_is_removed_before_the_download(
    tmp_path: Path,
) -> None:
    blobs = {"model.bin": noise(2_000, "lock")}
    item = hf_item(blobs)
    root = tmp_path / "models"
    leftover = root / ".tmp" / "model-hf" / ".cache" / "huggingface" / "download" / "onnx"
    leftover.mkdir(parents=True)
    (leftover / "model.bin.lock").write_bytes(b"")
    (leftover / "model.bin.abc.incomplete").write_bytes(b"")
    # The first attempt fails, which keeps the staging folder, so the removal is visible.
    transport = FakeTransport(served(item, blobs), fail_after=[500])
    with pytest.raises(AppError):
        prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    assert not (root / ".tmp" / "model-hf" / ".cache" / "huggingface").exists()
    assert (root / "hf-model" / "model.bin.part").stat().st_size == 500

    prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    assert states(root, [item]) == [RuntimeItemState.ready]


@pytest.mark.parametrize("level", range(4))
def test_21_legacy_cleanup_never_follows_a_link(tmp_path: Path, level: int) -> None:
    item = hf_item({"model.bin": b"model"})
    root = tmp_path / "models"
    parts = (".tmp", "model-hf", ".cache", "huggingface")
    outside = tmp_path / "outside"
    marker = outside.joinpath(*parts[level + 1 :], "keep")
    marker.parent.mkdir(parents=True)
    marker.write_bytes(b"keep")
    link = root.joinpath(*parts[: level + 1])
    link.parent.mkdir(parents=True)
    try:
        link.symlink_to(outside, target_is_directory=True)
    except OSError:
        if sys.platform == "win32":
            pytest.skip("Creating directory symlinks is not permitted")
        raise
    transport = FakeTransport(served(item, {"model.bin": b"model"}))
    prepare_models(root, [item], cancel=Flag(), transport=transport, target=TARGET)
    assert marker.read_bytes() == b"keep"
    assert link.is_symlink()


def test_21_ready_model_cleans_legacy_cache_without_a_download(tmp_path: Path) -> None:
    blobs = {"model.bin": b"model"}
    item = hf_item(blobs)
    prepare_models(
        tmp_path, [item], cancel=Flag(), transport=FakeTransport(served(item, blobs)), target=TARGET
    )
    cache = tmp_path / ".tmp" / "model-hf" / ".cache" / "huggingface"
    cache.mkdir(parents=True)
    (cache / "model.lock").touch()
    keep = cache.parent / "other"
    keep.touch()
    prepare_models(tmp_path, [item], cancel=Flag(), transport=FakeTransport({}), target=TARGET)
    assert not cache.exists()
    assert keep.is_file()


@pytest.mark.parametrize(
    ("number", "code"),
    [(errno.ENOSPC, "disk_full"), (errno.EACCES, "download_blocked")],
)
@pytest.mark.parametrize("during", ["write", "replace"])
def test_21_a_disk_error_keeps_its_cause_instead_of_becoming_internal(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    number: int,
    code: str,
    during: str,
) -> None:
    blobs = {"model.bin": noise(1_000, "disk")}
    item = hf_item(blobs)

    raised = OSError(number, "private file path")
    replace_attempts = []

    def refuse(source: object, destination: object) -> None:
        replace_attempts.append(source)
        raise raised

    if during == "replace":
        monkeypatch.setattr(download.os, "replace", refuse)
    else:
        open_file = Path.open

        @contextmanager
        def fail_write(path: Path, *args: Any, **kwargs: Any) -> Any:
            with open_file(path, *args, **kwargs) as handle:
                if path.name.endswith(".part"):
                    wrapped = Mock(wraps=handle)
                    wrapped.write.side_effect = raised
                    yield wrapped
                else:
                    yield handle

        monkeypatch.setattr(Path, "open", fail_write)
    with pytest.raises(AppError) as error:
        prepare_models(
            tmp_path / "models",
            [item],
            cancel=Flag(),
            transport=FakeTransport(served(item, blobs)),
            target=TARGET,
        )
    assert error.value.code == code
    assert error.value.detail == {"reason": "io", "errno": number, "winerror": None}
    assert len(replace_attempts) == (1 if during == "replace" else 0)


@pytest.mark.parametrize("locked", [1, 3])
def test_21_only_windows_sharing_violations_get_bounded_replace_retries(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, locked: int
) -> None:
    blob = b"model"
    item = hf_item({"model.bin": blob})
    entry = item["files"][0]
    final = tmp_path / "model.bin"
    replace = download.os.replace
    attempts = 0

    def sharing(source: Path, target: Path) -> None:
        nonlocal attempts
        attempts += 1
        if attempts <= locked:
            error = PermissionError(errno.EACCES, "sharing violation")
            setattr(error, "winerror", 32)
            raise error
        replace(source, target)

    monkeypatch.setattr(fsutil, "REPLACE_TRIES", 3)
    monkeypatch.setattr(download.os, "replace", sharing)
    transport = FakeTransport({entry["url"]: blob})
    if locked == 1:
        fetch_locked_file(entry, final, cancel=Flag(), transport=transport)
        assert final.read_bytes() == blob and attempts == 2
    else:
        with pytest.raises(AppError) as error:
            fetch_locked_file(entry, final, cancel=Flag(), transport=transport)
        assert error.value.code == "download_blocked"
        assert error.value.detail["winerror"] == 32
        assert attempts == 3 and not final.exists()


def test_21_a_file_outside_hugging_face_uses_the_resumable_downloader(tmp_path: Path) -> None:
    blob = noise(1_200, "plain")
    entry = {
        "url": "https://download.invalid/x.pth",
        "bytes": len(blob),
        "sha256": hashlib.sha256(blob).hexdigest(),
    }
    transport = FakeTransport({entry["url"]: blob})
    final = tmp_path / "x.pth"
    assert fetch_locked_file(entry, final, cancel=Flag(), transport=transport)
    assert final.read_bytes() == blob


# --- the group table and the lock -----------------------------------------------------


def test_21_every_model_item_is_in_exactly_one_group() -> None:
    lock = [
        item["id"]
        for item in json.loads((ROOT / "core/config/runtime.lock.json").read_text())["items"]
        if item["id"].startswith("model-")
    ]
    listed = [name for group in GROUP_ORDER for name in GROUP_MODELS[group]]
    assert sorted(listed) == sorted(lock)
    assert len(set(listed)) == len(listed)
    assert set(GROUP_PACKAGES) <= set(GROUP_ORDER)


def test_21_group_sizes_add_up_to_the_locked_model_bytes() -> None:
    items = all_lock_items(Settings())
    wanted = sum(
        int(entry["bytes"])
        for item in model_items(Settings())
        for entry in item["files"]
        if entry["os"] == "any"
    )
    assert sum(group_bytes(items, group, TARGET) for group in GROUP_ORDER) == wanted
    assert [item["id"] for item in group_items(items, "voice")] == list(GROUP_MODELS["voice"])
