from __future__ import annotations

import pytest

from app.routers.videos import download_filename


def test_hangul_title_is_kept_and_the_fallback_is_ascii() -> None:
    name, fallback = download_filename("고양이 이야기", "v_1", ".mp4")
    assert name == "고양이 이야기.mp4"
    assert fallback == "v_1.mp4"


def test_ascii_part_of_a_mixed_title_stays_in_the_fallback() -> None:
    name, fallback = download_filename("Cat 이야기", "v_1", ".srt")
    assert (name, fallback) == ("Cat 이야기.srt", "Cat.srt")


def test_characters_windows_forbids_are_removed() -> None:
    name, _ = download_filename('a<b>:"c"/d\\e|f?g*h', "v_1", ".mp4")
    assert name == "a b c d e f g h.mp4"


def test_long_titles_are_cut() -> None:
    name, _ = download_filename("가" * 200, "v_1", ".mp4")
    assert name == "가" * 60 + ".mp4"


@pytest.mark.parametrize("title", ["", "  ..  ", "???", "con", "NUL.x"])
def test_unusable_titles_fall_back_to_the_id(title: str) -> None:
    assert download_filename(title, "v_1", ".mp4") == ("v_1.mp4", "v_1.mp4")
