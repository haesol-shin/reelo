"""A story a reference video filled becomes the script's scene stages."""

from __future__ import annotations

from itertools import groupby

from test_patch import FakeContext, RecordingLlm

from app.plugins.registry import Registry
from app.schemas.change import SetScriptOp
from app.schemas.common import Origin
from app.services.project import state
from app.services.reference.values import build
from app.services.reference.vision import ReferenceValues
from app.services.story.script import write_script
from tests.reference.support import draft_video

ROLES = ["question", "belief", "twist", "reason", "widen"]


def test_3_reference_story_beats_order_the_script_scenes() -> None:
    catalog = Registry()
    catalog.load()
    video = draft_video()
    raw = video.model_dump(mode="json", by_alias=True)
    raw["settings"]["format"]["scene_count"] = 5
    video = type(video).model_validate(raw)
    built = build(video, ReferenceValues(story_roles=ROLES), 5, catalog)
    video = state.apply(video, built.ops, Origin.reference).video
    beats = video.settings.format.story_beats
    assert beats is not None and [beat.beat_id for beat in beats] == [f"b{i}" for i in range(1, 6)]

    script = {
        "title": "종이비행기",
        "beats": [
            {"beat_id": beat.beat_id, "lines": [
                {"display_text": "한 줄이에요.", "speech_text": "한 줄이에요."},
            ]}
            for beat in beats
        ],
    }
    split = {"scenes": [
        {"beat_id": beat.beat_id, "beat_label": "모델 이름", "line_indices": [index]}
        for index, beat in enumerate(beats)
    ]}
    ops = write_script(
        video, llm=RecordingLlm(script, split), catalog=catalog, ctx=FakeContext()
    )
    op = ops[0]
    assert isinstance(op, SetScriptOp)
    stages = [key for key, _ in groupby(scene.beat_id for scene in op.scenes)]
    assert stages == [beat.beat_id for beat in beats]
    assert [scene.beat_label for scene in op.scenes] == [beat.label for beat in beats]
