"""``vision.ask``: story roles are app-owned ids, checked apart from the other fields."""

from __future__ import annotations

import io
import json
import time
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from app.llm.common import ResolvedRoute
from app.llm.providers.fixture.adapter import FixtureLlm
from app.llm.providers.openai_compat.adapter import _request_payload
from app.ports import LlmPart, LlmRequest, LlmTask
from app.services.reference import vision
from app.services.reference.vision import STORY_ROLES, ReferenceValues, ask
from tests.reference import vision_recording as recording
from tests.reference.support import Context, ScriptedLlm

BASE: dict[str, Any] = {"layout": "dialog_stage", "humor": "light", "palette": ["#ff0000"]}
ROLE_IDS = list(STORY_ROLES)


def _ask(llm: Any, *, allowed: dict[str, list[str]] | None = None) -> ReferenceValues:
    ctx = Context(job_dir=Path("."), deadline=time.monotonic() + 60)
    return ask(
        llm,
        frames=recording.synthetic_frames()[:1],
        transcript="synthetic transcript",
        allowed=allowed or recording.ALLOWED,
        ctx=ctx,  # type: ignore[arg-type]
    )


def test_20_role_table_has_the_seventeen_app_owned_names() -> None:
    assert ROLE_IDS == [
        "question", "hook", "belief", "twist", "problem", "cause", "reason", "example",
        "evidence", "compare", "steps", "result", "warning", "story", "widen", "summary",
        "action",
    ]
    assert STORY_ROLES["twist"].ko == "뒤집기" and STORY_ROLES["twist"].en == "Twist"
    assert STORY_ROLES["action"].ko == "행동 제안"
    assert STORY_ROLES["action"].en == "Call to action"


def test_20_request_lists_every_role_id_and_leaves_the_role_schema_loose() -> None:
    llm = ScriptedLlm(BASE)
    _ask(llm, allowed={**recording.ALLOWED, "story_roles": ["caller_list"]})

    (request,) = llm.requests
    data = json.loads(request.parts[-1].text or "")
    assert data["allowed"]["story_roles"] == ROLE_IDS
    assert request.output_schema is not None
    assert request.output_schema["properties"]["story_roles"] == vision.OPEN_ROLES_SCHEMA
    box = request.output_schema["$defs"]["CaptionBoxDescription"]["properties"]
    assert "enum" not in box["shape"] and "enum" not in box["opacity"]
    assert "allowed.story_roles" in request.system


def test_20_provider_request_has_no_strict_response_schema() -> None:
    llm = ScriptedLlm(BASE)
    _ask(llm)
    (request,) = llm.requests
    route = ResolvedRoute("synthetic", "low", 60.0, 0)

    payload = _request_payload(request, route)
    assert "response_format" not in payload
    assert '"story_roles":{"anyOf"' in payload["messages"][0]["content"]
    other = LlmRequest(
        task=LlmTask.draft, route="draft", system="s", parts=[LlmPart(kind="text", text="t")],
        output_schema={"type": "object"}, max_output_tokens=10,
    )
    assert _request_payload(other, route)["response_format"]["json_schema"]["strict"] is True


@pytest.mark.parametrize(
    "roles",
    [
        ["question", "belief", "twist", "reason", "widen"],
        ["question", "summary"],
        ["hook", "problem", "cause", "example", "result", "action"],
        ["example", "example", "summary"],
    ],
)
def test_20_valid_role_lists_pass_in_order(roles: list[str]) -> None:
    llm = ScriptedLlm({**BASE, "story_roles": roles})

    values = _ask(llm)

    assert values.story_roles == roles
    assert len(llm.requests) == 1


@pytest.mark.parametrize(
    "roles",
    [
        ["커피는 진하게 마셔야 한다고요?", "사실은 반대예요.", "물 온도가 맛을 바꿔요."],
        ["question", "belief", "no_such_role"],
        ["Question", "Belief"],
        ["question", "belief", "twist", "reason", "widen", "summary", "action"],
        ["question"],
        [],
        "question",
        {"question": "belief"},
        ["question", 2],
        ["question", None],
        [["question"], ["belief"]],
        7,
        True,
    ],
)
def test_20_a_bad_role_list_is_dropped_and_the_rest_is_kept(roles: Any) -> None:
    llm = ScriptedLlm({**BASE, "story_roles": roles})

    values = _ask(llm)

    assert values.story_roles is None
    assert values.layout == "dialog_stage" and values.humor is not None
    assert values.palette == ["#ff0000"]
    assert len(llm.requests) == 1


