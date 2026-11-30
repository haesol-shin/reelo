import { expect, test } from '@playwright/test';

import { dragSecond, keyboardMoveUp } from '../support/reorder';

for (const [width, height] of [[1280, 800], [1920, 1080]] as const) {
  test(`test_pointer_and_keyboard_move_the_original_shared_reorder_list_row_at_${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.goto('/src/gallery/index.html?probe=1');
    const rows = page.getByRole('list', { name: '장면 순서' }).getByRole('listitem');
    const grip = page.getByRole('button', { name: '순서 바꾸기: 첫 장면' });
    const log = page.locator('[data-probe="log"]');
    await expect(rows.first()).toContainText('첫 장면');
    await dragSecond(page, rows, grip, testInfo, `shared-reorder-list-drag-${width}.png`);
    await expect(log).toHaveText('order:scene-2,scene-1,scene-3');
    await expect(rows.first()).toContainText('둘째 장면');
    await expect(rows.nth(1)).toContainText('첫 장면');

    await keyboardMoveUp(page, rows.nth(1), grip);
    await expect(log).toHaveText('order:scene-1,scene-2,scene-3');
    await expect(rows.first()).toContainText('첫 장면');
    await expect(grip).toBeFocused();
  });
}
