# Core

로컬 FastAPI 서버와 음성·자막·영상 제작 코드입니다. 저장소 전체를 내려받은 뒤 [소스 빌드와 실행](../README.ko.md#소스-빌드와-실행)에 따라 설치·실행·시험하세요. [환경변수](../ENV.template.md)와 [API 명세](../API_SPEC.md)도 최상위에 있습니다.

| 가이드의 위치 | 이 저장소 |
|---|---|
| 앱 진입점 | `app/main.py`(FastAPI), `app/__main__.py`(직접 실행) |
| 라우터, 스키마 | `app/routers/`, `app/schemas/` |
| 서비스, 도구 | `app/services/`, `app/tools/` |

Core 본체에는 Torch를 설치하지 않습니다. WhisperX 정렬기는 [별도 Poetry 프로젝트](align_runtime/)에서 설치하고 `APP_ALIGN_PYTHON`에 해당 인터프리터 경로를 지정합니다. 정렬 worker 시험도 같은 인터프리터를 사용하며, 변수가 없으면 `align_runtime/.venv`에서 찾습니다.
