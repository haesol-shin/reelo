#!/usr/bin/env python3
"""Draw the concept card pictures with the repository renderer.

Outputs go to frontend/src/features/concept/pictures/:
  story-<story>-<style>.png and @2x   story-type cards, 200x150 and 400x300
  style-<style>.png and @2x           art style cards, 200x150 and 400x300

No model and no network. Every scene is a rest frame of RenderService: parts from
PixelPartsBuilder, layer from BuiltinLayerDrawer, frame from RenderService._rest with
captions off (the pictures hold no text). The art style card pictures use RenderService.compose.
Pillow only crops, scales and lays the scenes out in the card box and draws plain shapes
(arrow, equals sign, number dots). The output is byte-for-byte repeatable.

Run it in an isolated environment from the repository root:
    uv run --python 3.11 --with pillow==13.0.0 --with pydantic==2.14.3 --with numpy==2.2.6 \
        --with pyyaml==6.0.3 --with jsonschema==4.26.0 --with fonttools==4.68.0 \
        python scripts/render_story_pictures.py [--out DIR]
"""

from __future__ import annotations

import argparse
import copy
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "core"))

from PIL import Image, ImageDraw  # noqa: E402

from app.plugins.registry import Registry  # noqa: E402
from app.schemas.video import Video  # noqa: E402
from app.services.render import BuiltinLayerDrawer, PixelPartsBuilder, RenderService  # noqa: E402

VALID = ROOT / "fixtures" / "contracts" / "valid"
CARDS = ROOT / "core" / "app" / "catalog" / "format_cards"
DEFAULT_OUT = ROOT / "frontend" / "src" / "features" / "concept" / "pictures"

ART_STYLES = ("pixel", "flat", "cutout")
PIC = (200, 150)  # card picture box
BG = (236, 239, 244)  # ground between the scenes
INK = (59, 66, 82)  # arrow and equals sign
DOT = (242, 160, 61)  # number dots
RADIUS = 6  # scene tile corner at 1x
CROP_H = 900  # frame rows a tile shows; the width follows the tile aspect
CROP_CY = 700
STYLE_TOP = 250  # first frame row of the art style card crop (1080x810)
STYLE_LINE = "인터넷이 하루 멈춘다면?"


class Token:
    def is_set(self): return False
    def raise_if_set(self): return None
    def wait(self, seconds): return False


reg = Registry()
reg.load()
parts_builder = PixelPartsBuilder(reg)
layers = BuiltinLayerDrawer(reg)
service = RenderService(media=None, artifacts=None, catalog=reg)  # type: ignore[arg-type]


def make_video(*, style, theme, background, expression, pose, slots=None, line=".", label="장면"):
    raw = json.loads((VALID / "video_ko_just_three.json").read_text(encoding="utf-8"))
    scene = json.loads((VALID / "scene_full_stage.json").read_text(encoding="utf-8"))
    for item in scene["lines"]:
        item["display_text"] = item["speech_text"] = line
        item["highlight"] = []
    scene["beat_label"] = label
    scene["visual"]["background_id"] = background
    scene["visual"]["elements"] = []
    placement = scene["visual"]["characters"][0]
    placement["expression_id"], placement["pose_id"] = expression, pose
    st = raw["settings"]
    st["visual"]["art_style"] = reg.pin("art_style", style).model_dump()
    st["visual"]["theme_id"] = theme
    st["visual"]["character"]["slots"].update(slots or {})
    st["format"].update(card_id="what_if", story_structure="hypothetical", character_role="subject",
                        progress_mode="none")
    st["format"]["layout"] = reg.pin("template", "full_stage").model_dump()
    st["caption"]["mode"] = "phrase"
    raw["script"]["title"] = None
    raw["scenes"] = {scene["id"]: scene}
    raw["scene_order"] = [scene["id"]]
    return Video.model_validate(raw), scene["id"]


def frame(video, scene_id, *, captions):
    scene = video.scenes[scene_id]
    placement = scene.visual.characters[0]
    style = video.settings.visual.art_style
    parts = parts_builder.build_parts(style, video.settings.visual.character,
                                      placement.expression_id, placement.pose_id, 0, cancel=Token())
    parts = {**parts, **parts_builder.theme_parts(style, video.settings.visual.theme_id)}
    layer, _ = layers.draw_layer(video.settings.format.layout, scene, (1080, 1920), parts, 0,
                                 cancel=Token())
    if captions:
        image, _ = service.compose(video, scene_id, parts, layer)
    else:
        image, _ = service._rest(video, scene_id, parts, layer, captions=False)
    return image.convert("RGB")


