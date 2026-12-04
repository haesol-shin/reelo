# A.3 API 명세

## 개요

- 도구명: [README의 표시 이름](README.md#reelo)
- 도구 코드: `REELO`
- 희망 Base URL 경로: [제출 매니페스트](tool-manifest.json)의 `backend.desiredBasePath`. 제출 양식용 희망 경로이며 현재 연결 주소가 아니다.
- 현재 Base URL 경로: 앱과 동일한 출처의 `/api/v1`. 호스트와 포트는 실행 중인 앱의 주소를 따른다.

## 인증: 페어링, 세션 쿠키, CSRF

1. 실행기가 표시하는 일회용 페어링 코드로 브라우저를 연결한다. `POST /api/v1/session/pair`에 `PairRequest`(`code`)를 보내면 `PairResponse`(`csrf_token`, `profile`, `deployment`, `ui_language`)와 `Set-Cookie`를 받는다. 코드의 유효 시간은 5분이고 성공하면 소진된다.
2. 이후 브라우저는 같은 출처 요청에 세션 쿠키를 보낸다. 쿠키 이름은 `session_<port>`이며 `Path=/`, `HttpOnly`, `SameSite=Strict`가 설정된다. 세션은 Core 프로세스 메모리에 있다. JWT나 `Authorization: Bearer` 인증은 사용하지 않는다. LLM API 키 설정은 외부 모델 서비스용이며 이 API의 세션 인증과는 다르다.
3. 페어링 이후 상태 변경 요청은 세션 쿠키와 함께 `X-CSRF-Token`에 해당 세션의 토큰을 보낸다. 새 탭이나 새로고침에서는 유효한 쿠키로 `GET /api/v1/session/csrf`를 호출해 토큰을 다시 받는다. 프런트엔드는 CSRF 토큰을 탭 메모리에만 둔다.

API에서 `GET /api/v1/health`와 `POST /api/v1/session/pair`만 세션 없이 사용할 수 있다. 다른 API는 유효한 세션이 필요하다. Core는 `Host`를 먼저 확인하고, `Origin`이 있으면 같은 출처인지 확인한다. 상태 변경 요청은 `Origin`이 필수이며, 페어링도 이 검사를 받는다. LLM 자격 증명 쓰기·삭제는 앱이 실행되는 컴퓨터에서만 허용한다. 세부 동작은 [세션 검사](core/app/access/__init__.py)와 [접근 미들웨어](core/app/access/middleware.py)를 참고한다.

## 전송 형식

- 일반 요청 본문과 JSON 성공 응답은 UTF-8 `application/json`이다. 경로 변수와 쿼리 값은 URL에 넣고, 표에서 본문이 없으면 보내지 않는다. `204`는 응답 본문이 없다. 파일 응답은 JSON이나 Base64로 감싸지 않은 파일 바이트다.
- 파일 업로드 두 건은 `multipart/form-data`다. `file`은 파일 파트이며 다른 필드는 폼 값으로 보낸다. BGM의 `mood` 생략 시 기본값은 `calm`이다.
- 목록의 `items`는 배열이고 `next_cursor`는 문자열 또는 `null`이다. 다음 페이지는 `next_cursor`를 해석하지 않고 `cursor`로 보내며, `null`이면 마지막 페이지다. `202 Job`은 작업 완료가 아니라 접수 응답이다. `GET /api/v1/jobs/{jid}`로 상태와 결과를 조회한다.
- 표에 `Idempotency-Key`가 있는 요청은 OpenAPI에서 선택으로 표시되더라도 실행 시 필수다. 값은 영문 대소문자, 숫자, `_`, `-`로 구성된 8~64자이며 기본 보관 기간은 24시간이다. 한 작업을 재시도할 때 같은 키와 같은 요청을 쓰면 저장된 응답을 받는다. 같은 키를 다른 요청에 쓰면 `409 idempotency_mismatch`다.

### 업로드 한도

| 대상 | 파일 크기 기본 상한 | 재생 길이 기본 상한 |
|---|---:|---:|
| 참고 영상 파일 | 314,572,800바이트 (300 MiB) | 180,000 ms (3분) |
| BGM 파일 | 31,457,280바이트 (30 MiB) | 600,000 ms (10분) |

크기와 길이 기본값은 [앱 설정](core/config/app.yaml)의 `uploads`에서 온다. [접근 검사](core/app/main.py)가 본문 읽기보다 먼저 실행된다. 그 다음 [멱등성 미들웨어](core/app/access/idempotency.py)가 `multipart/form-data`인지 확인하고, 스트리밍 중 `file` 크기와 전체 요청 크기(파일 상한 + 1 MiB)를 제한한다. 파일 이외 필드 데이터 합계의 상한은 64 KiB이고, 멱등성 키를 쓰는 JSON 요청 본문 상한은 1 MiB다. 파일 또는 전체 폼 상한을 넘으면 `413 payload_too_large`와 파일 상한 `max_bytes`를 받는다. 업로드 형식이 multipart가 아니면 `415 unsupported_media`다. 재생 길이는 본문 바이트 제한과 별도로 [참고 영상 처리](core/app/services/reference/service.py)와 [BGM 처리](core/app/services/sound/service.py) 작업에서 검사한다.

## API 목록

[OpenAPI 3.1](core/openapi.json)의 `paths`에서 48개 경로, 54개 연산을 추출했다. 본문과 응답에 적은 이름은 `components.schemas`의 스키마 이름이다. 경로 변수와 표시된 요청 본문은 필수, 쿼리는 선택이다. 공통 인증 헤더와 오류 응답은 표에서 반복하지 않는다.

성공 열은 OpenAPI에 선언된 `2xx` 기준이다. 예외적으로 비어 있는 `application/json` 성공 스키마 네 곳은 실제 라우터의 파일 응답으로 풀어 적었다. `/api/v1/artifacts/{aid}`의 `Range` 요청은 `206` 부분 파일 응답을 받을 수 있으며, 이 헤더와 상태는 OpenAPI에 명시되지 않는다. 작업 제출 라우터가 기존의 동일한 활성 작업을 돌려주는 경우에는 `202` 대신 `200 Job`이 될 수 있다.

| 메서드 | 경로 | 설명 | 요청 본문·매개변수 | 성공 응답 스키마 |
|---|---|---|---|---|
| `GET` | `/api/v1/artifacts/{aid}` | 생성 산출물 파일 조회 | 본문: 없음<br>경로: `aid: string` | 200 파일 바이트: `image/png`, `audio/wav`, `video/mp4`, `application/x-subrip`, `application/json` 또는 `application/octet-stream` |
| `POST` | `/api/v1/bgm/code` | 코드로 BGM 생성 작업 요청 | 본문: `BgmCodeRequest`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `POST` | `/api/v1/bgm/uploads` | 프로젝트에 BGM 파일 가져오기 작업 요청 | 본문: `multipart/form-data` `Body_uploadBgm` (`project_id: string`, `file: binary`, `mood: Mood` (선택, 기본 `calm`))<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `GET` | `/api/v1/bgm/{item_id}/audio` | BGM 오디오 파일 조회 | 본문: 없음<br>경로: `item_id: string` | 200 파일 바이트: `audio/wav`, `audio/ogg` 또는 `application/octet-stream` |
| `GET` | `/api/v1/catalog/{kind}` | 카탈로그 목록 검색 및 조회 | 본문: 없음<br>경로: `kind: string`<br>쿼리: `video_id: string`, `q: string`, `cursor: string`, `limit: integer` (기본 20, 1~50) | 200 `CatalogList` (`items: CatalogItem[]`) |
| `GET` | `/api/v1/catalog/{kind}/{item_id}` | 카탈로그 항목의 매니페스트 조회 | 본문: 없음<br>경로: `kind: string`, `item_id: string` | 200 `StyleManifest` / `TemplateManifest` / `VoiceManifest` / `BuiltinBgm` / `UploadBgm` / `CodeBgm` / `SfxEntry` / `TypingSoundEntry` / `FontManifest` / `FormatCard` / `StoryStructure` / `CaptionLanguageManifest` 중 하나 |
| `GET` | `/api/v1/catalog/{kind}/{item_id}/media/{name}` | 카탈로그 항목의 미리보기·샘플 파일 조회 | 본문: 없음<br>경로: `kind: string`, `item_id: string`, `name: string` | 200 파일 바이트: `image/png`, `audio/wav` 또는 `audio/ogg` |
| `GET` | `/api/v1/changes/{cid}` | 변경 계획 조회 | 본문: 없음<br>경로: `cid: string` | 200 `ChangePlan` |
| `POST` | `/api/v1/changes/{cid}/apply` | 변경 계획 적용 | 본문: `BaseRevision`<br>경로: `cid: string`<br>헤더: `Idempotency-Key` 필수 | 200 `Video` |
| `POST` | `/api/v1/changes/{cid}/preview` | 변경 계획의 정지 화면 미리보기 요청 | 본문: 없음<br>경로: `cid: string`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `POST` | `/api/v1/changes/{cid}/reject` | 변경 계획 거절 | 본문: 없음<br>경로: `cid: string`<br>헤더: `Idempotency-Key` 필수 | 200 `ChangePlan` |
| `DELETE` | `/api/v1/credentials/llm` | 설정된 LLM 자격 증명 삭제 | 본문: 없음 | 204 본문 없음 |
| `GET` | `/api/v1/credentials/llm` | LLM 자격 증명 설정 여부 조회 | 본문: 없음 | 200 `CredentialState` |
| `PUT` | `/api/v1/credentials/llm` | LLM API 키 설정 | 본문: `ApiKeyRequest` | 204 본문 없음 |
| `GET` | `/api/v1/health` | 서버 상태 및 실행 프로필 확인 | 본문: 없음 | 200 `Health` |
| `GET` | `/api/v1/jobs` | 작업 목록 조회 | 본문: 없음<br>쿼리: `video_id: string`, `state: string` (`JobState` 값), `cursor: string`, `limit: integer` (기본 20, 1~50) | 200 `JobList` (`items: Job[]`) |
| `GET` | `/api/v1/jobs/{jid}` | 작업 상태와 결과 조회 | 본문: 없음<br>경로: `jid: string` | 200 `Job` |
| `POST` | `/api/v1/jobs/{jid}/cancel` | 작업 취소 요청 | 본문: 없음<br>경로: `jid: string` | 202 `Job` |
| `POST` | `/api/v1/jobs/{jid}/retry` | 실패한 작업 재시도 | 본문: 없음<br>경로: `jid: string`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `GET` | `/api/v1/projects` | 프로젝트 목록 조회 | 본문: 없음<br>쿼리: `cursor: string`, `limit: integer` (기본 20, 1~50) | 200 `ProjectList` (`items: ProjectSummary[]`) |
| `POST` | `/api/v1/projects` | 프로젝트 생성 | 본문: `CreateProjectRequest`<br>헤더: `Idempotency-Key` 필수 | 201 `Project` |
| `DELETE` | `/api/v1/projects/{pid}` | 프로젝트 삭제 | 본문: 없음<br>경로: `pid: string` | 204 본문 없음 |
| `GET` | `/api/v1/projects/{pid}` | 프로젝트 조회 | 본문: 없음<br>경로: `pid: string` | 200 `Project` |
| `PATCH` | `/api/v1/projects/{pid}` | 프로젝트 이름 변경 | 본문: `RenameProjectRequest`<br>경로: `pid: string` | 200 `Project` |
| `GET` | `/api/v1/projects/{pid}/presets` | 프로젝트 프리셋 목록 조회 | 본문: 없음<br>경로: `pid: string`<br>쿼리: `cursor: string`, `limit: integer` (기본 20, 1~50) | 200 `PresetList` (`items: Preset[]`) |
| `POST` | `/api/v1/projects/{pid}/presets` | 프로젝트 프리셋 저장 | 본문: `PresetRequest`<br>경로: `pid: string`<br>헤더: `Idempotency-Key` 필수 | 201 `Preset` |
| `POST` | `/api/v1/projects/{pid}/videos` | 프로젝트에 영상 생성 | 본문: `CreateVideoRequest`<br>경로: `pid: string`<br>헤더: `Idempotency-Key` 필수 | 201 `Video` |
| `GET` | `/api/v1/runtime` | 실행 환경과 모델 준비 상태 조회 | 본문: 없음 | 200 `RuntimeStatus` |
| `POST` | `/api/v1/runtime/prepare` | 실행에 필요한 모델 준비 요청 | 본문: 없음<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `GET` | `/api/v1/session/csrf` | 현재 세션의 CSRF 토큰 다시 받기 | 본문: 없음 | 200 `CsrfResponse` |
| `POST` | `/api/v1/session/pair` | 일회용 코드로 브라우저 세션 시작 | 본문: `PairRequest` | 200 `PairResponse` + `Set-Cookie` |
| `POST` | `/api/v1/styles` | 그림체 생성 작업 요청 | 본문: `StyleRequest`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `POST` | `/api/v1/templates` | 템플릿 생성 작업 요청 | 본문: `TemplateRequest`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `GET` | `/api/v1/videos/{vid}` | 현재 영상과 빌드 상태 조회 | 본문: 없음<br>경로: `vid: string` | 200 `VideoView` |
| `POST` | `/api/v1/videos/{vid}/activity` | 영상 작업 시간 기록 | 본문: `ActivityRequest` (`spans: ActivitySpan[]`)<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 204 본문 없음 |
| `GET` | `/api/v1/videos/{vid}/caption-layout` | 자막 배치 조합과 맞춤 여부 조회 | 본문: 없음<br>경로: `vid: string`<br>쿼리: `font_id: string` (JSON으로 인코딩한 `PinnedRef`), `extra_language: CatalogId`, `extra_font_id: string` (JSON으로 인코딩한 `PinnedRef`) | 200 `CaptionLayout` |
| `POST` | `/api/v1/videos/{vid}/changes` | 영상 변경 계획 생성 및 조건부 적용 | 본문: `ChangeRequest`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 200 `ChangePlan` |
| `POST` | `/api/v1/videos/{vid}/concept/confirm` | 영상 컨셉 확정 | 본문: `BaseRevision`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 200 `Video` |
| `GET` | `/api/v1/videos/{vid}/download/{kind}` | 완성 영상 또는 자막 파일 다운로드 | 본문: 없음<br>경로: `vid: string`, `kind: string` (`mp4` 또는 `srt`) | 200 첨부 파일 바이트: MP4 또는 SRT (`Content-Disposition: attachment`) |
| `POST` | `/api/v1/videos/{vid}/draft` | 컨셉 초안 생성 작업 요청 | 본문: `DraftRequest`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `POST` | `/api/v1/videos/{vid}/generate` | 최종 영상 생성 작업 요청 | 본문: `BaseRevision`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `POST` | `/api/v1/videos/{vid}/messages` | 편집 대화의 변경 해석 작업 요청 | 본문: `MessageRequest`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `GET` | `/api/v1/videos/{vid}/metrics` | 영상 제작 지표 조회 | 본문: 없음<br>경로: `vid: string` | 200 `Metrics` |
| `POST` | `/api/v1/videos/{vid}/precheck` | 영상 생성 전 사전 검사 요청 | 본문: `BaseRevision`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `POST` | `/api/v1/videos/{vid}/previews` | 장면 미리보기 생성 작업 요청 | 본문: `PreviewRequest` (`scene_ids: EntityId[] / null` 선택)<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `GET` | `/api/v1/videos/{vid}/reference/frames/{n}` | 현재 리비전에 보관된 참고 영상 프레임 조회 | 본문: 없음<br>경로: `vid: string`, `n: integer` | 200 `image/png` `binary` |
| `POST` | `/api/v1/videos/{vid}/references` | 참고 영상 파일 분석 작업 요청 | 본문: `multipart/form-data` `Body_uploadReference` (`base_revision: integer`, `file: binary`)<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `POST` | `/api/v1/videos/{vid}/references/link` | 참고 영상 링크 분석 작업 요청 | 본문: `LinkRequest`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `GET` | `/api/v1/videos/{vid}/revisions` | 영상 리비전 목록 조회 | 본문: 없음<br>경로: `vid: string`<br>쿼리: `cursor: string`, `limit: integer` (기본 20, 1~50) | 200 `RevisionList` (`items: RevisionInfo[]`) |
| `GET` | `/api/v1/videos/{vid}/revisions/{revision}` | 지정한 영상 리비전 조회 | 본문: 없음<br>경로: `vid: string`, `revision: integer` | 200 `Video` |
| `POST` | `/api/v1/videos/{vid}/scenes/confirm` | 편집된 장면 확정 | 본문: `BaseRevision`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 200 `Video` |
| `POST` | `/api/v1/videos/{vid}/script` | 대본 생성 작업 요청 | 본문: `BaseRevision`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 202 `Job` |
| `POST` | `/api/v1/videos/{vid}/script/confirm` | 대본 확정 | 본문: `BaseRevision`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 200 `Video` |
| `POST` | `/api/v1/videos/{vid}/undo` | 직전 리비전의 내용으로 되돌리기 | 본문: `BaseRevision`<br>경로: `vid: string`<br>헤더: `Idempotency-Key` 필수 | 200 `Video` |

## 응답 형식

성공 응답은 표에 적은 모델 또는 파일을 본문에 그대로 반환한다. 성공과 오류 모두 `data`나 `payload`로 감싸지 않으며, 별도 `CommonResponse` 형식은 사용하지 않는다.

### 오류 응답: Problem Details

오류 본문은 `application/problem+json`의 [Problem 스키마](core/app/schemas/api.py)를 쓴다. RFC 7807에서 정의한 Problem Details 형식이며, 현재 구현 문서는 이를 대체한 RFC 9457을 기준으로 설명한다. OpenAPI는 `422`(검증 실패), `500`(예상하지 못한 서버 오류), `501`(미구현)을 모든 연산의 공통 오류로 선언한다. 실제 접근 검사와 서비스는 `401`, `403`, `404`, `409`, `413`, `415`, `429`, `503` 등도 반환할 수 있다. 이 오류들은 성공 스키마가 아니다.

| 구분 | 필드 | 의미 |
|---|---|---|
| 표준 | `type` | 문제 유형을 식별하는 URI. 현재 형식은 `https://app.invalid/problems/<code>`이며 연결 주소가 아니다. |
| 표준 | `title` | 오류 코드별 요약. |
| 표준 | `status` | 응답의 HTTP 상태 코드와 같은 정수. |
| 표준 | `detail` | 해당 오류 발생에 대한 설명. |
| 표준 | `instance` | 오류가 발생한 요청 경로. |
| 앱 확장 | `code`, `message_key` | 기계 판독용 오류 코드와 UI 번역 키(`error.<code>`). |
| 앱 확장 | `retryable` | 같은 요청의 재시도 가능 여부를 나타내는 힌트. |
| 앱 확장 | `errors` | 의미 검사 실패 목록. 각 항목은 JSON Pointer인 `pointer`와 세부 `code`를 담는다. 목록은 최대 100개이며 해당 항목이 없으면 빈 배열이다. |
| 문맥 | `current_revision` | `409 revision_conflict`에서 서버의 현재 리비전. |
| 문맥 | `job_id` | `409 job_running`에서 충돌한 활성 작업의 ID. |
| 문맥 | `found`, `supported` | `422 unsupported_version`에서 발견한 문서 버전과 지원 버전. |
| 문맥 | `max_bytes` | `413 payload_too_large`에서 파일 업로드 크기 상한(바이트). |

문맥 필드는 오류 종류에 따라 값이 채워지며 해당 값이 없으면 `null`이다. HTTP 오류의 `Problem`과 접수 이후 실패한 작업의 `Job.error`는 서로 다른 응답 계약이다. 상태 코드 매핑과 응답 직렬화는 [Core 오류 처리](core/app/main.py)를 참고한다.

## Core 연동

별도 Backend 축이나 API 게이트웨이가 없으므로 Core URL 설정 키도 없다. 배포판이 브라우저 화면을 `/`에서 제공하고, 화면은 같은 출처의 `/api/v1`에서 Core의 FastAPI 라우터를 HTTP로 직접 호출한다. [정적 화면 제공 코드](core/app/runtime/web.py), [프런트엔드 API 클라이언트](frontend/src/shared/api/client.ts), [라우터 등록](core/app/main.py)을 참고한다.
