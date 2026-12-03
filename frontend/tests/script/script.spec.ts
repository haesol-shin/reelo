import { expect, test, type Locator, type Page } from '@playwright/test';

import { capture } from '../support/capture';
import { roleRgb } from '../support/tokens';
import { dragSecond, keyboardMoveUp } from '../support/reorder';

const WIDTHS = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
] as const;

async function openScript(page: Page, size?: { width: number; height: number }): Promise<Locator> {
  if (size !== undefined) {
    await page.setViewportSize(size);
  }
  await page.goto('/');
  await page
    .getByRole('textbox', { name: '만들고 싶은 영상을 한 문장으로 적어 주세요' })
    .fill('커피를 고르는 세 가지 기준');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  await expect(page.getByRole('heading', { name: '컨셉', exact: true })).toBeVisible();
  await openStage(page, '대본');
  const screen = page.locator('[data-slot="stage-panel"][data-stage="script"]');
  await expect(screen.getByRole('heading', { name: '대본', exact: true })).toBeVisible();
  return screen;
}

function sceneCards(screen: Locator): Locator {
  return screen.locator('[data-slot="script-scene"]');
}

/** The card's button aims the scene at the chat box; the rewrite starts when the sentence is sent. */
async function askAiToFix(page: Page, card: Locator, sentence = '더 짧게'): Promise<void> {
  await card.getByRole('button', { name: 'AI에게 고칠 점 말하기', exact: true }).click();
  const chat = page.getByRole('textbox', { name: '고칠 점을 적어 주세요' }).filter({ visible: true });
  await expect(chat).toBeFocused();
  await chat.fill(sentence);
  await chat.press('Enter');
}

function firstLine(card: Locator): Locator {
  return card.locator('[data-slot="script-line-input"]').first();
}

async function openStage(page: Page, label: string): Promise<void> {
  const menu = page.getByRole('button', { name: '단계 열기' });
  if (await menu.isVisible()) {
    await menu.click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
    return;
  }
  await page.locator('[data-slot="stage-indicator"]').getByRole('button', { name: label }).click();
}

/** Confirming the script opens the scene check; these tests leave it by cancelling. */
async function closeSceneCheck(page: Page): Promise<void> {
  const check = page.getByRole('dialog', { name: '장면 확인' });
  await check.getByRole('button', { name: '취소' }).click();
  await expect(check).toBeHidden();
}

test('test_10a_the_script_step_has_the_document_head_and_one_step_button', async ({ page }) => {
  const screen = await openScript(page);

  await expect(screen.getByRole('combobox', { name: '길이', exact: true })).toContainText('1분');
  await expect(screen.getByRole('combobox', { name: '장면 수', exact: true })).toContainText('8');
  await expect(screen.getByRole('combobox', { name: '말투', exact: true })).toBeVisible();
  await expect(sceneCards(screen)).toHaveCount(8);

  const first = sceneCards(screen).first();
  await expect(first.getByRole('button', { name: '끌어서 장면 1 순서 바꾸기', exact: true })).toBeVisible();
  await expect(first.getByRole('button', { name: '위로 옮기기', exact: true })).toBeDisabled();
  await expect(first.getByRole('button', { name: '아래로 옮기기', exact: true })).toBeEnabled();
  await expect(first.getByRole('button', { name: '장면 1 메뉴', exact: true })).toBeVisible();
  await expect(first.getByRole('button', { name: 'AI에게 고칠 점 말하기', exact: true })).toBeVisible();
  // The opening scene keeps two lines, so every line of it carries its own seconds.
  for (const seconds of await first.locator('[data-slot="script-line-seconds"]').all()) {
    await expect(seconds).toHaveText(/^약 \d+초$/u);
  }

  await expect(screen.getByRole('button', { name: '대본 확인하고 편집으로', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: '대본 확인하고 편집으로', exact: true })).toHaveCount(1);
});

