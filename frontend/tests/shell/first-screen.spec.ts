import { expect, test, type Page } from '@playwright/test';
import { capture } from '../support/capture';

const SIDEBAR = 72;
const SENTENCE = '커피를 고르는 세 가지 기준';

async function startVideo(page: Page): Promise<void> {
  await page.getByRole('textbox', { name: '만들고 싶은 영상을 한 문장으로 적어 주세요' }).fill(SENTENCE);
  await page.getByRole('button', { name: '보내기' }).click();
  await expect(page.getByRole('heading', { name: '컨셉' })).toBeVisible();
}

test('test_10a_first_screen_is_named_by_one_column_beside_the_sidebar', async ({ page }) => {
  await page.goto('/');
  const column = page.locator('[data-slot="first-screen"] > div');
  await expect(column).toBeVisible();

  const width = page.viewportSize()?.width ?? 0;
  test.skip(width !== 1920, 'the desktop column is measured at 1920px');

  const box = await column.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) return;

  expect(Math.abs(box.x + box.width / 2 - (SIDEBAR + (width - SIDEBAR) / 2))).toBeLessThanOrEqual(2);
});

for (const [width, height, x, y] of [[1280, 800, 340, 218], [1920, 1080, 660, 358]] as const) {
  test(`test_10a_home_input_matches_canon_geometry_at_${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(page.locator('[data-slot="first-cards"] button')).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const input = page.locator('[data-slot="first-screen"] [data-slot="composer"]');
    const actual = await input.evaluate((box) => {
      const bounds = box.getBoundingClientRect();
      const textarea = box.querySelector('textarea')!;
      const text = textarea.getBoundingClientRect();
      const style = getComputedStyle(textarea);
      return {
        x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
        radius: parseFloat(getComputedStyle(box).borderTopLeftRadius),
        textLeft: text.left - bounds.left + parseFloat(style.paddingLeft),
        textTop: text.top - bounds.top + parseFloat(style.paddingTop),
      };
    });
    // The desktop seat in the first-screen design, recentered beside the same sidebar at 1280.
    const expected = { x, y, width: 672, height: 114, radius: 24, textLeft: 20, textTop: 17 };
    const measurements = Object.entries(expected).map(([key, target]) => {
      const value = actual[key as keyof typeof actual];
      return { key, target, value, delta: value - target };
    });
    await testInfo.attach(`home-geometry-${width}.json`, {
      body: JSON.stringify(measurements, null, 2), contentType: 'application/json',
    });
    if (testInfo.project.use.browserName === 'chromium') {
      const name = `home-input-${width}.png`;
      const path = testInfo.outputPath(name);
      await capture(page, testInfo, path);
      await testInfo.attach(name, { path, contentType: 'image/png' });
    }
    for (const { key, delta } of measurements) {
      expect(Math.abs(delta), key).toBeLessThanOrEqual(2);
    }
  });
}

test('test_10a_the_input_and_card_row_share_the_672_line', async ({ page }) => {
  await page.goto('/');
  const composer = await page.locator('[data-slot="first-screen"] [data-slot="composer"]').boundingBox();
  const cards = await page.locator('[data-slot="first-cards"]').boundingBox();
  expect(composer).not.toBeNull();
  expect(cards).not.toBeNull();
  if (composer === null || cards === null) return;

  expect(Math.round(composer.width)).toBe(672);
  expect(Math.round(cards.width)).toBe(672);
  for (const part of [cards]) {
    expect(Math.abs(part.x - composer.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(part.width - composer.width)).toBeLessThanOrEqual(1);
  }

  const card = page.locator('[data-slot="first-cards"] button').first();
  const cardBox = await card.boundingBox();
  const picture = await card.locator('span').first().boundingBox();
  expect(cardBox).not.toBeNull();
  expect(picture).not.toBeNull();
  expect(Math.round(cardBox?.width ?? 0)).toBe(216);
  expect(Math.round(cardBox?.height ?? 0)).toBe(266);
  expect(Math.round(picture?.width ?? 0)).toBe(200);
  expect(Math.round(picture?.height ?? 0)).toBe(150);
});

test('test_10a_the_first_screen_has_no_step_indicator', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-slot="first-screen"]')).toBeVisible();

  await expect(page.locator('[data-slot="stage-indicator"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="stage-menu"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="next-action"]')).toHaveCount(0);
});

test('test_10a_the_sidebar_names_an_icon_on_hover', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '새 영상 만들기' }).hover();

  await expect(page.getByRole('tooltip')).toContainText('새 영상 만들기');
});

test('test_23_the_first_screen_does_not_scroll_sideways', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '한 문장으로 영상을 만들어요' })).toBeVisible();

  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflows).toBe(false);
});

test('test_23_a_sentence_starts_a_video_from_the_mock_answers', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /가정으로 풀기/ }).click();
  await expect(page.getByText('카드: 가정으로 풀기').first()).toBeVisible();

  await startVideo(page);

  const waiting = '문장으로 컨셉 초안을 쓰고 있어요. 다 쓰면 값이 바뀔 수 있어요.';
  await Promise.all([
    expect(page.locator('[data-slot="chat-log"]').getByRole('status').filter({ hasText: waiting })).toBeVisible(),
    expect(page.getByRole('region', { name: '이야기 방식', exact: true }).getByRole('status').filter({ hasText: waiting })).toBeVisible(),
  ]);
});
