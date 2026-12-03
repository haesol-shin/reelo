# Reelo

Make it with one sentence, change only what you want.

Reelo is a desktop studio that makes short vertical videos from one sentence and changes only the scenes you pick through chat. Visuals are drawn by code instead of a generative video model, so only the changed scene is rebuilt and the other scenes stay as they are.

## Features

- One-sentence start: pick a story style (three key points, a what-if, an analogy) and an art style, and the app writes the concept and the script. Attach a reference video file or link to carry its structure and style into the concept.
- Script edits: change a line directly or tell the AI what to change.
- Scene edits: pick a scene in the editor, describe the change in chat, compare before and after, and rebuild only that scene.
- Local voice and captions: ten voices are synthesized on your computer, and captions are timed to the speech.
- Output: download a 1080×1920 mp4, and reuse the settings for the next video.

## Install

1. Download the file for your OS and `SHA256SUMS` from GitHub Releases: `*-windows-x86_64-setup.exe` for Windows, `*-linux-x86_64.tar.gz` for Linux.
2. On Windows, run `setup.exe` and open the app from the Start menu. No administrator rights are needed. On Linux, extract the archive and run `./start.sh`.
3. The app opens in your browser right away. Voice and caption models download in the background after the first start, and the first video waits until that download finishes.
4. AI connection: the release build asks for your API key on the first screen and keeps it in the OS key store. If the key store is unavailable, the key stays in memory until the app closes. The dev build uses a signed-in Claude CLI.

Install, update and removal steps are in the [install guide](docs/INSTALL.md).

## Development and checks

Requires Python 3.11, Poetry, Node.js 24 and uv. Install dependencies with `poetry install` in `core/` and `npm ci` in `frontend/`.

```sh
python scripts/check_fast.py
```

The fast check runs from the repository root and applies the CI checks (Ruff, import contracts, ESLint, TypeScript, Vitest, pytest) to the changed paths. Individual commands are in [CONTRIBUTING](CONTRIBUTING.md#명령). Run the app with the installer above.

## Technical choices

- Code rendering: drawing visuals with code instead of a generative video model gives the same output for the same input and lets one scene be rebuilt alone.
- Supertonic 3 (ONNX, CPU): ten voices are synthesized locally without a GPU.
- Separate LLM providers: Claude CLI, the Anthropic API and OpenAI-compatible endpoints are switched by settings.
- Sandboxed generated code: drawing code written by the AI runs only inside Pyodide and Deno.
- FastAPI and React (Vite): a local server and a browser UI, with UI API types generated from the server's OpenAPI document.

## Layout

- `core/`: backend (FastAPI), video generation, voice, rendering
- `frontend/`: UI (React)
- `docs/`: [intent and scope](docs/INTENT.md), [product spec](docs/SPEC.md), [technical contracts](docs/CONTRACTS.md), [design decisions](docs/decisions/README.md)
- `packaging/`: Windows and Linux installers

## Reliability

- API keys are never written into code or settings files.
- Every change is merged only after a PR, a review and the required CI. After it lands on `main`, the full test suite runs on Windows and Linux.

## Voices

The app speaks with the ten voice styles of Supertonic 3 (F1 to F5, M1 to M5), each with a fictional name; the default is the male voice M1. The model is released under the BigScience Open RAIL-M license. Everyone who uses the model or audio made with it must follow the use restrictions of its Attachment A, listed in [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES.md#model-use-restrictions). Audio made with these voices is machine generated and must be labelled as such wherever it is published.

## License

Licensed under [Apache-2.0](LICENSE).

## Language

[한국어](README.ko.md)
