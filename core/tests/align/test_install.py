"""The aligner environment carries the alignment path and the pinned wheel."""

from __future__ import annotations

import hashlib
import importlib.util
import tomllib
import zipfile
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[3]
ALIGN = REPO / "core" / "align_runtime"
SPEC = importlib.util.spec_from_file_location("install_whisperx", ALIGN / "install_whisperx.py")
assert SPEC is not None and SPEC.loader is not None
installer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(installer)


def test_install_whisperx_accepts_only_the_pinned_bytes(tmp_path) -> None:
    wheel = tmp_path / "whisperx.whl"
    content = b"synthetic wheel"
    wheel.write_bytes(content)
    pin = {"bytes": len(content), "sha256": hashlib.sha256(content).hexdigest()}
    assert installer.verified(wheel, pin)
    wheel.write_bytes(b"synthetic wheeX")
    assert not installer.verified(wheel, pin)
    wheel.write_bytes(content + b"x")
    assert not installer.verified(wheel, pin)
    wheel.write_bytes(content)
    pin["sha256"] = "0" * 64
    assert not installer.verified(wheel, pin)
    assert not installer.verified(tmp_path / "missing.whl", pin)


def test_install_rejects_wheel_metadata_that_disagrees_with_the_pin(tmp_path) -> None:
    wheel = tmp_path / "whisperx-3.8.6-py3-none-any.whl"
    with zipfile.ZipFile(wheel, "w") as archive:
        archive.writestr("whisperx-3.8.6.dist-info/METADATA", "Name: whisperx\nVersion: 3.8.5\n")
    pin = {
        "name": "whisperx",
        "version": "3.8.6",
        "bytes": wheel.stat().st_size,
        "sha256": installer.sha256(wheel),
    }
    with pytest.raises(SystemExit, match="metadata does not match"):
        installer.verify_wheel(wheel, pin)


def test_install_whisperx_checks_the_alignment_module(monkeypatch) -> None:
    def failing(name: str) -> None:
        assert name == "whisperx.alignment"
        raise ImportError("missing numpy")

    monkeypatch.setattr(installer.importlib, "import_module", failing)
    error = installer.alignment_import_error()
    assert error is not None and "missing numpy" in error
    monkeypatch.setattr(installer.importlib, "import_module", lambda name: None)
    assert installer.alignment_import_error() is None


def test_install_whisperx_check_reports_stale_environment(monkeypatch) -> None:
    monkeypatch.setattr(installer, "unused_packages", lambda: ["pyannote"])
    assert installer.main(["--check"]) == 2
    monkeypatch.setattr(installer, "unused_packages", lambda: [])
    assert installer.main(["--check"]) == 0


def test_install_whisperx_audit_manifest_tracks_the_installed_wheel_pin() -> None:
    pin = installer.pinned()
    assert installer.AUDIT_MANIFEST.read_text(encoding="utf-8") == installer.audit_manifest(pin)
    assert pin["url"].endswith(f"/whisperx-{pin['version']}-py3-none-any.whl")
    assert pin["bytes"] > 0


def test_align_runtime_lock_installs_only_the_alignment_path() -> None:
    lock = tomllib.loads((ALIGN / "poetry.lock").read_text(encoding="utf-8"))
    locked = {package["name"] for package in lock["package"]}
    assert locked.isdisjoint(installer.OMITTED_REQUIREMENTS.keys() | {"whisperx"})


def test_install_whisperx_deletes_the_unused_vad_model(tmp_path) -> None:
    model = tmp_path / installer.MODEL_FILE
    model.parent.mkdir(parents=True)
    model.write_bytes(b"synthetic model")
    keep = model.parent / "mel_filters.npz"
    keep.write_bytes(b"synthetic")
    installer.remove_model_file(tmp_path)
    assert not model.exists()
    assert keep.exists()
    installer.remove_model_file(tmp_path)


def test_install_whisperx_prunes_the_packages_alignment_never_imports() -> None:
    assert set(installer.PRUNED) == {"hf-xet", "networkx", "setuptools"}
