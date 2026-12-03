"""Scene data: choose one scene's visual from the catalog ids the app allows.

The module also holds the small plumbing the scene routes share: the prompt
loader, the JSON request with one repair call, and the UUIDv7 id issuer. It
keeps every result as a `ChangePlan` op so the service never writes state.
"""

from __future__ import annotations

import json
import secrets
import threading
import time
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Any, TypeVar

from pydantic import BaseModel, Field, ValidationError

from app.ports import (
    AppError,
    CatalogPort,
    JobContext,
    LlmPart,
    LlmPort,
    LlmRequest,
    LlmResult,
    LlmTask,
    UnknownCatalogId,
    canonical_json,
)
from app.schemas.change import Op, SetOp
from app.schemas.common import (
    CaptionMode,
    CatalogId,
    CharacterRole,
    ContractModel,
    EntityId,
    Origin,
)
from app.schemas.job import Stage, WaitingOn
from app.schemas.scene import (
    Anchor,
    AssetLike,
    Element,
    ElementKind,
    Placement,
    PlacementAnchor,
    Scene,
    SceneMotion,
    SceneVisual,
    Shot,
    TransitionIn,
    is_emote,
    is_prop,
    is_side_figure,
)
from app.schemas.settings import ProgressMode
from app.schemas.style_manifest import StyleManifest
from app.schemas.video import Video

SCENE_PROMPTS = Path(__file__).resolve().parent / "prompts" / "scene"
SCENE_DATA_MAX_TOKENS = 800

_CROCKFORD32 = "0123456789abcdefghjkmnpqrstvwxyz"
_UUID7_LOCK = threading.Lock()
_LAST_UUID7_MS = 0
_UUID7_RANDOM_BITS = 62
_UUID7_RAND_A_MASK = 0x0FFF

TModel = TypeVar("TModel", bound=BaseModel)


class ElementChoice(ContractModel):
    kind: ElementKind
    value: Annotated[str, Field(min_length=1, max_length=300)]
    anchor: Anchor
    reveal_line_id: EntityId | None = None


class SceneDataResponse(ContractModel):
    scene_id: EntityId
    background_id: CatalogId
    expression_id: CatalogId | None = None
    pose_id: CatalogId | None = None
    shot: Shot
    anchor: PlacementAnchor | None = None
    motion: SceneMotion | None = None
    elements: Annotated[list[ElementChoice], Field(max_length=6)] = Field(
        default_factory=list
    )


ENTRY_MOTIONS = (SceneMotion.none, SceneMotion.pop, SceneMotion.move)
"""Motions the model may pick; `bob` is a concept setting, not a per-scene entry."""

BOTTOM_ROW = (PlacementAnchor.left, PlacementAnchor.center, PlacementAnchor.right)


@dataclass(frozen=True)
class SceneSlot:
    """Where a scene sits in the video and which caption mode shows its lines."""

    first: bool
    last: bool
    caption_mode: CaptionMode


@dataclass(frozen=True)
class SceneCatalog:
    """Ids the current art style and the video materials allow."""

    backgrounds: tuple[str, ...]
    expressions: tuple[str, ...]
    poses: tuple[str, ...]
    assets: tuple[str, ...]
    materials: tuple[str, ...]


def load_scene_prompt(route: str) -> str:
    """Read a scene route prompt next to this module, independent of the cwd."""
    path = SCENE_PROMPTS / route / "prompt.md"
    try:
        return path.read_text(encoding="utf-8")
    except OSError as error:
        raise AppError("internal", detail={"prompt_route": route}) from error


def new_entity_id(prefix: str) -> str:
    """Issue an app id in the CONTRACTS 1.1 form: TypeID over a UUIDv7.

    The story service has no id issuer port, so the module issues the same
    UUIDv7 layout `ProjectStore.new_id` produces and keeps the process
    monotonic when two ids fall in the same millisecond.
    """
    return f"{prefix}_{_typeid_body(_uuid7().int)}"


def _uuid7() -> uuid.UUID:
    global _LAST_UUID7_MS
    with _UUID7_LOCK:
        now_ms = time.time_ns() // 1_000_000
        milliseconds = max(now_ms, _LAST_UUID7_MS + 1)
        _LAST_UUID7_MS = milliseconds
    random_bits = secrets.token_bytes(10)
    value = (milliseconds & 0xFFFF_FFFF_FFFF) << 80
    value |= 0x7 << 76
    value |= int.from_bytes(random_bits[:2], "big") & _UUID7_RAND_A_MASK
    value |= 0b10 << 62
    value |= int.from_bytes(random_bits[2:], "big") & ((1 << _UUID7_RANDOM_BITS) - 1)
    return uuid.UUID(int=value)