def test_20_a_missing_or_null_role_list_is_none() -> None:
    assert _ask(ScriptedLlm(BASE)).story_roles is None
    assert _ask(ScriptedLlm({**BASE, "story_roles": None})).story_roles is None


def test_20_a_bad_role_list_asks_for_no_repair_but_a_bad_field_still_does() -> None:
    llm = ScriptedLlm({**BASE, "story_roles": ["x", "y"], "humor": "loud"}, {**BASE})

    values = _ask(llm)

    assert len(llm.requests) == 2
    assert values.story_roles is None and values.layout == "dialog_stage"


def test_20_roles_come_from_the_answer_that_passes_after_a_repair() -> None:
    roles = ["question", "belief", "twist"]
    llm = ScriptedLlm(
        {**BASE, "story_roles": ["question"], "humor": "loud"},
        {**BASE, "story_roles": roles},
    )

    assert _ask(llm).story_roles == roles


def test_20_role_list_and_box_are_judged_separately() -> None:
    answer = {**BASE, "story_roles": ["question", "summary"], "caption_box": {"shape": "oops"}}
    llm = ScriptedLlm(answer, answer)

    values = _ask(llm)

    assert values.story_roles == ["question", "summary"]
    assert values.caption_box is None and values.layout == "dialog_stage"


def test_20_reference_values_has_no_role_limits_of_its_own() -> None:
    schema = ReferenceValues.model_json_schema()
    assert "maxItems" not in json.dumps(schema["properties"]["story_roles"])


def test_20_synthetic_recording_is_what_the_generator_writes() -> None:
    digest, payload = recording.build_recording()
    (path,) = recording.RECORDING_ROOT.glob("*.json")

    assert path.name == f"{digest}.json", "rebuild with: python -m tests.reference.vision_recording"
    assert path.read_text(encoding="utf-8") == (
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    )


def test_20_synthetic_recording_replays_through_the_fixture_adapter() -> None:
    llm = FixtureLlm(recording.RECORDING_ROOT.parent)
    ctx = Context(job_dir=Path("."), deadline=time.monotonic() + 60)

    values = ask(
        llm,
        frames=recording.synthetic_frames(),
        transcript=recording.TRANSCRIPT,
        allowed=recording.ALLOWED,
        ctx=ctx,  # type: ignore[arg-type]
    )

    assert values.story_roles == recording.ANSWER["story_roles"]
    assert values.story_structure is None and values.layout == "dialog_stage"
    assert values.register_value is not None and values.register_value.value == "friendly"
    assert values.palette == recording.ANSWER["palette"]
    assert values.subject_frames == [1]
    assert len(ctx.usages) == 1


def test_20_synthetic_frames_are_valid_and_fixed() -> None:
    frames = recording.synthetic_frames()
    assert frames == recording.synthetic_frames() and len(set(frames)) == len(frames)
    for frame, color in zip(frames, recording.FRAME_COLORS, strict=True):
        with Image.open(io.BytesIO(frame)) as image:
            image.load()
            assert image.size == (8, 8) and image.getpixel((3, 3)) == color


def test_20_prompt_version_is_five() -> None:
    text = (vision.PROMPT_ROOT / vision.ROUTE / "prompt.md").read_text(encoding="utf-8")
    assert "\nversion: 5\n" in text


def test_20_request_schema_transforms_for_the_anthropic_structured_output() -> None:
    import anthropic
    from jsonschema import Draft202012Validator

    from tests.llm.test_anthropic_schemas import _assert_strict_schema

    llm = ScriptedLlm(BASE)
    _ask(llm)
    (request,) = llm.requests
    assert request.output_schema is not None

    schema = anthropic.transform_schema(request.output_schema)

    Draft202012Validator.check_schema(schema)
    _assert_strict_schema(schema, "reference_vision_request")
    assert schema["properties"]["story_roles"]["anyOf"]
