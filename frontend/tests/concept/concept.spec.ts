import { readFileSync } from 'node:fs';

import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';

import { CARD_TITLE_LIMIT } from '../../src/features/concept/cards';
import type { chooseConcept as chooseConceptSetting } from '../../src/features/concept/store';
import { capture } from '../support/capture';
import { roleRgb } from '../support/tokens';

async function start(page: Page, storyCard?: string): Promise<Locator> {
  await page.goto('/');
  if (storyCard !== undefined) {
    await page.locator('[data-slot="first-cards"]').getByRole('button', { name: storyCard }).click();
  }
  await page.getByRole('textbox', { name: '만들고 싶은 영상을 한 문장으로 적어 주세요' }).fill('별이 보이는 이유');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  const concept = page.locator('[data-slot="concept-screen"]');
  await expect(concept.getByRole('heading', { name: '컨셉', exact: true })).toBeVisible();
  await expect(concept.getByRole('heading', { name: '이야기 방식', exact: true })).toBeVisible();
  await expect(concept.getByRole('button', { name: '딱 3가지만', exact: true })).toBeVisible();
  // The draft settles into the first reply before a test picks a value.
  await expect(page.getByText(/이야기 방식은 .+ 골랐어요\./u)).toBeVisible({ timeout: 10_000 });
  return concept;
}

async function move(page: Page, name: string): Promise<void> {
  const menu = page.getByRole('button', { name: '단계 열기' });
  if (await menu.isVisible()) {
    await menu.click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  } else {
    await page.getByRole('navigation', { name: '단계' }).getByRole('button', { name, exact: true }).click();
  }
}

function composer(page: Page): Locator {
  const width = page.viewportSize()?.width ?? 0;
  return page.locator(width < 768 ? '[data-slot="composer-dock"]' : '[data-slot="conversation"]');
}

/** The one window a pending plan shows in, over the whole page. */
function planWindow(page: Page): Locator {
  return page.getByTestId('plan-window');
}

async function applyIfNeeded(concept: Locator): Promise<void> {
  const window = planWindow(concept.page());
  const apply = window.getByRole('button', { name: '적용', exact: true });
  if (await apply.isVisible()) {
    await apply.click();
    await expect(window).toHaveCount(0);
  }
}

/** Opens the reference window, sends a link and waits for the plan window. */
async function analyzeReference(page: Page, concept: Locator): Promise<Locator> {
  await concept.getByRole('button', { name: '참고 영상으로 채우기', exact: true }).click();
  const entry = page.getByRole('dialog', { name: '참고 영상으로 채우기', exact: true });
  await entry.getByRole('textbox').fill('https://www.youtube.com/watch?v=sample');
  await entry.getByRole('checkbox').press('Space');
  await entry.getByRole('button', { name: '분석 시작', exact: true }).click();
  const window = planWindow(page);
  await expect(window).toBeVisible({ timeout: 10_000 });
  return window;
}

/** The value row under a card group, by its title. */
function valueRow(concept: Locator, title: string): Locator {
  return concept.getByRole('group', { name: title, exact: true });
}

/** Opens a value field and picks one row from its menu. */
async function pick(scope: Locator, name: string, option: string): Promise<void> {
  await scope.getByRole('combobox', { name, exact: true }).click();
  await scope.page().getByRole('option', { name: option, exact: true }).click();
}

test('test_3_values_are_picked_in_value_fields_under_their_group', async ({ page }) => {
  const concept = await start(page);
  const row = valueRow(concept, '구성과 말투');
  await row.scrollIntoViewIfNeeded();
  await pick(row, '말투', '설명체');
  await applyIfNeeded(concept);
  await expect(row.getByRole('combobox', { name: '말투', exact: true })).toContainText('설명체');
  // The canon draws no native lists, no detail button or panel, and no origin, lock or reset rows.
  expect(await concept.locator('select').count()).toBe(0);
  await expect(concept.getByText('세부 조정')).toHaveCount(0);
  for (const word of ['기본값으로', '추천', '변화', '세부 설정', '예시 자리']) {
    await expect(concept.getByText(word, { exact: true })).toHaveCount(0);
  }
});