def _typeid_body(value: int) -> str:
    """26 Crockford base32 characters; the first one carries the top 3 bits."""
    return "".join(
        _CROCKFORD32[(value >> (5 * index)) & 0x1F] for index in range(25, -1, -1)
    )


def ask_json(
    *,
    route: str,
    task: LlmTask,
    schema_model: type[TModel],
    parts: list[LlmPart],
    validate: Callable[[TModel], list[str]],
    llm: LlmPort,
    ctx: JobContext,
    max_output_tokens: int,
) -> TModel:
    """Ask one route, check schema and app rules, and repair once on failure."""
    system = load_scene_prompt(route)
    schema = schema_model.model_json_schema()
    request_parts = list(parts)
    problems = ["no request was sent"]
    for _ in range(2):
        ctx.cancel.raise_if_set()
        result = llm.complete(
            LlmRequest(
                task=task,
                route=route,
                system=system,
                parts=request_parts,
                output_schema=schema,
                max_output_tokens=max_output_tokens,
            ),
            owner_id=ctx.owner_id,
            cancel=ctx.cancel,
            deadline=ctx.deadline,
            on_request=ctx.record_request,
        )
        ctx.record_usage(result.usage)
        model, problems = _checked(result, schema_model, validate)
        if model is not None:
            return model
        request_parts = [*parts, _repair_part(result, problems)]
    raise AppError("llm_invalid_output", detail={"route": route, "problems": problems[:4]})


def _checked(
    result: LlmResult,
    schema_model: type[TModel],
    validate: Callable[[TModel], list[str]],
) -> tuple[TModel | None, list[str]]:
    payload: Any = result.parsed
    if payload is None:
        try:
            payload = json.loads(result.text)
        except json.JSONDecodeError:
            return None, ["output is not JSON"]
    if not isinstance(payload, dict):
        return None, ["output must be a JSON object"]
    try:
        model = schema_model.model_validate(payload)
    except ValidationError as error:
        return None, [
            f"{_pointer(item['loc'])}: {item['msg']}" for item in error.errors()[:6]
        ]
    problems = validate(model)
    if problems:
        return None, problems
    return model, []


def _pointer(loc: Sequence[object]) -> str:
    parts = [str(item) for item in loc]
    return "/".join(parts) if parts else "(root)"


def _repair_part(result: LlmResult, problems: list[str]) -> LlmPart:
    payload = {
        "repair": {
            "problems": problems[:6],
            "previous_output": result.parsed
            if result.parsed is not None
            else result.text[:2000],
        }
    }
    return LlmPart(kind="text", text=json.dumps(payload, ensure_ascii=False, sort_keys=True))


def scene_catalog(catalog: CatalogPort, video: Video) -> SceneCatalog:
    """Allowed ids for this video: the pinned art style theme plus the materials."""
    ref = video.settings.visual.art_style
    try:
        manifest = catalog.get("art_style", ref.id, ref.revision)
    except UnknownCatalogId as error:
        raise AppError(
            "unknown_catalog_id", detail={"kind": "art_style", "id": ref.id}
        ) from error
    if not isinstance(manifest, StyleManifest):
        raise AppError("unknown_catalog_id", detail={"kind": "art_style", "id": ref.id})
    theme_id = video.settings.visual.theme_id
    theme = next((item for item in manifest.themes if item.id == theme_id), None)
    if theme is None:
        raise AppError("unknown_catalog_id", detail={"kind": "theme", "id": theme_id})
    return SceneCatalog(
        backgrounds=tuple(theme.backgrounds),
        expressions=tuple(manifest.rig.expressions),
        poses=tuple(manifest.rig.poses),
        assets=tuple(asset.id for asset in manifest.assets),
        materials=tuple(item.id for item in video.material),
    )


