# 대비

`tokens.json`에서 만든 문서다. 값을 고치고 `node design/tokens/build.mjs`를 실행해 다시 만든다. 이 파일은 직접 고치지 않는다.

## 글자와 바탕

작은 글자는 4.5:1 이상이어야 한다. 이 제품의 글자 크기는 12px에서 22px까지이고 큰 문장 34px만 24px를 넘으므로 모든 조합을 4.5:1로 본다. 판정이 금지인 조합은 쓰지 않는다.

| 글자 | 바탕 | 대비 | 판정 |
| --- | --- | --- | --- |
| `--foreground` | `--background` | 12.96 | 통과 |
| `--foreground` | `--card` | 13.79 | 통과 |
| `--foreground` | `--popover` | 15.18 | 통과 |
| `--foreground` | `--primary` | 3.26 | 금지 |
| `--foreground` | `--primary-hover` | 2.52 | 금지 |
| `--foreground` | `--primary-pressed` | 1.96 | 금지 |
| `--foreground` | `--secondary` | 13.79 | 통과 |
| `--foreground` | `--muted` | 13.79 | 통과 |
| `--foreground` | `--accent` | 12.36 | 통과 |
| `--foreground` | `--accent-pressed` | 11.16 | 통과 |
| `--foreground` | `--state-hover-white` | 13.79 | 통과 |
| `--foreground` | `--state-selected` | 13.72 | 통과 |
| `--foreground` | `--state-pressed-white` | 11.16 | 통과 |
| `--foreground` | `--state-hover-gray` | 11.16 | 통과 |
| `--foreground` | `--state-pressed-gray` | 9.52 | 통과 |
| `--card-foreground` | `--background` | 12.96 | 통과 |
| `--card-foreground` | `--card` | 13.79 | 통과 |
| `--card-foreground` | `--popover` | 15.18 | 통과 |
| `--card-foreground` | `--primary` | 3.26 | 금지 |
| `--card-foreground` | `--primary-hover` | 2.52 | 금지 |
| `--card-foreground` | `--primary-pressed` | 1.96 | 금지 |
| `--card-foreground` | `--secondary` | 13.79 | 통과 |
| `--card-foreground` | `--muted` | 13.79 | 통과 |
| `--card-foreground` | `--accent` | 12.36 | 통과 |
| `--card-foreground` | `--accent-pressed` | 11.16 | 통과 |
| `--card-foreground` | `--state-hover-white` | 13.79 | 통과 |
| `--card-foreground` | `--state-selected` | 13.72 | 통과 |
| `--card-foreground` | `--state-pressed-white` | 11.16 | 통과 |
| `--card-foreground` | `--state-hover-gray` | 11.16 | 통과 |
| `--card-foreground` | `--state-pressed-gray` | 9.52 | 통과 |
| `--popover-foreground` | `--background` | 12.96 | 통과 |
| `--popover-foreground` | `--card` | 13.79 | 통과 |
| `--popover-foreground` | `--popover` | 15.18 | 통과 |
| `--popover-foreground` | `--primary` | 3.26 | 금지 |
| `--popover-foreground` | `--primary-hover` | 2.52 | 금지 |
| `--popover-foreground` | `--primary-pressed` | 1.96 | 금지 |
| `--popover-foreground` | `--secondary` | 13.79 | 통과 |
| `--popover-foreground` | `--muted` | 13.79 | 통과 |
| `--popover-foreground` | `--accent` | 12.36 | 통과 |
| `--popover-foreground` | `--accent-pressed` | 11.16 | 통과 |
| `--popover-foreground` | `--state-hover-white` | 13.79 | 통과 |
| `--popover-foreground` | `--state-selected` | 13.72 | 통과 |
| `--popover-foreground` | `--state-pressed-white` | 11.16 | 통과 |
| `--popover-foreground` | `--state-hover-gray` | 11.16 | 통과 |
| `--popover-foreground` | `--state-pressed-gray` | 9.52 | 통과 |
| `--primary-foreground` | `--background` | 1.17 | 금지 |
| `--primary-foreground` | `--card` | 1.10 | 금지 |
| `--primary-foreground` | `--popover` | 1.00 | 금지 |
| `--primary-foreground` | `--primary` | 4.65 | 통과 |
| `--primary-foreground` | `--primary-hover` | 6.01 | 통과 |
| `--primary-foreground` | `--primary-pressed` | 7.76 | 통과 |
| `--primary-foreground` | `--secondary` | 1.10 | 금지 |
| `--primary-foreground` | `--muted` | 1.10 | 금지 |
| `--primary-foreground` | `--accent` | 1.23 | 금지 |
| `--primary-foreground` | `--accent-pressed` | 1.36 | 금지 |
| `--primary-foreground` | `--state-hover-white` | 1.10 | 금지 |
| `--primary-foreground` | `--state-selected` | 1.11 | 금지 |
| `--primary-foreground` | `--state-pressed-white` | 1.36 | 금지 |
| `--primary-foreground` | `--state-hover-gray` | 1.36 | 금지 |
| `--primary-foreground` | `--state-pressed-gray` | 1.59 | 금지 |
| `--secondary-foreground` | `--background` | 9.03 | 통과 |
| `--secondary-foreground` | `--card` | 9.61 | 통과 |
| `--secondary-foreground` | `--popover` | 10.58 | 통과 |
| `--secondary-foreground` | `--primary` | 2.27 | 금지 |
| `--secondary-foreground` | `--primary-hover` | 1.76 | 금지 |
| `--secondary-foreground` | `--primary-pressed` | 1.36 | 금지 |
| `--secondary-foreground` | `--secondary` | 9.61 | 통과 |
| `--secondary-foreground` | `--muted` | 9.61 | 통과 |
| `--secondary-foreground` | `--accent` | 8.62 | 통과 |
| `--secondary-foreground` | `--accent-pressed` | 7.78 | 통과 |
| `--secondary-foreground` | `--state-hover-white` | 9.61 | 통과 |
| `--secondary-foreground` | `--state-selected` | 9.56 | 통과 |
| `--secondary-foreground` | `--state-pressed-white` | 7.78 | 통과 |
| `--secondary-foreground` | `--state-hover-gray` | 7.78 | 통과 |
| `--secondary-foreground` | `--state-pressed-gray` | 6.64 | 통과 |
| `--muted-foreground` | `--background` | 4.58 | 통과 |
| `--muted-foreground` | `--card` | 4.87 | 통과 |
| `--muted-foreground` | `--popover` | 5.36 | 통과 |
| `--muted-foreground` | `--primary` | 1.15 | 금지 |
| `--muted-foreground` | `--primary-hover` | 1.12 | 금지 |
| `--muted-foreground` | `--primary-pressed` | 1.45 | 금지 |
| `--muted-foreground` | `--secondary` | 4.87 | 통과 |
| `--muted-foreground` | `--muted` | 4.87 | 통과 |
| `--muted-foreground` | `--accent` | 4.37 | 금지 |
| `--muted-foreground` | `--accent-pressed` | 3.94 | 금지 |
| `--muted-foreground` | `--state-hover-white` | 4.87 | 통과 |
| `--muted-foreground` | `--state-selected` | 4.85 | 통과 |
| `--muted-foreground` | `--state-pressed-white` | 3.94 | 금지 |
| `--muted-foreground` | `--state-hover-gray` | 3.94 | 금지 |
| `--muted-foreground` | `--state-pressed-gray` | 3.36 | 금지 |
| `--sub` | `--background` | 4.58 | 통과 |
| `--sub` | `--card` | 4.87 | 통과 |
| `--sub` | `--popover` | 5.36 | 통과 |
| `--sub` | `--primary` | 1.15 | 금지 |
| `--sub` | `--primary-hover` | 1.12 | 금지 |
| `--sub` | `--primary-pressed` | 1.45 | 금지 |
| `--sub` | `--secondary` | 4.87 | 통과 |
| `--sub` | `--muted` | 4.87 | 통과 |
| `--sub` | `--accent` | 4.37 | 금지 |
| `--sub` | `--accent-pressed` | 3.94 | 금지 |
| `--sub` | `--state-hover-white` | 4.87 | 통과 |
| `--sub` | `--state-selected` | 4.85 | 통과 |
| `--sub` | `--state-pressed-white` | 3.94 | 금지 |
| `--sub` | `--state-hover-gray` | 3.94 | 금지 |
| `--sub` | `--state-pressed-gray` | 3.36 | 금지 |
| `--accent-foreground` | `--background` | 12.96 | 통과 |
| `--accent-foreground` | `--card` | 13.79 | 통과 |
| `--accent-foreground` | `--popover` | 15.18 | 통과 |
| `--accent-foreground` | `--primary` | 3.26 | 금지 |
| `--accent-foreground` | `--primary-hover` | 2.52 | 금지 |
| `--accent-foreground` | `--primary-pressed` | 1.96 | 금지 |
| `--accent-foreground` | `--secondary` | 13.79 | 통과 |
| `--accent-foreground` | `--muted` | 13.79 | 통과 |
| `--accent-foreground` | `--accent` | 12.36 | 통과 |
| `--accent-foreground` | `--accent-pressed` | 11.16 | 통과 |
| `--accent-foreground` | `--state-hover-white` | 13.79 | 통과 |
| `--accent-foreground` | `--state-selected` | 13.72 | 통과 |
| `--accent-foreground` | `--state-pressed-white` | 11.16 | 통과 |
| `--accent-foreground` | `--state-hover-gray` | 11.16 | 통과 |
| `--accent-foreground` | `--state-pressed-gray` | 9.52 | 통과 |
| `--destructive` | `--background` | 4.12 | 금지 |
| `--destructive` | `--card` | 4.39 | 감수 |
| `--destructive` | `--popover` | 4.83 | 통과 |
| `--destructive` | `--primary` | 1.04 | 금지 |
| `--destructive` | `--primary-hover` | 1.25 | 금지 |
| `--destructive` | `--primary-pressed` | 1.61 | 금지 |
| `--destructive` | `--secondary` | 4.39 | 감수 |
| `--destructive` | `--muted` | 4.39 | 감수 |
| `--destructive` | `--accent` | 3.93 | 금지 |
| `--destructive` | `--accent-pressed` | 3.55 | 금지 |
| `--destructive` | `--state-hover-white` | 4.39 | 금지 |
| `--destructive` | `--state-selected` | 4.37 | 금지 |
| `--destructive` | `--state-pressed-white` | 3.55 | 금지 |
| `--destructive` | `--state-hover-gray` | 3.55 | 금지 |
| `--destructive` | `--state-pressed-gray` | 3.03 | 금지 |
| `--warning` | `--background` | 4.29 | 금지 |
| `--warning` | `--card` | 4.56 | 통과 |
| `--warning` | `--popover` | 5.02 | 통과 |
| `--warning` | `--primary` | 1.08 | 금지 |
| `--warning` | `--primary-hover` | 1.20 | 금지 |
| `--warning` | `--primary-pressed` | 1.54 | 금지 |
| `--warning` | `--secondary` | 4.56 | 통과 |
| `--warning` | `--muted` | 4.56 | 통과 |
| `--warning` | `--accent` | 4.09 | 금지 |
| `--warning` | `--accent-pressed` | 3.69 | 금지 |
| `--warning` | `--state-hover-white` | 4.56 | 통과 |
| `--warning` | `--state-selected` | 4.54 | 통과 |
| `--warning` | `--state-pressed-white` | 3.69 | 금지 |
| `--warning` | `--state-hover-gray` | 3.69 | 금지 |
| `--warning` | `--state-pressed-gray` | 3.15 | 금지 |
| `--emphasis` | `--background` | 3.97 | 금지 |
| `--emphasis` | `--card` | 4.23 | 감수 |
| `--emphasis` | `--popover` | 4.65 | 통과 |
| `--emphasis` | `--primary` | 1.00 | 금지 |
| `--emphasis` | `--primary-hover` | 1.29 | 금지 |
| `--emphasis` | `--primary-pressed` | 1.67 | 금지 |
| `--emphasis` | `--secondary` | 4.23 | 금지 |
| `--emphasis` | `--muted` | 4.23 | 금지 |
| `--emphasis` | `--accent` | 3.79 | 금지 |
| `--emphasis` | `--accent-pressed` | 3.42 | 금지 |
| `--emphasis` | `--state-hover-white` | 4.23 | 금지 |
| `--emphasis` | `--state-selected` | 4.20 | 금지 |
| `--emphasis` | `--state-pressed-white` | 3.42 | 금지 |
| `--emphasis` | `--state-hover-gray` | 3.42 | 금지 |
| `--emphasis` | `--state-pressed-gray` | 2.92 | 금지 |
| `--selected-mark` | `--background` | 3.97 | 금지 |
| `--selected-mark` | `--card` | 4.23 | 금지 |
| `--selected-mark` | `--popover` | 4.65 | 통과 |
| `--selected-mark` | `--primary` | 1.00 | 금지 |
| `--selected-mark` | `--primary-hover` | 1.29 | 금지 |
| `--selected-mark` | `--primary-pressed` | 1.67 | 금지 |
| `--selected-mark` | `--secondary` | 4.23 | 금지 |
| `--selected-mark` | `--muted` | 4.23 | 금지 |
| `--selected-mark` | `--accent` | 3.79 | 금지 |
| `--selected-mark` | `--accent-pressed` | 3.42 | 금지 |
| `--selected-mark` | `--state-hover-white` | 4.23 | 금지 |
| `--selected-mark` | `--state-selected` | 4.20 | 금지 |
| `--selected-mark` | `--state-pressed-white` | 3.42 | 금지 |
| `--selected-mark` | `--state-hover-gray` | 3.42 | 금지 |
| `--selected-mark` | `--state-pressed-gray` | 2.92 | 금지 |
| `--progress` | `--background` | 5.13 | 통과 |
| `--progress` | `--card` | 5.47 | 통과 |
| `--progress` | `--popover` | 6.01 | 통과 |
| `--progress` | `--primary` | 1.29 | 금지 |
| `--progress` | `--primary-hover` | 1.00 | 금지 |
| `--progress` | `--primary-pressed` | 1.29 | 금지 |
| `--progress` | `--secondary` | 5.47 | 통과 |
| `--progress` | `--muted` | 5.47 | 통과 |
| `--progress` | `--accent` | 4.90 | 통과 |
| `--progress` | `--accent-pressed` | 4.42 | 금지 |
| `--progress` | `--state-hover-white` | 5.47 | 통과 |
| `--progress` | `--state-selected` | 5.44 | 통과 |
| `--progress` | `--state-pressed-white` | 4.42 | 금지 |
| `--progress` | `--state-hover-gray` | 4.42 | 금지 |
| `--progress` | `--state-pressed-gray` | 3.77 | 금지 |
| `--disabled-foreground` | `--background` | 2.26 | WCAG 예외 |
| `--disabled-foreground` | `--card` | 2.41 | WCAG 예외 |
| `--disabled-foreground` | `--popover` | 2.65 | WCAG 예외 |
| `--disabled-foreground` | `--primary` | 1.75 | WCAG 예외 |
| `--disabled-foreground` | `--primary-hover` | 2.27 | WCAG 예외 |
| `--disabled-foreground` | `--primary-pressed` | 2.92 | WCAG 예외 |
| `--disabled-foreground` | `--secondary` | 2.41 | WCAG 예외 |
| `--disabled-foreground` | `--muted` | 2.41 | WCAG 예외 |
| `--disabled-foreground` | `--accent` | 2.16 | WCAG 예외 |
| `--disabled-foreground` | `--accent-pressed` | 1.95 | WCAG 예외 |
| `--disabled-foreground` | `--state-hover-white` | 2.41 | WCAG 예외 |
| `--disabled-foreground` | `--state-selected` | 2.40 | WCAG 예외 |
| `--disabled-foreground` | `--state-pressed-white` | 1.95 | WCAG 예외 |
| `--disabled-foreground` | `--state-hover-gray` | 1.95 | WCAG 예외 |
| `--disabled-foreground` | `--state-pressed-gray` | 1.66 | WCAG 예외 |

