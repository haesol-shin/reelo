"""Combination check: parts a user can pick together must keep hands, props, hair and face.

A style is accepted from one test character, but a user picks any pose, hair, hat and
prop together. The check stacks a fixed sample of those combinations in ``PART_LAYERS``
order and measures what stays visible. Only six flags are hard, the ones that make a
character wrong at a glance; the style loop repairs them and, on the last attempt, keeps
the result with the fewest.

Hands are the skin-tone blobs of the body and pose layers outside the face, away from
the centre line. A hand counts as hidden when most of it ends up under a part that is not
skin tone. Measures run on masks reduced to at most ``MAX_SIDE`` rows, so a large canvas
costs the same as a small one.
"""

from __future__ import annotations

import hashlib
import io
import itertools
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass

import numpy as np
from PIL import Image

from app.schemas.common import Language
from app.schemas.style_manifest import PART_LAYERS, Rig

ALPHA_CUTOFF = 128  # the cut the stored grids use, so a soft edge counts as the grid draws it
MAX_SIDE = 320
SKIN_FALLBACK = (240, 200, 160)
HAND_DIST = 45  # RGB distance from the skin tone
HAND_MIN_AREA = 0.0003  # fraction of the frame
LATERAL = 0.18  # a hand sits further than this from the centre line, as a fraction of width
HAND_BAND = (0.25, 0.78)  # vertical range of a hand, as a fraction of height
HIDDEN = 0.5  # a part counts as lost at or above this covered fraction
HAIR_PIECE = 0.005  # a hair piece smaller than this share of the hair is a speck
NEAR = 0.01  # a prop within this fraction of the height touches a hand
SLOT_NAMES = ("body", "face", "hair", "hat", "outfit", "prop")
HARD_FLAGS = (
    "HAND_HIDDEN",
    "HAND_FLOATING",
    "HAND_UNDER_PROP",
    "PROP_FLOATING",
    "HAIR_SPLIT",
    "EXPRESSION_LOST",
)
EXPLANATION = {
    "HAND_HIDDEN": "a hand is covered by another part",
    "HAND_FLOATING": "an arm is cut off from the body",
    "HAND_UNDER_PROP": "the prop covers a hand",
    "PROP_FLOATING": "the prop is not next to a hand",
    "HAIR_SPLIT": "the hair is drawn in separate pieces",
    "EXPRESSION_LOST": "a hat or hair covers part of the expression",
}
REASON_LIMIT = 700
LABELS_PER_FLAG = 2

Pair = tuple[tuple[int, str | None], tuple[int, str | None]]


@dataclass(frozen=True)
class Layer:
    """One part reduced to a mask and a mean colour per cell."""

    alpha: np.ndarray
    rgb: np.ndarray


@dataclass(frozen=True)
class Combination:
    slots: Mapping[str, str | None]
    expression: str
    pose: str

    def layers(self) -> dict[str, str]:
        """Layer name to asset id, for the parts this combination uses."""
        chosen = {slot: asset for slot, asset in self.slots.items() if asset}
        chosen["expression"] = self.expression
        chosen["pose"] = self.pose
        return chosen

    @property
    def label(self) -> str:
        names = [*(self.slots[slot] for slot in SLOT_NAMES), self.expression, self.pose]
        return "/".join(_short(asset) for asset in names)


@dataclass(frozen=True)
class Problem:
    label: str
    flag: str