def plan_scene_data(
    video: Video,
    scene_ids: list[str],
    *,
    llm: LlmPort,
    catalog: CatalogPort,
    ctx: JobContext,
) -> list[Op]:
    """Fill the visual of every requested scene with one op per scene."""
    chosen = _ordered_scenes(video, scene_ids)
    if not chosen:
        return []
    choices = scene_catalog(catalog, video)
    role_none = video.settings.format.character_role == CharacterRole.none
    progress_mode = video.settings.format.progress_mode
    ops: list[Op] = []
    total = len(chosen)
    video_part = _video_part(video, choices, role_none)
    order = list(video.scene_order)
    backgrounds = {
        scene_id: scene.visual.background_id
        for scene_id, scene in video.scenes.items()
        if scene.visual is not None
    }
    with ctx.stage(Stage.llm_scene_data):
        for done, scene in enumerate(chosen):
            ctx.progress(done=done, total=total, waiting_on=WaitingOn.llm)
            slot = scene_slot(video, scene.id)
            position = order.index(scene.id)
            before = backgrounds.get(order[position - 1]) if position > 0 else None
            response = ask_json(
                route="scene_data",
                task=LlmTask.scene_data,
                schema_model=SceneDataResponse,
                parts=[video_part, _scene_part(scene, slot, before)],
                validate=lambda item: _scene_problems(
                    item, scene, choices, role_none, progress_mode, slot
                ),
                llm=llm,
                ctx=ctx,
                max_output_tokens=SCENE_DATA_MAX_TOKENS,
            )
            backgrounds[scene.id] = response.background_id
            visual = _build_visual(
                scene, response, role_none, scene_transition(slot, before, response.background_id)
            )
            ops.append(
                SetOp(
                    op="set",
                    path=f"/scenes/{scene.id}/visual",
                    value=visual.model_dump(mode="json"),
                    origin=Origin.llm,
                )
            )
        ctx.progress(done=total, total=total, waiting_on=None)
    return ops


def _ordered_scenes(video: Video, scene_ids: Sequence[str]) -> list[Scene]:
    wanted = set(scene_ids)
    unknown = [scene_id for scene_id in wanted if scene_id not in video.scenes]
    if unknown:
        raise AppError("validation_failed", detail={"unknown_scene_ids": sorted(unknown)})
    return [video.scenes[scene_id] for scene_id in video.scene_order if scene_id in wanted]


def _video_part(
    video: Video,
    choices: SceneCatalog,
    role_none: bool,
) -> LlmPart:
    payload = {
        "language": video.settings.language.value,
        "register": video.settings.format.register_value.value,
        "humor": video.settings.format.humor.value,
        "character_role": video.settings.format.character_role.value,
        "progress_mode": video.settings.format.progress_mode.value,
        "caption_mode": video.settings.caption.mode.value,
        "theme_id": video.settings.visual.theme_id,
        "materials": [{"id": item.id, "text": item.text} for item in video.material],
        "allowed": {
            "backgrounds": list(choices.backgrounds),
            "expressions": [] if role_none else list(choices.expressions),
            "poses": [] if role_none else list(choices.poses),
            "assets": list(choices.assets),
            "materials": [item.id for item in video.material],
            "sfx": [],
        },
    }
    return LlmPart(kind="text", text=canonical_json(payload).decode("utf-8"))


def _scene_part(scene: Scene, slot: SceneSlot, previous_background_id: str | None) -> LlmPart:
    payload = {
        "scene": {
            "id": scene.id,
            "first": slot.first,
            "last": slot.last,
            "previous_background_id": previous_background_id,
            "beat_id": scene.beat_id,
            "beat_label": scene.beat_label,
            "lines": [
                {
                    "id": line.id,
                    "display_text": line.display_text,
                    "speech_text": line.speech_text,
                }
                for line in scene.lines
            ],
        },
    }
    return LlmPart(kind="text", text=canonical_json(payload).decode("utf-8"))


def _scene_problems(
    response: SceneDataResponse,
    scene: Scene,
    choices: SceneCatalog,
    role_none: bool,
    progress_mode: ProgressMode,
    slot: SceneSlot,
) -> list[str]:
    problems: list[str] = []
    if response.scene_id != scene.id:
        problems.append(f"scene_id must stay {scene.id}")
    if response.background_id not in choices.backgrounds:
        problems.append(f"background_id {response.background_id} is not an allowed background")
    if not role_none:
        if response.expression_id not in choices.expressions:
            problems.append("expression_id must be one of the allowed expressions")
        if response.pose_id not in choices.poses:
            problems.append("pose_id must be one of the allowed poses")
        if response.anchor is None:
            problems.append("anchor is required when the video has a character")
        if response.motion not in ENTRY_MOTIONS:
            problems.append("motion must be none, pop or move")
    problems.extend(
        shot_problems(response.shot, response.anchor, response.elements, slot, not role_none)
    )
    line_ids = {line.id for line in scene.lines}
    problems.extend(_element_problems(response, choices, line_ids, progress_mode))
    return problems


