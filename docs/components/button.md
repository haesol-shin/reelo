# 단추

- 언제 쓴다: 다음 단계로 가거나 작업을 시작·멈추는 등 한 번 누르면 일어나는 행동에 쓴다.
- 언제 쓰지 않는다: 같은 자리에서 값을 고르면 [값 칸](value-field.md), 입력한 문장을 보내면 [입력창](composer.md)의 보내기를 쓴다. 진행과 상태를 알리는 글자 자체는 단추가 아니다.
- variant: 주 단추는 그 화면의 대표 행동, 보조 단추는 나란히 놓인 다른 행동, 고스트는 배경 위의 작은 보조 행동이다. 아이콘만 쓰는 단추에는 접근 가능한 이름을 주고, 그 이름을 hover와 키보드 포커스에서 tooltip으로도 보인다. 부품 하나가 처리하므로 쓰는 곳마다 따로 달지 않는다. 트리거는 메뉴나 판을 여는 단추다. 작업 시작과 멈춤은 같은 자리를 쓴다.
- 쓰는 토큰 / layer: [Button.css](../../frontend/src/components/Button/Button.css)의 역할 색과 `--radius-pill`을 쓴다. 작은 단추도 [디자인 규칙](../../DESIGN.md#layout)의 누를 영역을 확보한다. 단추 자체는 흐름 안에 두고, 트리거로 연 면의 층은 그 부품이 정한다.
- 쓰는 화면: [컨셉](../../frontend/src/features/concept/concept-screen.tsx)의 다음 단계, [대본](../../frontend/src/features/script/script-screen.tsx)의 장면 조작, [상단바](topbar.md)의 영상 만들기에 쓴다.
- 갤러리 사례: [주](../../frontend/src/gallery/index.html?case=1-1-default), [보조](../../frontend/src/gallery/index.html?case=2-1-default), [고스트](../../frontend/src/gallery/index.html?case=3-1-default), [아이콘](../../frontend/src/gallery/index.html?case=4-1-default).