@dataclass(frozen=True)
class ComboReport:
    checked: int
    problems: tuple[Problem, ...]

    @property
    def score(self) -> int:
        return len(self.problems)

    def reason(self) -> str:
        """What the model reads: each failing flag with a few failing combinations."""
        parts = []
        for flag in HARD_FLAGS:
            labels = [problem.label for problem in self.problems if problem.flag == flag]
            if not labels:
                continue
            shown = ", ".join(labels[:LABELS_PER_FLAG])
            extra = len(labels) - LABELS_PER_FLAG
            more = f" and {extra} more" if extra > 0 else ""
            parts.append(f"{EXPLANATION[flag]} in {len(labels)} combinations ({shown}{more})")
        head = f"{self.checked} sampled character combinations were stacked; "
        return (head + "; ".join(parts))[:REASON_LIMIT]

    def warning(self, language: Language) -> str:
        """The note a user reads when the style is kept with problems left."""
        broken = len({problem.label for problem in self.problems})
        if language is Language.ko:
            return (
                f"이 그림체는 확인한 캐릭터 조합 {self.checked}가지 중 {broken}가지에서 "
                "손, 소품, 머리카락, 표정이 어색하게 보일 수 있습니다."
            )
        return (
            f"In {broken} of the {self.checked} character combinations checked, this style "
            "may show hands, props, hair or expressions badly."
        )


def _short(asset_id: str | None) -> str:
    return asset_id.split("_", 1)[-1] if asset_id else "none"


# Sampling --------------------------------------------------------------------------------


def _options(ids: Sequence[str], *, optional: bool) -> list[str | None]:
    return [*([None] if optional or not ids else []), *ids]


def _allowed(rig: Rig, slots: Mapping[str, str | None]) -> bool:
    chosen = {asset for asset in slots.values() if asset}
    return all(rule.asset_id not in chosen or slots["body"] in rule.body_ids for rule in rig.compat)


def _pairs(*values: str | None) -> set[Pair]:
    return set(itertools.combinations(enumerate(values), 2))


def sample_combinations(rig: Rig) -> list[Combination]:
    """Every pose x hair x hat x prop, with the rest chosen so each pair of body, face,
    outfit and expression appears together. Deterministic: same rig, same sample.
    """
    slots = rig.slots
    front = [
        _options(slots.hair, optional=False),
        _options(slots.hat, optional=True),
        _options(slots.prop, optional=True),
        list(rig.poses),
    ]
    back = [slots.body, slots.face, _options(slots.outfit, optional=False), rig.expressions]
    tuples = list(itertools.product(*back))
    seen: set[Pair] = set()
    sample: list[Combination] = []
    for hair, hat, prop, pose in itertools.product(*front):
        best: tuple[int, int] | None = None
        for index, (body, face, outfit, expression) in enumerate(tuples):
            chosen = {
                "body": body,
                "face": face,
                "hair": hair,
                "hat": hat,
                "outfit": outfit,
                "prop": prop,
            }
            if not _allowed(rig, chosen):
                continue
            fresh = len(_pairs(body, face, outfit, expression) - seen)
            if best is None or fresh > best[0]:
                best = (fresh, index)
        if best is None:
            continue
        body, face, outfit, expression = tuples[best[1]]
        seen |= _pairs(body, face, outfit, expression)
        chosen = {
            "body": body,
            "face": face,
            "hair": hair,
            "hat": hat,
            "outfit": outfit,
            "prop": prop,
        }
        sample.append(Combination(chosen, expression, pose))
    return sample


# Reduction -------------------------------------------------------------------------------


class Reducer:
    """Decodes part PNGs once and keeps the reduced masks, keyed by the PNG bytes."""

    def __init__(self) -> None:
        self._cache: dict[bytes, Layer] = {}

    def layer(self, data: bytes) -> Layer:
        key = hashlib.blake2b(data, digest_size=16).digest()
        layer = self._cache.get(key)
        if layer is None:
            layer = self._cache[key] = _reduce(data)
        return layer


