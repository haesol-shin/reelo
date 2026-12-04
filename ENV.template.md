# 환경변수 템플릿

아래 값은 형식을 보여 주는 합성 예시이며 기본값이나 배포 설정이 아닙니다. 현재 실행 방식에 필요한 변수만 설정하세요. 키와 토큰의 실제 값은 문서, 저장소, 프런트엔드 환경변수에 넣지 마세요.

## Core 실행 및 저장 경로

| 이름 | 합성 예시 | 의미 |
|---|---|---|
| `APP_PROFILE` | `fixture` | `fixture`(녹화 응답), `dev`(개발), `release`(배포) 중 실행 프로필을 선택합니다. |
| `APP_DEPLOYMENT` | `local` | 배포 모드를 `local` 또는 `hosted`로 선택합니다. |
| `APP_DEVICE` | `auto` | 음성·전사 장치 선택은 `auto`, `cpu`, `cuda` 중 하나입니다. 기본은 `auto`이며 `cuda`를 명시했는데 사용할 수 없으면 시작이 실패합니다. |
| `APP_PORT` | `18070` | Core의 설정 포트입니다. 프런트엔드 개발 서버 또한 이 이름을 포트 설정에 사용하므로 둘을 함께 띄울 때는 프로세스마다 다른 포트를 지정하세요. |
| `APP_LAN` | `0` | `1`일 때만 설정 파일의 bind 주소를 사용하는 LAN 모드입니다. 그 외에는 루프백에만 바인딩합니다. |
| `APP_DATA_DIR` | `./example-data` | 앱 데이터 디렉터리입니다. |
| `APP_CACHE_DIR` | `./example-cache` | 앱 캐시 디렉터리입니다. |
| `APP_MODEL_DIR` | `./example-models` | 내려받은 모델 디렉터리입니다. 설정하지 않으면 앱 데이터 디렉터리 아래 `models`를 사용합니다. |
| `APP_RUNTIME_DIR` | `./example-runtime` | 준비된 런타임 파일 디렉터리입니다. 배포 런처는 미설정 시 설치 폴더의 `rt`를 지정합니다. |
| `APP_LOG_LEVEL` | `info` | Core 로그 수준입니다. |

## 개발용 LLM 연결

| 이름 | 합성 예시 | 의미 |
|---|---|---|
| `APP_LLM_ADAPTER` | `openai_compat` | `dev` 프로필의 배포 런처에서 `openai_compat`, `claude_cli`, `anthropic_api` 중 하나를 선택합니다. |
| `APP_LLM_BASE_URL` | `https://llm.example.invalid/v1` | `openai_compat`의 API 기본 URL입니다. `/chat/completions`는 앱이 붙입니다. |
| `APP_LLM_KEY_ENV` | `EXAMPLE_LLM_KEY` | `dev` 프로필의 `openai_compat`가 키를 읽을 환경변수 **이름**입니다. 예시에서는 `EXAMPLE_LLM_KEY`에 키를 넣습니다. 이 이름은 고정 설정이 아니며, 인증이 필요 없는 연결에서는 둘 다 설정하지 않습니다. |
| `APP_LLM_MODEL_HAIKU` | `example-fast-model` | `dev` 프로필의 `openai_compat`에서 `haiku` 별칭이 사용할 모델 ID입니다. |
| `APP_LLM_MODEL_SONNET` | `example-quality-model` | `dev` 프로필의 `openai_compat`에서 `sonnet` 별칭이 사용할 모델 ID입니다. |
| `APP_CLAUDE_CLI_PASS_OAUTH` | `1` | 대화형 로그인이 없는 개발용 `claude_cli`에서만 필요한 경우 사용합니다. 값이 `1`이면 아래 토큰을 CLI 자식 프로세스에 전달합니다. |
| `CLAUDE_CODE_OAUTH_TOKEN` | `<합성-OAuth-토큰>` | 위 옵션을 켰을 때만 전달하는 CLI 로그인 토큰입니다. 일반 개발자 로그인이나 배포판 API 키 설정에는 필요하지 않습니다. |