## 그림 위의 반투명 면

반투명 면은 그림 위에 놓이므로 검은 그림 픽셀과 흰 그림 픽셀 위에서 계산하고 낮은 값을 쓴다. 확인 창 뒤의 진한 회색 막(`--overlay-dialog-scrim`)은 글자를 얹지 않아 이 표에 넣지 않는다.

| 글자 | 바탕 | 대비 | 판정 |
| --- | --- | --- | --- |
| `--foreground` | `--overlay-caption` | 11.50 | 통과 |
| `--foreground` | `--overlay-scene-number` | 12.73 | 통과 |
| `--card` | `--overlay-length` | 4.31 | 감수 |
| `--foreground` | `--overlay-scrim` | 4.51 | 통과 |

## 의미 있는 아이콘과 포커스 표시 (3:1)

### 포커스 표시

포커스 표시는 그 표시가 그려지는 면과 견준다. 안쪽 선은 부품의 바탕과, 바깥 선은 부품을 둘러싼 부모 면과 견준다.

| 표시 | 이웃한 면 | 대비 | 판정 |
| --- | --- | --- | --- |
| `--ring` | `--background` | 3.97 | 통과 |
| `--ring` | `--card` | 4.23 | 통과 |
| `--ring` | `--popover` | 4.65 | 통과 |
| `--ring` | `--muted` | 4.23 | 통과 |
| `--ring` | `--state-selected` | 4.20 | 통과 |
| `--ring` | `--state-hover-white` | 4.23 | 통과 |