def _reduce(data: bytes) -> Layer:
    with Image.open(io.BytesIO(data)) as opened:
        pixels = np.asarray(opened.convert("RGBA"))
    height, width = pixels.shape[:2]
    factor = max(1, -(-height // MAX_SIDE))
    rows, cols = -(-height // factor), -(-width // factor)
    padded = np.zeros((rows * factor, cols * factor, 4), np.uint8)
    padded[:height, :width] = pixels
    blocks = padded.reshape(rows, factor, cols, factor, 4)
    solid = blocks[..., 3] >= ALPHA_CUTOFF
    count = solid.sum(axis=(1, 3))
    total = (blocks[..., :3] * solid[..., None]).sum(axis=(1, 3), dtype=np.int64)
    rgb = total // np.maximum(count, 1)[..., None]
    return Layer(count > 0, rgb.astype(np.int16))


# Labelling -------------------------------------------------------------------------------


def _label(mask: np.ndarray) -> tuple[np.ndarray, int]:
    """8-connected components of a boolean mask, by joining the runs of each row."""
    parent: list[int] = [0]

    def find(node: int) -> int:
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node

    labels = np.zeros(mask.shape, np.int32)
    previous: list[tuple[int, int, int]] = []
    for y in range(mask.shape[0]):
        padded = np.concatenate(([False], mask[y], [False]))
        edges = np.flatnonzero(padded[1:] != padded[:-1])
        runs: list[tuple[int, int, int]] = []
        for start, stop in zip(edges[::2], edges[1::2], strict=True):
            node = len(parent)
            parent.append(node)
            for left, right, other in previous:
                if left <= stop and start <= right + 1:
                    parent[find(other)] = find(node)
            runs.append((int(start), int(stop) - 1, node))
            labels[y, start:stop] = node
        previous = runs
    order: dict[int, int] = {}
    lookup = np.zeros(len(parent), np.int32)
    for node in range(1, len(parent)):
        lookup[node] = order.setdefault(find(node), len(order) + 1)
    return lookup[labels], len(order)


def _grow(mask: np.ndarray, steps: int) -> np.ndarray:
    grown = mask.copy()
    for _ in range(steps):
        step = grown.copy()
        step[1:] |= grown[:-1]
        step[:-1] |= grown[1:]
        step[:, 1:] |= grown[:, :-1]
        step[:, :-1] |= grown[:, 1:]
        step[1:, 1:] |= grown[:-1, :-1]
        step[:-1, :-1] |= grown[1:, 1:]
        step[1:, :-1] |= grown[:-1, 1:]
        step[:-1, 1:] |= grown[1:, :-1]
        grown = step
    return grown


def _share(inside: np.ndarray, by: np.ndarray) -> float:
    """Fraction of ``inside`` that ``by`` covers."""
    total = int(inside.sum())
    return float((inside & by).sum()) / total if total else 0.0


# Measures --------------------------------------------------------------------------------


def hard_flags(layers: Mapping[str, Layer]) -> list[str]:
    """Hard flags of one stacked combination; empty when it looks right."""
    if "body" not in layers:
        return []
    shape = layers["body"].alpha.shape
    if any(layer.alpha.shape != shape for layer in layers.values()):
        return []
    zero = np.zeros(shape, bool)

    def alpha(name: str) -> np.ndarray:
        return layers[name].alpha if name in layers else zero

    def later(name: str) -> np.ndarray:
        cover = zero.copy()
        for other in PART_LAYERS[PART_LAYERS.index(name) + 1 :]:
            cover |= alpha(other)
        return cover

    flags = _hand_flags(layers, alpha, later)
    if "hair" in layers and _pieces(alpha("hair")) > 1:
        flags.add("HAIR_SPLIT")
    if "expression" in layers and _expression_lost(alpha("expression"), later("expression")):
        flags.add("EXPRESSION_LOST")
    return [flag for flag in HARD_FLAGS if flag in flags]


def _pieces(mask: np.ndarray) -> int:
    labels, count = _label(mask)
    if not count:
        return 0
    sizes = np.bincount(labels.ravel(), minlength=count + 1)[1:]
    return int((sizes >= HAIR_PIECE * mask.sum()).sum())


def _expression_lost(expression: np.ndarray, cover: np.ndarray) -> bool:
    labels, count = _label(expression)
    floor = max(2, 0.0001 * expression.size)
    for index in range(1, count + 1):
        piece = labels == index
        if piece.sum() >= floor and 1 - _share(piece, cover) < HIDDEN:
            return True
    return False


def _skin(layers: Mapping[str, Layer]) -> np.ndarray:
    face = layers.get("face")
    if face is not None:
        colours = face.rgb[face.alpha]
        light = colours[colours.mean(axis=1) > 150] if len(colours) else colours
        if len(light):
            return np.median(light, axis=0)
    return np.array(SKIN_FALLBACK)


def _hands(
    layers: Mapping[str, Layer], alpha: Callable[[str], np.ndarray], skin: np.ndarray
) -> list[np.ndarray]:
    """Skin-tone blobs of body and pose outside the face, at the sides and mid-height."""
    height, width = layers["body"].alpha.shape
    rgb = layers["body"].rgb
    if "pose" in layers:
        rgb = np.where(alpha("pose")[..., None], layers["pose"].rgb, rgb)
    close = np.sqrt(((rgb - skin) ** 2).sum(axis=2)) <= HAND_DIST
    labels, count = _label((alpha("body") | alpha("pose")) & close & ~alpha("face"))
    hands = []
    for index in range(1, count + 1):
        blob = labels == index
        if blob.sum() < HAND_MIN_AREA * width * height:
            continue
        ys, xs = np.nonzero(blob)
        cx, cy = xs.mean() / width, ys.mean() / height
        if abs(cx - 0.5) > LATERAL and HAND_BAND[0] < cy < HAND_BAND[1]:
            hands.append(blob)
    return hands


def _hand_flags(
    layers: Mapping[str, Layer],
    alpha: Callable[[str], np.ndarray],
    later: Callable[[str], np.ndarray],
) -> set[str]:
    skin = _skin(layers)
    hands = _hands(layers, alpha, skin)
    if not hands:
        return set()
    shape = layers["body"].alpha.shape
    final = np.zeros((*shape, 3), np.int16)
    owner = np.full(shape, -1, np.int8)
    for number, name in enumerate(PART_LAYERS):
        if name in layers:
            solid = layers[name].alpha
            final[solid] = layers[name].rgb[solid]
            owner[solid] = number
    skin_on_top = (owner >= 0) & (np.sqrt(((final - skin) ** 2).sum(axis=2)) <= HAND_DIST)
    prop_owner = owner == PART_LAYERS.index("prop")

    body_seen = alpha("body") & ~later("body")
    seen = body_seen | (alpha("pose") & ~later("pose"))
    regions, _ = _label(seen)
    every_hand = np.logical_or.reduce(hands)
    trunk = body_seen & ~every_hand

    flags: set[str] = set()
    for hand in hands:
        hidden = hand & ~skin_on_top
        if _share(hand, hidden) >= HIDDEN:
            under_prop = int((hidden & prop_owner).sum()) * 2 >= int(hidden.sum())
            flags.add("HAND_UNDER_PROP" if under_prop else "HAND_HIDDEN")
            continue
        joined = any(trunk[regions == n].any() for n in np.unique(regions[hand & seen]) if n)
        if not joined:
            flags.add("HAND_FLOATING")
    if "prop" in layers:
        steps = max(1, round(NEAR * shape[0]))
        if not (_grow(alpha("prop"), steps) & every_hand).any():
            flags.add("PROP_FLOATING")
    return flags


# Entry point -----------------------------------------------------------------------------


def check_combinations(
    rig: Rig,
    parts: Callable[[Combination], Mapping[str, bytes]],
    *,
    sample: Iterable[Combination] | None = None,
) -> ComboReport:
    """Hard flags of the sampled combinations; ``parts`` returns layer name to PNG bytes."""
    reducer = Reducer()
    problems: list[Problem] = []
    checked = 0
    for combination in sample if sample is not None else sample_combinations(rig):
        checked += 1
        layers = {name: reducer.layer(data) for name, data in parts(combination).items()}
        problems.extend(Problem(combination.label, flag) for flag in hard_flags(layers))
    return ComboReport(checked, tuple(problems))


__all__ = [
    "HARD_FLAGS",
    "ComboReport",
    "Combination",
    "Layer",
    "Problem",
    "Reducer",
    "check_combinations",
    "hard_flags",
    "sample_combinations",
]