for (const size of WIDTHS) {
  test(`test_8a_scene_chat_previews_only_the_target_and_keeps_typed_lines_at_${size.width}`, async ({ page }) => {
    const screen = await openScript(page, size);
    const chat = page.getByRole('textbox', { name: '고칠 점을 적어 주세요' }).filter({ visible: true });
    await expect(chat).toHaveAttribute('placeholder', /말투를 반말로/u);
    const [target, other] = await sceneCards(screen).all();
    const original = '직접 쓴 문장을 간결한 문장으로 바꿔요.';
    const otherEdit = '다른 장면에서 직접 쓴 문장이에요.';
    await firstLine(target).fill(original);
    await firstLine(other).fill(otherEdit);
    await target.getByRole('button', { name: '장면 1 메뉴' }).click();
    await page.getByRole('menuitem', { name: 'AI에게 고칠 점 말하기' }).click();
    await expect(chat).toHaveAttribute('placeholder', '장면 1을 어떻게 바꿀까요?');

    await chat.fill('장면 순서를 바꿔 줘');
    await chat.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: '장면 카드를 끌어 순서를 바꿔 주세요.' })).toBeVisible();
    await expect(firstLine(target)).toHaveValue(original);

    await chat.fill('더 짧게');
    await chat.press('Enter');
    const review = target.locator('[data-slot="script-review"]');
    await expect(review).toContainText(original);
    await expect(review.getByRole('list', { name: '바뀐 뒤' })).toContainText('직접 쓴 문장을');
    await expect(firstLine(other)).toHaveValue(otherEdit);
    await review.getByRole('button', { name: '적용', exact: true }).click();
    await expect(firstLine(target)).toHaveValue('직접 쓴 문장을');
    await expect(firstLine(other)).toHaveValue(otherEdit);
  });
}

test('test_10a_the_script_action_floats_over_the_document_without_a_band', async ({ page }) => {
  const screen = await openScript(page);
  const footer = screen.locator('[data-slot="script-footer"]');
  expect(await footer.evaluate((node) => getComputedStyle(node).backgroundColor))
    .toBe('rgba(0, 0, 0, 0)');
  const next = screen.getByRole('button', { name: '대본 확인하고 편집으로', exact: true });
  // The canon's 18% black shadow is the button's own layer: 55% black at 18/55 opacity.
  const shadow = await next.evaluate((node) => {
    const layer = getComputedStyle(node, '::before');
    return { boxShadow: layer.boxShadow, opacity: Number(layer.opacity) };
  });
  expect(shadow.boxShadow).toContain('0px 4px 14px');
  expect(shadow.opacity).toBeCloseTo(0.18 / 0.55, 3);
  const scenes = screen.locator('[data-slot="script-scenes"]');
  expect(parseFloat(await scenes.evaluate((node) => getComputedStyle(node).paddingBottom)))
    .toBeGreaterThanOrEqual(116);
});

test('test_2_the_confirmed_step_opens_edit_and_a_new_video_starts_clean', async ({ page }) => {
  const screen = await openScript(page);
  const first = firstLine(sceneCards(screen).first());
  await expect(first).toHaveValue('커피를 고르는 세 가지 기준');

  await screen.getByRole('button', { name: '대본 확인하고 편집으로', exact: true }).click();
  await expect(page.locator('[data-slot="stage-panel"]')).toHaveAttribute('data-stage', 'edit');
  await closeSceneCheck(page);

  await openStage(page, '대본');
  const back = page.locator('[data-slot="stage-panel"][data-stage="script"]');
  const backLine = firstLine(sceneCards(back).first());
  await expect(backLine).toBeEnabled();
  await backLine.fill('확인한 뒤에도 고칠 수 있어요.');
  await expect(backLine).toHaveValue('확인한 뒤에도 고칠 수 있어요.');

  await page.getByRole('button', { name: '새 영상 만들기' }).click();
  await page
    .getByRole('textbox', { name: '만들고 싶은 영상을 한 문장으로 적어 주세요' })
    .fill('겨울 산책을 즐기는 세 가지 방법');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  await expect(page.getByRole('heading', { name: '컨셉', exact: true })).toBeVisible();
  await openStage(page, '대본');

  const next = page.locator('[data-slot="stage-panel"][data-stage="script"]');
  await expect(firstLine(sceneCards(next).first())).toHaveValue(
    '겨울 산책을 즐기는 세 가지 방법',
  );
  await expect(next.getByRole('button', { name: '대본 확인하고 편집으로', exact: true })).toBeEnabled();
});

