"""Shared helpers for the TTS tests: a voice and an adapter over fake model sessions."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np

from app.jobs import CancelFlag
from app.schemas.voice_manifest import VoiceManifest
from app.tools.tts.supertonic_3.adapter import (
    ENGINE_ID,
    MODEL_ITEM,
    SAMPLE_RATE,
    Pipeline,
    SupertonicAdapter,
)
from tests.conftest import load_json

REVISION = "a" * 40
CONFIG = {
    "ae": {"sample_rate": SAMPLE_RATE, "base_chunk_size": 512},
    "ttl": {"chunk_compress_factor": 6, "latent_dim": 24},
}
CHUNK = 512 * 6
SECONDS_PER_CHARACTER = 0.06
STYLE = {
    "style_ttl": {"dims": [1, 2, 3], "data": [0.5] * 6},
    "style_dp": {"dims": [1, 2], "data": [0.25] * 2},
}


class FakeSession:
    """One model graph that answers with arrays of the shapes the real one returns."""

    def __init__(self, name: str, log: list[tuple[str, dict[str, Any]]]) -> None:
        self.name = name
        self.log = log

    def run(self, output_names: Any, feed: dict[str, Any]) -> list[Any]:
        self.log.append((self.name, feed))
        if self.name == "duration":
            return [np.asarray([feed["text_ids"].shape[1] * SECONDS_PER_CHARACTER], np.float32)]
        if self.name == "text_encoder":
            return [np.zeros((1, 4, feed["text_ids"].shape[1]), np.float32)]
        if self.name == "vector_estimator":
            return [feed["noisy_latent"] * 0.5]
        latent = feed["latent"]
        wave = np.repeat(latent.mean(axis=1), CHUNK, axis=1) * 0.1
        return [wave.astype(np.float32)]


def make_pipeline(
    log: list[tuple[str, dict[str, Any]]] | None = None, indexer: list[int] | None = None
) -> Pipeline:
    log = [] if log is None else log
    sessions = {
        name: FakeSession(name, log)
        for name in ("duration", "text_encoder", "vector_estimator", "vocoder")
    }
    # Index i is the token of code point i; -1 marks a character the model cannot read.
    table = indexer if indexer is not None else [i % 200 for i in range(0x3000)] + [
        -1 for _ in range(0xD000)
    ]
    return Pipeline(sessions, CONFIG, table)


def make_voice(**changes: object) -> VoiceManifest:
    raw = load_json("contracts/valid/voice_fixed_wav.json")
    raw.update(
        id="engine_voice",
        engine_id=ENGINE_ID,
        speaker="M1",
        languages=["ko", "en"],
        model={"runtime_item": MODEL_ITEM, "repo": "Supertone/Synthetic", "revision": REVISION},
        output={"sample_rate": SAMPLE_RATE, "channels": 1},
    )
    raw.update(changes)
    return VoiceManifest.model_validate(raw)


def prepare_model(model_dir: Path) -> dict[str, int]:
    """A model folder with a voice style and two small files; returns file name to size."""
    import json

    (model_dir / "voice_styles").mkdir(parents=True, exist_ok=True)
    (model_dir / "voice_styles" / "M1.json").write_text(json.dumps(STYLE), encoding="utf-8")
    (model_dir / "weights.bin").write_bytes(b"x" * 8)
    style = model_dir / "voice_styles" / "M1.json"
    return {"weights.bin": 8, "voice_styles/M1.json": style.stat().st_size}


def make_adapter(
    tmp_path: Path,
    *,
    loader: Callable[[Path, int], Pipeline] | None = None,
    **options: object,
) -> SupertonicAdapter:
    model_dir = tmp_path / "model"
    files = prepare_model(model_dir)
    settings: dict[str, object] = {
        "model_dir": model_dir,
        "model_files": files,
        "model_revision": REVISION,
        "runtime_digest": "d" * 64,
        "threads": 2,
        "loader": loader or (lambda path, threads: make_pipeline()),
    }
    settings.update(options)
    return SupertonicAdapter(**settings)  # type: ignore[arg-type]


def synth(
    adapter: SupertonicAdapter,
    tmp_path: Path,
    text: str = "안녕하세요",
    *,
    language: str = "ko",
    cancel: CancelFlag | None = None,
    voice: VoiceManifest | None = None,
):
    return adapter.synthesize(
        text,
        language,
        voice or make_voice(),
        out_dir=tmp_path / "out",
        cancel=cancel or CancelFlag(),
    )
