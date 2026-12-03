"""Scene data fills visuals from the allowed catalog ids only."""

from __future__ import annotations

import json
import time
import uuid
from pathlib import Path
from typing import Any

import pytest

from app.jobs import CancelFlag, LocalJobContext
from app.plugins.registry import Registry
from app.ports import AppError, LlmRequest, LlmResult
from app.schemas.common import CharacterRole
from app.schemas.job import Stage, Usage
from app.schemas.scene import SceneVisual
from app.schemas.settings import ProgressMode
from app.schemas.video import Material, Video
from app.services.story.scene_data import plan_scene_data

REPO_ROOT = Path(__file__).resolve().parents[3]
FIXTURE = REPO_ROOT / "fixtures" / "contracts" / "valid" / "video_ko_draft_no_visual.json"
MATERIAL_ID = "m_0nzvrzf0tp9wba44f6yvh6nzpr"
_CROCKFORD32 = "0123456789abcdefghjkmnpqrstvwxyz"


class ScriptedLlm:
    """Replays recorded responses in order and keeps every request."""

    def __init__(self, *responses: dict[str, Any]) -> None:
        self.responses = list(responses)
        self.requests: list[LlmRequest] = []

    def complete(
        self, req: LlmRequest, *, owner_id: str, cancel: Any, deadline: float,
        on_request: Any = None,
    ) -> LlmResult:
        self.requests.append(req)
        payload = self.responses.pop(0)
        return LlmResult(
            text=json.dumps(payload, ensure_ascii=False),
            parsed=payload,
            usage=Usage(
                stage=Stage.llm_scene_data,
                provider="scripted",
                model="scripted",
                effort=None,
                input_tokens=None,
                output_tokens=None,
                cache_read_tokens=None,
                cache_write_tokens=None,
                wall_ms=0,
                retries=0,
            ),
        )

    def auth_state(self, owner_id: str) -> str:
        return "ok"


@pytest.fixture
def ctx(tmp_path: Path) -> LocalJobContext:
    return LocalJobContext(
        cancel_token=CancelFlag(), deadline=time.monotonic() + 60, job_dir=tmp_path
    )


def _video(
    *,
    sfx_enabled: bool = True,
    character_role: CharacterRole | None = None,
    material_ids: tuple[str, ...] = (),
    progress_mode: ProgressMode | None = None,
) -> Video:
    video = Video.model_validate(json.loads(FIXTURE.read_text(encoding="utf-8")))
    settings = video.settings
    audio = settings.audio.model_copy(update={"sfx_enabled": sfx_enabled})
    fmt = settings.format
    if character_role is not None:
        fmt = fmt.model_copy(update={"character_role": character_role})
    if progress_mode is not None:
        fmt = fmt.model_copy(update={"progress_mode": progress_mode})
    settings = settings.model_copy(update={"audio": audio, "format": fmt})
    material = [Material(id=item, text="물은 90도에서 우린다") for item in material_ids]
    return video.model_copy(update={"settings": settings, "material": material})


def _response(scene_id: str, **overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "scene_id": scene_id,
        "background_id": "bg_village",
        "expression_id": "expr_happy",
        "pose_id": "pose_idle",
        "shot": "wide",
        "anchor": "left",
        "motion": "none",
        "elements": [],
    }
    payload.update(overrides)
    return payload


def _asset(value: str, anchor: str = "right") -> dict[str, Any]:
    return {"kind": "asset", "value": value, "anchor": anchor, "reveal_line_id": None}


KING = _asset("npc_king")
EMOTE = _asset("emote_question", "top")


def _visual(op: Any) -> SceneVisual:
    return SceneVisual.model_validate(op.value)


