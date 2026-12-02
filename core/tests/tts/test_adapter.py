"""The Supertonic 3 adapter over fake model sessions: audio, checks, timeout and cancel."""

from __future__ import annotations

import threading
import time
import unicodedata
import wave
from pathlib import Path

import numpy as np
import pytest

from app.jobs import CancelFlag
from app.ports import AppError, Cancelled
from app.services.voice import service as voice_service
from app.tools.tts.supertonic_3 import adapter as engine
from app.tools.tts.supertonic_3.adapter import (
    CHARS_PER_SECOND,
    ENGINE_ID,
    MODEL_ITEM,
    SAMPLE_RATE,
    normalize_text,
    split_text,
)
from tests.tts.support import (
    CHUNK,
    REVISION,
    SECONDS_PER_CHARACTER,
    make_adapter,
    make_pipeline,
    make_voice,
    synth,
)


def read_wav(path: Path) -> tuple[tuple[int, int, int], np.ndarray]:
    with wave.open(str(path), "rb") as handle:
        shape = (handle.getnchannels(), handle.getsampwidth(), handle.getframerate())
        data = np.frombuffer(handle.readframes(handle.getnframes()), dtype="<i2")
    return shape, data


def test_9_synthesis_writes_a_mono_pcm16_wav_at_the_engine_rate(tmp_path: Path) -> None:
    adapter = make_adapter(tmp_path)
    result = synth(adapter, tmp_path)
    shape, data = read_wav(result.wav_path)
    assert shape == (1, 2, SAMPLE_RATE)
    assert data.size > 0 and np.abs(data).max() > 0
    assert result.duration_ms == data.size * 1000 // SAMPLE_RATE
    assert not list((tmp_path / "out").glob("*.part"))
    info = adapter.info()
    assert (info.engine_id, info.sample_rate, info.languages) == (ENGINE_ID, 44100, ("ko", "en"))


def test_11_the_voice_seed_decides_the_audio_and_the_same_seed_repeats_it(tmp_path: Path) -> None:
    adapter = make_adapter(tmp_path)

    def samples(seed: int) -> np.ndarray:
        voice = make_voice(settings={"speed": 1.0, "seed": seed})
        return read_wav(synth(adapter, tmp_path, voice=voice).wav_path)[1]

    assert np.array_equal(samples(3), samples(3))
    assert not np.array_equal(samples(3), samples(4))


def test_11_speed_and_voice_style_reach_the_model(tmp_path: Path) -> None:
    log: list = []
    adapter = make_adapter(tmp_path, loader=lambda path, threads: make_pipeline(log))
    slow = synth(adapter, tmp_path, voice=make_voice(settings={"speed": 0.8, "seed": 0}))
    fast = synth(adapter, tmp_path, voice=make_voice(settings={"speed": 1.25, "seed": 0}))
    assert slow.duration_ms > fast.duration_ms
    durations = [feed for name, feed in log if name == "duration"]
    assert durations[0]["style_dp"].shape == (1, 2)
    assert float(durations[0]["style_dp"][0, 0]) == 0.25


def test_9_the_model_reads_the_language_tag_and_runs_every_diffusion_step(tmp_path: Path) -> None:
    log: list = []
    adapter = make_adapter(tmp_path, loader=lambda path, threads: make_pipeline(log))
    synth(adapter, tmp_path, "Hello there", language="en")
    steps = [feed for name, feed in log if name == "vector_estimator"]
    assert len(steps) == engine.TOTAL_STEPS
    assert [float(feed["current_step"][0]) for feed in steps] == list(range(engine.TOTAL_STEPS))
    ids = next(feed for name, feed in log if name == "duration")["text_ids"][0]
    expected = [ord(c) % 200 for c in "<en>Hello there.</en>"]
    assert ids.tolist() == expected


