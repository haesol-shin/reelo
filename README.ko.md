# Reelo (릴로)

만드는 건 한 문장. 고치는 건 내 마음대로.

한 문장으로 짧은 세로 영상(숏폼)을 만들고, 원하는 장면만 대화로 고치는 데스크톱 제작 도구입니다. 화면은 생성형 영상 모델이 아니라 코드로 그리기 때문에, 고친 장면만 다시 만들고 나머지 장면은 그대로 둡니다.

## 주요 기능

- 한 문장 입력: 이야기 방식(딱 3가지만, 가정으로 풀기, 비유로 풀기)과 그림체를 고르면 컨셉과 대본을 만듭니다. 참고 영상 파일이나 링크를 붙이면 그 구성과 스타일을 컨셉에 반영합니다.
- 대본 수정: 대사를 직접 고치거나 AI에게 고칠 점을 말합니다.
- 장면 단위 수정: 편집 화면에서 장면을 골라 대화로 고치고, 전후를 비교한 뒤 그 장면만 다시 만듭니다.
- 로컬 음성과 자막: 목소리 10종을 컴퓨터 안에서 합성하고 자막 시간을 음성에 맞춥니다.
- 결과 저장: 1080×1920 mp4로 내려받고, 쓴 설정은 다음 영상에 다시 씁니다.

## 설치

1. GitHub Releases에서 OS에 맞는 파일과 `SHA256SUMS`를 받습니다. Windows는 `*-windows-x86_64-setup.exe`, Linux는 `*-linux-x86_64.tar.gz`입니다.
2. Windows는 `setup.exe`를 실행한 뒤 시작 메뉴에서 앱을 엽니다. 관리자 권한은 필요 없습니다. Linux는 압축을 풀고 `./start.sh`를 실행합니다.
3. 브라우저가 바로 열립니다. 음성과 자막 모델은 첫 실행 뒤 백그라운드에서 받고, 첫 영상 생성은 이 다운로드가 끝날 때까지 기다립니다.
4. AI 연결: release 판은 첫 화면에서 사용자의 API key를 입력하고, key는 OS key store에 저장합니다. key store를 쓸 수 없으면 앱을 끌 때까지 메모리에만 둡니다. dev 판은 로그인된 Claude CLI를 씁니다.

자세한 설치, 갱신, 삭제 방법은 [설치 안내](docs/INSTALL.md)에 있습니다.

## 개발과 검사

Python 3.11, Poetry, Node.js 24, uv가 필요합니다. 의존성은 `core/`에서 `poetry install`, `frontend/`에서 `npm ci`로 설치합니다.

```sh
python scripts/check_fast.py
```

빠른 검사는 저장소 root에서 실행하며 CI와 같은 검사(Ruff, import 계약, ESLint, TypeScript, Vitest, pytest)를 바뀐 경로에 돌립니다. 개별 명령은 [기여 안내](CONTRIBUTING.md#명령)에 있습니다. 앱 실행은 위 설치 파일로 합니다.

## 기술 선택

- 코드 렌더링: 생성형 영상 모델 대신 코드로 화면을 그려서 같은 입력이면 같은 결과가 나오고, 한 장면만 다시 만들 수 있습니다.
- Supertonic 3 (ONNX, CPU): GPU 없이 컴퓨터 안에서 목소리 10종을 합성합니다.
- LLM provider 분리: Claude CLI, Anthropic API, OpenAI 호환 endpoint를 설정으로 바꿉니다.
- 생성 코드 sandbox: AI가 만든 그림 코드는 Pyodide와 Deno 안에서만 실행합니다.
- FastAPI와 React(Vite): 로컬 서버와 브라우저 화면을 나누고, 화면의 API 타입은 서버의 OpenAPI 문서에서 생성합니다.

## 폴더 구조

- `core/`: 백엔드(FastAPI), 영상 생성, 음성, 렌더링
- `frontend/`: 화면(React)
- `docs/`: [목적과 범위](docs/INTENT.md), [제품 명세](docs/SPEC.md), [기술 계약](docs/CONTRACTS.md), [설계 결정 기록](docs/decisions/README.md)
- `packaging/`: Windows와 Linux 설치 파일

## 안정성

- API key는 코드와 설정 파일에 넣지 않습니다.
- 모든 변경은 PR과 리뷰와 필수 CI를 통과한 뒤 병합합니다. `main`에 들어간 뒤에는 Windows와 Linux에서 전체 시험을 돌립니다.

## 목소리

앱은 Supertonic 3의 음성 스타일 10개(F1~F5, M1~M5)로 말하고, 각 목소리에는 가상의 이름이 있습니다. 기본은 남성 목소리 M1입니다. 모델은 BigScience Open RAIL-M 라이선스를 따릅니다. 모델이나 모델로 만든 음성을 쓰는 사람은 모두 Attachment A의 사용 제한을 지켜야 하며, 제한 목록은 [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES.md#model-use-restrictions)에 있습니다. 이 목소리로 만든 음성은 기계가 생성한 것이므로 어디에 공개하든 그렇게 밝혀야 합니다.

## 라이선스

[Apache-2.0](LICENSE) 라이선스를 따릅니다.

## 언어

[English](README.md)
