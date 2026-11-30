import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

import { capture } from './capture';

export async function dragSecond(
  page: Page,
  rows: Locator,
  firstGrip: Locator,
  testInfo: TestInfo,
  screenshot: string,
): Promise<void> {
  const source = rows.first();
  const target = rows.nth(1);
  await target.scrollIntoViewIfNeeded();
  await firstGrip.scrollIntoViewIfNeeded();
  const before = (await source.boundingBox())!;
  const grip = (await firstGrip.boundingBox())!;
  const destination = (await target.boundingBox())!;
  const original = (await source.elementHandle())!;
  const count = await rows.count();
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x, y + 8);
    await page.mouse.move(x, destination.y + destination.height / 2, { steps: 8 });
    const active = rows.and(page.locator('[data-row-state="dragging"]'));
    await expect(active).toHaveCount(1);
    await expect.poll(async () => (await active.boundingBox())!.y - before.y).toBeGreaterThan(12);
    await expect(rows).toHaveCount(count);
    expect(await active.evaluate((node, initial) => node === initial, original)).toBe(true);
    await capture(page, testInfo, testInfo.outputPath(screenshot));
  } finally {
    await page.mouse.up();
    await original.dispose();
  }
}

export async function keyboardMoveUp(page: Page, row: Locator, grip: Locator): Promise<void> {
  await grip.focus();
  await page.keyboard.press('Space');
  await expect(row).toHaveAttribute('data-row-state', 'dragging');
  // The sensor attaches its document key handler after the activation event.
  await page.evaluate(async () => {
    await new Promise<number>(requestAnimationFrame);
    await new Promise<number>(requestAnimationFrame);
  });
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
}
