"""The adapter built from the runtime lock: identity, readiness and thread setting."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.settings import Settings
from app.tools.tts.supertonic_3 import adapter as engine
from app.tools.tts.supertonic_3.adapter import (
    ENGINE_ID,
    MODEL_ITEM,
    SAMPLE_RATE,
    create,
    default_threads,
)


def lock_item(settings: Settings, item_id: str):  # type: ignore[no-untyped-def]
    return next(item for item in settings.runtime.items if item.id == item_id)


def test_11_runtime_digest_follows_the_pinned_model_files(app_settings: Settings) -> None:
    first = create(app_settings).info()
    assert (first.engine_id, first.sample_rate, first.languages) == (
        ENGINE_ID,
        SAMPLE_RATE,
        ("ko", "en"),
    )
    assert len(first.runtime_digest) == 64
    assert create(app_settings).info().runtime_digest == first.runtime_digest
    item = lock_item(app_settings, MODEL_ITEM)
    item.files[0].sha256 = "0" * 64
    changed_model = create(app_settings).info().runtime_digest
    assert changed_model != first.runtime_digest
    voice_style = next(entry for entry in item.files if entry.file.startswith("voice_styles/"))
    voice_style.sha256 = "1" * 64
    assert create(app_settings).info().runtime_digest not in (first.runtime_digest, changed_model)


def test_11_a_new_engine_revision_or_inference_library_invalidates_cached_audio(
    app_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    first = create(app_settings).info().runtime_digest
    monkeypatch.setattr(engine, "ENGINE_REVISION", engine.ENGINE_REVISION + 1)
    revised = create(app_settings).info().runtime_digest
    assert revised != first
    monkeypatch.setattr(engine, "_version", lambda name: "0.0.0")
    assert create(app_settings).info().runtime_digest != revised


def _sparse(path: Path, size: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as handle:
        handle.truncate(size)


def test_27_fresh_model_folder_is_not_ready_and_files_of_the_pinned_size_make_it_ready(
    app_settings: Settings,
) -> None:
    item = lock_item(app_settings, MODEL_ITEM)
    adapter = create(app_settings)
    assert adapter.ready() == [MODEL_ITEM]
    for entry in item.files:
        _sparse(app_settings.model_dir / item.install_path / entry.file, entry.bytes)
    assert adapter.ready() == []
    _sparse(app_settings.model_dir / item.install_path / item.files[0].file, 1)
    assert adapter.ready() == [MODEL_ITEM]


def test_27_the_lock_pins_the_model_files_and_all_ten_voice_styles(app_settings: Settings) -> None:
    item = lock_item(app_settings, MODEL_ITEM)
    files = {entry.file for entry in item.files}
    assert set(engine.ONNX_FILES.values()) | {engine.CONFIG_FILE, engine.INDEXER_FILE} <= files
    styles = {name for name in files if name.startswith("voice_styles/")}
    assert styles == {
        f"voice_styles/{kind}{number}.json" for kind in "FM" for number in range(1, 6)
    }


def test_27_a_lock_without_the_model_item_stops_the_start(app_settings: Settings) -> None:
    app_settings.runtime.items = [
        item for item in app_settings.runtime.items if item.id != MODEL_ITEM
    ]
    with pytest.raises(RuntimeError, match=MODEL_ITEM):
        create(app_settings)


def test_28_threads_come_from_the_setting_or_the_capped_cpu_count(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv(engine.THREADS_ENV, raising=False)
    monkeypatch.setattr(engine.os, "cpu_count", lambda: 64)
    assert default_threads() == engine.MAX_DEFAULT_THREADS
    monkeypatch.setattr(engine.os, "cpu_count", lambda: 2)
    assert default_threads() == 2
    monkeypatch.setattr(engine.os, "cpu_count", lambda: None)
    assert default_threads() == 1
    monkeypatch.setenv(engine.THREADS_ENV, "6")
    assert default_threads() == 6


@pytest.mark.parametrize("value", ["0", "-1", "two", "", "1.5"])
def test_28_an_invalid_thread_setting_stops_the_start(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    monkeypatch.setenv(engine.THREADS_ENV, value)
    with pytest.raises(RuntimeError, match=engine.THREADS_ENV):
        default_threads()
