"""Every console child on Windows is started with CREATE_NO_WINDOW."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.console import CREATE_NO_WINDOW, creation_flags
from app.llm.providers.claude_cli import process as claude_process
from app.runtime import dev_cli
from app.tools import process as tools_process
from app.tools.align import adapter as align_adapter

NEW_GROUP = 0x200


class _Started(Exception):
    """Raised by the fake Popen so no child starts and no cleanup runs."""


class _Job:
    def __init__(self, *args: object, **kwargs: object) -> None:
        pass

    def close(self) -> None:
        pass


@pytest.fixture
def windows(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """Fake win32 and record the creationflags of every spawn."""
    seen: list[int] = []

    def popen(*args: object, **kwargs: object) -> None:
        seen.append(int(kwargs["creationflags"]))  # type: ignore[call-overload]
        raise _Started

    def run(*args: object, **kwargs: object) -> SimpleNamespace:
        seen.append(int(kwargs["creationflags"]))  # type: ignore[call-overload]
        return SimpleNamespace(returncode=1, stdout=b"")

    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setattr(subprocess, "CREATE_NEW_PROCESS_GROUP", NEW_GROUP, raising=False)
    monkeypatch.setattr(subprocess, "Popen", popen)
    monkeypatch.setattr(subprocess, "run", run)
    for module in (tools_process, claude_process, align_adapter):
        monkeypatch.setattr(module, "_JobObject", _Job)
    return seen


def test_helper_adds_the_flag_only_on_windows(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sys, "platform", "win32")
    assert creation_flags() == CREATE_NO_WINDOW
    assert creation_flags(NEW_GROUP | 0x4) == CREATE_NO_WINDOW | NEW_GROUP | 0x4
    monkeypatch.setattr(sys, "platform", "linux")
    assert creation_flags(NEW_GROUP) == 0


def test_tool_runner_keeps_its_flags(windows: list[int]) -> None:
    with pytest.raises(_Started):
        tools_process._start_windows_process(["tool"], {}, None)
    assert windows == [CREATE_NO_WINDOW | NEW_GROUP | tools_process.CREATE_SUSPENDED]


def test_claude_cli_is_hidden(windows: list[int]) -> None:
    with pytest.raises(_Started):
        claude_process._start(["claude.exe"], cwd=Path("."), env={}, has_stdin=False)
    assert windows == [CREATE_NO_WINDOW | NEW_GROUP]


def test_align_worker_and_probe_are_hidden(windows: list[int]) -> None:
    with pytest.raises(_Started):
        align_adapter._Worker(["python.exe"], {})
    assert align_adapter._environment(Path("python.exe")) == {"unavailable": "exit 1"}
    assert windows == [CREATE_NO_WINDOW | NEW_GROUP, CREATE_NO_WINDOW]


def test_cli_status_probe_is_hidden(windows: list[int]) -> None:
    assert dev_cli._run(["claude", "--version"]) == (1, "")
    assert windows == [CREATE_NO_WINDOW]