OTHER = {"body": "body_round", "hat": "hat_crown", "prop": "prop_mug"}
# Small scenes of each story type. The same for every art style.
SCENES = {
    # three parts told in turn: one character, three places, three beats
    "just_three": [
        dict(theme="day", background="bg_village", expression="expr_happy", pose="pose_idle"),
        dict(theme="day", background="bg_classroom", expression="expr_happy", pose="pose_wave"),
        dict(theme="day", background="bg_park", expression="expr_surprised", pose="pose_idle"),
    ],
    # now, then the changed world: daytime village, then a night city
    "what_if": [
        dict(theme="day", background="bg_village", expression="expr_happy", pose="pose_idle"),
        dict(theme="moonlight", background="bg_city_night", expression="expr_surprised", pose="pose_wave"),
    ],
    # the subject and what it is compared to: two different characters in daylight
    "its_like": [
        dict(theme="day", background="bg_classroom", expression="expr_happy", pose="pose_idle"),
        dict(theme="day", background="bg_park", expression="expr_happy", pose="pose_idle", slots=OTHER),
    ],
}


def tile(image, w, h, scale):
    """The frame cropped around the character at the tile aspect, scaled to w*h with rounded corners."""
    cw = round(CROP_H * w / h)
    x0, y0 = 540 - cw // 2, CROP_CY - CROP_H // 2
    img = image.crop((x0, y0, x0 + cw, y0 + CROP_H)).resize((w * scale, h * scale), Image.LANCZOS)
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.size[0] - 1, img.size[1] - 1), RADIUS * scale, fill=255)
    return img, mask


def layout(story, frames, s):
    canvas = Image.new("RGB", (PIC[0] * s, PIC[1] * s), BG)
    d = ImageDraw.Draw(canvas)
    if story == "just_three":
        tw, th, gap, x0, y0 = 56, 110, 6, 10, 12
        for i, image in enumerate(frames):
            x = x0 + i * (tw + gap)
            img, mask = tile(image, tw, th, s)
            canvas.paste(img, (x * s, y0 * s), mask)
            for k in range(i + 1):  # i+1 dots under tile i: the number as dots
                cx = x + tw / 2 + (k - i / 2) * 9
                cy = y0 + th + 13
                d.ellipse(((cx - 3) * s, (cy - 3) * s, (cx + 3) * s, (cy + 3) * s), fill=DOT)
        return canvas
    tw, th, y0 = 76, 130, 10
    for x, image in zip((10, 114), frames):
        img, mask = tile(image, tw, th, s)
        canvas.paste(img, (x * s, y0 * s), mask)
    cx, cy = 100, y0 + th / 2
    if story == "what_if":  # arrow: now to the changed world
        d.polygon([((cx - 8) * s, (cy - 9) * s), ((cx - 8) * s, (cy + 9) * s), ((cx + 8) * s, cy * s)], fill=INK)
    else:  # equals sign: this is like that
        for dy in (-5, 5):
            d.rounded_rectangle(((cx - 8) * s, (cy + dy - 2) * s, (cx + 8) * s, (cy + dy + 2) * s), 2 * s, fill=INK)
    return canvas


def save(image, path):
    image.save(path, optimize=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    out = ap.parse_args().out
    out.mkdir(parents=True, exist_ok=True)
    for style in ART_STYLES:
        # art style card: the card layout with the sample line, 4:3 window of the frame
        video, sid = make_video(style=style, theme="day", background="bg_village", expression="expr_happy",
                                pose="pose_wave", line=STYLE_LINE)
        window = frame(video, sid, captions=True).crop((0, STYLE_TOP, 1080, STYLE_TOP + 810))
        for scale, suffix in ((1, ""), (2, "@2x")):
            save(window.resize((PIC[0] * scale, PIC[1] * scale), Image.LANCZOS), out / f"style-{style}{suffix}.png")
        for story, specs in SCENES.items():
            frames = [frame(*make_video(style=style, **copy.deepcopy(spec)), captions=False) for spec in specs]
            for scale, suffix in ((1, ""), (2, "@2x")):
                save(layout(story, frames, scale), out / f"story-{story}-{style}{suffix}.png")
    print(f"wrote {len(ART_STYLES) * (2 + 2 * len(SCENES))} pictures to {out}")


if __name__ == "__main__":
    main()