for (const [width, height] of [[1280, 800], [1920, 1080]] as const) {
  test(`test_3_each_art_style_offers_two_selectable_body_cards_at_${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const concept = await start(page);
    const group = concept.getByRole('region', { name: '캐릭터', exact: true });
    const cards = group.locator('.concept-rail__cards > .concept-card');
    for (const name of ['픽셀', '플랫', '컷아웃']) {
      await concept.getByRole('button', { name, exact: true }).click();
      await expect(cards).toHaveCount(3);
      await expect(cards.nth(0)).toHaveAttribute('data-card', 'character-body_hero');
      await expect(cards.nth(1)).toHaveAttribute('data-card', 'character-body_round');
      await expect(cards.last()).toHaveAttribute('aria-label', '직접 쓰기');
      const select = name === '플랫' ? cards.nth(0) : cards.nth(1);
      await select.click();
      await expect(select).toHaveAttribute('aria-pressed', 'true');
    }
    const row = valueRow(concept, '캐릭터 꾸미기');
    for (const part of ['얼굴', '머리', '모자', '옷', '소품']) {
      await expect(row.getByRole('combobox', { name: part, exact: true })).toBeAttached();
    }
    await expect(row.getByRole('combobox', { name: '몸', exact: true })).toHaveCount(0);
  });
}

test('test_4_value_rows_keep_their_values_when_another_card_is_picked', async ({ page }) => {
  const concept = await start(page);
  const row = valueRow(concept, '구성과 말투');
  await row.scrollIntoViewIfNeeded();
  await pick(row, '말투', '설명체');
  await applyIfNeeded(concept);
  await expect(row.getByRole('combobox', { name: '말투', exact: true })).toContainText('설명체');

  await concept.getByRole('button', { name: '가정으로 풀기', exact: true }).click();
  await expect(row.getByRole('combobox', { name: '말투', exact: true })).toContainText('설명체');

  await move(page, '편집');
  await expect(page.locator('[data-slot="edit-stage"]')).toBeVisible();
  await move(page, '컨셉');
  await expect(valueRow(concept, '구성과 말투').getByRole('combobox', { name: '말투', exact: true })).toContainText('설명체');
});

test('test_4_value_cells_ride_the_216_card_columns_and_the_last_row_is_not_stretched', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const concept = await start(page);
  const grid = valueRow(concept, '캐릭터 꾸미기').locator('.concept-values__grid');
  await grid.scrollIntoViewIfNeeded();
  expect(await grid.evaluate((node) => getComputedStyle(node).gridTemplateColumns)).toBe('216px 216px 216px 216px');
  expect(await grid.evaluate((node) => getComputedStyle(node).columnGap)).toBe('12px');
  const cells = await grid.locator('.concept-tune-slot--cell').evaluateAll((nodes) => nodes.map((node) => {
    const box = node.getBoundingClientRect();
    return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width) };
  }));
  expect(cells).toHaveLength(5);
  // Five cells fill four columns, then one cell stays 216 wide on the second row.
  expect(cells.map((cell) => cell.width)).toEqual([216, 216, 216, 216, 216]);
  expect(cells[4]!.x).toBe(cells[0]!.x);
  expect(cells[4]!.y).toBeGreaterThan(cells[0]!.y);
});

for (const [width, height] of [[1280, 800], [1920, 1080]] as const) {
  test(`test_4_rail_spacing_matches_across_groups_at_${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const concept = await start(page);
    const spacing = await concept.locator('.concept-group').evaluateAll((groups) => groups.map((group, index) => {
      const heading = (group.querySelector('.concept-group__head') ?? group.querySelector('h2'))!.getBoundingClientRect();
      const rail = group.querySelector('.concept-rail__cards')!.getBoundingClientRect();
      const values = group.querySelector('.concept-values');
      const next = groups[index + 1]?.getBoundingClientRect();
      return {
        aboveRail: Math.round(rail.top - heading.bottom),
        belowRail: values === null ? null : Math.round(values.getBoundingClientRect().top - rail.bottom),
        titleToCell: values === null ? null : Math.round(
          values.querySelector('.concept-tune-slot--cell')!.getBoundingClientRect().top
          - values.querySelector('.concept-values__title')!.getBoundingClientRect().bottom),
        toNextGroup: next === undefined ? null : Math.round(next.top - group.getBoundingClientRect().bottom),
      };
    }));
    expect(spacing).toEqual([
      { aboveRail: 12, belowRail: 12, titleToCell: 0, toNextGroup: 36 },
      { aboveRail: 12, belowRail: null, titleToCell: null, toNextGroup: 36 },
      { aboveRail: 12, belowRail: 12, titleToCell: 0, toNextGroup: null },
    ]);
  });
}

