"""Combination check: hard flags on synthetic layers, the sample, and the built-in styles."""

from __future__ import annotations

import io
import itertools
import time
from typing import Any

import numpy as np
import pytest
from PIL import Image

from app.jobs import CancelFlag
from app.plugins.registry import Registry
from app.ports import AppError
from app.schemas.common import Language
from app.schemas.style_manifest import PART_LAYERS, StyleManifest
from app.services.render import PixelPartsBuilder
from app.services.templates import combos
from app.services.templates.builders import GeneratedPartsBuilder
from app.services.templates.combos import Combination, Layer
from tests.templates import scenarios
from tests.templates.conftest import Harness, program, style_answer

W, H = 40, 80
SKIN = (246, 200, 160)
SHIRT = (60, 110, 200)
INK = (20, 20, 28)
CAP = (196, 44, 56)


def _layer(*boxes: tuple[int, int, int, int], color: tuple[int, int, int] = SHIRT) -> Layer:
    alpha = np.zeros((H, W), bool)
    for left, top, right, bottom in boxes:
        alpha[top:bottom, left:right] = True
    rgb = np.zeros((H, W, 3), np.int16)
    rgb[alpha] = color
    return Layer(alpha, rgb)


def _figure(**extra: Layer) -> dict[str, Layer]:
    """A correct figure: head, torso, a skin hand at each side joined to the torso by an arm."""
    layers = {
        "body": _layer((12, 20, 28, 60)),
        "face": _layer((14, 4, 26, 18), color=SKIN),
        "expression": _layer((17, 9, 20, 11), (22, 9, 25, 11), color=INK),
        "pose": _two((6, 30, 12, 34), (28, 30, 34, 34), (2, 30, 6, 34), (34, 30, 38, 34)),
    }
    layers.update(extra)
    return layers


def _two(*boxes: tuple[int, int, int, int]) -> Layer:
    """Sleeves (the first two boxes) in shirt colour and hands (the last two) in skin."""
    sleeves, hands = _layer(*boxes[:2]), _layer(*boxes[2:], color=SKIN)
    alpha = sleeves.alpha | hands.alpha
    rgb = np.where(hands.alpha[..., None], hands.rgb, sleeves.rgb)
    return Layer(alpha, rgb)


def test_a_correct_figure_has_no_hard_flag() -> None:
    assert combos.hard_flags(_figure()) == []


def test_hand_covered_by_another_part_is_flagged() -> None:
    body = _layer((12, 20, 28, 60), (2, 30, 6, 34), color=SKIN)
    layers = _figure(body=body, outfit=_layer((0, 28, 8, 36), color=(214, 140, 60)))
    layers.pop("pose")
    assert "HAND_HIDDEN" in combos.hard_flags(layers)


def test_hand_under_the_prop_is_flagged_apart_from_other_covers() -> None:
    body = _layer((12, 20, 28, 60), (2, 30, 6, 34), color=SKIN)
    layers = _figure(body=body, prop=_layer((0, 28, 8, 36), color=(120, 70, 30)))
    layers.pop("pose")
    flags = combos.hard_flags(layers)
    assert "HAND_UNDER_PROP" in flags and "HAND_HIDDEN" not in flags


def test_arm_cut_off_from_the_body_is_flagged() -> None:
    layers = _figure(pose=_layer((2, 30, 6, 34), color=SKIN))
    assert "HAND_FLOATING" in combos.hard_flags(layers)


def test_prop_away_from_every_hand_is_flagged() -> None:
    near = _figure(prop=_layer((0, 34, 6, 38), color=(120, 70, 30)))
    far = _figure(prop=_layer((16, 66, 24, 72), color=(120, 70, 30)))
    assert "PROP_FLOATING" not in combos.hard_flags(near)
    assert "PROP_FLOATING" in combos.hard_flags(far)


def test_hair_in_separate_pieces_is_flagged() -> None:
    joined = _figure(hair=_layer((13, 3, 27, 8), (13, 8, 17, 22)))
    split = _figure(hair=_layer((13, 3, 27, 8), (13, 12, 17, 22)))
    assert "HAIR_SPLIT" not in combos.hard_flags(joined)
    assert "HAIR_SPLIT" in combos.hard_flags(split)


def test_expression_under_a_hat_is_flagged() -> None:
    layers = _figure(hat=_layer((12, 6, 28, 12), color=CAP))
    assert "EXPRESSION_LOST" in combos.hard_flags(layers)


def test_pose_is_stacked_after_every_other_part() -> None:
    assert PART_LAYERS[-1] == "pose"
    assert PART_LAYERS.index("prop") < PART_LAYERS.index("pose")


def test_report_names_the_failing_combination_and_problem() -> None:
    combination = Combination(
        {
            "body": "body_hero",
            "face": "face_neutral",
            "hair": "hair_long",
            "hat": "hat_cap",
            "outfit": None,
            "prop": "prop_book",
        },
        "expr_happy",
        "pose_wave",
    )
    report = combos.ComboReport(5, (combos.Problem(combination.label, "HAND_HIDDEN"),))
    assert "hero/neutral/long/cap/none/book/happy/wave" in report.reason()
    assert "a hand is covered" in report.reason()
    assert "5" in report.reason()
    assert "1" in report.warning(Language.ko) and "5" in report.warning(Language.en)


