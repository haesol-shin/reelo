# Reelo

[한국어](README.ko.md)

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

## Build and run from source

Keep the full checkout: the frontend build and Core tests use shared assets, schemas and fixtures outside their axis directories. Use Python 3.11 and Poetry 2.x for Core, and Node.js 24 for the frontend. The command examples use a POSIX shell.

### Core

From the repository root, use an interactive terminal to install dependencies and start the local API in fixture mode without external LLM credentials:

```sh
cd core && poetry install
APP_PROFILE=fixture APP_DEPLOYMENT=local poetry run python -m app
```

This starts the Core API, not the browser UI. With the default local settings, use `http://127.0.0.1:8700/docs` to inspect it. The terminal displays the pairing URL; see [API authentication](API_SPEC.md#인증-페어링-세션-쿠키-csrf) for the session exchange. For end-to-end desktop use, the installer above serves both the frontend and Core.

### Frontend

From the repository root, build and lint the frontend:

```sh
cd frontend && npm ci && npm run build && npm run lint
```

From `frontend/`, run `VITE_API_MODE=mock npm run dev` to open the UI with recorded responses and no Core connection.

### Checks

Run `python scripts/check_fast.py` from the repository root after committing changes. The fast check requires uv and uses the same Ruff, import contract, ESLint, TypeScript, Vitest and pytest checks as CI, scoped by changed paths.

To run the default Core tests directly from `core/`:

```sh
poetry run pytest tests/architecture tests/contracts tests/tools -q -rfE -m "not sandbox and not models and not realllm"
```

This command excludes sandbox, model and live-provider tests. See [contribution commands](CONTRIBUTING.md#명령) and [submission verification](TEST_RESULT.md).

## Environment variables

See the [environment variable reference](ENV.template.md) for optional overrides, example formats and development-only settings.

## External dependencies

- Voice and caption models download after the installed app first starts; dependency and model downloads need network access.
- Deno and Pyodide run generated code, and ffmpeg processes media. The installer bundles these runtimes. For source development, run `python scripts/dev_setup.py --runtime` from the root to prepare them; `python scripts/dev_setup.py --models` prepares models and their Python environments. Point `APP_RUNTIME_DIR` and `APP_MODEL_DIR` at the same directories for setup and Core.
- Live AI features need a configured LLM provider. Fixture mode does not call one. Storage uses local SQLite, not an external database service.

## Structure

- **Frontend: yes.** [frontend/](frontend/README.md) contains the React UI.
- **Backend: no.** No separate gateway. The paths and menu in the [tool manifest](tool-manifest.json) are requests for submission, not live routes. See the [API specification](API_SPEC.md) for current routes.
- **Core: yes.** [core/](core/README.md) contains the FastAPI server, video generation, voice and rendering.
- `docs/`: [intent and scope](docs/INTENT.md), [product spec](docs/SPEC.md), [technical contracts](docs/CONTRACTS.md), [design decisions](docs/decisions/README.md)
- `packaging/`: Windows and Linux installers

## Technical choices

- Code rendering: drawing visuals with code instead of a generative video model gives the same output for the same input and lets one scene be rebuilt alone.
- Supertonic 3 (ONNX, CPU): ten voices are synthesized locally without a GPU.
- Separate LLM providers: Claude CLI, the Anthropic API and OpenAI-compatible endpoints are switched by settings.
- Sandboxed generated code: drawing code written by the AI runs only inside Pyodide and Deno.
- FastAPI and React (Vite): a local server and a browser UI, with UI API types generated from the server's OpenAPI document.

## Development

- API keys are never written into code or settings files.
- Every change is merged only after a PR, a review and the required CI. After it lands on `main`, the full test suite runs on Windows and Linux.

## Voices

The app speaks with the ten voice styles of Supertonic 3 (F1 to F5, M1 to M5), each with a fictional name; the default is the male voice M1. The model is released under the BigScience Open RAIL-M license. Everyone who uses the model or audio made with it must follow the use restrictions of its Attachment A, listed in [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES.md#model-use-restrictions). Audio made with these voices is machine generated and must be labelled as such wherever it is published.

## License

Licensed under [Apache-2.0](LICENSE).

