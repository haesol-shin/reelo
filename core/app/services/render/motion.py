"""Frame timeline of a scene clip: frame count, motion and caption state per frame.

Every value here is a pure function of the scene, its timing artifact and the
frame time, so the same inputs give the same frames. The renderer draws a pose;
this module only decides which pose a frame shows.
"""

from __future__ import annotations

import math
from collections.abc import Iterator
from dataclasses import dataclass

from app.ports import FPS, AppError, frame_count
from app.schemas.artifact import Timing, TimingLine
from app.schemas.common import CaptionMode
from app.schemas.scene import ElementKind, Scene, SceneMotion, Shot, TransitionIn, is_prop
from app.schemas.settings import CharacterMotion, Motion, Transition

POP_MS = 400
"""Length of the character pop, from nothing to a short overshoot and back to rest."""

ELEMENT_POP_MS = 250
"""Length of an element's pop when its reveal line starts."""

BOB_PERIOD_MS = 600
"""One hop of the bob motion while a line is spoken."""

BOB_PX = 24
"""Height of a bob hop on the 1080x1920 frame."""

MOVE_MS = 500
"""Length of the slide-in of the move motion."""

FADE_MS = 300
"""Length of the in-scene fade from black."""

BREATH_MS = 1200
"""One idle breath of the character and icon elements."""

BREATH_PX = 2
"""Height of an idle breath on the 1080x1920 frame."""

GROW_MS = 300
"""Length of the focused prop's growth when its reveal line starts."""

ARROW_BLINK_MS = 500
"""On and off time of the dialog arrow after a line is fully typed."""

SCALE_STEP = 50
"""Scales are kept as multiples of 1/50, so nearby frames reuse one resized image."""

GROW_TO = SCALE_STEP * 3 // 2
"""The focused prop ends at 1.5 times its first size."""

OPAQUE = 255


def frame_time_ms(index: int) -> int:
    return index * 1000 // FPS


@dataclass(frozen=True)
class CaptionState:
    """What the caption box shows: a whole line, one phrase of it, or a typed prefix."""

    line: int
    phrase: tuple[int, int] | None = None
    typed: int | None = None


@dataclass(frozen=True)
class Pose:
    """One frame's drawing state. Scales are in 1/``SCALE_STEP``; ``None`` hides an element."""

    figure_scale: int
    figure_dx: int
    figure_dy: int
    elements: tuple[int | None, ...]
    caption: CaptionState
    fade: int
    elements_dy: tuple[int, ...] = ()
    arrow: bool = False


def focus_element(scene: Scene) -> int | None:
    """Index of the element a prop focus shot enlarges: the first prop icon or code block.
    A side character and an emote bubble are icons too, but never the prop."""
    assert scene.visual is not None
    if scene.visual.shot != Shot.prop_focus:
        return None
    for index, element in enumerate(scene.visual.elements):
        if element.kind == ElementKind.code or is_prop(element):
            return index
    return None


def rest_pose(scene: Scene) -> Pose:
    """The still's pose: everything shown at rest and the first line's full caption."""
    assert scene.visual is not None
    focus = focus_element(scene)
    return Pose(
        figure_scale=SCALE_STEP,
        figure_dx=0,
        figure_dy=0,
        elements=tuple(
            GROW_TO if index == focus else SCALE_STEP
            for index in range(len(scene.visual.elements))
        ),
        caption=CaptionState(line=0),
        fade=OPAQUE,
    )


def _pop_scale(elapsed_ms: int, length_ms: int) -> int:
    """Ease-out-back from 0 to 1 with a short overshoot, in 1/``SCALE_STEP``."""
    if elapsed_ms >= length_ms:
        return SCALE_STEP
    progress = max(0.0, elapsed_ms / length_ms) - 1.0
    value = 1.0 + 2.70158 * progress**3 + 1.70158 * progress**2
    return max(0, round(value * SCALE_STEP))


def _speaking(lines: list[TimingLine], t: int) -> TimingLine | None:
    for line in lines:
        if line.start_ms <= t < line.start_ms + line.speech_ms:
            return line
    return None


def _breath(t: int) -> int:
    """Idle lift of 0 to ``BREATH_PX`` pixels, zero at the first frame."""
    return -round(BREATH_PX * (1.0 - math.cos(2.0 * math.pi * t / BREATH_MS)) / 2.0)


def _grow_scale(elapsed_ms: int) -> int:
    """Ease-out from 1.0x to ``GROW_TO``, in 1/``SCALE_STEP``."""
    progress = min(1.0, max(0.0, elapsed_ms / GROW_MS))
    return SCALE_STEP + round((GROW_TO - SCALE_STEP) * (1.0 - (1.0 - progress) ** 3))


@dataclass(frozen=True)
class _FigureMotion:
    """What the figure does: an entry, a hop while speaking, an idle breath."""

    entry: SceneMotion
    hop: bool
    breathe: bool