@pytest.fixture(scope="module")
def registry() -> Registry:
    registry = Registry()
    registry.load()
    return registry


def _parts_of(registry: Registry, style_id: str, manifest: StyleManifest) -> Any:
    style = registry.pin("art_style", style_id)
    builder: Any = (
        PixelPartsBuilder(registry)
        if manifest.renderer.kind == "builtin"
        else GeneratedPartsBuilder(registry, None)  # type: ignore[arg-type]
    )

    def parts(combination: Combination) -> dict[str, bytes]:
        character = {"preset_id": None, "slots": dict(combination.slots)}
        return builder.build_parts(
            style, character, combination.expression, combination.pose, 0, cancel=CancelFlag()
        )

    return parts


@pytest.mark.parametrize("style_id", ["pixel", "flat", "cutout"])
def test_builtin_style_has_no_hard_flag_on_the_sample(registry: Registry, style_id: str) -> None:
    manifest = registry.get("art_style", style_id)
    assert isinstance(manifest, StyleManifest)
    report = combos.check_combinations(manifest.rig, _parts_of(registry, style_id, manifest))
    assert report.checked == len(combos.sample_combinations(manifest.rig)) > 0
    assert report.problems == ()


def test_sample_covers_every_pose_hair_hat_prop_and_pairs(registry: Registry) -> None:
    rig = registry.get("art_style", "pixel").rig  # type: ignore[union-attr]
    sample = combos.sample_combinations(rig)
    assert sample == combos.sample_combinations(rig)
    slots = rig.slots
    wanted = set(itertools.product(slots.hair, [None, *slots.hat], [None, *slots.prop], rig.poses))
    assert {(c.slots["hair"], c.slots["hat"], c.slots["prop"], c.pose) for c in sample} == wanted
    for a, b in itertools.combinations(
        [("body", slots.body), ("face", slots.face), ("outfit", slots.outfit)], 2
    ):
        pairs = {(c.slots[a[0]], c.slots[b[0]]) for c in sample}
        assert pairs == set(itertools.product(a[1], b[1]))
    assert {(c.slots["body"], c.expression) for c in sample} == set(
        itertools.product(slots.body, rig.expressions)
    )


def _hat_over_eyes(code: str) -> str:
    marker = '    elif slot == "hat":\n'
    assert marker in code
    return code.replace(
        marker, marker + "        draw.rectangle(_box(canvas, 0.55, 0.0, 0.80, 0.2), fill=ink)\n", 1
    )


def test_style_that_breaks_a_combination_is_rewritten_with_the_problem(
    harness: Harness,
) -> None:
    bad = _hat_over_eyes(program("round_style"))
    harness.llm.queue(*(style_answer(code) for code in (bad, program("round_style"))))
    harness.llm.queue(*(style_answer(program("round_style")) for _ in range(2)))
    notes: list[str] = []
    req = scenarios.style_request(harness, "둥근 머리")
    harness.service.generate_style(req, harness.video(), None, ctx=harness.ctx(), notes=notes)
    failure = harness.llm.data(1)["failure"]
    assert failure["code"] == "sandbox_output_invalid"
    assert "a hat or hair covers part of the expression" in failure["message"]
    assert harness.llm.data(1)["previous_code"] == bad
    assert notes == []


def test_style_that_never_clears_the_check_is_kept_with_a_warning(harness: Harness) -> None:
    bad = _hat_over_eyes(program("round_style"))
    harness.llm.queue(*(style_answer(bad) for _ in range(3)))
    notes: list[str] = []
    req = scenarios.style_request(harness, "둥근 머리")
    ref = harness.service.generate_style(
        req, harness.video(), None, ctx=harness.ctx(deadline=time.monotonic() + 5), notes=notes
    )
    assert len(harness.llm.requests) == 3
    assert len(notes) == 1 and "조합" in notes[0]
    folder = harness.catalog.package_dir("art_style", ref)
    assert (folder / "program.py").read_text(encoding="utf-8") == bad


def test_a_crash_still_fails_after_the_repairs(harness: Harness) -> None:
    harness.llm.queue(*(style_answer(program("crash")) for _ in range(3)))
    req = scenarios.style_request(harness, "둥근 머리")
    with pytest.raises(AppError):
        harness.service.generate_style(req, harness.video(), None, ctx=harness.ctx(), notes=[])


def test_png_masks_are_reduced_for_large_frames() -> None:
    image = Image.new("RGBA", (1080, 1920), (0, 0, 0, 0))
    image.paste((246, 200, 160, 255), (100, 100, 400, 400))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    layer = combos.Reducer().layer(buffer.getvalue())
    assert layer.alpha.shape[0] <= combos.MAX_SIDE and layer.alpha.any()