test('test_1_a_new_video_with_the_same_sentence_opens_a_fresh_script', async ({ page }) => {
  const screen = await openScript(page);
  await firstLine(sceneCards(screen).first()).fill('첫 영상에서 고친 대사');
  await screen.getByRole('button', { name: '대본 확인하고 편집으로', exact: true }).click();
  await expect(page.locator('[data-slot="stage-panel"]')).toHaveAttribute('data-stage', 'edit');
  await closeSceneCheck(page);

  await page.getByRole('button', { name: '새 영상 만들기' }).click();
  await page
    .getByRole('textbox', { name: '만들고 싶은 영상을 한 문장으로 적어 주세요' })
    .fill('커피를 고르는 세 가지 기준');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  await expect(page.getByRole('heading', { name: '컨셉', exact: true })).toBeVisible();
  await openStage(page, '대본');

  const next = page.locator('[data-slot="stage-panel"][data-stage="script"]');
  await expect(firstLine(sceneCards(next).first())).toHaveValue('커피를 고르는 세 가지 기준');
  await expect(next.getByRole('button', { name: '대본 확인하고 편집으로', exact: true })).toBeEnabled();
});

test('test_3_the_interface_language_keeps_the_video_script', async ({ page }) => {
  const screen = await openScript(page);
  const line = firstLine(sceneCards(screen).first());
  await line.fill('언어를 바꿔도 남아요.');

  await page.getByRole('button', { name: 'English' }).click();

  await expect(page.getByRole('heading', { name: 'Script', exact: true })).toBeVisible();
  await expect(line).toHaveValue('언어를 바꿔도 남아요.');
});

test('test_8a_length_waits_for_confirmation_before_changing_the_scene_count', async ({ page }) => {
  const screen = await openScript(page);

  await screen.getByRole('combobox', { name: '길이', exact: true }).click();
  await page.getByLabel('2분', { exact: true }).click();
  const review = screen.locator('[data-slot="script-settings-review"]');
  await expect(review).toContainText('1분 → 2분');
  await expect(review).toContainText('장면 8개 → 11개');
  await expect(sceneCards(screen)).toHaveCount(8);
  await review.getByRole('button', { name: '대본 새로 쓰기' }).click();

  await expect(sceneCards(screen)).toHaveCount(11);
  await expect(screen.getByRole('combobox', { name: '장면 수', exact: true })).toContainText('11');
});

test('test_12_the_scene_buttons_only_move_the_order', async ({ page }) => {
  const screen = await openScript(page);
  const cards = sceneCards(screen);

  const before = await cards.first().locator('[data-slot="script-line-input"]').evaluateAll(
    (nodes) => nodes.map((node) => (node as HTMLTextAreaElement).value),
  );
  const secondBefore = await cards.nth(1).locator('[data-slot="script-line-input"]').evaluateAll(
    (nodes) => nodes.map((node) => (node as HTMLTextAreaElement).value),
  );

  await cards.first().getByRole('button', { name: '아래로 옮기기', exact: true }).click();

  await expect(cards.first().locator('[data-slot="script-line-input"]').first()).toHaveValue(
    secondBefore[0] ?? '',
  );
  await expect(cards.nth(1).locator('[data-slot="script-line-input"]').first()).toHaveValue(
    before[0] ?? '',
  );
});

test('test_2_the_rewrite_control_becomes_stop_and_keeps_the_original_lines', async ({ page }) => {
  const screen = await openScript(page);
  const card = sceneCards(screen).first();
  const line = firstLine(card);
  const original = await line.inputValue();

  await askAiToFix(page, card);

  await expect(card.locator('[data-slot="script-working"]')).toBeVisible();
  await expect(card.locator('[data-slot="script-working"]')).toContainText('고치는 중');
  await expect(card.getByRole('button', { name: '멈추기', exact: true })).toBeVisible();

  await card.getByRole('button', { name: '멈추기', exact: true }).click();

  await expect(card.locator('[data-slot="script-working"]')).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'AI에게 고칠 점 말하기', exact: true })).toBeVisible();
  await expect(firstLine(card)).toHaveValue(original);
});

