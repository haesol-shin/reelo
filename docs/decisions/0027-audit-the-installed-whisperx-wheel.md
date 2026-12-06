# 0027 설치하는 WhisperX wheel을 별도로 잠그고 감사한다

Status: Accepted | Date: 2026-12-06

## Context

정렬기는 WhisperX의 전사·화자 분리용 의존성을 설치하지 않는다. Poetry는 설치하지 않는 선택 그룹까지 함께 해석하므로 WhisperX를 그 그룹에 두면 설치하지 않는 패키지가 실제 정렬기의 CPU wheel 갱신을 막는다.

## Decision

Poetry는 설치하는 정렬 의존성만 잠근다. WhisperX wheel의 버전·URL·크기·해시는 `core/align_runtime/whisperx.lock.json`을 원본으로 삼고, 같은 버전과 해시의 `requirements.txt`를 생성해 GitHub 의존성 그래프에 제공한다. 이 파일은 설치에 사용하지 않는다. 설치기는 wheel을 검증한 뒤 의존성을 추가하지 않고 설치한다.

## Consequences

잠금 검사는 감사 목록과 실제 wheel의 일치를 확인한다. 감사 목록의 버전이 바뀌면 의존성 검토에서 그 버전의 WhisperX가 확인돼야 한다. 상류와 다른 조합은 실제 한국어·영어 정렬 시험을 두 OS에서 통과해야 한다.
