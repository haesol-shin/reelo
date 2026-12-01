"""Scene-interval frame choice and the story beats a reference video fills."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from app.plugins.registry import Registry
from app.schemas.common import Origin
from app.schemas.settings import STORY_BEATS
from app.schemas.video import Video
from app.services.project import state
from app.services.reference import measure
from app.services.reference.values import build
from app.services.reference.vision import ReferenceValues
from tests.reference.support import draft_video

BEATS = "/settings/format/story_beats"
STRUCTURE = "/settings/format/story_structure"
COUNT = "/settings/format/scene_count"
ROLES = ["question", "belief", "twist", "reason", "widen"]
LABELS = ["질문", "통념", "뒤집기", "이유", "넓히기"]


@pytest.fixture(scope="module")
def catalog() -> Registry:
    registry = Registry()
    registry.load()
    return registry


def _video(
    *, origins: dict[str, str] | None = None, count: int | None = None,
    stage: str = "draft", locks: dict[str, str] | None = None,
) -> Video:
    raw = draft_video().model_dump(mode="json", by_alias=True)
    raw["stage"] = stage
    raw["settings"]["origins"].update(origins or {})
    raw["settings"]["locks"] = locks or {}
    if count is not None:
        raw["settings"]["format"]["scene_count"] = count
    return Video.model_validate(raw)


def _ops(video: Video, catalog: Registry, measured: int, **answer: Any) -> Any:
    return build(video, ReferenceValues(**answer), measured, catalog)


def test_1_scene_samples_send_every_frame_when_eight_or_fewer() -> None:
    for count in range(1, 9):
        assert measure.scene_samples(count, [(1, 90)] if count > 1 else [], 8) == list(range(count))


def test_1_scene_samples_split_the_longest_interval_first_and_front_first_on_ties() -> None:
    assert measure.scene_samples(12, [], 8) == [0, 1, 3, 4, 6, 7, 9, 10]
    assert measure.scene_samples(10, [(5, 60)], 8) == [0, 1, 2, 3, 4, 5, 7, 8]


def test_1_scene_samples_keep_the_strongest_cuts_and_prefer_the_earlier_on_ties() -> None:
    diffs = {1: 10, 2: 50, 3: 50, 4: 40, 5: 90, 6: 30, 7: 80, 8: 60, 9: 40, 10: 70, 11: 35}
    cuts = list(diffs.items())
    picked = measure.scene_samples(20, cuts, 8)
    assert picked == [0, 2, 3, 4, 5, 7, 8, 10]
    assert picked == measure.scene_samples(20, cuts, 8)


def test_1_scene_samples_take_the_front_middle_of_an_even_interval() -> None:
    assert measure.scene_samples(9, [(5, 90)], 8) == [0, 1, 2, 3, 4, 5, 6, 7]


def test_1_frame_cuts_need_a_difference_above_the_threshold(tmp_path: Path) -> None:
    frames = []
    for index, level in enumerate((0, 32, 65, 130)):
        path = tmp_path / f"{index}.png"
        Image.new("RGB", (32, 32), (level, level, level)).save(path)
        frames.append(path)
    cuts = measure.frame_cuts(frames)
    assert [index for index, _ in cuts] == [2, 3]


def test_3_reference_fills_beats_with_app_names_and_keeps_card_and_structure(
    catalog: Registry,
) -> None:
    video = _video()
    built = _ops(video, catalog, 8, story_roles=ROLES, story_structure="hypothetical")
    assert [op.path for op in built.ops] == [BEATS]
    assert built.ops[0].value == [
        {"beat_id": f"b{index}", "label": label} for index, label in enumerate(LABELS, 1)
    ]
    applied = state.apply(video, built.ops, Origin.reference).video
    assert applied.settings.origins[STORY_BEATS] is Origin.reference
    assert applied.settings.format.story_structure == video.settings.format.story_structure
    assert applied.settings.format.card_id == video.settings.format.card_id
    assert [beat.label for beat in applied.settings.format.story_beats or []] == LABELS


def test_3_without_a_flow_the_nearest_card_is_still_proposed(catalog: Registry) -> None:
    built = _ops(_video(), catalog, 8, story_structure="hypothetical")
    assert [op.path for op in built.ops] == [STRUCTURE]


@pytest.mark.parametrize("pointer", ["/format/story_beats", "/format/story_structure",
                                     "/format/card_id", "/format"])
def test_3_user_story_card_or_format_keeps_the_story(catalog: Registry, pointer: str) -> None:
    video = _video(origins={pointer: "user"})
    built = _ops(video, catalog, 8, story_roles=ROLES, story_structure="hypothetical")
    assert built.ops == []
    assert built.kept_user_values == [BEATS, STRUCTURE]
    assert state.apply(video, built.ops, Origin.reference).video.settings == video.settings


@pytest.mark.parametrize("variant", ["locked", "confirmed"])
def test_3_locked_or_confirmed_story_gets_no_story_op(catalog: Registry, variant: str) -> None:
    video = (
        _video(locks={"story_structure": "locked"}) if variant == "locked"
        else _video(stage="concept_confirmed")
    )
    built = _ops(video, catalog, 8, story_roles=ROLES, story_structure="hypothetical")
    assert [op.path for op in built.ops if "story" in op.path] == []
    assert built.kept_user_values == [BEATS, STRUCTURE]


def test_3_more_beats_than_scenes_raise_the_count_once_when_card_owned(catalog: Registry) -> None:
    video = _video(count=4)
    built = _ops(video, catalog, 3, story_roles=ROLES)
    assert [op.path for op in built.ops] == [BEATS, COUNT]
    assert built.ops[1].value == 5
    applied = state.apply(video, built.ops, Origin.reference).video
    assert applied.settings.format.scene_count == 5
    assert len(applied.settings.format.story_beats or []) == 5


@pytest.mark.parametrize("origin", ["preset", "reference", "user"])
def test_3_more_beats_than_scenes_are_dropped_when_the_count_is_owned(
    catalog: Registry, origin: str
) -> None:
    video = _video(count=4, origins={"/format/scene_count": origin})
    built = _ops(video, catalog, 4, story_roles=ROLES, story_structure="hypothetical")
    assert [op.path for op in built.ops] == [STRUCTURE]


def test_3_a_measured_count_below_the_beats_is_not_proposed(catalog: Registry) -> None:
    video = _video(count=8)
    built = _ops(video, catalog, 4, story_roles=ROLES)
    assert [op.path for op in built.ops] == [BEATS]