def _figure_motion(scene: Scene, motion: Motion) -> _FigureMotion:
    """The scene's motion bounded by the concept setting; a scene without a shot is old
    data and keeps the one motion it stored."""
    assert scene.visual is not None
    stored = scene.visual.characters[0].motion if scene.visual.characters else SceneMotion.none
    if scene.visual.shot is None:
        return _FigureMotion(stored, stored == SceneMotion.bob, False)
    if motion.character_motion == CharacterMotion.none:
        return _FigureMotion(SceneMotion.none, False, False)
    entry = stored if stored in (SceneMotion.pop, SceneMotion.move) else SceneMotion.none
    return _FigureMotion(entry, motion.character_motion == CharacterMotion.bob, True)


def _figure_at(
    figure: _FigureMotion, t: int, lines: list[TimingLine], travel: int
) -> tuple[int, int, int]:
    if figure.entry == SceneMotion.pop and t < POP_MS:
        return _pop_scale(t, POP_MS), 0, 0
    if figure.entry == SceneMotion.move and t < MOVE_MS:
        eased = 1.0 - (1.0 - t / MOVE_MS) ** 3
        return SCALE_STEP, round((1.0 - eased) * travel), 0
    if figure.hop:
        line = _speaking(lines, t)
        if line is not None:
            hop = abs(math.sin(math.pi * (t - line.start_ms) / BOB_PERIOD_MS))
            return SCALE_STEP, 0, -round(BOB_PX * hop)
    return SCALE_STEP, 0, _breath(t) if figure.breathe else 0


def _arrow(lines: list[TimingLine], t: int) -> bool:
    """Whether the dialog arrow shows: it blinks once the active line is fully typed."""
    line = lines[_active(lines, t)]
    if line.caption.mode_used != CaptionMode.typewriter or not line.caption.phrases:
        return False
    full = line.caption.phrases[-1].start_ms
    return t >= full and (t - full) // ARROW_BLINK_MS % 2 == 0


def _active(lines: list[TimingLine], t: int) -> int:
    """The last line that has started; before the first start, the first line."""
    active = 0
    for index, line in enumerate(lines):
        if line.start_ms <= t:
            active = index
    return active


def caption_state(lines: list[TimingLine], t: int, typed_units: list[int]) -> CaptionState:
    """Caption of the frame at ``t``. A line stays on screen until the next one starts.

    Phrase captions show the last phrase that has started. A typewriter line shows
    the clusters whose timing span has started and keeps them to the line end;
    ``typed_units`` is each line's grapheme count as laid out.
    """
    index = _active(lines, t)
    line = lines[index]
    mode = line.caption.mode_used
    if mode == CaptionMode.phrase and line.caption.phrases:
        current = line.caption.phrases[0]
        for phrase in line.caption.phrases:
            if phrase.start_ms <= t:
                current = phrase
        return CaptionState(line=index, phrase=(current.start_char, current.end_char))
    if mode == CaptionMode.typewriter:
        total = typed_units[index]
        typed = sum(1 for phrase in line.caption.phrases if phrase.start_ms <= t)
        return CaptionState(line=index, typed=min(total, typed))
    return CaptionState(line=index)


def poses(
    scene: Scene, timing: Timing, typed_units: list[int], travel: int, motion: Motion
) -> Iterator[Pose]:
    """One pose per frame of the clip. ``travel`` is the move motion's start offset.

    ``motion`` is the concept setting; it bounds what a scene with a shot may do.
    """
    assert scene.visual is not None
    visual = scene.visual
    lines = timing.lines
    starts = {line.line_id: line.start_ms for line in lines}
    reveals: list[int] = []
    for element in visual.elements:
        if element.reveal_line_id is None:
            reveals.append(-1)
        elif element.reveal_line_id in starts:
            reveals.append(starts[element.reveal_line_id])
        else:
            raise AppError("reveal_line_unknown", detail={"element": element.id})
    figure = _figure_motion(scene, motion)
    shaped = visual.shot is not None
    focus = focus_element(scene)
    fade = visual.transition_in == TransitionIn.fade and (
        not shaped or motion.transition == Transition.fade
    )
    for index in range(frame_count(timing.duration_ms)):
        t = frame_time_ms(index)
        scale, dx, dy = _figure_at(figure, t, lines, travel)
        elements: list[int | None] = []
        elements_dy: list[int] = []
        for position, start in enumerate(reveals):
            if position == focus:
                shown = None if 0 <= start and t < start else _grow_scale(t - max(start, 0))
                ready = max(start, 0) + GROW_MS
            elif start < 0:
                shown, ready = SCALE_STEP, 0
            else:
                shown = None if t < start else _pop_scale(t - start, ELEMENT_POP_MS)
                ready = start + ELEMENT_POP_MS
            elements.append(shown)
            breathes = (
                figure.breathe
                and shown is not None
                and t >= ready
                and visual.elements[position].kind == ElementKind.asset
            )
            elements_dy.append(_breath(t) if breathes else 0)
        yield Pose(
            figure_scale=scale,
            figure_dx=dx,
            figure_dy=dy,
            elements=tuple(elements),
            caption=caption_state(lines, t, typed_units),
            fade=min(OPAQUE, t * OPAQUE // FADE_MS) if fade else OPAQUE,
            elements_dy=tuple(elements_dy),
            arrow=visual.shot == Shot.dialog and _arrow(lines, t),
        )


__all__ = [
    "CaptionState",
    "Pose",
    "focus_element",
    "caption_state",
    "frame_time_ms",
    "poses",
    "rest_pose",
]