test('test_7_the_card_actions_start_at_the_line_box_edge_and_the_scene_menu_keeps_the_tools_still', async ({ page }) => {
  const screen = await openScript(page);
  const card = sceneCards(screen).first();
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  const lineLeft = (await box(card.locator('.script-line-row').first())).x;
  const rewrite = card.getByRole('button', { name: 'AI에게 고칠 점 말하기', exact: true });

  expect((await box(rewrite)).x).toBeCloseTo(lineLeft, 0);

  const arrows = card.getByRole('button', { name: '위로 옮기기', exact: true });
  const resting = await box(arrows);
  await card.locator('[data-slot="script-scene-menu"]').click();
  await expect(page.getByRole('menu')).toBeVisible();
  expect((await box(arrows)).x).toBe(resting.x);
  await page.keyboard.press('Escape');

  await askAiToFix(page, card);
  await expect(card.locator('[data-slot="script-working"]')).toBeVisible();
  expect((await box(card.getByRole('button', { name: '멈추기', exact: true }))).x).toBeCloseTo(lineLeft, 0);
  expect(await card.locator('.script-card').evaluate((el) => getComputedStyle(el).borderTopColor)).not.toBe(
    'rgba(0, 0, 0, 0)',
  );
  await card.getByRole('button', { name: '멈추기', exact: true }).click();

  await askAiToFix(page, card);
  await card.locator('[data-slot="script-review"]').waitFor();
  const cancel = card.getByRole('button', { name: '취소', exact: true });
  expect((await box(cancel)).x).toBeCloseTo(lineLeft, 0);
});

test('test_fx12_the_add_line_icon_sits_under_the_card_centre_and_names_itself_in_a_tooltip', async ({ page }) => {
  const screen = await openScript(page);
  const card = sceneCards(screen).first();
  const add = card.getByRole('button', { name: '대사 줄 추가', exact: true });
  await expect(add).toHaveText('');
  const frame = (await card.locator('.script-card').boundingBox())!;
  const plus = (await add.boundingBox())!;
  // The card's padding differs by 4px per side, so its drawn centre is the plus centre.
  expect(Math.abs(plus.x + plus.width / 2 - (frame.x + frame.width / 2))).toBeLessThanOrEqual(2.5);
  const lastLine = (await card.locator('.script-line-row').last().boundingBox())!;
  expect(plus.y).toBeGreaterThan(lastLine.y + lastLine.height - 1);

  await add.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toHaveText('대사 줄 추가');
  await expect.poll(async () => {
    const tipBox = (await tip.boundingBox())!;
    return Math.round(plus.y - (tipBox.y + tipBox.height));
  }).toBe(8);
  await page.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);
  await add.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('tooltip')).toHaveText('대사 줄 추가');
});