def test_19_scene_data_fills_only_the_requested_scenes(ctx: LocalJobContext) -> None:
    video = _video(sfx_enabled=False, material_ids=(MATERIAL_ID,))
    first, _, last = video.scene_order
    llm = ScriptedLlm(
        _response(first, background_id="bg_stars"), _response(last)
    )

    ops = plan_scene_data(video, [last, first], llm=llm, catalog=Registry(), ctx=ctx)

    assert [op.path for op in ops] == [
        f"/scenes/{first}/visual",
        f"/scenes/{last}/visual",
    ]
    assert _visual(ops[0]).background_id == "bg_stars"
    assert _visual(ops[1]).background_id == "bg_village"
    initial, next_scene = llm.requests
    assert (initial.system, initial.output_schema) == (next_scene.system, next_scene.output_schema)
    common, first_scene = initial.parts
    assert common == next_scene.parts[0]
    shared_data = json.loads(common.text)
    assert shared_data["allowed"]["materials"] == [MATERIAL_ID]
    assert shared_data["materials"][0]["id"] == MATERIAL_ID
    assert "scene" not in shared_data
    assert json.loads(first_scene.text)["scene"]["id"] == first
    assert json.loads(next_scene.parts[1].text)["scene"]["id"] == last


def test_19_scene_data_repairs_once_when_a_catalog_id_is_outside_the_list(
    ctx: LocalJobContext,
) -> None:
    video = _video()
    scene_id = video.scene_order[0]
    llm = ScriptedLlm(
        _response(scene_id, background_id="bg_moon"), _response(scene_id)
    )

    ops = plan_scene_data(video, [scene_id], llm=llm, catalog=Registry(), ctx=ctx)

    assert len(llm.requests) == 2
    repair = json.loads(llm.requests[1].parts[-1].text)
    assert repair["repair"]["problems"]
    assert _visual(ops[0]).background_id == "bg_village"


def test_19_scene_data_fails_with_llm_invalid_output_after_one_repair(
    ctx: LocalJobContext,
) -> None:
    video = _video()
    scene_id = video.scene_order[0]
    llm = ScriptedLlm(
        _response(scene_id, background_id="bg_moon"),
        _response(scene_id, pose_id="pose_run"),
    )

    with pytest.raises(AppError) as raised:
        plan_scene_data(video, [scene_id], llm=llm, catalog=Registry(), ctx=ctx)

    assert raised.value.code == "llm_invalid_output"
    assert len(llm.requests) == 2


def test_19_scene_data_keeps_sfx_empty_without_a_scene_request(
    ctx: LocalJobContext,
) -> None:
    video = _video(sfx_enabled=True)
    scene = video.scenes[video.scene_order[0]]
    llm = ScriptedLlm(_response(scene.id))

    ops = plan_scene_data(video, [scene.id], llm=llm, catalog=Registry(), ctx=ctx)

    data = json.loads(llm.requests[0].parts[0].text)
    assert data["allowed"]["sfx"] == []
    assert _visual(ops[0]).sfx == []


def test_19_scene_data_skips_the_character_when_the_role_is_none(
    ctx: LocalJobContext,
) -> None:
    video = _video(character_role=CharacterRole.none)
    scene_id = video.scene_order[0]
    llm = ScriptedLlm(
        {
            "scene_id": scene_id,
            "background_id": "bg_village",
            "shot": "wide",
            "elements": [],
        }
    )

    ops = plan_scene_data(video, [scene_id], llm=llm, catalog=Registry(), ctx=ctx)

    data = json.loads(llm.requests[0].parts[0].text)
    assert data["allowed"]["expressions"] == []
    assert _visual(ops[0]).characters == []


def test_18_scene_data_links_material_elements_to_video_materials(
    ctx: LocalJobContext,
) -> None:
    video = _video(material_ids=(MATERIAL_ID,))
    scene = video.scenes[video.scene_order[0]]
    element = {"kind": "material", "value": MATERIAL_ID, "anchor": "bottom"}
    llm = ScriptedLlm(
        _response(scene.id, elements=[{**element, "value": "m_0dwky4wxht8qraax96tzhh4kgx"}]),
        _response(scene.id, elements=[element]),
    )

    ops = plan_scene_data(video, [scene.id], llm=llm, catalog=Registry(), ctx=ctx)

    assert len(llm.requests) == 2
    elements = _visual(ops[0]).elements
    assert [(item.kind.value, item.value) for item in elements] == [
        ("material", MATERIAL_ID)
    ]
    assert elements[0].id.startswith("e_")


