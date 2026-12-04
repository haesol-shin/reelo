# 제출 전 검증 결과

아래 명령은 `main` 커밋 `a69b4e493db25880284b4596ebceee26a5ade8ee`를 새 작업 폴더로 꺼내 2026-12-04에 실행했습니다. 환경은 Linux aarch64, Node.js 24.22.3, Poetry 2.5.1, Python 3.11.15입니다.

| 단계 | 명령 | 결과 | 비고 |
|---|---|---|---|
| FE install | `npm ci` | PASS | `frontend/`, 94초 |
| FE build | `npm run build` | PASS | 8초, 청크 크기 경고만 있음 |
| FE lint | `npm run lint` | PASS | 13초 |
| BE build | `./gradlew build` | 해당 없음 | Backend 축 없음 |
| Core install | `poetry install` | PASS | `core/`, 14초, 새 가상환경 |
| Core test | [기본 Core 시험](README.ko.md#검사) | PASS | 338개 통과, 2개 건너뜀, 132초 |
| API check | [API 문서](API_SPEC.md)와 [OpenAPI](core/openapi.json) 대조 | 구조 대조 | 48개 경로, 54개 메서드·경로 조합. 실제 HTTP 호출은 Core 계약 시험이 일부 경로만 확인 |

- 기본 Core 시험은 sandbox, 모델, 실제 LLM provider 시험을 제외합니다. 전체 시험과 화면 시험은 PR마다 GitHub Actions CI에서 돌립니다.
- 가이드의 Node.js 22.x 빌드는 확인하지 않았습니다. 문서와 CI는 Node.js 24를 기준으로 합니다.
