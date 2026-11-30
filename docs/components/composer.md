# 입력창

- 언제 쓴다: 새 영상의 첫 문장을 쓰거나 영상에 대한 지시를 보낼 때 쓴다. 화면별 역할과 장면 대상 선택은 [SPEC 8a](../SPEC.md#8a-대화-chat)를 따른다.
- 언제 쓰지 않는다: 대사를 그대로 고치거나 고정된 선택지 하나를 고르는 칸이 아니다. 값을 고를 때는 [값 칸](value-field.md)을 쓴다.
- variant: 첫 화면과 작업 중 대화는 같은 입력창을 쓴다. 아래 끝을 고정하고 위로 자란다. 글 칸은 열 줄, 최대 높이 260px까지 자라며, 넘으면 안에서 스크롤하고 가려진 위쪽을 흐린다. Enter로 보내고 Shift+Enter로 줄을 바꾼다. 글자를 조합 중인 Enter는 보내지 않는다.
- variant(조작과 칩): 아래 조작 줄에는 지원되는 「+」, 언어·길이 선택과 보내기를 둔다. 언어·길이 선택이 없는 대화는 한 줄일 때 글과 조작을 나란히 둔다. 시작 카드와 파일 칩은 입력창 안에, 지울 수 있는 「장면 N ×」 대상 칩은 입력창 바로 위에 둔다. 답을 기다리는 동안 보내기 자리는 ■ 멈추기로 바뀐다. 파일 메뉴와 끌어 놓기는 [SPEC 10a.2](../SPEC.md#10a2-기기와-배치)를 따른다.
- 보낼 내용이 없으면 보내기 단추의 색만 흐리게 하고 일반 포인터를 유지한다.
- 쓰는 토큰 / layer: 첫 화면은 `--radius-input` 24px, 대화는 `--radius-composer` 28px이다. 대화 반경은 행 수에 따라 변하지 않는다. 입력창 자체에는 별도 layer를 두지 않는다.
- 쓰는 화면: [첫 화면](../../frontend/src/app/first-screen.tsx)과 [작업 화면의 대화](../../frontend/src/app/shell/composer.tsx). 대본 대화에서는 글만 받는다.
- 갤러리 사례: [기본](../../frontend/src/gallery/index.html?case=18-1-default), [긴 글](../../frontend/src/gallery/index.html?case=18-5-long), [첨부](../../frontend/src/gallery/index.html?case=18-7-attachments), [보내기와 멈추기](../../frontend/src/gallery/index.html?case=17-5-loading). 앱의 장면 대상은 별도 사례가 없다.