def scene_transition(
    slot: SceneSlot, previous_background_id: str | None, background_id: str
) -> TransitionIn:
    """How a scene starts: the first scene and a change of place fade in, the rest cut."""
    if slot.first or background_id != previous_background_id:
        return TransitionIn.fade
    return TransitionIn.cut


def shot_problems(
    shot: Shot | None,
    anchor: PlacementAnchor | None,
    elements: Sequence[AssetLike],
    slot: SceneSlot,
    has_character: bool,
) -> list[str]:
    """What a shot needs from the scene: its elements, its place in the video, its anchor."""
    problems: list[str] = []
    kinds = {element.kind for element in elements}
    if shot is Shot.close and anchor is not None and anchor not in BOTTOM_ROW:
        problems.append("a close shot keeps the character on the bottom row")
    if shot is Shot.prop_focus and not (
        ElementKind.code in kinds or any(is_prop(element) for element in elements)
    ):
        problems.append("a prop_focus shot needs a prop asset or code element to enlarge")
    if shot is Shot.summary:
        if not slot.last:
            problems.append("only the last scene may use the summary shot")
        if ElementKind.label not in kinds:
            problems.append("a summary shot needs label elements for its card")
    if shot is Shot.dialog and slot.caption_mode is not CaptionMode.typewriter:
        problems.append("a dialog shot needs caption_mode typewriter")
    problems.extend(_figure_problems(shot, anchor, elements, has_character))
    return problems


def _figure_problems(
    shot: Shot | None,
    anchor: PlacementAnchor | None,
    elements: Sequence[AssetLike],
    has_character: bool,
) -> list[str]:
    """The side character of a two shot and the emote bubble over the hero."""
    problems: list[str] = []
    sides = sum(is_side_figure(element) for element in elements)
    if shot is Shot.two_shot:
        if not has_character:
            problems.append("a two_shot needs the character")
        if sides != 1:
            problems.append("a two_shot needs exactly one npc_* asset element")
        if anchor is not None and anchor is not PlacementAnchor.left:
            problems.append("a two_shot keeps the character at the bottom left")
    elif sides:
        problems.append("an npc_* asset element needs the two_shot shot")
    emotes = sum(is_emote(element) for element in elements)
    if emotes > 1:
        problems.append("use at most one emote_* asset element in a scene")
    if emotes and not has_character:
        problems.append("an emote_* bubble needs the character")
    return problems


def scene_slot(video: Video, scene_id: str) -> SceneSlot:
    position = video.scene_order.index(scene_id)
    return SceneSlot(
        first=position == 0,
        last=position == len(video.scene_order) - 1,
        caption_mode=video.settings.caption.mode,
    )


def _element_problems(
    response: SceneDataResponse,
    choices: SceneCatalog,
    line_ids: set[str],
    progress_mode: ProgressMode,
) -> list[str]:
    problems: list[str] = []
    for element in response.elements:
        if (
            progress_mode is not ProgressMode.none
            and element.kind is ElementKind.label
            and element.anchor is Anchor.top
        ):
            problems.append(
                "a label at the top anchor repeats the progress box;"
                " use another anchor or drop the label"
            )
        if element.kind is ElementKind.asset and element.value not in choices.assets:
            problems.append(f"element asset {element.value} is not an allowed asset")
        if element.kind is ElementKind.material and element.value not in choices.materials:
            problems.append(f"element material {element.value} is not a material of this video")
        if element.reveal_line_id is not None and element.reveal_line_id not in line_ids:
            problems.append(f"reveal_line_id {element.reveal_line_id} is not a line of this scene")
    return problems


def _build_visual(
    scene: Scene,
    response: SceneDataResponse,
    role_none: bool,
    transition_in: TransitionIn,
) -> SceneVisual:
    characters: list[Placement] = []
    if not role_none:
        expression_id = response.expression_id
        pose_id = response.pose_id
        if (
            expression_id is None
            or pose_id is None
            or response.anchor is None
            or response.motion is None
        ):
            raise AppError("llm_invalid_output", detail={"scene_id": scene.id})
        characters = [
            Placement(
                anchor=response.anchor,
                expression_id=expression_id,
                pose_id=pose_id,
                motion=response.motion,
            )
        ]
    elements = [
        Element(
            id=new_entity_id("e"),
            kind=item.kind,
            value=item.value,
            anchor=item.anchor,
            reveal_line_id=item.reveal_line_id,
        )
        for item in response.elements
    ]
    return SceneVisual(
        background_id=response.background_id,
        characters=characters,
        elements=elements,
        sfx=[],
        transition_in=transition_in,
        shot=response.shot,
    )
