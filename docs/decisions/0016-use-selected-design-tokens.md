# 0016 공통 디자인 token을 사용한다

이 문서는 공통 디자인 token 체계의 결정 기록이다.

Status: Accepted | Date: 2026-11-14

## Context

컴포넌트마다 모양과 간격이 달라지지 않아야 한다.

## Decision

공통 디자인 token을 역할 이름으로 참조한다. 현재 시각 규칙은 [DESIGN](../../DESIGN.md), 값은 [토큰 원본](../../design/tokens/tokens.json), 부품별 적용 범위와 예외는 [부품 명세](../components/)에 둔다.

## Consequences

대표색 token 이름은 [ADR 0023](0023-build-components-on-shadcn-base-ui.md)에서 `primary`로 바뀌었다. 화면 배치는 [SPEC 10a](../SPEC.md#10a-화면-상태-ux-states)를 따른다. 강조색 위 작은 글자 대비와 상태별 화면을 검수한다. token 채택은 컴포넌트 승인이 아니다.
