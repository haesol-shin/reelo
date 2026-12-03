"""Windows process creation flags shared by every layer that starts a child."""

from __future__ import annotations

import sys

# `subprocess.CREATE_NO_WINDOW` exists only on Windows; the value is documented by Win32.
CREATE_NO_WINDOW = 0x08000000


def creation_flags(flags: int = 0) -> int:
    """`flags` with CREATE_NO_WINDOW added on Windows, 0 elsewhere.

    The packaged app runs under `pythonw.exe`, which has no console, so each console
    child would otherwise open its own window.
    """
    return flags | CREATE_NO_WINDOW if sys.platform == "win32" else 0