def test_19_scene_data_issues_uuid7_typeids_for_elements(
    ctx: LocalJobContext,
) -> None:
    video = _video()
    scene = video.scenes[video.scene_order[0]]
    llm = ScriptedLlm(
        _response(
            scene.id,
            elements=[{"kind": "label", "value": "물의 온도", "anchor": "bottom"}],
        )
    )

    ops = plan_scene_data(video, [scene.id], llm=llm, catalog=Registry(), ctx=ctx)

    element_id = _visual(ops[0]).elements[0].id
    assert element_id.startswith("e_")
    generated = _uuid_of(element_id)
    assert generated.version == 7
    assert generated.variant == uuid.RFC_4122


def test_19_scene_data_sends_the_progress_mode(ctx: LocalJobContext) -> None:
    video = _video(progress_mode=ProgressMode.phases)
    scene = video.scenes[video.scene_order[0]]
    llm = ScriptedLlm(_response(scene.id))

    plan_scene_data(video, [scene.id], llm=llm, catalog=Registry(), ctx=ctx)

    assert json.loads(llm.requests[0].parts[0].text)["progress_mode"] == "phases"


def test_19_scene_data_repairs_a_top_label_that_repeats_the_progress_box(
    ctx: LocalJobContext,
) -> None:
    video = _video(progress_mode=ProgressMode.numbered)
    scene = video.scenes[video.scene_order[0]]
    top = {"kind": "label", "value": "첫 번째", "anchor": "top"}
    llm = ScriptedLlm(
        _response(scene.id, elements=[top]),
        _response(scene.id, elements=[{**top, "anchor": "bottom"}]),
    )

    ops = plan_scene_data(video, [scene.id], llm=llm, catalog=Registry(), ctx=ctx)

    assert len(llm.requests) == 2
    problems = json.loads(llm.requests[1].parts[-1].text)["repair"]["problems"]
    assert any("progress box" in item for item in problems)
    assert [item.anchor.value for item in _visual(ops[0]).elements] == ["bottom"]


def test_19_scene_data_keeps_a_top_label_when_there_is_no_progress_box(
    ctx: LocalJobContext,
) -> None:
    video = _video(progress_mode=ProgressMode.none)
    scene = video.scenes[video.scene_order[0]]
    top = {"kind": "label", "value": "물의 온도", "anchor": "top"}
    llm = ScriptedLlm(_response(scene.id, elements=[top]))

    ops = plan_scene_data(video, [scene.id], llm=llm, catalog=Registry(), ctx=ctx)

    assert len(llm.requests) == 1
    assert [item.anchor.value for item in _visual(ops[0]).elements] == ["top"]


def _uuid_of(value: str) -> uuid.UUID:
    _prefix, _, body = value.partition("_")
    number = 0
    for char in body:
        number = (number << 5) | _CROCKFORD32.index(char)
    return uuid.UUID(int=number)


def test_19_scene_data_rejects_unknown_scene_ids(ctx: LocalJobContext) -> None:
    video = _video()
    llm = ScriptedLlm()

    with pytest.raises(AppError) as raised:
        plan_scene_data(
            video, ["s_0gv16xq3n089nbs6wykgccs0zf"], llm=llm, catalog=Registry(), ctx=ctx
        )

    assert raised.value.code == "validation_failed"
    assert llm.requests == []


def test_20_scene_data_keeps_the_chosen_shot_anchor_and_motion(
    ctx: LocalJobContext,
) -> None:
    video = _video()
    first, second, _ = video.scene_order
    llm = ScriptedLlm(
        _response(first), _response(second, shot="close", anchor="center", motion="pop")
    )

    ops = plan_scene_data(video, [first, second], llm=llm, catalog=Registry(), ctx=ctx)

    opening, later = (_visual(op) for op in ops)
    assert (opening.shot, opening.transition_in.value) == ("wide", "fade")
    assert (later.shot, later.transition_in.value) == ("close", "cut")
    assert (later.characters[0].anchor.value, later.characters[0].motion.value) == (
        "center", "pop"
    )
    scene_part = json.loads(llm.requests[1].parts[1].text)["scene"]
    assert scene_part["first"] is False
    assert scene_part["previous_background_id"] == "bg_village"