test('test_fx12_the_aimed_scene_takes_the_grey_card_a_label_and_a_hint_and_the_ring_shows_only_for_tab', async ({ page }) => {
  const screen = await openScript(page);
  const card = sceneCards(screen).first();
  const chat = page.getByRole('textbox', { name: '고칠 점을 적어 주세요' }).filter({ visible: true });
  const composer = page.locator('[data-slot="composer"]').filter({ has: chat });
  const outline = () => composer.evaluate((node) => getComputedStyle(node).outlineStyle);
  const button = card.getByRole('button', { name: 'AI에게 고칠 점 말하기', exact: true });
  await expect(card.locator('[data-slot="script-aimed-label"]')).toHaveCount(0);

  await button.click();
  await expect(chat).toBeFocused();
  await expect(card.locator('[data-slot="script-aimed-label"]')).toHaveText('대화 대상');
  const direction = card.locator('[data-slot="script-aimed-direction"]');
  await expect(direction).toHaveText('왼쪽 대화창에 입력');
  const buttonBox = (await button.boundingBox())!;
  const directionBox = (await direction.boundingBox())!;
  expect(Math.round(directionBox.x - (buttonBox.x + buttonBox.width))).toBe(12);
  const tokenColor = (name: string) => page.evaluate((token) => {
    const probe = document.createElement('i');
    probe.style.background = `var(${token})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  }, name);
  expect(await card.locator('.script-card').evaluate((el) => getComputedStyle(el).backgroundColor))
    .toBe(await tokenColor('--muted'));
  expect(await card.locator('.script-line-row').first().evaluate((el) => getComputedStyle(el).backgroundColor))
    .toBe(await tokenColor('--accent'));
  // The line seconds read in the secondary colour, never the disabled grey.
  const seconds = card.locator('[data-slot="script-line-seconds"]').first();
  expect(await seconds.evaluate((el) => getComputedStyle(el).color)).toBe(await tokenColor('--sub'));
  // The hand-off from the button is not a keyboard arrival: no ring.
  expect(await outline()).toBe('none');

  // Leaving with Tab and coming back with Shift+Tab is keyboard focus: the ring shows. A click does not.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(chat).toBeFocused();
  expect(await outline()).toBe('solid');
  await page.mouse.click(5, 5);
  await chat.click();
  expect(await outline()).toBe('none');

  await page.locator('[data-slot="composer-target"]').getByRole('button').click();
  await expect(card.locator('[data-slot="script-aimed-label"]')).toHaveCount(0);
  await expect(direction).toHaveCount(0);
});

function fieldStyle(field: Locator) {
  return field.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      fill: style.backgroundColor,
      radius: style.borderRadius,
      border: style.border,
      outline: style.outlineStyle,
      outlineColor: style.outlineColor,
      offset: style.outlineOffset,
    };
  });
}

for (const size of WIDTHS) {
  test(`test_script_line_uses_the_text_field_surface_and_keyboard_ring_at_${size.width}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const screen = await openScript(page, size);
    const card = sceneCards(screen).first();
    const input = firstLine(card);
    const row = card.locator('.script-line-row').first();
    const rest = await fieldStyle(row);
    await input.click();
    const pointer = await fieldStyle(row);
    expect(pointer.outline).toBe('none');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(input).toBeFocused();
    const keyboard = await fieldStyle(row);
    expect(keyboard.outline).toBe('solid');
    expect(keyboard.outlineColor).toBe(roleRgb('ring'));
    await capture(page, testInfo, testInfo.outputPath(`script-line-focus-${size.width}.png`));

    const rowBox = (await row.boundingBox())!;
    const seconds = (await row.locator('[data-slot="script-line-seconds"]').boundingBox())!;
    expect(seconds.x + seconds.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);

    await page.goto('/src/gallery/index.html?group=text-field');
    const field = page.locator('.text-field__input').first();
    await expect(field).toBeVisible();
    expect(await fieldStyle(field)).toEqual(rest);
    await field.click();
    expect(await fieldStyle(field)).toEqual(pointer);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(field).toBeFocused();
    expect(await fieldStyle(field)).toEqual(keyboard);
    await expect(page.locator('.text-field__input:disabled')).toHaveCSS('cursor', 'default');
  });

  test(`test_rewrite_band_moves_along_the_working_card_at_${size.width}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const screen = await openScript(page, size);
    const card = sceneCards(screen).first();
    await askAiToFix(page, card);

    const band = card.locator('.script-rewrite-band rect');
    await expect(band).toBeVisible();
    await expect(band).toHaveCSS('stroke', roleRgb('progress'));
    const dashOffset = () => band.evaluate((node) => getComputedStyle(node).strokeDashoffset);
    const initial = await dashOffset();
    await expect.poll(dashOffset).not.toBe(initial);
    await capture(page, testInfo, testInfo.outputPath(`script-rewrite-band-${size.width}.png`));
    await expect(card.locator('[data-slot="script-working"]')).toBeVisible();
  });
}

test('test_5_a_added_line_is_deleted_and_the_top_bar_undo_brings_it_back', async ({ page }) => {
  const screen = await openScript(page);
  const card = sceneCards(screen).first();
  const lines = card.locator('[data-slot="script-line-input"]');
  const count = await lines.count();

  await card.getByRole('button', { name: '대사 줄 추가', exact: true }).click();
  await expect(lines).toHaveCount(count + 1);
  await card.getByRole('button', { name: `장면 1 대사 ${count + 1} 지우기`, exact: true }).click();
  await expect(lines).toHaveCount(count);

  await page.getByRole('button', { name: '되돌리기', exact: true }).click();
  await expect(lines).toHaveCount(count + 1);
});

for (const size of WIDTHS) {
  test(`test_pointer_and_keyboard_reorder_whole_script_scenes_at_${size.width}`, async ({ page }, testInfo) => {
    const screen = await openScript(page, size);
    const cards = sceneCards(screen);
    const grips = cards.locator('[data-slot="script-grip"]');
    const first = (await cards.first().getAttribute('data-scene-id'))!;
    const second = (await cards.nth(1).getAttribute('data-scene-id'))!;
    await dragSecond(page, cards, grips.first(), testInfo, `script-scenes-drag-${size.width}.png`);
    await expect(cards.first()).toHaveAttribute('data-scene-id', second);
    await expect(cards.nth(1)).toHaveAttribute('data-scene-id', first);
    await keyboardMoveUp(page, cards.nth(1), grips.nth(1));
    await expect(cards.first()).toHaveAttribute('data-scene-id', first);
  });

  test(`test_pointer_and_keyboard_reorder_script_lines_only_within_their_scene_at_${size.width}`, async ({ page }, testInfo) => {
    const screen = await openScript(page, size);
    const cards = sceneCards(screen);
    const sceneIds = () => cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-scene-id')));
    const before = await sceneIds();
    const rows = cards.first().locator('[data-slot="script-line"]');
    const grips = rows.locator('[data-slot="script-line-grip"]');
    const first = (await rows.first().getAttribute('data-line-id'))!;
    const second = (await rows.nth(1).getAttribute('data-line-id'))!;
    await dragSecond(page, rows, grips.first(), testInfo, `script-lines-drag-${size.width}.png`);
    await expect(rows.first()).toHaveAttribute('data-line-id', second);
    await expect(rows.nth(1)).toHaveAttribute('data-line-id', first);
    await keyboardMoveUp(page, rows.nth(1), grips.nth(1));
    await expect(rows.first()).toHaveAttribute('data-line-id', first);
    expect(await sceneIds()).toEqual(before);
  });
}

test('test_8a_the_rewrite_review_applies_in_place_and_undoes_once', async ({ page }) => {
  const screen = await openScript(page);
  const card = sceneCards(screen).first();
  const original = await firstLine(card).inputValue();

  await askAiToFix(page, card);

  const review = card.locator('[data-slot="script-review"]');
  await expect(review).toBeVisible();
  await expect(page.getByRole('button', { name: '되돌리기', exact: true })).toBeDisabled();
  // The opening scene keeps two lines, so its rewrite shows both of them struck.
  await expect(review.locator('del').first()).toContainText('커피를 고르는 세 가지 기준');
  const shorter = review.getByRole('list', { name: '바뀐 뒤' });
  await expect(shorter).toContainText('커피를 고르는 세');
  await expect(shorter).not.toContainText('세 가지 기준');

  await review.getByRole('button', { name: '적용', exact: true }).click();

  await expect(review).toHaveCount(0);
  await expect(firstLine(card)).toHaveValue('커피를 고르는 세');
  await expect(card.locator('[data-slot="script-changed"]')).toBeVisible();

  await page.getByRole('button', { name: '되돌리기', exact: true }).click();

  await expect(firstLine(card)).toHaveValue(original);
  await expect(card.locator('[data-slot="script-changed"]')).toHaveCount(0);
});

test('test_26_the_tone_field_shows_the_old_and_new_line_and_blocks_the_step', async ({ page }) => {
  const screen = await openScript(page);

  await screen.getByRole('combobox', { name: '말투', exact: true }).click();
  await page.getByRole('option', { name: '설명체', exact: true }).click();

  const previews = screen.locator('[data-slot="script-tone-preview"]');
  await expect(previews).toHaveCount(8);
  // Only scenes with lines affected by the tone change get previews.
  const second = previews.nth(1);
  await expect(second.locator('del').first()).toContainText('길 찾기가 어려워요');
  await expect(second).toContainText('길 찾기가 어렵습니다');
  await expect(screen.getByRole('button', { name: '대본 확인하고 편집으로', exact: true })).toBeDisabled();
  await expect(
    screen.locator('[data-slot="script-footer"]').getByRole('status'),
  ).toContainText('말투를 바꿀지 먼저 정해 주세요.');

  await screen.getByRole('combobox', { name: '말투', exact: true }).click();
  await page.getByRole('option', { name: '해요체', exact: true }).click();

  await expect(previews).toHaveCount(0);
  await expect(screen.getByRole('button', { name: '대본 확인하고 편집으로', exact: true })).toBeEnabled();
  await expect(firstLine(sceneCards(screen).first())).toHaveValue(
    '커피를 고르는 세 가지 기준',
  );
});

test('test_2_enter_makes_the_only_line_break', async ({ page }) => {
  const screen = await openScript(page);
  const line = firstLine(sceneCards(screen).first());

  await line.fill('첫 줄');
  await line.press('End');
  await line.press('Enter');
  await line.pressSequentially('둘째 줄');

  await expect(line).toHaveValue('첫 줄\n둘째 줄');
  const breaks = (await line.inputValue()).split('\n').length - 1;
  expect(breaks).toBe(1);

  await line.fill('닫는 따옴표 "이" 앞에서도 줄은 그대로예요.');
  expect(await line.inputValue()).not.toContain('\n');

  await line.fill('가'.repeat(120));
  const box = await line.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.height).toBeLessThan(60);
  const overflow = await line.evaluate((element) => element.scrollWidth > element.clientWidth);
  expect(overflow).toBe(true);
});

test('test_10a_the_document_scrolls_by_the_jump_control_without_a_scrollbar', async ({
  page,
  browserName,
}) => {
  const screen = await openScript(page);

  await screen.getByRole('combobox', { name: '장면 수', exact: true }).click();
  await page.getByRole('option', { name: '11개', exact: true }).click();
  await screen.getByRole('button', { name: '대본 새로 쓰기' }).click();
  await expect(sceneCards(screen)).toHaveCount(11);

  const viewport = page.getByRole('region', { name: '대본 문서', exact: true });
  const jump = page.getByRole('button', { name: '맨 아래로 가기', exact: true });
  await expect(jump).toBeVisible();
  await jump.click();
  await expect
    .poll(async () => viewport.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);

  if (browserName === 'chromium') {
    // scrollbar-width is reported by Chromium; WebKit hides it by the same rule.
    expect(await viewport.evaluate((element) => getComputedStyle(element).scrollbarWidth)).toBe(
      'none',
    );
  }
});

test('test_fx13_the_second_scene_lines_clear_the_bottom_dock_at_1280', async ({ page }) => {
  const screen = await openScript(page, { width: WIDTHS[0].width, height: 800 });
  // The jump dock now keeps the concept screen's height, so the card's fourth line scrolls in.
  const lines = await sceneCards(screen).nth(1).locator('[data-slot="script-line-input"]').evaluateAll((nodes) =>
    nodes.slice(0, 3).map((line) => {
      const viewport = line.closest('.scroll-pane__viewport')!;
      const clip = viewport.getBoundingClientRect();
      const box = line.getBoundingClientRect();
      return viewport.scrollTop === 0 && box.top >= clip.top && box.bottom <= clip.bottom;
    }),
  );
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.every(Boolean)).toBe(true);
});

test('test_23_the_last_row_clears_the_floating_step_button_and_the_page_does_not_overflow', async ({
  page,
}) => {
  for (const size of WIDTHS) {
    const screen = await openScript(page, size);
    const next = screen.getByRole('button', { name: '대본 확인하고 편집으로', exact: true });
    await expect(next).toBeVisible();
    const nextBox = await next.boundingBox();
    const screenBox = await screen.boundingBox();
    expect(nextBox).not.toBeNull();
    expect(screenBox).not.toBeNull();
    if (nextBox === null || screenBox === null) {
      continue;
    }
    expect(nextBox.x + nextBox.width).toBeLessThanOrEqual(screenBox.x + screenBox.width);
    expect(screenBox.x + screenBox.width - (nextBox.x + nextBox.width)).toBeLessThanOrEqual(32);
    expect(nextBox.y + nextBox.height).toBeGreaterThan(screenBox.y + screenBox.height - 80);

    const cards = sceneCards(screen);
    for (let index = 0; index < (await cards.count()); index += 1) {
      const card = cards.nth(index);
      await card.scrollIntoViewIfNeeded();
      // One in-page read, because the pane scrolls smoothly and separate reads can straddle the scroll.
      const overlaps = await card.evaluate((node) => {
        const action = [...node.querySelectorAll('button')]
          .find((button) => button.textContent?.includes('AI에게 고칠 점 말하기'))
          ?.getBoundingClientRect();
        if (action === undefined) return null;
        return [...node.querySelectorAll('[data-slot="script-line-input"]')].map((input) => {
          const box = input.getBoundingClientRect();
          return (
            box.x < action.x + action.width &&
            action.x < box.x + box.width &&
            box.y < action.y + action.height &&
            action.y < box.y + box.height
          );
        });
      });
      expect(overlaps).not.toBeNull();
      expect(overlaps).not.toContain(true);
    }

    // The document keeps enough bottom padding to scroll its last row above
    // the floating action.
    const viewport = screen.locator('.scroll-pane__viewport');
    // The pane scrolls smoothly, so jump without animation before measuring.
    await viewport.evaluate((node) => {
      node.scrollTo({ top: node.scrollHeight, behavior: 'instant' });
    });
    await expect.poll(() => viewport.evaluate(
      (node) => Math.ceil(node.scrollTop + node.clientHeight) >= Math.ceil(node.scrollHeight),
    )).toBe(true);
    const lastCard = await cards.last().boundingBox();
    expect(lastCard).not.toBeNull();
    expect(lastCard!.y + lastCard!.height).toBeLessThan(nextBox.y);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  }
});

test('test_24_a_scene_is_deleted_after_a_confirm_and_the_script_keeps_three', async ({ page }) => {
  const screen = await openScript(page);
  const cards = sceneCards(screen);
  const total = await cards.count();
  expect(total).toBeGreaterThan(3);
  const firstNumber = cards.first().locator('.script-card-number');

  await cards.first().getByRole('button', { name: '장면 1 삭제', exact: true }).click();
  const confirm = page.getByRole('alertdialog', { name: '장면을 삭제할까요?' });
  await confirm.getByRole('button', { name: '취소', exact: true }).click();
  await expect(cards).toHaveCount(total);

  while ((await cards.count()) > 3) {
    await cards.first().getByRole('button', { name: '장면 1 삭제', exact: true }).click();
    await page.getByRole('alertdialog', { name: '장면을 삭제할까요?' })
      .getByRole('button', { name: '삭제', exact: true }).click();
  }
  await expect(cards).toHaveCount(3);
  await expect(firstNumber).toHaveText('장면 1');
  await expect(screen.getByRole('group', { name: '장면 수' }).getByText('장면은 3개 아래로 줄일 수 없어요')).toBeVisible();
  for (let index = 0; index < 3; index += 1) {
    const reason = cards.nth(index).getByRole('button', { name: '장면은 3개 아래로 줄일 수 없어요', exact: true });
    await expect(reason).toBeDisabled();
  }
});

for (const size of WIDTHS) {
  test(`test_24_the_jump_button_sits_where_the_concept_screen_puts_it_at_${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await page
      .getByRole('textbox', { name: '만들고 싶은 영상을 한 문장으로 적어 주세요' })
      .fill('커피를 고르는 세 가지 기준');
    await page.getByRole('button', { name: '보내기', exact: true }).click();
    const concept = page.locator('[data-slot="concept-screen"]');
    await expect(concept.getByRole('heading', { name: '컨셉', exact: true })).toBeVisible();
    const jump = (root: Locator) => root.getByRole('button', { name: '맨 아래로 가기', exact: true });
    await expect(jump(concept)).toBeVisible();
    const onConcept = (await jump(concept).boundingBox())!;

    await openStage(page, '대본');
    const screen = page.locator('[data-slot="stage-panel"][data-stage="script"]');
    await expect(screen.getByRole('heading', { name: '대본', exact: true })).toBeVisible();
    await expect(jump(screen)).toBeVisible();
    const onScript = (await jump(screen).boundingBox())!;
    const next = (await screen.getByRole('button', { name: '대본 확인하고 편집으로', exact: true }).boundingBox())!;

    expect(Math.round(onScript.x)).toBe(Math.round(onConcept.x));
    expect(Math.round(onScript.y)).toBe(Math.round(onConcept.y));
    expect(onScript.y + onScript.height).toBeLessThanOrEqual(next.y);
  });
}

test('test_23_captures_the_script_step_at_1280_and_1920', async ({ page }, testInfo) => {
  for (const size of WIDTHS) {
    await openScript(page, size);
    await capture(page, testInfo, `tests/script/screens/script-${size.width}.png`, true);
  }
});
