# Core

로컬 FastAPI 서버와 음성·자막·영상 제작 코드입니다. 저장소 전체를 내려받은 뒤 [소스 빌드와 실행](../README.ko.md#소스-빌드와-실행)에 따라 설치·실행·시험하세요. [환경변수](../ENV.template.md)와 [API 명세](../API_SPEC.md)도 최상위에 있습니다.

| 가이드의 위치 | 이 저장소 |
|---|---|
| 앱 진입점 | `app/main.py`(FastAPI), `app/__main__.py`(직접 실행) |
| 라우터, 스키마 | `app/routers/`, `app/schemas/` |
| 서비스, 도구 | `app/services/`, `app/tools/` |

[align_runtime/](align_runtime/)은 Core와 다른 Torch 의존성을 쓰는 WhisperX를 격리한 별도 Poetry 프로젝트입니다.
