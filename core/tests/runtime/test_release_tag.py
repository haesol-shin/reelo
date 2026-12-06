"""Release trust checks use local Git repositories and synthetic API responses."""

from __future__ import annotations

import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[3]
RELEASE_TAG = ROOT / "packaging" / "release_tag.py"
CHECK_TAG = runpy.run_path(str(RELEASE_TAG))["check_tag"]


def git(*args: str) -> str:
    return subprocess.run(
        ["git", *args], check=True, capture_output=True, text=True,
    ).stdout.strip()


@pytest.fixture
def remote(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[Path, str, str]:
    origin = tmp_path / "origin.git"
    git("init", "--bare", str(origin))
    checkout = tmp_path / "checkout"
    git("init", str(checkout))
    monkeypatch.chdir(checkout)
    git("config", "user.name", "Synthetic Author")
    git("config", "user.email", "author@example.invalid")
    git("config", "commit.gpgsign", "false")
    git("config", "tag.gpgsign", "false")
    git("remote", "add", "origin", str(origin))
    git(
        "commit", "--allow-empty", "-m", "test(fixtures): create first commit",
        "-m", "- Exercise tag checks without contacting a remote service",
    )
    first = git("rev-parse", "HEAD")
    git(
        "commit", "--allow-empty", "-m", "test(fixtures): create second commit",
        "-m", "- Exercise mismatched tag checks without a remote service",
    )
    second = git("rev-parse", "HEAD")
    git("push", "origin", "HEAD:refs/heads/main")
    return origin, first, second


@pytest.mark.parametrize("annotated", [False, True])
@pytest.mark.parametrize("matches", [False, True])
def test_release_tag_requires_the_remote_commit_to_match_the_build(
    remote: tuple[Path, str, str], annotated: bool, matches: bool,
) -> None:
    _origin, first, second = remote
    tag = "v1.0.0"
    git("tag", *(["-a", "-m", "synthetic release"] if annotated else []), tag, first)
    git("push", "origin", f"refs/tags/{tag}")
    if matches:
        CHECK_TAG(tag, first)
        CHECK_TAG(tag, first, create=True)
    else:
        with pytest.raises(ValueError, match="does not match"):
            CHECK_TAG(tag, second)
        with pytest.raises(ValueError, match="does not match"):
            CHECK_TAG(tag, second, create=True)
    assert git("rev-parse", f"refs/tags/{tag}^{{commit}}") == first


def test_release_tag_checks_again_after_the_build_even_if_the_local_tag_is_stale(
    remote: tuple[Path, str, str],
) -> None:
    origin, first, second = remote
    git("tag", "v1.0.0", first)
    git("push", "origin", "refs/tags/v1.0.0")
    CHECK_TAG("v1.0.0", first)
    git("--git-dir", str(origin), "update-ref", "refs/tags/v1.0.0", second)
    with pytest.raises(ValueError, match="does not match"):
        CHECK_TAG("v1.0.0", first, create=True)


def test_release_tag_only_creates_a_missing_tag_in_the_publishing_job(
    remote: tuple[Path, str, str], monkeypatch: pytest.MonkeyPatch,
) -> None:
    origin, _first, sha = remote
    CHECK_TAG("v1.0.0", sha)
    assert git("ls-remote", "origin", "refs/tags/v1.0.0") == ""
    real_run = subprocess.run
    monkeypatch.setenv("GITHUB_REPOSITORY", "example/project")

    def create_ref(command: list[str], **kwargs):  # type: ignore[no-untyped-def]
        if command[0] == "gh":
            assert command == [
                "gh", "api", "--method", "POST", "repos/example/project/git/refs",
                "-f", "ref=refs/tags/v1.0.0", "-f", f"sha={sha}",
            ]
            git("--git-dir", str(origin), "update-ref", "refs/tags/v1.0.0", sha)
            return subprocess.CompletedProcess(command, 0)
        return real_run(command, **kwargs)

    monkeypatch.setattr(subprocess, "run", create_ref)
    CHECK_TAG("v1.0.0", sha, create=True)
    assert git("ls-remote", "origin", "refs/tags/v1.0.0").split()[0] == sha


def test_release_tag_does_not_treat_a_failed_remote_lookup_as_an_absent_tag(
    remote: tuple[Path, str, str], tmp_path: Path,
) -> None:
    _origin, _first, sha = remote
    git("remote", "set-url", "origin", str(tmp_path / "missing.git"))
    with pytest.raises(subprocess.CalledProcessError):
        CHECK_TAG("v1.0.0", sha, create=True)


@pytest.fixture
def release_jobs() -> dict:
    if sys.platform == "win32":
        pytest.skip("Exercise the Release verify job on a POSIX runner")
    workflow = ROOT / ".github" / "workflows" / "release.yml"
    return yaml.safe_load(workflow.read_text(encoding="utf-8"))["jobs"]


@pytest.mark.parametrize("job", ["build", "release"])
def test_release_checkout_rejects_a_different_commit(
    release_jobs: dict, remote: tuple[Path, str, str], job: str,
) -> None:
    _origin, first, second = remote
    guard = release_jobs[job]["steps"][1]
    for expected, accepted in [(first, False), (second, True)]:
        result = subprocess.run(
            ["bash", "-e", "-c", guard["run"]],
            env={**os.environ, "EXPECTED_SHA": expected}, check=False,
        )
        assert (result.returncode == 0) is accepted


@pytest.mark.parametrize(
    ("scenario", "accepted"),
    [
        ("fresh-build", True),
        ("manual-main", True),
        ("tag-push", True),
        ("windows", True),
        ("invalid-run-id", False),
        ("different-workflow", False),
        ("different-commit", False),
        ("different-repo", False),
        ("different-event", False),
        ("manual-tag", False),
        ("branch-push", False),
        ("failed-run", False),
        ("unfinished-run", False),
        ("workflow-api-error", False),
        ("run-api-error", False),
        ("artifact-api-error", False),
        ("expired", False),
        ("missing-windows", False),
    ],
)
def test_release_reuse_outputs_only_an_eligible_run(
    release_jobs: dict, remote: tuple[Path, str, str], tmp_path: Path,
    scenario: str, accepted: bool,
) -> None:
    _origin, first, sha = remote
    repo = "example/repository"
    actions = f"repos/{repo}/actions"
    run_id = "42"
    run_url = f"{actions}/runs/{run_id}"
    run = {
        "workflow_id": 12,
        "head_sha": sha,
        "head_repository": {"full_name": repo},
        "conclusion": "success",
        "event": "workflow_dispatch",
        "head_branch": "main",
    }
    run.update({
        "tag-push": {"event": "push", "head_branch": "v1.0.0"},
        "different-workflow": {"workflow_id": 99},
        "different-commit": {"head_sha": first},
        "different-repo": {"head_repository": {"full_name": "example/fork"}},
        "different-event": {"event": "pull_request"},
        "manual-tag": {"head_branch": "v1.0.0"},
        "branch-push": {"event": "push"},
        "failed-run": {"conclusion": "failure"},
        "unfinished-run": {"conclusion": None},
    }.get(scenario, {}))
    artifacts = [
        {"artifacts": [{"name": "dist-linux-release", "expired": False}]},
        {"artifacts": [{"name": "dist-linux-dev", "expired": scenario == "expired"}]},
    ]
    if scenario == "windows":
        artifacts.append({"artifacts": [
            {"name": "dist-windows-release", "expired": False},
            {"name": "dist-windows-dev", "expired": False},
        ]})
    ci_url = f"{actions}/workflows/ci.yml/runs?head_sha={sha}&event=push&branch=main&status=success"
    api_responses = {f"api {ci_url} --jq .total_count": 1}
    if scenario not in {"workflow-api-error", "fresh-build"}:
        api_responses[f"api {actions}/workflows/release.yml"] = {"id": 12}
    if scenario != "run-api-error":
        api_responses[f"api {run_url}"] = run
    if scenario != "artifact-api-error":
        api_responses[f"api --paginate --slurp {run_url}/artifacts?per_page=100"] = artifacts
    gh = tmp_path / "gh"
    gh.write_text(
        "#!/usr/bin/env python3\n"
        "import json, os, sys\n"
        "responses = json.loads(os.environ['API_RESPONSES'])\n"
        "request = ' '.join(sys.argv[1:])\n"
        "if request not in responses:\n"
        "    sys.exit(1)\n"
        "print(json.dumps(responses[request]))\n",
        encoding="utf-8",
    )
    gh.chmod(0o700)
    tag_script = Path("packaging/release_tag.py")
    tag_script.parent.mkdir()
    tag_script.write_bytes(RELEASE_TAG.read_bytes())
    output = tmp_path / "outputs"
    result = subprocess.run(
        ["bash", "-e", "-c", release_jobs["verify"]["steps"][1]["run"]],
        env={
            **os.environ,
            "API_RESPONSES": json.dumps(api_responses),
            "EVENT": "workflow_dispatch",
            "GITHUB_OUTPUT": str(output),
            "GITHUB_REPOSITORY": repo,
            "PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}",
            "REF": "refs/heads/main",
            "REUSE_RUN": {"fresh-build": "", "invalid-run-id": "not-an-id"}.get(scenario, run_id),
            "TAG_INPUT": "v1.0.0-next",
            "WINDOWS_INPUT": "true" if scenario in {"windows", "missing-windows"} else "false",
            "WINDOWS_VARIABLE": "false",
        },
        check=False, capture_output=True, text=True,
    )
    if accepted:
        assert result.returncode == 0, result.stderr
        expected_reuse = "" if scenario == "fresh-build" else run_id
        assert f"reuse={expected_reuse}" in output.read_text(encoding="utf-8").splitlines()
    else:
        assert result.returncode != 0
        assert not output.exists()