def test_9_length_follows_the_duration_the_model_predicts(tmp_path: Path) -> None:
    adapter = make_adapter(tmp_path)
    result = synth(adapter, tmp_path, "하나둘셋")
    tokens = len(unicodedata.normalize("NFKD", "<ko>하나둘셋.</ko>"))
    frames = result.duration_ms * SAMPLE_RATE // 1000
    latent = -(-int(tokens * SECONDS_PER_CHARACTER * SAMPLE_RATE) // CHUNK)
    assert abs(frames - latent * CHUNK) <= CHUNK


def test_9_a_long_text_is_cut_into_chunks_joined_by_silence(tmp_path: Path) -> None:
    log: list = []
    adapter = make_adapter(tmp_path, loader=lambda path, threads: make_pipeline(log))
    sentence = "가" * 100 + "."
    result = synth(adapter, tmp_path, f"{sentence} {sentence}")
    assert len([1 for name, _ in log if name == "vocoder"]) == 2
    one = len(unicodedata.normalize("NFKD", f"<ko>{sentence}</ko>"))
    chunk_frames = -(-int(one * SECONDS_PER_CHARACTER * SAMPLE_RATE) // CHUNK) * CHUNK
    silence = int(engine.SILENCE_S * SAMPLE_RATE)
    frames = result.duration_ms * SAMPLE_RATE // 1000
    assert abs(frames - (2 * chunk_frames + silence)) <= CHUNK


def test_27_missing_or_resized_model_files_are_not_ready_and_never_loaded(tmp_path: Path) -> None:
    loads: list[int] = []

    def loader(path: Path, threads: int):  # type: ignore[no-untyped-def]
        loads.append(1)
        return make_pipeline()

    adapter = make_adapter(tmp_path, loader=loader)
    assert adapter.ready() == []
    (tmp_path / "model" / "weights.bin").write_bytes(b"short")
    assert adapter.ready() == [MODEL_ITEM]
    with pytest.raises(AppError) as error:
        synth(adapter, tmp_path)
    assert error.value.code == "tts_not_ready"
    assert error.value.detail["missing"] == [MODEL_ITEM]
    (tmp_path / "model" / "weights.bin").unlink()
    assert adapter.ready() == [MODEL_ITEM]
    assert loads == []


@pytest.mark.parametrize(
    ("changes", "language", "text", "reason"),
    [
        ({"engine_id": "fixed_wav"}, "ko", "안녕", "voice_engine"),
        ({"languages": ["en"]}, "ko", "안녕", "language"),
        ({}, "ja", "こんにちは", "language"),
        ({}, "ko", "   ", "empty_text"),
        ({"speaker": "../M1"}, "ko", "안녕", "voice_style"),
        (
            {"model": {"runtime_item": MODEL_ITEM, "repo": "A/b", "revision": "b" * 40}},
            "ko",
            "안녕",
            "voice_model",
        ),
    ],
)
def test_9_a_request_that_does_not_fit_the_voice_or_engine_is_refused(
    tmp_path: Path, changes: dict, language: str, text: str, reason: str
) -> None:
    adapter = make_adapter(tmp_path)
    with pytest.raises(AppError) as error:
        synth(adapter, tmp_path, text, language=language, voice=make_voice(**changes))
    assert (error.value.code, error.value.detail["reason"]) == ("tts_failed", reason)
    assert not (tmp_path / "out").exists() or not list((tmp_path / "out").glob("*.wav"))


def test_9_a_text_with_no_readable_character_is_an_error_not_silence(tmp_path: Path) -> None:
    unreadable = make_pipeline(indexer=[-1] * 70000)
    adapter = make_adapter(tmp_path, loader=lambda path, threads: unreadable)
    with pytest.raises(AppError) as error:
        synth(adapter, tmp_path)
    assert error.value.code == "tts_failed"
    assert not list((tmp_path / "out").glob("*"))


def test_9_a_model_with_another_sample_rate_is_refused(tmp_path: Path) -> None:
    def loader(path: Path, threads: int):  # type: ignore[no-untyped-def]
        pipeline = make_pipeline()
        pipeline.sample_rate = 22050
        return pipeline

    adapter = make_adapter(tmp_path, loader=loader)
    with pytest.raises(AppError) as error:
        synth(adapter, tmp_path)
    assert error.value.detail["reason"] == "sample_rate"


def test_9_a_load_failure_is_tts_failed_without_the_cause_text(tmp_path: Path) -> None:
    def loader(path: Path, threads: int):  # type: ignore[no-untyped-def]
        raise OSError("secret path")

    adapter = make_adapter(tmp_path, loader=loader)
    with pytest.raises(AppError) as error:
        synth(adapter, tmp_path)
    assert error.value.code == "tts_failed"
    assert error.value.detail["reason"] == "model_load"
    assert "secret" not in str(error.value.detail)


def test_9_the_model_loads_once_and_close_ends_the_adapter(tmp_path: Path) -> None:
    loads: list[int] = []

    def loader(path: Path, threads: int):  # type: ignore[no-untyped-def]
        loads.append(threads)
        return make_pipeline()

    adapter = make_adapter(tmp_path, loader=loader)
    synth(adapter, tmp_path)
    synth(adapter, tmp_path, "다시")
    assert loads == [2]
    adapter.close()
    with pytest.raises(AppError) as error:
        synth(adapter, tmp_path)
    assert error.value.detail["reason"] == "closed"


def test_28_a_sentence_that_outlasts_its_timeout_ends_with_tts_timeout(tmp_path: Path) -> None:
    release = threading.Event()

    def loader(path: Path, threads: int):  # type: ignore[no-untyped-def]
        release.wait(10)
        return make_pipeline()

    adapter = make_adapter(
        tmp_path, loader=loader, load_timeout_s=0.0, sentence_floor_s=0.2, sentence_factor=0.0
    )
    started = time.monotonic()
    try:
        with pytest.raises(AppError) as error:
            synth(adapter, tmp_path)
    finally:
        release.set()
    assert error.value.code == "tts_timeout"
    assert time.monotonic() - started < 5
    assert not list((tmp_path / "out").glob("*.wav"))


def test_28_the_timeout_grows_with_the_expected_speech_length(tmp_path: Path) -> None:
    adapter = make_adapter(tmp_path, sentence_floor_s=1.0, sentence_factor=10.0)
    assert adapter.sentence_timeout_s("가", "ko") == 3.0
    assert adapter.sentence_timeout_s("가" * 50, "ko") == pytest.approx(100.0)


def test_28_a_cancel_stops_the_helper_between_model_calls(tmp_path: Path) -> None:
    cancel = CancelFlag()
    started = threading.Event()
    stopped = threading.Event()
    pipeline = make_pipeline()
    real = pipeline._sessions["vector_estimator"]

    class Slow:
        def run(self, names, feed):  # type: ignore[no-untyped-def]
            started.set()
            if cancel.wait(5):
                stopped.set()
            time.sleep(0.05)
            return real.run(names, feed)

    pipeline._sessions = {**pipeline._sessions, "vector_estimator": Slow()}
    adapter = make_adapter(tmp_path, loader=lambda path, threads: pipeline)
    threading.Thread(target=lambda: (started.wait(5), cancel.cancel()), daemon=True).start()
    with pytest.raises(Cancelled):
        synth(adapter, tmp_path, cancel=cancel)
    assert stopped.wait(5)
    assert not list((tmp_path / "out").glob("*.wav"))


def test_28_a_cancel_before_the_call_never_loads_the_model(tmp_path: Path) -> None:
    adapter = make_adapter(tmp_path, loader=lambda *args: pytest.fail("loaded"))
    cancel = CancelFlag()
    cancel.cancel()
    with pytest.raises(Cancelled):
        synth(adapter, tmp_path, cancel=cancel)


def test_11_the_expected_speech_rate_matches_the_voice_service_table() -> None:
    assert CHARS_PER_SECOND == voice_service.CHARS_PER_SECOND
    assert REVISION and ENGINE_ID == "supertonic-3"


def test_9_text_is_normalised_like_the_reference_pipeline() -> None:
    assert normalize_text("Hello  world ,  “ok”") == 'Hello world, "ok"'
    assert normalize_text("Hello  world ,  ok") == "Hello world, ok."
    korean = unicodedata.normalize("NFC", normalize_text("안녕하세요 😀"))
    assert korean == "안녕하세요."
    assert unicodedata.normalize("NFC", normalize_text("끝났어요!")) == "끝났어요!"
    assert normalize_text("a_b [c]") == "a b c."


def test_9_chunks_end_at_sentence_boundaries_and_respect_the_limit() -> None:
    text = "First one. Second one. Third one."
    assert split_text(text, 300) == [text]
    assert split_text(text, 15) == ["First one.", "Second one.", "Third one."]
    long = "word " * 80
    pieces = split_text(long.strip(), 120)
    assert len(pieces) > 1 and all(len(piece) <= 120 for piece in pieces)
    assert " ".join(pieces) == long.strip()
    assert all(len(piece) <= 120 for piece in split_text("가" * 400, 120))