모델 변수의 일반형은 `APP_LLM_MODEL_<ALIAS>`입니다. `<ALIAS>`를 [모델 설정](core/config/models.yaml)의 별칭을 대문자로 바꾼 값으로 치환합니다. 매니페스트에는 현재 별칭의 실제 변수 이름만 나열합니다. 배포판의 Anthropic API 키는 환경변수가 아니라 앱에서 입력합니다.

## 음성·정렬 런타임

| 이름 | 합성 예시 | 의미 |
|---|---|---|
| `APP_ALIGN_PYTHON` | `./example-align/bin/python` | 음성 정렬 워커 전용 Python 실행 파일입니다. |
| `APP_ALIGN_SITE` | `./example-align/site-packages` | 음성 정렬 워커가 사용하는 전용 패키지 디렉터리입니다. |
| `APP_ALIGN_THREADS` | `2` | 음성 정렬 워커의 스레드 수를 양의 정수로 지정합니다. |
| `APP_TTS_THREADS` | `2` | Supertonic 3 음성 합성 워커의 스레드 수를 양의 정수로 지정합니다. |
| `APP_MAIN_SITE` | `./example-app/site-packages` | 배포 런처가 지정하는 본체 패키지 디렉터리로, 배포 진단에 쓰입니다. 일반 실행 시 직접 지정할 필요는 없습니다. |

## 프런트엔드 개발 및 테스트 전용

| 이름 | 합성 예시 | 의미 |
|---|---|---|
| `VITE_API_MODE` | `mock` | `mock`이면 녹화 응답으로 UI를 실행하고, 그 외에는 HTTP API를 사용합니다. 배포 빌드에는 `mock`을 지정하지 않습니다. |
| `APP_COPY_EDIT` | `1` | 개발 갤러리의 문구 편집·저장을 켭니다. 프런트엔드 개발 명령에서 이 값을 설정합니다. |
| `APP_GALLERY_HOST` | `127.0.0.1` | 갤러리를 제공하는 프런트엔드 개발 서버의 bind 주소입니다. |
| `VITEST_MAX_WORKERS` | `2` | 저장소의 Vitest 설정에서 워커 수를 제한하는 개발·테스트 전용 옵션입니다. |

## Core가 직접 참조하는 OS 환경변수

| 이름 | 합성 예시 | 의미 |
|---|---|---|
| `LOCALAPPDATA` | `C:\Example\Local` | Windows의 기본 앱 데이터·캐시 경로를 계산할 때 쓰는 기준 디렉터리입니다. |
| `XDG_DATA_HOME` | `/example/xdg/data` | Windows 외 환경에서 기본 앱 데이터 경로의 기준 디렉터리입니다. |
| `XDG_CACHE_HOME` | `/example/xdg/cache` | Windows 외 환경에서 기본 앱 캐시 경로의 기준 디렉터리입니다. |
| `CUDA_PATH` | `C:\Example\CUDA` | Windows에서 전사 엔진의 CUDA 라이브러리를 검사하는 데 쓰는 설치 경로입니다. |
| `XDG_RUNTIME_DIR` | `/run/user/12345` | Linux에서 메모리 제한용 systemd 사용자 스코프를 시작할 때 세션에서 전달받는 런타임 경로입니다. |
| `DBUS_SESSION_BUS_ADDRESS` | `unix:path=/run/user/12345/bus` | 같은 systemd 사용자 스코프에 전달하는 세션 버스 주소입니다. |

OS 환경변수는 해당 OS나 세션에서 제공하는 값을 사용하세요. 위 목록에는 앱·배포 실행 설정, 프런트엔드 개발·테스트 설정 중 제출 범위에 포함한 값, Core가 목적을 정해 별도로 참조하는 OS 값만 담았습니다. 자식 프로세스에 일반적으로 상속하는 셸 변수, 의존성 내부 환경설정, 테스트 픽스처·CI 전용 설정은 제외합니다.