@pytest.mark.parametrize(
    ("scene_index", "bad", "problem"),
    [
                (1, {"shot": "summary"}, "only the last scene may use the summary shot"),
        (1, {"shot": "prop_focus"}, "a prop_focus shot needs a prop asset or code element"),
        (1, {"shot": "prop_focus", "elements": [EMOTE]}, "needs a prop asset or code element"),
        (1, {"shot": "two_shot"}, "a two_shot needs exactly one npc_* asset element"),
        (
            1,
            {"shot": "two_shot", "anchor": "center", "elements": [KING]},
            "a two_shot keeps the character at the bottom left",
        ),
        (1, {"elements": [KING]}, "an npc_* asset element needs the two_shot shot"),
        (1, {"elements": [EMOTE, EMOTE]}, "at most one emote_* asset element"),
        (1, {"shot": "dialog"}, "a dialog shot needs caption_mode typewriter"),
        (1, {"shot": "close", "anchor": "top_left"}, "a close shot keeps the character"),
        (1, {"motion": "bob"}, "motion must be none, pop or move"),
        (1, {"anchor": None}, "anchor is required"),
    ],
)
def test_20_scene_data_repairs_a_shot_the_scene_cannot_show(
    ctx: LocalJobContext, scene_index: int, bad: dict[str, Any], problem: str
) -> None:
    video = _video()
    scene_id = video.scene_order[scene_index]
    llm = ScriptedLlm(_response(scene_id, **bad), _response(scene_id))

    ops = plan_scene_data(video, [scene_id], llm=llm, catalog=Registry(), ctx=ctx)

    assert len(ops) == 1
    repair = json.loads(llm.requests[1].parts[-1].text)["repair"]["problems"]
    assert any(problem in item for item in repair)


def test_20_scene_data_accepts_the_summary_shot_on_the_last_scene(ctx: LocalJobContext) -> None:
    video = _video()
    last = video.scene_order[-1]
    label = {"kind": "label", "value": "오늘의 한 줄", "anchor": "left", "reveal_line_id": None}
    llm = ScriptedLlm(_response(last, shot="summary", elements=[label]))

    (op,) = plan_scene_data(video, [last], llm=llm, catalog=Registry(), ctx=ctx)

    assert _visual(op).shot == "summary"
    assert len(llm.requests) == 1


def test_20_scene_data_sets_the_transition_from_the_place_not_from_the_model(
    ctx: LocalJobContext,
) -> None:
    video = _video()
    first, second, third = video.scene_order
    llm = ScriptedLlm(
        _response(first),
        _response(second),
        _response(third, background_id="bg_stars"),
    )

    ops = plan_scene_data(video, [first, second, third], llm=llm, catalog=Registry(), ctx=ctx)

    assert [_visual(op).transition_in.value for op in ops] == ["fade", "cut", "fade"]
    assert "transition_in" not in llm.requests[0].output_schema["properties"]


def test_20_scene_data_offers_props_side_characters_and_bubbles(ctx: LocalJobContext) -> None:
    video = _video()
    scene_id = video.scene_order[1]
    elements = [KING, {**EMOTE, "reveal_line_id": video.scenes[scene_id].lines[0].id}]
    llm = ScriptedLlm(_response(scene_id, shot="two_shot", elements=elements))

    (op,) = plan_scene_data(video, [scene_id], llm=llm, catalog=Registry(), ctx=ctx)

    allowed = json.loads(llm.requests[0].parts[0].text)["allowed"]["assets"]
    assert {"icon_lightbulb", "npc_king", "npc_dog", "npc_cat", "emote_exclaim"} <= set(allowed)
    visual = _visual(op)
    assert visual.shot == "two_shot"
    assert [element.value for element in visual.elements] == ["npc_king", "emote_question"]
    assert len(llm.requests) == 1


def test_20_scene_data_keeps_two_shot_off_a_video_without_a_character(
    ctx: LocalJobContext,
) -> None:
    video = _video(character_role=CharacterRole.none)
    scene_id = video.scene_order[0]
    bare = {"scene_id": scene_id, "background_id": "bg_village", "shot": "two_shot"}
    llm = ScriptedLlm(
        {**bare, "elements": [KING]},
        {**bare, "shot": "wide", "elements": []},
    )

    plan_scene_data(video, [scene_id], llm=llm, catalog=Registry(), ctx=ctx)

    repair = json.loads(llm.requests[1].parts[-1].text)["repair"]["problems"]
    assert "a two_shot needs the character" in repair
