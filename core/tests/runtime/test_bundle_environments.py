"""The bundle holds two environments; these checks pin how the builder makes and gates them."""

from __future__ import annotations

import hashlib
import importlib
import json
import re
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml

from tests.runtime.test_packaging import PACKAGING, REPO, build

GITHUB = REPO / ".github"
RELEASE = GITHUB / "workflows" / "release.yml"
BUNDLE_SMOKE = GITHUB / "workflows" / "bundle-smoke.yml"
BUILD_ACTION = "./.github/actions/build-bundle"
ACTION = REPO / BUILD_ACTION / "action.yml"


def make_dist_info(site: Path, name: str, version: str) -> None:
    info = site / f"{name}-{version}.dist-info"
    info.mkdir(parents=True)
    (info / "METADATA").write_text(
        f"Metadata-Version: 2.1\nName: {name}\nVersion: {version}\n", encoding="utf-8"
    )


def test_21_dist_json_names_the_bundled_interpreter_and_the_aligner_folder() -> None:
    payload = build.distribution_settings("release", "python/bin/python3.11")
    assert payload["align_python"] == "python/bin/python3.11"
    assert payload["align_site"] == "align-site"


def test_21_build_info_carries_the_hash_of_the_aligner_lock() -> None:
    info = build.render_build_info(
        commit="a" * 40, os_name="linux", arch="x86_64", profile="release",
        python_version="3.11.18", dry_run=False,
    )
    expected = hashlib.sha256((REPO / "core" / "align_runtime" / "poetry.lock").read_bytes())
    assert info["align_lock_hash"] == expected.hexdigest()
    assert info["align_lock_hash"] != info["lock_hash"]


def test_21_notices_list_the_aligner_packages_in_their_own_section() -> None:
    lock = {"items": []}
    packages = [("pydantic", "2.0.0", "MIT")]
    text = build.render_notices(lock, packages, [("whisperx", "3.4.2", "BSD")])
    assert "## Aligner packages" in text
    assert text.index("| pydantic | 2.0.0 | MIT |") < text.index("## Aligner packages")
    assert text.index("## Aligner packages") < text.index("| whisperx | 3.4.2 | BSD |")
    assert "## Aligner packages" not in build.render_notices(lock, [("pydantic", "2.0.0", "MIT")])


def test_21_pth_file_in_the_aligner_folder_fails_the_build(tmp_path: Path) -> None:
    build.check_no_pth(tmp_path, "align-site")
    (tmp_path / "paths.pth").write_text("../site-packages\n", encoding="utf-8")
    with pytest.raises(build.BuildError, match="paths.pth"):
        build.check_no_pth(tmp_path, "align-site")


@pytest.mark.parametrize(
    "entry",
    ["pyannote_audio-3.3.2.dist-info", "torchcodec", "TorchVision-0.23.0.dist-info", "triton"],
)
def test_21_unused_package_in_the_aligner_folder_fails_the_build(
    tmp_path: Path, entry: str
) -> None:
    unused = ("pyannote", "torchcodec", "torchvision", "triton")
    make_dist_info(tmp_path, "torch", "2.8.0+cpu")
    (tmp_path / "whisperx").mkdir()
    build.check_unused_packages(tmp_path, unused)
    (tmp_path / entry).mkdir()
    with pytest.raises(build.BuildError, match="unused packages"):
        build.check_unused_packages(tmp_path, unused)


def test_21_the_unused_names_are_the_ones_the_aligner_installer_declares() -> None:
    installer = build.aligner_installer()
    assert set(installer.UNUSED) >= {"pyannote", "torchcodec", "torchvision", "triton"}


