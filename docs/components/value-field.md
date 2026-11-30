# 값 칸

- 언제 쓴다: 현재 값을 보여 주면서 한 목록에서 값 하나를 바꿀 때 쓴다. 칸에 이름이 보이지 않더라도 접근 가능한 이름을 준다.
- 언제 쓰지 않는다: 값을 고르기 전에 미리 보거나 듣고 따로 적용해야 하면 [고르는 창](dialog.md)을 쓴다. 자유롭게 쓴 지시는 [입력창](composer.md)으로 받는다.
- variant: 현재 값이나 자리표시 글을 보인다. 열 때 테두리를 더하지 않고 화살표를 위로 돌린다. 메뉴는 같은 폭으로 아래에 열고 공간이 모자라면 위로 연다. 컨셉의 값 행처럼 아래로 열면 다음 묶음 제목을 덮는 자리에서는 `side="top"`으로 먼저 위에 연다. 열린 목록은 현재 값에 체크를 보이고, 넘치는 쪽은 [스크롤 디자인 규칙](../../DESIGN.md#components)을 따른다. 미지원 값은 고를 수 없고 이유를 확인할 수 있게 한다.
- 메뉴 안쪽 여백과 행 사이 간격은 동작 메뉴와 같은 값을 쓴다. 제목이나 안내가 있는 메뉴는 그 영역을 목록과 따로 둔다.
- 쓰는 토큰 / layer: 회색 바탕과 `--size-control`, `--ring`을 쓴다. 칸은 흐름 안에 있고 메뉴만 `--z-menu` 층에 뜬다. [ValueField.css](../../frontend/src/components/ValueField/ValueField.css)가 역할을 적용한다.
- 쓰는 화면: [대본 머리 줄](../../frontend/src/features/script/script-screen.tsx)의 길이·장면 수·말투, [편집의 장면 설정](../../frontend/src/features/edit/scene-panel.tsx)의 배경과 같은 값에 쓴다.
- 갤러리 사례: [기본](../../frontend/src/gallery/index.html?case=14-1-default), [아래 열림](../../frontend/src/gallery/index.html?case=14-4-open), [위 열림](../../frontend/src/gallery/index.html?case=14-5-open-above), [공간 부족](../../frontend/src/gallery/index.html?case=14-6-open-tight).
