"""The kept reference frames are readable only through the head revision's summary."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.schemas.video import ReferenceLook, ReferenceSummary

PNG = b"\x89PNG\r\n\x1a\nsynthetic"


def _runtime(client: TestClient) -> Any:
    return client.app.state.runtime  # type: ignore[attr-defined]


def _video(client: TestClient) -> str:
    project = client.post("/api/v1/projects", json={"title": "Synthetic", "language": "en"})
    created = client.post(
        f"/api/v1/projects/{project.json()['id']}/videos",
        json={"from_video_id": None, "preset_id": None},
    )
    assert created.status_code == 201
    return created.json()["id"]


def _keep(client: TestClient, vid: str, *, names: list[str], write: int) -> str:
    """Commit a revision whose reference names ``names`` and store ``write`` frames."""
    runtime = _runtime(client)
    head = runtime.project_store.get_video(vid)
    reference_id = runtime.project_store.new_id("rf")
    runtime.services.reference.frames.put(
        head.project_id, vid, reference_id, [PNG + bytes([i]) for i in range(write)]
    )
    summary = ReferenceSummary(
        id=reference_id,
        kind="file",
        host=None,
        status="analyzed",
        source_deleted=True,
        measured=None,
        style=ReferenceLook(palette=["#112233"], frames=names),
    )
    runtime.project_store.append_revision(
        head.model_copy(update={"revision": head.revision + 1, "reference": summary})
    )
    return reference_id


def _path(vid: str, n: int) -> str:
    return f"/api/v1/videos/{vid}/reference/frames/{n}"


def test_reference_frame_is_the_kept_png_and_never_cached_blindly(client: TestClient) -> None:
    vid = _video(client)
    _keep(client, vid, names=["frame_0.png", "frame_1.png"], write=2)

    first = client.get(_path(vid, 0))
    second = client.get(_path(vid, 1))

    assert first.status_code == 200 and first.content == PNG + b"\x00"
    assert second.content == PNG + b"\x01"
    assert first.headers["content-type"] == "image/png"
    assert first.headers["cache-control"] == "private, no-cache"


@pytest.mark.parametrize("n", [2, 3, 4, -1])
def test_reference_frame_past_the_kept_count_is_not_found(client: TestClient, n: int) -> None:
    vid = _video(client)
    _keep(client, vid, names=["frame_0.png", "frame_1.png"], write=2)

    response = client.get(_path(vid, n))

    assert response.status_code == 404 and response.json()["code"] == "not_found"


def test_reference_frame_without_summary_style_or_file_is_not_found(client: TestClient) -> None:
    vid = _video(client)
    assert client.get(_path(vid, 0)).status_code == 404
    _keep(client, vid, names=["frame_0.png", "frame_1.png"], write=1)

    assert client.get(_path(vid, 0)).status_code == 200
    assert client.get(_path(vid, 1)).status_code == 404
    assert client.get(_path("v_0hzb7bexv28termtt2ypc6trzt", 0)).status_code == 404


def test_reference_frame_of_a_replaced_reference_is_not_read(client: TestClient) -> None:
    vid = _video(client)
    old = _keep(client, vid, names=["frame_0.png"], write=1)
    _keep(client, vid, names=["frame_0.png"], write=0)

    runtime = _runtime(client)
    head = runtime.project_store.get_video(vid)
    assert head.reference is not None and head.reference.id != old
    assert client.get(_path(vid, 0)).status_code == 404


def test_reference_frame_is_not_served_when_hosted(client: TestClient) -> None:
    vid = _video(client)
    _keep(client, vid, names=["frame_0.png"], write=1)
    _runtime(client).settings.deployment = "hosted"

    assert client.get(_path(vid, 0)).status_code == 404