### 아이콘

부품의 상태 색표에 적힌 아이콘 색은 모두 이 표 안에 있어야 한다.

| 아이콘 | 면 | 대비 | 판정 |
| --- | --- | --- | --- |
| `--foreground` | `--background` | 12.96 | 통과 |
| `--foreground` | `--card` | 13.79 | 통과 |
| `--foreground` | `--popover` | 15.18 | 통과 |
| `--foreground` | `--secondary` | 13.79 | 통과 |
| `--foreground` | `--muted` | 13.79 | 통과 |
| `--foreground` | `--accent` | 12.36 | 통과 |
| `--muted-foreground` | `--background` | 4.58 | 통과 |
| `--muted-foreground` | `--card` | 4.87 | 통과 |
| `--muted-foreground` | `--popover` | 5.36 | 통과 |
| `--muted-foreground` | `--secondary` | 4.87 | 통과 |
| `--muted-foreground` | `--muted` | 4.87 | 통과 |
| `--muted-foreground` | `--accent` | 4.37 | 통과 |
| `--emphasis` | `--card` | 4.23 | 통과 |
| `--emphasis` | `--popover` | 4.65 | 통과 |
| `--emphasis` | `--muted` | 4.23 | 통과 |
| `--selected-mark` | `--background` | 3.97 | 통과 |
| `--selected-mark` | `--card` | 4.23 | 통과 |
| `--selected-mark` | `--popover` | 4.65 | 통과 |
| `--selected-mark` | `--muted` | 4.23 | 통과 |
| `--selected-mark` | `--state-selected` | 4.20 | 통과 |
| `--warning` | `--card` | 4.56 | 통과 |
| `--warning` | `--popover` | 5.02 | 통과 |
| `--warning` | `--muted` | 4.56 | 통과 |
| `--destructive` | `--card` | 4.39 | 통과 |
| `--destructive` | `--popover` | 4.83 | 통과 |
| `--destructive` | `--muted` | 4.39 | 통과 |
| `--primary-foreground` | `--primary` | 4.65 | 통과 |
| `--primary-foreground` | `--primary-pressed` | 7.76 | 통과 |