@pytest.mark.parametrize("installed_version", [None, "2.7.1+cpu", "2.8.0+cpu"])
def test_21_torch_version_must_be_the_one_the_environment_lock_pins(
    tmp_path: Path, installed_version: str | None,
) -> None:
    locked = "2.8.0+cpu"
    lock = tmp_path / "poetry.lock"
    lock.write_text(f'[[package]]\nname = "torch"\nversion = "{locked}"\n', encoding="utf-8")
    site = tmp_path / "site"
    site.mkdir()
    if installed_version is not None:
        make_dist_info(site, "torch", installed_version)

    if installed_version == locked:
        assert build.check_torch_version(site, lock, "align") == locked
    else:
        with pytest.raises(build.BuildError, match=re.escape(f"align torch is not {locked}")):
            build.check_torch_version(site, lock, "align")


def test_21_main_torch_guard_checks_only_the_main_site(tmp_path: Path) -> None:
    main_site = tmp_path / "site-packages"
    make_dist_info(main_site, "torchaudio", "2.8.0")
    make_dist_info(tmp_path / "align-site", "torch", "2.8.0+cpu")
    build.check_no_main_torch(main_site)

    make_dist_info(main_site, "Torch", "2.8.0+cpu")
    # importlib.metadata caches a folder listing by its mtime, which can stay equal on Windows.
    importlib.invalidate_caches()
    expected = re.escape("main site-packages contains torch 2.8.0+cpu")
    with pytest.raises(build.BuildError, match=expected):
        build.check_no_main_torch(main_site)


def test_21_bundle_ships_the_aligner_lock(tmp_path: Path) -> None:
    build.copy_core(tmp_path)
    path = Path("core") / "align_runtime" / "poetry.lock"
    assert (tmp_path / path).read_bytes() == (REPO / path).read_bytes()