test('test_4_write_your_own_card_attaches_the_group_chip_and_puts_the_caret_in_the_input', async ({ page }) => {
  const concept = await start(page);
  const input = composer(page);
  const style = concept.getByRole('region', { name: '그림체', exact: true });
  await style.scrollIntoViewIfNeeded();
  const free = style.getByRole('button', { name: '직접 쓰기', exact: true });
  await free.click({ force: true });

  await expect(input.locator('[data-slot="composer-target"]')).toContainText('그림체 · 직접 쓰기');
  await expect(input.getByRole('textbox')).toBeFocused();
  await expect(input.getByRole('textbox')).toHaveAttribute('placeholder', '말이나 사진으로 만들어요');
  await expect(free).toHaveAttribute('aria-pressed', 'true');
  await expect(style.getByText('대화 대상', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await input.getByRole('button', { name: '그림체 · 직접 쓰기 지우기', exact: true }).click();
  await expect(input.locator('[data-slot="composer-target"]')).toHaveCount(0);
  await expect(free).toHaveAttribute('aria-pressed', 'false');
  await expect(style.getByText('대화 대상', { exact: true })).toHaveCount(0);

  await free.click({ force: true });
  await input.getByRole('textbox').fill('농담 빼기');
  await input.getByRole('button', { name: '보내기', exact: true }).click();
  await expect(input.locator('[data-slot="composer-target"]')).toHaveCount(0);
});

test('test_4_the_story_rail_shows_its_cut_edge_and_scroll_arrow_without_scrolling_the_page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const concept = await start(page);
  const group = concept.getByRole('region', { name: '이야기 방식', exact: true });
  const rail = group.locator('.concept-rail__cards');
  expect(await rail.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  // The card row stays one row: every card shares one top.
  const tops = await rail.locator('.concept-card').evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  const next = group.locator('.concept-rail__arrow[data-direction="next"]');
  const back = group.locator('.concept-rail__arrow[data-direction="back"]');
  await expect(next).toBeVisible();
  await expect(back).toBeHidden();
  const edge = await rail.evaluate((node) => {
    const rail = node.getBoundingClientRect();
    const fourth = node.children[3].getBoundingClientRect();
    const viewport = node.closest('.scroll-pane__viewport')!.getBoundingClientRect();
    const arrow = node.parentElement!.querySelector('[data-direction="next"]')!.getBoundingClientRect();
    return {
      partialFourth: fourth.left < rail.right && fourth.right > rail.right,
      railEdgeInView: rail.right <= viewport.right && rail.top >= viewport.top && rail.bottom <= viewport.bottom,
      arrowAtEdge: arrow.right <= rail.right && arrow.top >= viewport.top && arrow.bottom <= viewport.bottom,
      scrollTop: node.closest('.scroll-pane__viewport')!.scrollTop,
    };
  });
  expect(edge).toEqual({ partialFourth: true, railEdgeInView: true, arrowAtEdge: true, scrollTop: 0 });
  await next.click();
  await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  await expect(back).toBeVisible();
});

test('test_4_the_story_rail_opens_at_the_free_card_with_the_last_preset_selected', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const concept = await start(page, '비유로 풀기');
  const story = concept.getByRole('region', { name: '이야기 방식', exact: true });
  const free = story.getByRole('button', { name: '직접 쓰기', exact: true });
  const last = story.getByRole('button', { name: '비유로 풀기', exact: true });
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect(free).toBeInViewport({ ratio: 1 });
  const rail = story.locator('.concept-rail__cards');
  expect(await rail.evaluate((node) => node.scrollLeft)).toBe(0);

  const firstPreset = story.getByRole('button', { name: '딱 3가지만', exact: true });
  await firstPreset.click();
  await expect(firstPreset).toHaveAttribute('aria-pressed', 'true');
  await firstPreset.press('Tab');
  await page.keyboard.press('Tab');
  await expect(last).toBeFocused();
  // Intersection rounding can clip a fraction of a pixel at the rail edge.
  await expect(last).toBeInViewport({ ratio: 0.995 });
  await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  await page.keyboard.press('Enter');
  await expect(last).toHaveAttribute('aria-pressed', 'true');
});

test('test_5_terms_come_from_concept_json_without_old_terms', async ({ page }) => {
  const locale = JSON.parse(readFileSync(new URL('../../src/locales/ko/concept.json', import.meta.url), 'utf8')) as Record<string, string>;
  const serialized = JSON.stringify(locale);
  expect(serialized).not.toContain('이야기 틀');
  expect(serialized).not.toContain('화면 틀');
  expect(locale.story).toBe('이야기 방식');
  expect(locale['field.format.layout']).toBe('화면 구성');
  expect(locale['value.subject']).toBe('주인공');

  const concept = await start(page);
  await expect(concept.getByRole('heading', { name: locale.story, exact: true })).toBeVisible();
  await expect(concept.getByRole('heading', { name: locale.style, exact: true })).toBeVisible();
  await expect(concept.getByRole('heading', { name: locale.character, exact: true })).toBeVisible();
  const row = valueRow(concept, locale['values.story']!);
  await expect(row.getByText(locale['field.format.layout'], { exact: true })).toBeAttached();
  const text = await concept.innerText();
  expect(text).not.toContain('이야기 틀');
  expect(text).not.toContain('화면 틀');
});

test('test_5_reference_band_sits_above_the_groups_and_opens_the_reference_screen', async ({ page }) => {
  const concept = await start(page);
  const band = concept.getByRole('button', { name: '참고 영상으로 채우기', exact: true });
  await expect(band).toHaveCount(1);
  const bandBox = await band.boundingBox();
  const headingBox = await concept.getByRole('heading', { name: '이야기 방식', exact: true }).boundingBox();
  expect(bandBox).not.toBeNull();
  expect(headingBox).not.toBeNull();
  expect(bandBox!.y + bandBox!.height).toBeLessThanOrEqual(headingBox!.y);
  await band.click();
  await expect(page.getByRole('dialog', { name: '참고 영상으로 채우기', exact: true })).toBeVisible();
});

async function referenceShot(page: Page, testInfo: TestInfo, name: string) {
  if (testInfo.project.use.browserName !== 'chromium') return;
  const path = testInfo.outputPath(name);
  await capture(page, testInfo, path);
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function assertReferenceGeometry(dialog: Locator, testInfo: TestInfo, state: 'empty' | 'drag' | 'picked') {
  const viewport = dialog.page().viewportSize()!;
  const picked = state === 'picked';
  const height = picked ? 446 : 394;
  const x = (viewport.width - 480) / 2;
  const y = (viewport.height - height) / 2;
  const actual = await dialog.evaluate((node, dragging) => {
    const bounds = (target: Element) => {
      const { x, y, width, height } = target.getBoundingClientRect();
      const style = getComputedStyle(target);
      return {
        x, y, width, height, radius: parseFloat(style.borderTopLeftRadius),
        paddingTop: parseFloat(style.paddingTop), paddingRight: parseFloat(style.paddingRight),
        paddingBottom: parseFloat(style.paddingBottom), paddingLeft: parseFloat(style.paddingLeft),
      };
    };
    return {
      dialog: bounds(node),
      picker: bounds(node.querySelector('.concept-reference-form__picker > button')!),
      link: bounds(node.querySelector('.text-field__input')!),
      ...(dragging ? { drop: bounds(node.querySelector('.file-drop__frame')!) } : {}),
    };
  }, state === 'drag');
  // The approved dialog and picker boxes are centered in the application viewport.
  const picker = { x: x + 24, y: y + 100, width: 432, height: 44, radius: 24 };
  const expected: Record<string, Record<string, number>> = {
    dialog: { x, y, width: 480, height, radius: 24, paddingTop: 24, paddingRight: 24, paddingBottom: 24, paddingLeft: 24 },
    picker: picker,
    link: { ...picker, y: y + (picked ? 280 : 228) },
    ...(state === 'drag' ? { drop: { ...picker, paddingTop: 8, paddingRight: 8, paddingBottom: 8, paddingLeft: 8 } } : {}),
  };
  const measurements = Object.entries(expected).flatMap(([part, box]) =>
    Object.entries(box).map(([property, target]) => {
      const value = (actual as Record<string, Record<string, number>>)[part][property];
      return { part, property, target, value, delta: value - target };
    }));
  await testInfo.attach(`reference-${state}-${viewport.width}-geometry.json`, {
    body: JSON.stringify(measurements, null, 2), contentType: 'application/json',
  });
  for (const { part, property, delta } of measurements) {
    expect.soft(Math.abs(delta), `${part} ${property}`).toBeLessThanOrEqual(2);
  }
}

for (const [width, height] of [[1280, 800], [1920, 1080]] as const) {
  test(`test_5_reference_window_is_dropzone_b_and_accepts_one_video_at_${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const concept = await start(page);
    const trigger = concept.getByRole('button', { name: '참고 영상으로 채우기', exact: true });
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog', { name: '참고 영상으로 채우기', exact: true });
    const picker = dialog.getByRole('button', { name: '영상을 끌어 놓거나 눌러서 고르기', exact: true });
    const cancel = dialog.getByRole('button', { name: '취소', exact: true });
    const analyze = dialog.getByRole('button', { name: '분석 시작', exact: true });
    const link = dialog.getByRole('textbox', { name: '참고 영상 링크', exact: true });
    const consent = dialog.getByRole('checkbox');
    await expect(link).toBeEnabled();
    await expect(cancel).toBeFocused();
    await expect(analyze).toBeDisabled();
    await expect(dialog.locator('button[type="submit"]')).toHaveCount(1);
    await expect(dialog.getByRole('textbox')).toHaveCount(1);
    await expect(dialog.locator('[data-slot="composer"]')).toHaveCount(0);
    await expect(consent).toHaveCount(0);
    await referenceShot(page, testInfo, `reference-empty-${width}.png`);
    await assertReferenceGeometry(dialog, testInfo, 'empty');

    const transfer = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(['video'], 'sample.mp4', { type: 'video/mp4' }));
      return data;
    });
    const drop = dialog.locator('.file-drop');
    await link.dispatchEvent('dragenter', { dataTransfer: transfer });
    await expect(drop).toHaveCount(0);
    await picker.dispatchEvent('dragenter', { dataTransfer: transfer });
    await expect(drop).toHaveAttribute('data-state', 'open');
    await expect(drop.locator('.file-drop__frame')).toHaveCSS('border-top-style', 'dashed');
    await referenceShot(page, testInfo, `reference-drag-${width}.png`);
    await assertReferenceGeometry(dialog, testInfo, 'drag');
    await picker.dispatchEvent('drop', { dataTransfer: transfer });
    await transfer.dispose();
    await expect(drop).toBeHidden();
    await expect(dialog.getByText('sample.mp4 · 참고 영상', { exact: true })).toBeVisible();
    await expect(dialog.getByText('길이 모름')).toHaveCount(0);
    await expect(analyze).toBeEnabled();
    await referenceShot(page, testInfo, `reference-picked-${width}.png`);
    await assertReferenceGeometry(dialog, testInfo, 'picked');

    await link.fill('https://example.invalid/watch');
    await link.press('Tab');
    await expect(dialog.getByText('링크만 넣을 수 있어요.', { exact: false })).toBeVisible();
    await expect(dialog.getByText('sample.mp4', { exact: false })).toHaveCount(0);
    await expect(consent).toHaveCount(0);
    await expect(analyze).toBeDisabled();
    await link.fill('https://www.youtube.com/watch?v=sample');
    await expect(consent).toHaveCount(1);
    await expect(analyze).toBeDisabled();
    await referenceShot(page, testInfo, `reference-link-consent-${width}.png`);
    await consent.click();
    await expect(consent).toHaveCount(0);
    await expect(analyze).toBeEnabled();
    await expect(analyze).toBeFocused();
    await link.fill('https://www.youtube.com/watch?v=other');
    await expect(consent).not.toBeChecked();
    await expect(analyze).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(link).toHaveValue('');
    await expect(consent).toHaveCount(0);
    await cancel.click();
    await expect(dialog).toHaveCount(0);
  });
}

test('test_7_chat_values_survive_steps_and_confirmation', async ({ page }) => {
  let concept = await start(page);
  const input = composer(page);
  await input.getByRole('textbox').fill('농담 빼기');
  await input.getByRole('button', { name: '보내기', exact: true }).click();
  const tune = valueRow(concept, '구성과 말투');
  await expect(tune.getByRole('combobox', { name: '유머', exact: true })).toContainText('없음');
  await move(page, '편집');
  await expect(page.locator('[data-slot="edit-stage"]')).toBeVisible();
  await expect(input.locator('[data-slot="composer-target"]')).toContainText('장면 1');
  await input.getByRole('button', { name: '장면 1 빼기', exact: true }).click();
  await input.getByRole('textbox').fill('설명체로');
  await input.getByRole('button', { name: '보내기', exact: true }).click();
  await input.getByRole('button', { name: '말투도 바꾸기', exact: true }).click();
  await move(page, '컨셉');
  concept = page.locator('[data-slot="concept-screen"]');
  await applyIfNeeded(concept);
  const back = valueRow(concept, '구성과 말투');
  await expect(back.getByRole('combobox', { name: '말투', exact: true })).toContainText('설명체');
  await concept.getByRole('button', { name: '정하고 대본 만들기', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '이 컨셉으로 정할까요?' });
  await expect(dialog.getByRole('button', { name: '취소', exact: true })).toBeFocused();
  await dialog.getByRole('button', { name: '정하고 대본 만들기', exact: true }).click();
  // The confirm keeps its word: the script step opens.
  await expect(page.locator('[data-slot="stage-indicator"] [aria-current="step"]')).toHaveText('대본');
  await move(page, '컨셉');
  await expect(concept.getByText('컨셉은 이 영상을 만들 때 정했어요.', { exact: true })).toBeVisible();
  await expect(concept.getByText(/단계 메뉴/u)).toHaveCount(0);
  const locked = valueRow(concept, '구성과 말투');
  await expect(locked.getByRole('combobox', { name: '말투', exact: true })).toBeDisabled();
  await expect(locked.getByRole('combobox', { name: '말투', exact: true })).toContainText('설명체');
});

test('test_6_style_jobs_review_values_without_confirming_concept', async ({ page }) => {
  const concept = await start(page);
  // The art-style row keeps the canon's shape; this entry rides the box's + menu.
  await expect(concept.getByRole('button', { name: '그림체를 말로 만들기', exact: true })).toHaveCount(0);
  const box = composer(page).getByRole('button', { name: '더하기 메뉴 열기', exact: true });
  await box.click();
  await page.getByRole('menuitem', { name: '그림체를 말로 만들기', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '그림체를 말로 만들기' });
  await dialog.getByRole('textbox').fill('눈을 가늘게');
  await dialog.getByRole('button', { name: '그림체 만들기', exact: true }).click();
  const review = planWindow(page);
  await expect(review).toBeVisible();
  await expect(review).toHaveAttribute('aria-label', '그림체 만들기');
  await expect(review).toContainText('그림체');
  await review.getByRole('button', { name: '적용', exact: true }).click();
  await expect(review).toHaveCount(0);
  await expect(concept.getByRole('button', { name: '픽셀', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(concept.getByRole('button', { name: '정하고 대본 만들기', exact: true })).toBeEnabled();
});

test('test_6b_the_style_entry_does_not_reopen_after_a_stage_round_trip', async ({ page }) => {
  await start(page);
  await composer(page).getByRole('button', { name: '더하기 메뉴 열기', exact: true }).click();
  await page.getByRole('menuitem', { name: '그림체를 말로 만들기', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '그림체를 말로 만들기' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await move(page, '편집');
  await expect(page.locator('[data-slot="edit-stage"]')).toBeVisible();
  await move(page, '컨셉');
  await expect(page.locator('[data-slot="concept-screen"]')).toBeVisible();
  // The ask was answered once; a later visit must not reopen the window.
  await expect(dialog).toHaveCount(0);
});

test('test_7_unsupported_requests_remain_visible_without_a_change', async ({ page }) => {
  const concept = await start(page);
  await composer(page).getByRole('textbox').fill('실제 사람 사진으로 춤추는 영상을 만들어 줘');
  await composer(page).getByRole('button', { name: '보내기', exact: true }).click();
  await expect(composer(page).getByText('처리하지 못한 내용', { exact: false })).toBeVisible();
  // The card list leaves the result to the conversation.
  await expect(concept.getByText('처리하지 못한 내용')).toHaveCount(0);
});

test('test_4_cards_have_fixed_height_selection_and_no_outline', async ({ page }) => {
  const concept = await start(page);
  const selected = concept.getByRole('button', { name: '딱 3가지만', exact: true });
  const other = concept.getByRole('button', { name: '비유로 풀기', exact: true });
  const selectedFace = selected;
  const otherFace = other;
  await page.mouse.move(0, 0);
  const box = await selectedFace.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.round(box!.width)).toBe(216);
  expect(Math.round(box!.height)).toBe(222);
  const picture = await selected.locator('.concept-card__picture').boundingBox();
  expect(picture).not.toBeNull();
  expect(Math.round(picture!.width)).toBe(200);
  expect(Math.round(picture!.height)).toBe(150);
  const titleBox = await selected.locator('.concept-card__title').boundingBox();
  const descriptionBox = await selected.locator('.concept-card__description').boundingBox();
  expect(Math.round(titleBox!.height)).toBe(20);
  expect(Math.round(descriptionBox!.height)).toBe(36);
  expect(await selected.evaluate((node) => getComputedStyle(node).borderTopWidth)).toBe('0px');
  expect(await selectedFace.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(roleRgb('state-selected'));
  await expect(otherFace).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await selected.locator('.concept-card__title').evaluate((node) => getComputedStyle(node).fontWeight)).toBe('700');
  expect(await other.locator('.concept-card__title').evaluate((node) => getComputedStyle(node).fontWeight)).toBe('400');
  await expect(selected).toHaveAttribute('title', '딱 3가지만');
  expect(await selected.locator('svg.lucide-check').count()).toBe(0);
  const title = await other.locator('.concept-card__title').innerText();
  expect(Array.from(title).length).toBeLessThanOrEqual(CARD_TITLE_LIMIT);
});

test('test_12_the_reference_style_card_sits_before_write_your_own_and_makes_a_style_from_the_kept_look', async ({ page }) => {
  const concept = await start(page);
  const group = concept.locator('[data-group="style"]');
  await expect(group.getByRole('button', { name: '이 영상 느낌으로', exact: true })).toHaveCount(0);

  const review = await analyzeReference(page, concept);
  await expect(group.getByRole('button', { name: '이 영상 느낌으로', exact: true })).toHaveCount(0);
  await review.getByRole('button', { name: '적용', exact: true }).click();
  await expect(review).toHaveCount(0);

  const card = group.getByRole('button', { name: '이 영상 느낌으로', exact: true });
  const free = group.getByRole('button', { name: '직접 쓰기', exact: true });
  await expect(card).toBeVisible();
  await expect(card).not.toHaveAttribute('aria-pressed', /.*/u);
  await expect(card).toContainText('참고 영상 그림체를 만들어요');
  const cardBox = (await card.boundingBox())!;
  const freeBox = (await free.boundingBox())!;
  expect(Math.round(cardBox.width)).toBe(216);
  expect(Math.round(cardBox.height)).toBe(222);
  expect(Math.round(freeBox.x - (cardBox.x + cardBox.width))).toBe(12);
  expect(Math.round(freeBox.y)).toBe(Math.round(cardBox.y));
  const picture = (await card.locator('.concept-card__picture').boundingBox())!;
  expect([Math.round(picture.width), Math.round(picture.height)]).toEqual([200, 150]);

  await card.click();
  await expect(group.locator('[data-card="reference-style"]')).toBeVisible();
  const chosen = group.locator('.concept-card[aria-pressed="true"]');
  await expect(chosen).toHaveCount(1, { timeout: 10_000 });
  await expect(chosen).not.toHaveAttribute('aria-label', '픽셀');
});

test('test_5_concept_and_reference_documents_use_the_scroll_pane', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const concept = await start(page);
  const viewport = concept.locator('.scroll-pane__viewport');
  expect(await viewport.evaluate((node) => getComputedStyle(node).scrollbarWidth)).toBe('none');
  const jump = concept.getByRole('button', { name: '맨 아래로 가기', exact: true });
  await expect(jump).toBeVisible();
  const before = await viewport.evaluate((node) => node.scrollTop);
  await jump.click();
  await expect.poll(() => viewport.evaluate((node) => node.scrollTop)).toBeGreaterThan(before);

  await concept.getByRole('button', { name: '참고 영상으로 채우기', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '참고 영상으로 채우기', exact: true });
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 360 });
  const dialogViewport = dialog.locator('.scroll-pane__viewport');
  expect(await dialogViewport.evaluate((node) => getComputedStyle(node).scrollbarWidth)).toBe('none');
  await expect(dialog.getByRole('button', { name: '맨 아래로 가기', exact: true })).toBeVisible();
});

for (const [width, height] of [[1280, 800], [1920, 1080]] as const) {
  test(`test_5_long_additional_instructions_clear_the_floating_action_at_${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const concept = await start(page);
    const text = '처음부터 같은 색을 유지해 주세요. '.repeat(12) + '마지막 문장까지 읽을 수 있어야 해요.';
    // The mock chat does not generate extra instructions. Import the dev-server
    // module in the page realm so this uses the app's own settings store.
    await page.evaluate(async (instruction) => {
      const storeUrl = '/src/features/concept/store.ts';
      const { chooseConcept }: { chooseConcept: typeof chooseConceptSetting } = await import(storeUrl);
      chooseConcept('/extra_instructions', [instruction]);
    }, text);
    const instructions = concept.getByText(text, { exact: true });
    const viewport = concept.locator('.concept-content > .scroll-pane__viewport');
    const jump = concept.getByRole('button', { name: '맨 아래로 가기', exact: true });
    await expect(jump).toBeVisible();
    const dock = (await concept.locator('.concept-content > .scroll-pane__jump').boundingBox())!;
    const footer = (await concept.locator('.concept-footer').boundingBox())!;
    const before = (await viewport.boundingBox())!;
    expect(dock.y).toBeCloseTo(before.y + before.height);
    expect(footer.y).toBeCloseTo(dock.y + dock.height);

    await jump.click();
    await expect(jump).toHaveCount(0);
    const measured = await instructions.evaluate((label) => {
      const range = document.createRange();
      range.selectNodeContents(label);
      const lines = range.getClientRects();
      const bounds = label.closest('.scroll-pane__viewport')!.getBoundingClientRect();
      return {
        lineCount: lines.length,
        rightmost: Math.max(...Array.from(lines, (line) => line.right)),
        firstTop: lines[0]!.top,
        lastBottom: lines[lines.length - 1]!.bottom,
        viewportRight: bounds.right,
        viewportTop: bounds.top,
        viewportBottom: bounds.bottom,
      };
    });
    expect(measured.viewportBottom).toBeCloseTo(footer.y);
    expect(measured.lineCount).toBeGreaterThan(1);
    expect(measured.rightmost).toBeLessThanOrEqual(measured.viewportRight);
    expect(measured.firstTop).toBeGreaterThanOrEqual(measured.viewportTop);
    expect(measured.lastBottom).toBeLessThanOrEqual(measured.viewportBottom);
  });
}

test('test_23_keyboard_cards_and_docked_action_have_no_horizontal_overflow', async ({ page }) => {
  const concept = await start(page);
  const card = concept.getByRole('button', { name: '가정으로 풀기', exact: true });
  await card.focus();
  await page.keyboard.press('Enter');
  await applyIfNeeded(concept);
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  const action = concept.getByRole('button', { name: '정하고 대본 만들기', exact: true });
  const box = await action.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await expect(page.locator('[data-slot="top-bar"] [data-slot="next-action"]')).toBeHidden();
});

test('test_4_the_concept_column_is_900_and_the_cards_fill_four_216_columns', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const concept = await start(page);
  const content = concept.locator('.scroll-pane__content');
  const contentBox = await content.boundingBox();
  expect(contentBox).not.toBeNull();
  expect(Math.round(contentBox!.width)).toBe(956);

  const grid = concept.locator('.concept-rail__cards').first();
  const gridBox = await grid.boundingBox();
  expect(gridBox).not.toBeNull();
  expect(Math.round(gridBox!.width)).toBe(900);

  // Three story cards and the write-your-own card fill the four columns.
  const cards = grid.locator('.concept-card');
  await expect(cards).toHaveCount(4);
  const tops = await cards.evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  expect(await cards.first().evaluate((node) => getComputedStyle(node).width)).toBe('216px');
  const card = concept.getByRole('button', { name: '딱 3가지만', exact: true });
  expect(await card.evaluate((node) => getComputedStyle(node).textAlign)).toBe('left');

  await expect(concept.getByText('이 영상을 만들 때 정해요', { exact: true })).toHaveCount(0);
  await expect(concept.getByText('하나를 골라요', { exact: true })).toHaveCount(0);

  const footer = concept.locator('.concept-footer');
  expect(await footer.evaluate((node) => getComputedStyle(node).backgroundColor))
    .toBe('rgba(0, 0, 0, 0)');
  const confirm = concept.getByRole('button', { name: '정하고 대본 만들기', exact: true });
  // The canon's 18% black shadow is the button's own layer: 55% black at 18/55 opacity.
  const shadow = await confirm.evaluate((node) => {
    const layer = getComputedStyle(node, '::before');
    return { boxShadow: layer.boxShadow, opacity: Number(layer.opacity) };
  });
  expect(shadow.boxShadow).toContain('0px 4px 14px');
  expect(shadow.opacity).toBeCloseTo(0.18 / 0.55, 3);
});

test('test_23_captures_synthetic_concept_at_each_supported_width', async ({ page }, testInfo) => {
  // The capture writes one file per width; mobile is out of MVP scope and
  // WebKit would overwrite the Chromium pixels with a different rendering.
  test.skip(testInfo.project.name !== 'chromium-desktop', 'Desktop Chromium captures only.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [width, height] of [[1280, 800], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    // The pointer keeps the last width's place, and a resting one would paint a hover band.
    await page.mouse.move(0, 0);
    const concept = await start(page);
    await expect(concept.getByRole('button', { name: '맨 아래로 가기', exact: true })).toBeVisible();
    // The draft settles into the first reply that names the picks.
    await expect(page.getByText(/이야기 방식은 .+ 골랐어요\./u)).toBeVisible({ timeout: 10_000 });
    await capture(page, testInfo, `tests/concept/screens/concept-${width}.png`);
  }
});

/** The boxes of the approved center window, measured from its own top left (1920 and 1280 pictures agree). */
const WINDOW = { width: 480, bandX: 148, bandWidth: 308, bandHeight: 36, firstBandY: 100, rowStep: 48, cancelX: 308, applyX: 386, buttonWidth: 70, buttonHeight: 44 };

for (const [width, height] of [[1920, 1080], [1280, 800]] as const) {
  test(`test_24_the_reference_plan_window_matches_the_approved_picture_at_${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const concept = await start(page);
    const window = await analyzeReference(page, concept);
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(window).toHaveAttribute('aria-label', '참고 영상으로 채우기');
    await expect(window.getByText('참고 영상에서 찾은 값이에요', { exact: true })).toBeVisible();

    const rows = window.getByTestId('plan-row');
    const count = await rows.count();
    expect(count).toBeGreaterThanOrEqual(3);
    await expect(rows.first()).toContainText('이야기 방식');
    await expect(window.getByTestId('plan-value').first()).toContainText('→');
    // Only the new values: nothing struck through anywhere in the window.
    expect(await window.evaluate((node) => [node, ...node.querySelectorAll('*')]
      .some((element) => getComputedStyle(element).textDecorationLine.includes('line-through')))).toBe(false);
    await expect(window.getByRole('button', { name: '적용', exact: true })).toBeFocused();

    // Window: 480 wide, centered; every band 308x36 at the same offsets as the picture; no extra line, so the footer sits 38 higher.
    const box = (await window.boundingBox())!;
    expect(Math.round(box.width)).toBe(WINDOW.width);
    expect(Math.round(box.x)).toBe((width - WINDOW.width) / 2);
    expect(Math.round(box.height)).toBe(WINDOW.firstBandY + WINDOW.rowStep * count - 12 + 16 + WINDOW.buttonHeight + 24);
    expect(Math.abs(box.y - (height - box.height) / 2)).toBeLessThanOrEqual(1);
    for (let index = 0; index < count; index += 1) {
      const band = (await window.getByTestId('plan-value').nth(index).boundingBox())!;
      expect([Math.round(band.x - box.x), Math.round(band.y - box.y), Math.round(band.width), Math.round(band.height)])
        .toEqual([WINDOW.bandX, WINDOW.firstBandY + WINDOW.rowStep * index, WINDOW.bandWidth, WINDOW.bandHeight]);
      const label = (await rows.nth(index).locator('dt').boundingBox())!;
      expect(Math.round(label.x - box.x)).toBe(24);
    }
    const actions = (await window.getByTestId('plan-actions').boundingBox())!;
    expect(Math.round(actions.y - box.y)).toBe(WINDOW.firstBandY + WINDOW.rowStep * count - 12 + 16);
    const cancel = (await window.getByRole('button', { name: '취소', exact: true }).boundingBox())!;
    const apply = (await window.getByRole('button', { name: '적용', exact: true }).boundingBox())!;
    expect([Math.round(cancel.x - box.x), Math.round(apply.x - box.x)]).toEqual([WINDOW.cancelX, WINDOW.applyX]);
    expect([Math.round(cancel.width), Math.round(apply.width), Math.round(apply.height)])
      .toEqual([WINDOW.buttonWidth, WINDOW.buttonWidth, WINDOW.buttonHeight]);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    expect(await window.locator('.scroll-pane__viewport').evaluate((node) => node.scrollHeight <= node.clientHeight)).toBe(true);

    // Nothing of the plan stays in the chat.
    const chat = composer(page);
    await expect(chat).not.toContainText('바뀌는 값');
    await expect(chat).not.toContainText('참고 영상에서 찾은 값');
    await expect(chat).not.toContainText('요청 결과');
    await expect(chat.locator('[data-slot="composer-status"]')).toHaveCount(0);
    await expect(concept.getByText('바뀌는 값을 적용하거나 취소한 뒤에 정할 수 있어요.', { exact: true })).toBeVisible();
    await expect(concept.getByRole('button', { name: '정하고 대본 만들기', exact: true })).toBeDisabled();
  });
}

test('test_24_the_plan_window_closes_only_by_its_buttons', async ({ page }) => {
  const concept = await start(page);
  const window = await analyzeReference(page, concept);
  await page.keyboard.press('Escape');
  await expect(window).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(window).toBeVisible();
  await expect(window.getByRole('button', { name: '적용', exact: true })).toBeEnabled();
});

test('test_24_apply_sets_the_values_and_announces_the_job_once', async ({ page }) => {
  const concept = await start(page);
  const window = await analyzeReference(page, concept);
  await window.getByRole('button', { name: '적용', exact: true }).click();
  await expect(window).toHaveCount(0);
  const status = composer(page).locator('[data-slot="composer-status"]');
  await expect(status).toHaveText('다 됐어요.');
  await expect(composer(page)).not.toContainText('처리하지 못한 내용');
  await expect(valueRow(concept, '구성과 말투').getByRole('combobox', { name: '유머', exact: true })).toContainText('가볍게');
  await expect(concept.getByRole('button', { name: '정하고 대본 만들기', exact: true })).toBeEnabled();

  // The announcement is for that job only: a new visit to the step does not show it again.
  await move(page, '편집');
  await expect(page.locator('[data-slot="edit-stage"]')).toBeVisible();
  await move(page, '컨셉');
  await expect(page.locator('[data-slot="concept-screen"]')).toBeVisible();
  await expect(composer(page).locator('[data-slot="composer-status"]')).toHaveCount(0);
});

test('test_24_cancel_applies_nothing_and_does_not_announce_the_job', async ({ page }) => {
  const concept = await start(page);
  const humor = valueRow(concept, '구성과 말투').getByRole('combobox', { name: '유머', exact: true });
  const before = await humor.innerText();
  const window = await analyzeReference(page, concept);
  await window.getByRole('button', { name: '취소', exact: true }).click();
  await expect(window).toHaveCount(0);
  expect(await humor.innerText()).toBe(before);
  await expect(composer(page).locator('[data-slot="composer-status"]')).toHaveCount(0);
  await expect(concept.getByRole('button', { name: '정하고 대본 만들기', exact: true })).toBeEnabled();
});

test('test_24_a_chat_request_with_several_values_opens_the_same_window', async ({ page }) => {
  const concept = await start(page);
  const input = composer(page);
  await input.getByRole('textbox').fill('장면 중심으로, 설명체로');
  await input.getByRole('button', { name: '보내기', exact: true }).click();
  const window = planWindow(page);
  await expect(window).toBeVisible();
  await expect(window).toHaveAttribute('aria-label', '바뀌는 값');
  await expect(window.getByText('확인한 뒤 적용해 주세요', { exact: true })).toBeVisible();
  await expect(window.getByTestId('plan-row').locator('dt')).toHaveText(['화면 구성', '말투']);
  await expect(window.getByTestId('plan-value')).toHaveText(['장면 중심', '설명체']);
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect(input).not.toContainText('바뀌는 값');
  await window.getByRole('button', { name: '적용', exact: true }).click();
  await expect(window).toHaveCount(0);
  await expect(valueRow(concept, '구성과 말투').getByRole('combobox', { name: '말투', exact: true })).toContainText('설명체');
});

test('test_24_the_plan_window_fits_the_phone_dock_layout', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 900 });
  // The dock hides the chat lines, so the draft's reply cannot be the sign that it settled.
  await page.goto('/');
  await page.getByRole('textbox', { name: '만들고 싶은 영상을 한 문장으로 적어 주세요' }).fill('별이 보이는 이유');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  const concept = page.locator('[data-slot="concept-screen"]');
  await expect(concept.getByRole('button', { name: '딱 3가지만', exact: true })).toBeVisible();
  await expect(concept.getByRole('button', { name: '참고 영상으로 채우기', exact: true })).toBeEnabled({ timeout: 10_000 });
  const window = await analyzeReference(page, concept);
  const box = (await window.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(700);
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  await expect(window.getByRole('button', { name: '적용', exact: true })).toBeFocused();
  await expect(composer(page)).not.toContainText('바뀌는 값');
  await window.getByRole('button', { name: '적용', exact: true }).click();
  await expect(window).toHaveCount(0);
});

test('test_4_the_pressed_card_of_every_rail_is_inside_the_rail_at_1280_after_a_reference_apply', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const concept = await start(page);
  const window = await analyzeReference(page, concept);
  await window.getByRole('button', { name: '적용', exact: true }).click();
  await expect(window).toHaveCount(0);
  const rails = concept.locator('.concept-rail__cards');
  const count = await rails.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    await expect.poll(() => rails.nth(index).evaluate((node) => {
      const pressed = node.querySelector('.concept-card[aria-pressed="true"]');
      if (pressed === null) return true;
      const box = pressed.getBoundingClientRect();
      const rail = node.getBoundingClientRect();
      return box.left >= rail.left - 1 && box.right <= rail.right + 1;
    })).toBe(true);
  }
});

test('test_my_videos_panel_starts_below_the_top_bar_at_1280', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await start(page);
  await page.getByRole('button', { name: '내 영상', exact: true }).click();
  const panel = page.getByRole('region', { name: '내 영상', exact: true });
  await expect(panel).toBeVisible();
  const bar = await page.locator('[data-slot="top-bar"]').boundingBox();
  const box = await panel.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
});
