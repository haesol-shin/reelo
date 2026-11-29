# 장면 카드

- 언제 쓴다: 한 장면의 대사를 한곳에서 고치거나 장면 목록에서 편집할 장면을 고를 때 쓴다.
- 언제 쓰지 않는다: 이야기 방식을 고를 때는 [이야기 방식 카드](card.md), 결과 영상을 재생하거나 저장할 때는 [결과 창](dialog.md)을 쓴다.
- variant: 대본의 장면 카드는 그림 없이 캐릭터, 대사, 순서 조작을 담는다. 대사는 회색 줄 안에서 바로 고치며 초는 보조색으로 표시한다. AI가 고치는 중에는 진행 글자와 스피너, 테두리의 상태 띠를 보인다. 편집의 장면 썸네일은 왼쪽 위 흰 원에 번호, 오른쪽 아래에 길이를 표시하고 고른 장면의 번호를 더 진하게 보인다. 삭제는 썸네일 쪽의 별도 조작이다.
- 쓰는 토큰 / layer: 대본 장면 카드는 `--surface` 흰 면, `--accent` 옅은 1px 선, `--radius-surface` 반경을 쓴다. 대사 줄은 `--card` 회색 면, 반경 16px, 줄 사이 `--space-8`이며 길이는 `--sub`다. 진행 색과 구현 차이는 [카드 상태](card.md)를 따른다. 편집 썸네일은 `--radius-media`를 쓴다. 목록의 카드 자체에는 별도 layer가 없다.
- 쓰는 화면: [대본](../../frontend/src/features/script/script-screen.tsx)은 장면 카드를 화면에서 조립하고, [편집 장면 목록](../../frontend/src/features/edit/scene-column.tsx)은 공통 `Card`의 `scene`을 쓴다.
- 갤러리 사례: [썸네일 기본](../../frontend/src/gallery/index.html?case=35-6-scene-default), [선택](../../frontend/src/gallery/index.html?case=35-8-scene-selected), [고치는 중](../../frontend/src/gallery/index.html?case=35-11-scene-busy). 대본 장면 카드의 조립 전용 사례는 없다.
