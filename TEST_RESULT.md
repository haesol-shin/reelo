# 제출 전 검증 결과

이 표는 제출 변경의 확인 범위를 기록합니다. 독립 설치·빌드와 전체 시험의 성공을 뜻하지 않습니다.

| 단계 | 명령 | 결과 | 비고 |
|---|---|---|---|
| FE install | `npm ci` | 미실행 | 독립 설치 미검증 |
| FE build | `npm run build` | 미실행 | 독립 빌드 미검증 |
| FE lint | `npm run lint` | 별도 미실행 | 지정 검사에 포함, PR 검증 기록 참고 |
| BE build | `./gradlew build` | 해당 없음 | Backend 축 없음 |
| Core install | `poetry install` | 미실행 | 독립 설치 미검증 |
| Core test | [기본 Core 시험](README.ko.md#검사) | 별도 미실행 | 전체 시험은 CI |
| API check | [API 문서](API_SPEC.md)와 [OpenAPI](core/openapi.json) 대조 | 구조 대조 | 48개 경로, 54개 메서드·경로 조합. 실제 HTTP 호출 미실행 |

- 문서 대조: 2026-12-04, 기준 소스 `4e88d86ae59ebed0a32d169e45c1d8e9031df29c`. 제출 변경의 검사 대상 커밋과 결과는 PR 검증 기록을 참고합니다.
- 명령 도구 확인: Python 3.13.5(호스트), Python 3.11.15(Core 환경), Node.js 24.22.3, Poetry 2.5.1. 버전 확인은 설치나 실행 검증이 아닙니다.
- 가이드의 Node.js 22.x 빌드는 미검증입니다. 문서와 CI의 Node.js 24 기준을 유지합니다.
