"""Builtin pixel props, side characters and emote bubbles load and rasterize."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.services.render.sprites import load_sprite, rasterize

SPRITES = (
    Path(__file__).resolve().parents[2] / "app" / "plugins" / "art_styles" / "pixel" / "sprites"
)

NEW_SPRITES = [
    "icon_scroll",
    "icon_computer",
    "icon_lightbulb",
    "icon_chest",
    "icon_clock",
    "icon_heart",
    "npc_king",
    "npc_dog",
    "npc_cat",
    "emote_question",
    "emote_exclaim",
]


@pytest.mark.parametrize("sprite_id", NEW_SPRITES)
def test_sprite_loads_and_rasterizes_at_icon_and_native_scale(sprite_id: str) -> None:
    sprite = load_sprite(SPRITES / f"{sprite_id}.json", sprite_id)
    assert sprite.cells()
    for cell in (None, 12):
        image = rasterize(sprite, cell)
        size = cell or sprite.scale
        assert image.size == (sprite.width * size, sprite.height * size)
        assert image.getchannel("A").getbbox() is not None
