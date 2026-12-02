"""The ten Supertonic 3 voice manifests pass the registry and match the engine and the lock."""

from __future__ import annotations

import json
import wave
from pathlib import Path

import pytest

from app.plugins.registry import Registry
from app.schemas.voice_manifest import VoiceManifest
from app.tools.tts.supertonic_3.adapter import ENGINE_ID, MODEL_ITEM, SAMPLE_RATE

LOCK = Path(__file__).resolve().parents[2] / "config" / "runtime.lock.json"
STYLES = [f"{kind}{number}" for kind in "FM" for number in range(1, 6)]
VOICES = {f"supertonic_{style.lower()}": style for style in STYLES}


@pytest.fixture(scope="module")
def registry() -> Registry:
    loaded = Registry()
    loaded.load()
    return loaded


def manifest(registry: Registry, voice_id: str) -> VoiceManifest:
    found = registry.get("voice", voice_id)
    assert isinstance(found, VoiceManifest)
    return found


def test_9_catalog_lists_ten_named_voices_that_speak_korean_and_english(
    registry: Registry,
) -> None:
    listed = {item.id for item in registry.list("voice")}
    assert set(VOICES) <= listed
    assert not {"sohee_ko", "ryan_en"} & listed
    labels = []
    for voice_id in VOICES:
        voice = manifest(registry, voice_id)
        assert [value.value for value in voice.languages] == ["ko", "en"]
        labels.append((voice.label.ko, voice.label.en))
    assert len(set(labels)) == len(labels) == 10
    assert all(ko.isascii() is False and en.isascii() for ko, en in labels)


@pytest.mark.parametrize("voice_id", VOICES)
def test_9_voice_names_the_engine_the_style_and_the_pinned_model(
    registry: Registry, voice_id: str
) -> None:
    voice = manifest(registry, voice_id)
    lock = json.loads(LOCK.read_text(encoding="utf-8"))
    pinned = next(item for item in lock["items"] if item["id"] == MODEL_ITEM)
    assert voice.engine_id == ENGINE_ID
    assert voice.cloning is False
    assert voice.speaker == VOICES[voice_id]
    assert f"voice_styles/{voice.speaker}.json" in [entry["file"] for entry in pinned["files"]]
    assert voice.model is not None
    assert (voice.model.runtime_item, voice.model.revision) == (MODEL_ITEM, pinned["revision"])
    assert voice.model.repo == "Supertone/supertonic-3"
    assert (voice.output.sample_rate, voice.output.channels) == (SAMPLE_RATE, 1)


@pytest.mark.parametrize("voice_id", VOICES)
def test_5_voice_carries_the_openrail_license_with_its_use_restrictions(
    registry: Registry, voice_id: str
) -> None:
    voice = manifest(registry, voice_id)
    package = registry.package_dir("voice", registry.pin("voice", voice_id))
    assert voice.license.spdx == "OpenRAIL-M"
    assert voice.license.commercial_ok is True
    text = (package / voice.license.license_file).read_text(encoding="utf-8")
    assert "Attachment A" in text and "machine generated" in text


@pytest.mark.parametrize("voice_id", VOICES)
def test_9_voice_sample_is_a_short_mono_wav_at_the_engine_rate(
    registry: Registry, voice_id: str
) -> None:
    voice = manifest(registry, voice_id)
    package = registry.package_dir("voice", registry.pin("voice", voice_id))
    with wave.open(str(package / voice.sample.file), "rb") as handle:
        assert (handle.getnchannels(), handle.getsampwidth()) == (1, 2)
        assert handle.getframerate() == SAMPLE_RATE
        seconds = handle.getnframes() / SAMPLE_RATE
    assert 1.0 <= seconds <= 8.0
