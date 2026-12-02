"""``TtsPort`` over Supertonic 3 (ONNX, CPU), with its ten voice styles.

The adapter calls ``onnxruntime`` directly on the four model files of the prepared local
runtime folder; it follows the reference pipeline of the model's own package (text
normalisation, duration predictor, text encoder, a fixed number of vector-estimator
steps, vocoder) without that package, so no wheel is added to the app. It never
downloads a file: a missing or resized model file is ``tts_not_ready``.

The model loads on the first sentence and stays loaded until ``close``. Loading and
inference run in a helper thread so a cancel or a timeout ends the call at once: the
helper checks a stop flag between model calls, so an abandoned sentence ends within one
model step. A sentence has its own timeout, the larger of ``SENTENCE_TIMEOUT_FLOOR_S``
and ``SENTENCE_TIMEOUT_FACTOR`` times the expected speech length; the first sentence
gets ``LOAD_TIMEOUT_S`` more for the load. Timeout, failure and an unusable result end
the call with ``tts_timeout`` or ``tts_failed``. Nothing falls back to silence or to
another engine.

The start noise of the diffusion steps comes from the voice's ``seed``, so one text,
voice and seed give the same audio on the same files.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
import threading
import time
import unicodedata
import uuid
import wave
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from importlib import metadata
from pathlib import Path
from typing import Any, Protocol

import numpy as np

from app.ports import (
    AppError,
    AppSettings,
    Cancelled,
    CancelToken,
    SynthResult,
    TtsEngineInfo,
    canonical_digest,
)
from app.schemas.voice_manifest import VoiceManifest

ENGINE_ID = "supertonic-3"
ENGINE_REVISION = 1
"""Raised whenever this adapter changes the audio it produces for the same input."""

MODEL_ITEM = "model-tts-supertonic-3"

SAMPLE_RATE = 44100
LANGUAGES = ("ko", "en")

TOTAL_STEPS = 8
"""Vector-estimator steps per chunk, the reference default."""
SILENCE_S = 0.3
"""Silence between the chunks of one long sentence."""
MAX_CHUNK_CHARS = {"ko": 120, "en": 300}
MIN_CHUNK_CHARS = 10

LOAD_TIMEOUT_S = 600.0
"""Extra time the first sentence gets for loading the four model files."""
SENTENCE_TIMEOUT_FLOOR_S = 60.0
SENTENCE_TIMEOUT_FACTOR = 10.0

CHARS_PER_SECOND = {"ko": 5.0, "en": 11.5}
MIN_EXPECTED_MS = 300
"""Expected speech rate in characters without spaces per second, measured on the default
voice (M1) at speed 1.05. They match the voice service table, which this layer cannot
import; a test keeps both in step."""

THREADS_ENV = "APP_TTS_THREADS"
MAX_DEFAULT_THREADS = 4
POLL_S = 0.05

ONNX_FILES = {
    "duration": "onnx/duration_predictor.onnx",
    "text_encoder": "onnx/text_encoder.onnx",
    "vector_estimator": "onnx/vector_estimator.onnx",
    "vocoder": "onnx/vocoder.onnx",
}
CONFIG_FILE = "onnx/tts.json"
INDEXER_FILE = "onnx/unicode_indexer.json"
STYLE_DIR = "voice_styles"
STYLE_NAME = re.compile(r"^[A-Za-z0-9_-]{1,32}$")

logger = logging.getLogger(__name__)


def expected_ms(text: str, language: str) -> int:
    """Expected speech length before synthesis, from the characters without spaces."""
    characters = sum(1 for character in text if not character.isspace())
    return max(MIN_EXPECTED_MS, math.ceil(characters * 1000 / CHARS_PER_SECOND[language]))


def default_threads() -> int:
    """`APP_TTS_THREADS` when set, else the CPU count capped at ``MAX_DEFAULT_THREADS``."""
    raw = os.environ.get(THREADS_ENV)
    if raw is None:
        return max(1, min(MAX_DEFAULT_THREADS, os.cpu_count() or 1))
    if not raw.isascii() or not raw.isdecimal() or int(raw) < 1:
        raise RuntimeError(f"{THREADS_ENV} must be a positive integer")
    return int(raw)


def _failed(reason: str, **detail: Any) -> AppError:
    return AppError("tts_failed", detail={"engine": ENGINE_ID, "reason": reason, **detail})


# --- text ---------------------------------------------------------------------------

_EMOJI = re.compile(
    "[\U0001f600-\U0001f64f\U0001f300-\U0001f5ff\U0001f680-\U0001f6ff\U0001f700-\U0001f77f"
    "\U0001f780-\U0001f7ff\U0001f800-\U0001f8ff\U0001f900-\U0001f9ff\U0001fa00-\U0001fa6f"
    "\U0001fa70-\U0001faff\u2600-\u26ff\u2700-\u27bf\U0001f1e6-\U0001f1ff]+"
)
_SYMBOLS = {
    "\u2013": "-",
    "\u2011": "-",
    "\u2014": "-",
    "\u00af": " ",
    "_": " ",
    "\u201c": '"',
    "\u201d": '"',
    "\u2018": "'",
    "\u2019": "'",
    "\u00b4": "'",
    "`": "'",
    "[": " ",
    "]": " ",
    "|": " ",
    "/": " ",
    "#": " ",
    "\u2192": " ",
    "\u2190": " ",
}
_DECORATION = re.compile(r"[♥☆♡©\\]")
_SPACE_BEFORE = re.compile(r" ([,.!?;:'])")
_DOUBLE_QUOTE = re.compile(r"([\"'`])\1+")
_WHITESPACE = re.compile(r"\s+")
_ENDING = re.compile(r"[.!?;:,'\")\]}…。」』】〉》›»]$")
_SENTENCE_END = re.compile(r"(?<=[.!?。！？])\s+")
_SOFT_BREAK = re.compile(r"(?<=[,;:，、])\s*|\s+")


def normalize_text(text: str) -> str:
    """The text the model reads: normalised, cleaned, ended with punctuation."""
    text = unicodedata.normalize("NFKD", text)
    text = _EMOJI.sub("", text)
    for old, new in _SYMBOLS.items():
        text = text.replace(old, new)
    text = _DECORATION.sub("", text)
    text = text.replace("@", " at ").replace("e.g.,", "for example, ").replace("i.e.,", "that is, ")
    text = _SPACE_BEFORE.sub(r"\1", text)
    text = _DOUBLE_QUOTE.sub(r"\1", text)
    text = _WHITESPACE.sub(" ", text).strip()
    if text and not _ENDING.search(text):
        text += "."
    return text


def split_text(text: str, limit: int) -> list[str]:
    """Chunks of at most ``limit`` characters, cut at sentence ends, else at soft breaks."""
    chunks: list[str] = []
    current = ""
    for sentence in _SENTENCE_END.split(text.strip()):
        sentence = sentence.strip()
        if not sentence:
            continue
        pieces = [sentence]
        if len(sentence) > limit:
            pieces = []
            piece = ""
            for word in _SOFT_BREAK.split(sentence):
                while len(word) > limit:
                    if piece:
                        pieces.append(piece)
                        piece = ""
                    pieces.append(word[:limit])
                    word = word[limit:]
                if piece and len(piece) + len(word) + 1 > limit:
                    pieces.append(piece)
                    piece = ""
                piece = f"{piece} {word}".strip()
            if piece:
                pieces.append(piece)
        for piece in pieces:
            if current and len(current) + len(piece) + 1 > limit:
                chunks.append(current)
                current = ""
            current = f"{current} {piece}".strip()
    if current:
        chunks.append(current)
    return chunks


# --- model --------------------------------------------------------------------------


class Session(Protocol):
    """The part of an ONNX Runtime session the pipeline calls."""

    def run(self, output_names: Any, input_feed: Mapping[str, Any]) -> list[Any]: ...


@dataclass(frozen=True)
class Style:
    ttl: np.ndarray
    dp: np.ndarray


class Stopped(Exception):
    """The helper thread saw its stop flag."""


class Pipeline:
    """The four-model Supertonic 3 pipeline over loaded sessions."""

    def __init__(
        self,
        sessions: Mapping[str, Session],
        config: Mapping[str, Any],
        indexer: list[int],
    ) -> None:
        self._sessions = sessions
        try:
            self.sample_rate = int(config["ae"]["sample_rate"])
            self._base_chunk = int(config["ae"]["base_chunk_size"])
            self._compress = int(config["ttl"]["chunk_compress_factor"])
            self._latent_dim = int(config["ttl"]["latent_dim"])
        except (KeyError, TypeError, ValueError) as error:
            raise _failed("model_config") from error
        self._indexer = indexer

    def _text_ids(self, text: str, language: str) -> np.ndarray:
        wrapped = f"<{language}>{normalize_text(text)}</{language}>"
        known = [
            self._indexer[ord(character)]
            for character in wrapped
            if ord(character) < len(self._indexer) and self._indexer[ord(character)] != -1
        ]
        return np.asarray([known], dtype=np.int64)

    def _chunk(
        self,
        text: str,
        language: str,
        style: Style,
        speed: float,
        rng: np.random.Generator,
        stop: Callable[[], bool],
    ) -> np.ndarray:
        ids = self._text_ids(text, language)
        if ids.shape[1] <= len(f"<{language}></{language}>"):
            raise _failed("empty_text")
        mask = np.ones((1, 1, ids.shape[1]), dtype=np.float32)

        def call(name: str, feed: dict[str, Any]) -> np.ndarray:
            if stop():
                raise Stopped
            return np.asarray(self._sessions[name].run(None, feed)[0])

        duration = call("duration", {"text_ids": ids, "style_dp": style.dp, "text_mask": mask})
        duration = duration / speed
        embedding = call(
            "text_encoder", {"text_ids": ids, "style_ttl": style.ttl, "text_mask": mask}
        )
        size = self._base_chunk * self._compress
        latent_len = max(1, math.ceil(float(duration.max()) * self.sample_rate / size))
        latent_mask = np.ones((1, 1, latent_len), dtype=np.float32)
        latent = rng.standard_normal((1, self._latent_dim * self._compress, latent_len)).astype(
            np.float32
        )
        total = np.asarray([TOTAL_STEPS], dtype=np.float32)
        for step in range(TOTAL_STEPS):
            latent = call(
                "vector_estimator",
                {
                    "noisy_latent": latent,
                    "text_emb": embedding,
                    "style_ttl": style.ttl,
                    "text_mask": mask,
                    "latent_mask": latent_mask,
                    "current_step": np.asarray([step], dtype=np.float32),
                    "total_step": total,
                },
            )
        wav = call("vocoder", {"latent": latent})
        return np.asarray(wav, dtype=np.float32).reshape(-1)

    def synthesize(
        self,
        text: str,
        language: str,
        style: Style,
        speed: float,
        seed: int,
        stop: Callable[[], bool],
    ) -> np.ndarray:
        """Mono float32 samples at ``sample_rate``; chunks are joined with a short silence."""
        rng = np.random.default_rng(seed)
        chunks = split_text(text, max(MIN_CHUNK_CHARS, MAX_CHUNK_CHARS[language]))
        if not chunks:
            raise _failed("empty_text")
        silence = np.zeros(int(SILENCE_S * self.sample_rate), dtype=np.float32)
        parts: list[np.ndarray] = []
        for index, chunk in enumerate(chunks):
            if index:
                parts.append(silence)
            parts.append(self._chunk(chunk, language, style, speed, rng, stop))
        return np.concatenate(parts)


def load_style(path: Path) -> Style:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        arrays = [
            np.asarray(raw[key]["data"], dtype=np.float32).reshape(*raw[key]["dims"])
            for key in ("style_ttl", "style_dp")
        ]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise _failed("voice_style") from error
    return Style(ttl=arrays[0], dp=arrays[1])


def load_pipeline(model_dir: Path, threads: int) -> Pipeline:
    """Open the model files of ``model_dir``; this is the only place that imports onnxruntime."""
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    sessions = {
        name: ort.InferenceSession(
            str(model_dir / relative), sess_options=options, providers=["CPUExecutionProvider"]
        )
        for name, relative in ONNX_FILES.items()
    }
    try:
        config = json.loads((model_dir / CONFIG_FILE).read_text(encoding="utf-8"))
        indexer = json.loads((model_dir / INDEXER_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise _failed("model_config") from error
    if not isinstance(indexer, list) or not indexer:
        raise _failed("model_config")
    return Pipeline(sessions, config, indexer)


def write_wav(path: Path, samples: np.ndarray, sample_rate: int) -> int:
    """Write mono PCM16 through a ``.part`` file; returns the frame count."""
    pcm = (np.clip(samples, -1.0, 1.0) * 32767.0).astype("<i2")
    part = Path(f"{path}.part")
    with wave.open(str(part), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(pcm.tobytes())
    os.replace(part, path)
    return int(pcm.shape[0])


# --- adapter ------------------------------------------------------------------------


class _Call:
    """One sentence on a helper thread: its result or error, and a stop flag."""

    def __init__(self, work: Callable[[Callable[[], bool]], Any]) -> None:
        self.stop = threading.Event()
        self.done = threading.Event()
        self.result: Any = None
        self.error: BaseException | None = None
        self._work = work
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self) -> None:
        try:
            self.result = self._work(self.stop.is_set)
        except BaseException as error:  # noqa: BLE001 - handed to the waiting caller
            self.error = error
        finally:
            self.done.set()


class SupertonicAdapter:
    def __init__(
        self,
        *,
        model_dir: Path,
        model_files: Mapping[str, int],
        model_revision: str,
        runtime_digest: str,
        threads: int,
        loader: Callable[[Path, int], Pipeline] = load_pipeline,
        load_timeout_s: float = LOAD_TIMEOUT_S,
        sentence_floor_s: float = SENTENCE_TIMEOUT_FLOOR_S,
        sentence_factor: float = SENTENCE_TIMEOUT_FACTOR,
    ) -> None:
        if threads < 1:
            raise ValueError("threads must be positive")
        self._model_dir = model_dir
        self._model_files = dict(model_files)
        self._model_revision = model_revision
        self._runtime_digest = runtime_digest
        self._threads = threads
        self._loader = loader
        self._load_timeout_s = load_timeout_s
        self._sentence_floor_s = sentence_floor_s
        self._sentence_factor = sentence_factor
        self._pipeline: Pipeline | None = None
        self._styles: dict[str, Style] = {}
        self._lock = threading.Lock()
        self._closed = False

    def info(self) -> TtsEngineInfo:
        return TtsEngineInfo(
            engine_id=ENGINE_ID,
            runtime_digest=self._runtime_digest,
            sample_rate=SAMPLE_RATE,
            languages=LANGUAGES,
        )

    def ready(self) -> list[str]:
        for name, size in self._model_files.items():
            path = self._model_dir / name
            if not path.is_file() or path.stat().st_size != size:
                return [MODEL_ITEM]
        return []

    def sentence_timeout_s(self, text: str, language: str) -> float:
        expected_s = self._sentence_factor * expected_ms(text, language) / 1000
        return max(self._sentence_floor_s, expected_s)

    def synthesize(
        self,
        text: str,
        language: str,
        voice: VoiceManifest,
        *,
        out_dir: Path,
        cancel: CancelToken,
    ) -> SynthResult:
        cancel.raise_if_set()
        self._check(text, language, voice)
        missing = self.ready()
        if missing:
            raise AppError("tts_not_ready", detail={"engine": ENGINE_ID, "missing": missing})
        out_dir.mkdir(parents=True, exist_ok=True)
        out = out_dir / f"{uuid.uuid4().hex}.wav"
        try:
            with self._lock:
                if self._closed:
                    raise _failed("closed")
                started = time.monotonic()
                timeout_s = self.sentence_timeout_s(text, language)
                if self._pipeline is None:
                    timeout_s += self._load_timeout_s
                call = _Call(lambda stop: self._render(text, language, voice, out, stop))
                frames = self._wait(call, started + timeout_s, cancel)
                logger.info(
                    "tts sentence done in %.1fs (limit %.0fs)",
                    time.monotonic() - started,
                    timeout_s,
                )
        except BaseException:
            out.unlink(missing_ok=True)
            Path(f"{out}.part").unlink(missing_ok=True)
            raise
        return SynthResult(wav_path=out, duration_ms=max(1, frames * 1000 // SAMPLE_RATE))

    def close(self) -> None:
        with self._lock:
            self._closed = True
            self._pipeline = None
            self._styles.clear()

    # --- request checks -------------------------------------------------------

    def _check(self, text: str, language: str, voice: VoiceManifest) -> None:
        if voice.engine_id != ENGINE_ID:
            raise _failed("voice_engine", voice_engine=voice.engine_id)
        if voice.model is not None and (
            voice.model.runtime_item != MODEL_ITEM or voice.model.revision != self._model_revision
        ):
            raise _failed("voice_model")
        if language not in LANGUAGES or language not in [value.value for value in voice.languages]:
            raise _failed("language", language=language)
        if not STYLE_NAME.match(voice.speaker):
            raise _failed("voice_style")
        if not text.strip():
            raise _failed("empty_text")

    # --- work -----------------------------------------------------------------

    def _render(
        self,
        text: str,
        language: str,
        voice: VoiceManifest,
        out: Path,
        stop: Callable[[], bool],
    ) -> int:
        """Runs on the helper thread: load once, synthesize, write the WAV."""
        pipeline = self._pipeline
        if pipeline is None:
            try:
                pipeline = self._loader(self._model_dir, self._threads)
            except AppError:
                raise
            except Exception as error:
                raise _failed("model_load", error=type(error).__name__) from error
            if pipeline.sample_rate != SAMPLE_RATE:
                raise _failed("sample_rate", rate=pipeline.sample_rate)
            self._pipeline = pipeline
        style = self._styles.get(voice.speaker)
        if style is None:
            style = load_style(self._model_dir / STYLE_DIR / f"{voice.speaker}.json")
            self._styles[voice.speaker] = style
        try:
            samples = pipeline.synthesize(
                text, language, style, voice.settings.speed, voice.settings.seed, stop
            )
        except Stopped:
            return 0
        except AppError:
            raise
        except Exception as error:
            raise _failed("synth_failed", error=type(error).__name__) from error
        if stop():
            return 0
        if samples.size == 0 or not np.isfinite(samples).all():
            raise _failed("wav_empty" if samples.size == 0 else "wav_invalid")
        return write_wav(out, samples, SAMPLE_RATE)

    def _wait(self, call: _Call, deadline: float, cancel: CancelToken) -> int:
        """The frame count of the finished sentence; a cancel or the deadline stops the helper."""
        while not call.done.wait(POLL_S):
            if cancel.is_set():
                call.stop.set()
                cancel.raise_if_set()
                raise Cancelled("cancelled")
            if time.monotonic() >= deadline:
                call.stop.set()
                raise AppError("tts_timeout", detail={"engine": ENGINE_ID, "stage": "synthesize"})
        if call.error is not None:
            if isinstance(call.error, (AppError, Cancelled)):
                raise call.error
            raise _failed("synth_failed", error=type(call.error).__name__) from call.error
        frames = int(call.result)
        if frames <= 0:
            raise _failed("wav_empty")
        return frames


def _runtime_item(settings: AppSettings, item_id: str) -> dict[str, Any]:
    items = getattr(getattr(settings, "runtime", None), "items", None) or []
    for item in items:
        value = item.model_dump(mode="python") if hasattr(item, "model_dump") else dict(item)
        if value["id"] == item_id:
            return value
    raise RuntimeError(f"the runtime lock has no {item_id} item")


def _version(name: str) -> str:
    try:
        return metadata.version(name)
    except metadata.PackageNotFoundError:
        return "missing"


def create(settings: AppSettings) -> SupertonicAdapter:
    """The adapter for the model the runtime lock pins."""
    model = _runtime_item(settings, MODEL_ITEM)
    threads = default_threads()
    implementation = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    digest = canonical_digest(
        {
            "engine": ENGINE_ID,
            "revision": ENGINE_REVISION,
            "model": {
                "id": model["id"],
                "version": model["version"],
                "revision": model["revision"],
                "files": [[entry["file"], entry["sha256"]] for entry in model["files"]],
            },
            "steps": TOTAL_STEPS,
            "onnxruntime": _version("onnxruntime"),
            "numpy": _version("numpy"),
            "implementation": implementation,
        }
    )
    return SupertonicAdapter(
        model_dir=settings.model_dir / model["install_path"],
        model_files={entry["file"]: entry["bytes"] for entry in model["files"]},
        model_revision=model["revision"],
        runtime_digest=digest,
        threads=threads,
    )
