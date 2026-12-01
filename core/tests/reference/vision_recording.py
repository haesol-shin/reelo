"""The synthetic ``reference_vision`` recording, built from the real request path.

``python -m tests.reference.vision_recording`` (run in ``core/``) rewrites the recording
under ``fixtures/llm/reference_vision``. The request is the one ``vision.ask`` really sends
for fixed synthetic frames and text, so a change to the prompt, the output schema or the
token limit changes the digest and the stored file must be rebuilt by this command.
The frames are rebuilt byte for byte, so the stored digests can be turned back into PNG parts.
"""

from __future__ import annotations

import hashlib
import json
import struct
import time
import zlib
from pathlib import Path
from typing import Any

from app.llm.providers.fixture.adapter import request_digest
from app.ports import LlmRequest, LlmResult
from app.services.reference import vision
from tests.reference.support import Context, usage

REPO = Path(__file__).resolve().parents[3]
RECORDING_ROOT = REPO / "fixtures" / "llm" / "reference_vision"

FRAME_COLORS = ((200, 40, 40), (40, 200, 40), (40, 40, 200), (230, 230, 40))
TRANSCRIPT = (
    "커피는 무조건 진하게 마셔야 한다고요? 사실은 반대예요.\n"
    "물 온도가 맛을 바꾸기 때문이에요."
)
ALLOWED = {
    "story_structures": ["numbered_three", "hypothetical", "single_analogy"],
    "layouts": ["fixed_stage", "dialog_stage", "full_stage"],
}
ANSWER: dict[str, Any] = {
    "story_structure": None,
    "story_roles": ["question", "belief", "twist", "reason", "widen"],
    "layout": "dialog_stage",
    "character_role": "presenter",
    "register": "friendly",
    "humor": "none",
    "progress_mode": "none",
    "caption_mode": "phrase",
    "caption_place": None,
    "caption_box": None,
    "bgm_mood": None,
    "palette": ["#c82828", "#28c828"],
    "subject_frames": [1],
}


def _chunk(kind: bytes, body: bytes) -> bytes:
    return (
        struct.pack(">I", len(body)) + kind + body
        + struct.pack(">I", zlib.crc32(kind + body))
    )


def synthetic_png(color: tuple[int, int, int], size: int = 8) -> bytes:
    """A solid square PNG. The deflate stream is stored, not compressed, so the bytes do
    not depend on the zlib build."""
    raw = b"".join(b"\x00" + bytes(color) * size for _ in range(size))
    stored = bytearray(b"\x78\x01")
    for start in range(0, len(raw), 65535):
        block = raw[start : start + 65535]
        final = start + 65535 >= len(raw)
        stored += bytes([int(final)]) + struct.pack("<HH", len(block), len(block) ^ 0xFFFF)
        stored += block
    stored += struct.pack(">I", zlib.adler32(raw))
    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", header)
        + _chunk(b"IDAT", bytes(stored)) + _chunk(b"IEND", b"")
    )


def synthetic_frames() -> list[bytes]:
    return [synthetic_png(color) for color in FRAME_COLORS]


class _Capture:
    """Answers with the recorded answer and keeps the request ``ask`` built."""

    def __init__(self) -> None:
        self.request: LlmRequest | None = None

    def complete(self, req: LlmRequest, **_: Any) -> LlmResult:
        self.request = req
        return LlmResult(
            text=json.dumps(ANSWER, ensure_ascii=False), parsed=dict(ANSWER), usage=usage()
        )

    def auth_state(self, owner_id: str) -> str:
        return "ok"


def build_request() -> LlmRequest:
    capture = _Capture()
    ctx = Context(job_dir=REPO, deadline=time.monotonic() + 60)
    vision.ask(
        capture,  # type: ignore[arg-type]
        frames=synthetic_frames(),
        transcript=TRANSCRIPT,
        allowed=ALLOWED,
        ctx=ctx,  # type: ignore[arg-type]
    )
    assert capture.request is not None
    return capture.request


def build_recording() -> tuple[str, dict[str, Any]]:
    """The digest that names the file and the file's content."""
    request = build_request()
    parts: list[dict[str, str]] = [
        {"kind": "png", "png_sha256": hashlib.sha256(part.png).hexdigest()}
        if part.png is not None
        else {"kind": part.kind, "text": part.text or ""}
        for part in request.parts
    ]
    payload = {
        "task": request.task.value,
        "request": {
            "task": request.task.value,
            "route": request.route,
            "system": request.system,
            "parts": parts,
            "output_schema": request.output_schema,
            "max_output_tokens": request.max_output_tokens,
        },
        "text": json.dumps(ANSWER, ensure_ascii=False),
        "parsed": ANSWER,
    }
    return request_digest(request), payload


def write_recording(root: Path = RECORDING_ROOT) -> Path:
    digest, payload = build_recording()
    root.mkdir(parents=True, exist_ok=True)
    for stale in root.glob("*.json"):
        stale.unlink()
    path = root / f"{digest}.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


if __name__ == "__main__":
    print(write_recording())
