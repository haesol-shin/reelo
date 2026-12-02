#!/usr/bin/env python3
"""Synthesize the comparison script with Supertonic 3 through ONNX Runtime.

The four ONNX graphs (duration predictor, text encoder, vector estimator,
vocoder) are run directly: unicode indexing of the normalised text, one
duration prediction, one text encoding, eight vector estimator steps from
seeded noise, then the vocoder. The shared harness in ``probes/tts/common/``
measures cold start, first WAV, RTF and peak RSS. Engine failures are written
to ``result.json``; this script still exits 0 for them.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any
from unicodedata import normalize

import numpy as np
import soundfile as sf

COMMON = Path(__file__).resolve().parents[1] / "common"
sys.path.insert(0, str(COMMON))

from harness import main  # noqa: E402

CANDIDATE = "supertonic-3"
MODEL = json.loads(
    (Path(__file__).resolve().with_name("models.json")).read_text(encoding="utf-8")
)["models"][0]
PACKAGES = ("onnxruntime", "numpy", "soundfile", "huggingface-hub", "psutil")

VOICE = "M1"
SPEAKERS = {"ko": VOICE, "en": VOICE}
TOTAL_STEPS = 8
SPEED = 1.05
SEED = 0
MAX_CHUNK = {"ko": 120, "en": 300}
SILENCE_S = 0.3

_EMOJI = re.compile(
    "[\U0001f600-\U0001f64f\U0001f300-\U0001f5ff\U0001f680-\U0001f6ff"
    "\U0001f700-\U0001f77f\U0001f780-\U0001f7ff\U0001f800-\U0001f8ff"
    "\U0001f900-\U0001f9ff\U0001fa00-\U0001fa6f\U0001fa70-\U0001faff"
    "\u2600-\u26ff\u2700-\u27bf\U0001f1e6-\U0001f1ff]+"
)
_SYMBOLS = {
    "\u2013": "-", "\u2011": "-", "\u2014": "-", "\u00af": " ", "_": " ",
    "\u201c": '"', "\u201d": '"', "\u2018": "'", "\u2019": "'", "\u00b4": "'",
    "`": "'", "[": " ", "]": " ", "|": " ", "/": " ", "#": " ",
    "\u2192": " ", "\u2190": " ",
}  # fmt: skip
_DECORATION = re.compile(r"[\u2665\u2606\u2661\u00a9\\]")
_SPACE_BEFORE = [(re.compile(f" {re.escape(mark)}"), mark) for mark in ",.!?;:'"]
_DUPLICATE_QUOTES = re.compile(r"([\"'`])\1+")
_WHITESPACE = re.compile(r"\s+")
_ENDING = re.compile(r"[.!?;:,'\")\]}\u2026\u3002\u300d\u300f\u3011\u3009\u300b\u203a\u00bb]$")
_ABBREVIATIONS = ("Mr.", "Mrs.", "Ms.", "Dr.", "Prof.", "Sr.", "Jr.", "Ph.D.", "etc.",
                  "e.g.", "i.e.", "vs.", "Inc.", "Ltd.", "Co.", "Corp.", "St.", "Ave.", "Blvd.")  # fmt: skip
_SENTENCE_END = re.compile(
    "".join(f"(?<!{re.escape(item)})" for item in _ABBREVIATIONS)
    + r"(?<!\b[A-Z]\.)(?<=[.!?])\s+"
)


def normalise(text: str, language: str) -> str:
    text = normalize("NFKD", text)
    text = _EMOJI.sub("", text)
    for old, new in _SYMBOLS.items():
        text = text.replace(old, new)
    text = _DECORATION.sub("", text)
    text = text.replace("@", " at ").replace("e.g.,", "for example, ").replace("i.e.,", "that is, ")
    for pattern, new in _SPACE_BEFORE:
        text = pattern.sub(new, text)
    text = _DUPLICATE_QUOTES.sub(r"\1", text)
    text = _WHITESPACE.sub(" ", text).strip()
    if not _ENDING.search(text):
        text += "."
    return f"<{language}>{text}</{language}>"


def chunk_text(text: str, max_len: int) -> list[str]:
    chunks: list[str] = []
    for paragraph in (p.strip() for p in re.split(r"\n\s*\n+", text.strip())):
        current = ""
        for sentence in (s.strip() for s in _SENTENCE_END.split(paragraph)):
            if not sentence:
                continue
            if len(current) + len(sentence) + 1 <= max_len:
                current += (" " if current else "") + sentence
            else:
                if current:
                    chunks.append(current)
                current = sentence
        if current:
            chunks.append(current)
    return chunks


def length_mask(lengths: np.ndarray, max_len: int) -> np.ndarray:
    ids = np.arange(max_len)
    return (ids < lengths[:, None]).astype(np.float32).reshape(-1, 1, max_len)


class SupertonicEngine:
    candidate = CANDIDATE
    speakers = SPEAKERS
    notes: dict[str, Any] = {}

    def __init__(self, threads: int) -> None:
        self.threads = max(1, int(threads))
        self.model_path = (
            Path(os.environ.get("PROBE_MODELS_DIR", ".local/probe/models")) / MODEL["local_dir"]
        )
        self.sessions: dict[str, Any] = {}
        self.indexer: list[int] = []
        self.cfg: dict[str, Any] = {}
        self.style: dict[str, np.ndarray] = {}
        self.rng = np.random.default_rng(SEED)
        self.notes = {
            "backend": "onnxruntime",
            "model_id": MODEL["repo_id"],
            "revision": MODEL["revision"],
            "device": "cpu",
            "dtype": "float32",
            "voice": VOICE,
            "total_steps": TOTAL_STEPS,
            "speed": SPEED,
            "seed": SEED,
            "text_normalizer": "reference unicode normalisation with language tags",
            "speaker_note": "one voice style for both languages",
        }

    def load(self) -> None:
        import onnxruntime as ort

        if not self.model_path.is_dir():
            raise FileNotFoundError(f"model snapshot missing: {self.model_path}")
        for entry in MODEL["files"]:
            path = self.model_path / entry["path"]
            if not path.is_file() or path.stat().st_size != entry["bytes"]:
                raise FileNotFoundError(f"model file missing or wrong size: {path}")
        options = ort.SessionOptions()
        options.intra_op_num_threads = self.threads
        options.inter_op_num_threads = 1
        providers = ["CPUExecutionProvider"]
        for key, name in (
            ("dp", "duration_predictor"),
            ("enc", "text_encoder"),
            ("est", "vector_estimator"),
            ("voc", "vocoder"),
        ):
            self.sessions[key] = ort.InferenceSession(
                str(self.model_path / "onnx" / f"{name}.onnx"), options, providers=providers
            )
        self.cfg = json.loads((self.model_path / "onnx/tts.json").read_text(encoding="utf-8"))
        self.indexer = json.loads(
            (self.model_path / "onnx/unicode_indexer.json").read_text(encoding="utf-8")
        )
        voice = json.loads(
            (self.model_path / f"voice_styles/{VOICE}.json").read_text(encoding="utf-8")
        )
        for key in ("style_ttl", "style_dp"):
            part = voice[key]
            self.style[key] = np.array(part["data"], dtype=np.float32).reshape(*part["dims"])

    def _chunk(self, text: str, language: str) -> tuple[np.ndarray, float]:
        ids_text = normalise(text, language)
        ids = np.array([[self.indexer[ord(char)] for char in ids_text]], dtype=np.int64)
        if (ids < 0).any():
            raise ValueError(f"unsupported character in text: {ids_text!r}")
        mask = length_mask(np.array([ids.shape[1]], dtype=np.int64), ids.shape[1])
        run = {key: session.run for key, session in self.sessions.items()}
        duration = run["dp"](
            None, {"text_ids": ids, "style_dp": self.style["style_dp"], "text_mask": mask}
        )[0] / SPEED
        text_emb = run["enc"](
            None, {"text_ids": ids, "style_ttl": self.style["style_ttl"], "text_mask": mask}
        )[0]
        rate = int(self.cfg["ae"]["sample_rate"])
        chunk_size = int(self.cfg["ae"]["base_chunk_size"]) * int(
            self.cfg["ttl"]["chunk_compress_factor"]
        )
        latent_dim = int(self.cfg["ttl"]["latent_dim"]) * int(
            self.cfg["ttl"]["chunk_compress_factor"]
        )
        samples = int(duration[0] * rate)
        latent_len = (int(duration.max() * rate) + chunk_size - 1) // chunk_size
        latent_mask = length_mask(
            np.array([(samples + chunk_size - 1) // chunk_size], dtype=np.int64), latent_len
        )
        latent = self.rng.standard_normal((1, latent_dim, latent_len)).astype(np.float32)
        latent *= latent_mask
        total = np.array([TOTAL_STEPS], dtype=np.float32)
        for step in range(TOTAL_STEPS):
            latent = run["est"](
                None,
                {
                    "noisy_latent": latent,
                    "text_emb": text_emb,
                    "style_ttl": self.style["style_ttl"],
                    "text_mask": mask,
                    "latent_mask": latent_mask,
                    "current_step": np.array([step], dtype=np.float32),
                    "total_step": total,
                },
            )[0]
        wav = run["voc"](None, {"latent": latent})[0][0]
        return wav[:samples].astype(np.float32), float(duration[0])

    def synthesize(self, text: str, language: str, wav_path: Path) -> dict[str, Any] | None:
        if not self.sessions:
            raise RuntimeError("engine is not loaded")
        if language not in SPEAKERS:
            raise ValueError(f"unsupported language: {language}")
        rate = int(self.cfg["ae"]["sample_rate"])
        silence = np.zeros(int(SILENCE_S * rate), dtype=np.float32)
        parts: list[np.ndarray] = []
        for piece in chunk_text(text, MAX_CHUNK[language]):
            if parts:
                parts.append(silence)
            parts.append(self._chunk(piece, language)[0])
        if not parts:
            raise RuntimeError("text has no speakable content")
        sf.write(str(wav_path), np.concatenate(parts), rate, subtype="PCM_16")
        return {"sample_rate": rate, "chunks": (len(parts) + 1) // 2}

    def close(self) -> None:
        self.sessions = {}


def factory(threads: int) -> SupertonicEngine:
    return SupertonicEngine(threads)


if __name__ == "__main__":
    sys.exit(main(factory, PACKAGES))