def test_21_aligner_import_runs_with_a_cleared_environment(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: dict[str, object] = {}

    def fake_run(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        seen.update(argv=argv, env=kwargs["env"])
        return subprocess.CompletedProcess(argv, 0, "", "")

    monkeypatch.setattr(build, "run", fake_run)
    build.check_aligner_import(Path("python"), tmp_path)
    assert seen["argv"][-1] == "import whisperx.alignment"  # type: ignore[index]
    env = seen["env"]
    assert isinstance(env, dict)
    assert env["PYTHONPATH"] == str(tmp_path) and env["PYTHONNOUSERSITE"] == "1"
    assert not {"PATH", "PYTHONHOME", "VIRTUAL_ENV"} & set(env)
    assert env["NLTK_DATA"]


def test_21_wheels_install_without_dependencies_or_an_index(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[list[str]] = []
    monkeypatch.setattr(build.shutil, "which", lambda name: "/bin/uv")

    def fake_run(argv: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        calls.append(list(argv))
        return subprocess.CompletedProcess(argv, 0, "", "")

    monkeypatch.setattr(build, "run", fake_run)
    build.install_wheel(tmp_path / "env" / "python", tmp_path / "a.whl")
    assert calls[0][:5] == ["/bin/uv", "pip", "install", "--no-deps", "--no-index"]
    assert calls[0][-1] == str(tmp_path / "a.whl")


def test_21_finish_bundle_writes_the_aligner_fields_and_both_package_lists(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    bundle = tmp_path / "bundle"
    (bundle / "core" / "config").mkdir(parents=True)
    shutil_copy = (REPO / "core" / "config" / "runtime.lock.json")
    (bundle / "core" / "config" / "runtime.lock.json").write_bytes(shutil_copy.read_bytes())
    site, align = tmp_path / "site", tmp_path / "align"
    make_dist_info(site, "pydantic", "2.0.0")
    make_dist_info(align, "whisperx", "3.4.2")
    args = SimpleNamespace(profile="dev", commit="b" * 40, python_dir=None)
    interpreter = "python/bin/python3.11"
    build.finish_bundle(bundle, args, "linux", "x86_64", "3.11.18", site, align, interpreter)
    dist = json.loads((bundle / "dist.json").read_text("utf-8"))
    assert dist["align_python"] == "python/bin/python3.11" and dist["align_site"] == "align-site"
    notices = (bundle / "THIRD_PARTY_NOTICES.md").read_text("utf-8")
    assert "| pydantic | 2.0.0 |" in notices and "| whisperx | 3.4.2 |" in notices
    info = json.loads((bundle / "build-info.json").read_text("utf-8"))
    assert re.fullmatch(r"[0-9a-f]{64}", info["align_lock_hash"])


def test_21_installer_removes_the_aligner_folder_on_uninstall() -> None:
    text = (PACKAGING / "installer.iss.in").read_text(encoding="utf-8")
    assert 'Type: filesandordirs; Name: "{app}\\align-site"' in text


def bundle_steps() -> list[dict]:
    return yaml.safe_load(ACTION.read_text(encoding="utf-8"))["runs"]["steps"]


def test_21_workflow_passes_voice_only_to_the_release_matrix_legs() -> None:
    smoke = next(
        step["run"] for step in bundle_steps() if "packaging/smoke.py" in step.get("run", "")
    )
    assert smoke.count("--voice") == 1
    assert 'if [ "$PROFILE" = "release" ]' in smoke
    assert 'voice=(--voice)' in smoke and '"${voice[@]}"' in smoke


def test_21_workflow_frees_the_bundle_folder_before_the_smoke_run() -> None:
    commands = "\n".join(step["run"] for step in bundle_steps() if "run" in step)
    assert commands.index("rm -rf dist") < commands.index("packaging/smoke.py")
    after = commands[commands.index("packaging/smoke.py") :]
    assert "dist/" not in after.replace("dist-", "")


def test_21_workflow_gives_release_legs_a_longer_build_timeout() -> None:
    release = RELEASE.read_text(encoding="utf-8")
    assert "timeout-minutes: ${{ matrix.profile == 'release' && 150 || 60 }}" in release


def test_21_workflow_actions_stay_pinned_to_full_commits() -> None:
    for path in (RELEASE, BUNDLE_SMOKE, ACTION):
        uses = re.findall(r"uses: (\S+)", path.read_text(encoding="utf-8"))
        assert uses and all(u == BUILD_ACTION or re.fullmatch(r".+@[0-9a-f]{40}", u) for u in uses)


def test_21_a_marker_for_amd64_also_matches_the_windows_machine_name() -> None:
    from packaging.markers import Marker

    line = (
        'hf-xet==1.8.0 ; platform_machine == "x86_64" or platform_machine == "amd64" '
        'or platform_machine == "arm64" \\\n    --hash=sha256:' + "0" * 64 + "\n"
    )
    marker = line.split(" ; ", 1)[1].split("\\", 1)[0].strip()
    assert Marker(marker).evaluate({"platform_machine": "AMD64"}) is False
    fixed = build.accept_windows_machine(line)
    marker = fixed.split(" ; ", 1)[1].split("\\", 1)[0].strip()
    for machine in ("AMD64", "x86_64", "amd64", "arm64"):
        assert Marker(marker).evaluate({"platform_machine": machine}) is True
    assert Marker(marker).evaluate({"platform_machine": "ppc64le"}) is False
    assert fixed.endswith("--hash=sha256:" + "0" * 64 + "\n")
    assert build.accept_windows_machine("pytest==9.0.0\n") == "pytest==9.0.0\n"


def test_21_environment_sync_searches_every_index_for_the_locked_hashed_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[list[str]] = []
    monkeypatch.setattr(build.shutil, "which", lambda name: "uv")
    monkeypatch.setattr(build, "run", lambda argv, **kwargs: calls.append(list(argv)))
    build.create_environment(Path("python"), tmp_path / "r.txt", tmp_path / "env")
    sync = calls[-1]
    assert sync[:3] == ["uv", "pip", "sync"]
    assert "--require-hashes" in sync
    assert sync[sync.index("--index-strategy") + 1] == "unsafe-best-match"
    assert "--dry-run" not in sync
    build.create_environment(Path("python"), tmp_path / "r.txt", tmp_path / "env", dry_run=True)
    assert "--dry-run" in calls[-1]


PRUNE_HASH = " \\\n    --hash=sha256:" + "0" * 64 + "\n"


def test_22_requirements_filter_drops_exactly_the_listed_packages_with_their_hashes() -> None:
    second = " \\\n    --hash=sha256:" + "1" * 64 + "\n"
    text = (
        'numpy==2.2.6 ; python_version >= "3.11" \\\n    --hash=sha256:' + "0" * 64 + second
        + 'scikit_learn==1.9.1 ; python_version >= "3.11"' + PRUNE_HASH
        + "threadpoolctl==3.8.0" + PRUNE_HASH
        + 'scikit-learn-extra==1.0 ; python_version >= "3.11"' + PRUNE_HASH
    )
    kept = build.prune_requirements(text, ["scikit-learn", "Threadpoolctl"])
    assert [line.split("==")[0] for line in kept.splitlines() if "==" in line] == [
        "numpy",
        "scikit-learn-extra",
    ]
    assert kept.count("--hash=sha256:") == 3
    assert "1" * 64 in kept


def test_22_requirements_filter_fails_on_a_package_the_list_does_not_hold() -> None:
    with pytest.raises(build.BuildError, match="threadpoolctl"):
        build.prune_requirements("numpy==2.2.6" + PRUNE_HASH, ["threadpoolctl"])


def test_22_prune_deletes_listed_paths_and_keeps_the_rest(tmp_path: Path) -> None:
    (tmp_path / "sample" / "headers" / "detail").mkdir(parents=True)
    (tmp_path / "sample" / "bin").mkdir()
    for name in ("build-tool", "build-tool-3.13", "test_api", "runtime"):
        (tmp_path / "sample" / "bin" / name).write_text("x", encoding="utf-8")
    (tmp_path / "sample" / "__init__.py").write_text("", encoding="utf-8")
    build.prune_site(tmp_path, ["sample/headers", "sample/bin/build-tool*", "sample/bin/test_*"])
    left = sorted(p.relative_to(tmp_path).as_posix() for p in tmp_path.rglob("*") if p.is_file())
    assert left == ["sample/__init__.py", "sample/bin/runtime"]
    assert not (tmp_path / "sample" / "headers").exists()


def test_22_aligner_prune_drops_the_deep_dynolog_license_texts(tmp_path: Path) -> None:
    licenses = tmp_path / "torch-2.13.0+cpu.dist-info" / "licenses"
    deep = licenses / "third_party/kineto/libkineto/third_party/dynolog/third_party/json"
    deep.mkdir(parents=True)
    (deep / "LICENSE").write_text("x", encoding="utf-8")
    (licenses / "LICENSE").write_text("x", encoding="utf-8")
    build.prune_site(tmp_path, build.ALIGN_SITE_PRUNE)
    left = sorted(p.relative_to(licenses).as_posix() for p in licenses.rglob("*") if p.is_file())
    assert left == ["LICENSE"]


def test_22_prune_fails_on_a_glob_that_matches_nothing(tmp_path: Path) -> None:
    (tmp_path / "sample").mkdir()
    with pytest.raises(build.BuildError, match="sample/test"):
        build.prune_site(tmp_path, ["sample/test"])


def test_22_prune_file_gives_every_entry_a_reason_and_keeps_paths_inside_site(
    tmp_path: Path,
) -> None:
    bad = tmp_path / "prune.json"
    bad.write_text(
        json.dumps({"packages": [], "paths": {"linux": [{"glob": "../x", "reason": "r"}]}}),
        encoding="utf-8",
    )
    with pytest.raises(build.BuildError, match="leaves site-packages"):
        build.load_prune(bad)
    bad.write_text(json.dumps({"packages": [{"name": "a"}], "paths": {}}), encoding="utf-8")
    with pytest.raises(build.BuildError, match="reason"):
        build.load_prune(bad)