## 감수한 조합

정한 색을 바꾸지 않고 기준에 못 미치는 것을 감수한 조합이다. 작은 글자는 4.5:1, 포커스 선은 3:1을 기준으로 적는다.

- `--destructive` on `--card`: 4.39
- `--destructive` on `--secondary`: 4.39
- `--destructive` on `--muted`: 4.39
- `--emphasis` on `--card`: 4.23
- `--card` on `--overlay-length`: 4.31

## WCAG 예외

쓸 수 없는 부품의 글자는 WCAG 대비 기준에서 제외한다.

- `--disabled-foreground` on `--background`: 2.26
- `--disabled-foreground` on `--card`: 2.41
- `--disabled-foreground` on `--popover`: 2.65
- `--disabled-foreground` on `--primary`: 1.75
- `--disabled-foreground` on `--primary-hover`: 2.27
- `--disabled-foreground` on `--primary-pressed`: 2.92
- `--disabled-foreground` on `--secondary`: 2.41
- `--disabled-foreground` on `--muted`: 2.41
- `--disabled-foreground` on `--accent`: 2.16
- `--disabled-foreground` on `--accent-pressed`: 1.95
- `--disabled-foreground` on `--state-hover-white`: 2.41
- `--disabled-foreground` on `--state-selected`: 2.40
- `--disabled-foreground` on `--state-pressed-white`: 1.95
- `--disabled-foreground` on `--state-hover-gray`: 1.95
- `--disabled-foreground` on `--state-pressed-gray`: 1.66

## 금지 목록

여기 적힌 조합은 4.5:1 아래이고 글자에 쓰지 않는다.

4.5를 넘는 회색 바탕 뜻 색은 `--muted-foreground` 4.87, `--warning` 4.56. 4.5에 못 미치지만 감수하는 회색 바탕 뜻 색은 `--destructive` 4.39. `--emphasis`는 4.23로 밝은 면에서만 쓴다.

- `--foreground`: `--primary` (3.26), `--primary-hover` (2.52), `--primary-pressed` (1.96)
- `--card-foreground`: `--primary` (3.26), `--primary-hover` (2.52), `--primary-pressed` (1.96)
- `--popover-foreground`: `--primary` (3.26), `--primary-hover` (2.52), `--primary-pressed` (1.96)
- `--primary-foreground`: `--background` (1.17), `--card` (1.10), `--popover` (1.00), `--secondary` (1.10), `--muted` (1.10), `--accent` (1.23), `--accent-pressed` (1.36), `--state-hover-white` (1.10), `--state-selected` (1.11), `--state-pressed-white` (1.36), `--state-hover-gray` (1.36), `--state-pressed-gray` (1.59)
- `--secondary-foreground`: `--primary` (2.27), `--primary-hover` (1.76), `--primary-pressed` (1.36)
- `--muted-foreground`: `--primary` (1.15), `--primary-hover` (1.12), `--primary-pressed` (1.45), `--accent` (4.37), `--accent-pressed` (3.94), `--state-pressed-white` (3.94), `--state-hover-gray` (3.94), `--state-pressed-gray` (3.36)
- `--sub`: `--primary` (1.15), `--primary-hover` (1.12), `--primary-pressed` (1.45), `--accent` (4.37), `--accent-pressed` (3.94), `--state-pressed-white` (3.94), `--state-hover-gray` (3.94), `--state-pressed-gray` (3.36)
- `--accent-foreground`: `--primary` (3.26), `--primary-hover` (2.52), `--primary-pressed` (1.96)
- `--destructive`: `--background` (4.12), `--primary` (1.04), `--primary-hover` (1.25), `--primary-pressed` (1.61), `--accent` (3.93), `--accent-pressed` (3.55), `--state-hover-white` (4.39), `--state-selected` (4.37), `--state-pressed-white` (3.55), `--state-hover-gray` (3.55), `--state-pressed-gray` (3.03)
- `--warning`: `--background` (4.29), `--primary` (1.08), `--primary-hover` (1.20), `--primary-pressed` (1.54), `--accent` (4.09), `--accent-pressed` (3.69), `--state-pressed-white` (3.69), `--state-hover-gray` (3.69), `--state-pressed-gray` (3.15)
- `--emphasis`: `--background` (3.97), `--primary` (1.00), `--primary-hover` (1.29), `--primary-pressed` (1.67), `--secondary` (4.23), `--muted` (4.23), `--accent` (3.79), `--accent-pressed` (3.42), `--state-hover-white` (4.23), `--state-selected` (4.20), `--state-pressed-white` (3.42), `--state-hover-gray` (3.42), `--state-pressed-gray` (2.92)
- `--selected-mark`: `--background` (3.97), `--card` (4.23), `--primary` (1.00), `--primary-hover` (1.29), `--primary-pressed` (1.67), `--secondary` (4.23), `--muted` (4.23), `--accent` (3.79), `--accent-pressed` (3.42), `--state-hover-white` (4.23), `--state-selected` (4.20), `--state-pressed-white` (3.42), `--state-hover-gray` (3.42), `--state-pressed-gray` (2.92)
- `--progress`: `--primary` (1.29), `--primary-hover` (1.00), `--primary-pressed` (1.29), `--accent-pressed` (4.42), `--state-pressed-white` (4.42), `--state-hover-gray` (4.42), `--state-pressed-gray` (3.77)
