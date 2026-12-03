import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';

const WIDTHS = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
] as const;

async function capture(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, animations: 'disabled' });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function openStage(page: Page, label: string): Promise<void> {
  const menu = page.getByRole('button', { name: '단계 열기' });
  if (await menu.isVisible()) {
    await menu.click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
  } else {
    await page
      .locator('[data-slot="stage-indicator"]')
      .getByRole('button', { name: label, exact: true })
      .click();
  }
}

async function openEdit(page: Page): Promise<void> {
  await page.goto('/');
  await page
    .getByRole('textbox', { name: '만들고 싶은 영상을 한 문장으로 적어 주세요' })
    .fill('커피를 고르는 세 가지 기준');
  await page.getByRole('button', { name: '보내기' }).click();
  await expect(page.getByRole('heading', { name: '컨셉' })).toBeVisible();
  await openStage(page, '편집');
  await expect(page.locator('[data-slot="edit-stage"]')).toBeVisible();
}

async function openTab(page: Page, name: '영상 전체' | '이 장면'): Promise<void> {
  await page.getByRole('tab', { name, exact: true }).click();
}

async function expectHiddenScrollbar(viewport: Locator): Promise<void> {
  await expect(viewport).toBeVisible();
  expect(await viewport.evaluate((node) => getComputedStyle(node).scrollbarWidth)).toBe('none');
}

/** Dialogs open at a 0.98 scale, so read layout sizes instead of the animated box. */
async function expectJump(jump: Locator): Promise<void> {
  await expect(jump).toBeVisible();
  const size = await jump.evaluate((node) => ({
    width: (node as HTMLElement).offsetWidth,
    height: (node as HTMLElement).offsetHeight,
  }));
  expect(size).toEqual({ width: 44, height: 44 });
}

test('test_14_the_whole_video_panel_fits_at_1280_and_1920', async ({ page }) => {
  await openEdit(page);
  await openTab(page, '영상 전체');
  const panel = page.locator('[data-slot="whole-panel"]');
  await expect(panel).toBeVisible();
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await page.waitForTimeout(200);
    const overflow = await panel.evaluate((node) => {
      const viewport = node.closest('.scroll-pane__viewport');
      return viewport === null ? -1 : viewport.scrollWidth - viewport.clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(panel.getByRole('button', { name: /^목소리/ })).toBeVisible();
    await expect(panel.getByRole('button', { name: /^BGM/ })).toBeVisible();
    await expect(panel.getByRole('combobox', { name: '글꼴' })).toBeVisible();
  }
});

for (const size of WIDTHS) {
  test(`test_voice_keeps_both_close_controls_and_only_shows_jump_on_overflow_at_${size.width}`, async ({ page }, testInfo) => {
    await page.setViewportSize(size);
    await openEdit(page);
    await openTab(page, '영상 전체');
    const trigger = page.locator('[data-slot="voice-change"]');
    const dialog = page.getByRole('dialog', { name: '목소리 고르기' });
    const cancel = dialog.getByRole('button', { name: '취소', exact: true });
    const close = dialog.getByRole('button', { name: '닫기', exact: true });
    await trigger.click();
    await expect(dialog.locator('[data-slot="choice-select"]')).toHaveCount(11);
    const viewport = dialog.locator('.scroll-pane__viewport');
    const jump = dialog.locator('.scroll-pane__jump .icon-button');
    await expectHiddenScrollbar(viewport);
    await expect.poll(() => viewport.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
    await expect(jump).toHaveCount(0);
    await expect(close).toBeVisible();
    await expect(cancel).toBeInViewport();
    await capture(page, testInfo, 'voice-picker');

    await dialog.getByRole('button', { pressed: false, name: '도윤 (남성)', exact: true }).click();
    await close.click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    const fixtureVoice = dialog.getByRole('button', { pressed: true, name: '기본 목소리', exact: true });
    await expect(fixtureVoice).toHaveAccessibleDescription('프로젝트 기본');
    await expect(fixtureVoice.getByText('프로젝트 기본', { exact: true })).toBeVisible();

    await page.setViewportSize({ ...size, height: 460 });
    await expect.poll(() => viewport.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(1);
    await expectJump(jump);
    await cancel.click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test(`test_sound_effect_rows_name_the_item_and_both_window_controls_close_at_${size.width}`, async ({ page }, testInfo) => {
    await page.setViewportSize(size);
    await openEdit(page);
    const trigger = page.locator('[data-slot="scene-form"]').getByRole('button', { name: '효과음', exact: true });
    const dialog = page.getByRole('dialog', { name: '효과음 추가' });
    const rows = dialog.getByRole('region', { name: '효과음 목록' }).getByRole('button');
    await trigger.click();
    await expect(rows.first()).toHaveText('팝');
    await expect(dialog.getByRole('button', { name: '팝 추가', exact: true })).toHaveCount(0);
    await capture(page, testInfo, 'sound-effect-picker');

    await dialog.getByRole('button', { name: '효과음 창 닫기', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await dialog.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await dialog.getByRole('button', { name: '팝', exact: true }).click();
    await expect(dialog).toBeHidden();
    await trigger.click();
    await expect(dialog.getByRole('button', { name: '팝 지우기', exact: true })).toBeVisible();
  });

  test(`test_bgm_filter_keeps_rows_in_place_when_the_track_count_changes_at_${size.width}`, async ({ page }, testInfo) => {
    await page.setViewportSize(size);
    await openEdit(page);
    await openTab(page, '영상 전체');
    await page.locator('[data-slot="bgm-change"]').click();
    const dialog = page.getByRole('dialog', { name: /곡 고르기$/u });
    const mood = dialog.getByRole('combobox', { name: '분위기' });
    const rows = dialog.locator('[data-slot="choice-row"]');
    const positions = () => dialog.evaluate((node) => {
      const body = node.querySelector('.dialog__scroll');
      if (body === null) throw new Error('Missing BGM dialog body');
      return Array.from(node.querySelectorAll('[data-slot="bgm-section"] .settings-row')).map((row) =>
        Math.round(row.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop),
      );
    });

    await mood.click();
    await page.getByRole('option', { name: '차분하게', exact: true }).click();
    await expect(rows).toHaveCount(3);
    const before = await positions();
    expect(before.length).toBeGreaterThan(2);
    await capture(page, testInfo, 'bgm-calm');

    await mood.click();
    await page.getByRole('option', { name: '장난스럽게', exact: true }).click();
    await expect(rows).toHaveCount(2);
    await expect.poll(positions).toEqual(before);
    await capture(page, testInfo, 'bgm-playful');
  });
}

test('test_9_the_voice_listen_and_pick_buttons_are_separate', async ({ page }) => {
  await openEdit(page);
  await openTab(page, '영상 전체');
  await page.locator('[data-slot="voice-change"]').click();
  const dialog = page.getByRole('dialog', { name: '목소리 고르기' });
  await dialog.getByRole('button', { name: '도윤 (남성) 듣기', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '도윤 (남성) 듣기 멈추기' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '적용' })).toBeDisabled();
  await dialog.getByRole('button', { name: '도윤 (남성)', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '적용' })).toBeEnabled();
  await dialog.getByRole('button', { name: '적용' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('[data-slot="voice-section"] .whole-field__value')).toHaveText('도윤 (남성)');
});


test('test_14_an_upload_that_is_not_audio_shows_an_error', async ({ page }) => {
  await openEdit(page);
  await openTab(page, '영상 전체');
  await page
    .locator('[data-slot="composer"]')
    .filter({ visible: true })
    .locator('[data-slot="composer-file"][data-kind="bgm"]')
    .setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not audio'),
    });
  await expect(page.locator('[data-slot="bgm-upload-error"]:visible')).toContainText('오디오 파일만 올릴 수 있어요.');
});

test('test_14_an_uploaded_track_becomes_the_picked_track', async ({ page }) => {
  await openEdit(page);
  await openTab(page, '영상 전체');
  await page.locator('[data-slot="composer-plus"]').getByRole('button').click();
  const chooseFile = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'BGM 파일로 바꾸기' }).click();
  await (await chooseFile).setFiles({
    name: 'mine.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from('RIFF'),
  });
  await expect(page.locator('[data-slot="bgm-value"] .whole-field__value')).toHaveText('올린 BGM 1', {
    timeout: 5000,
  });
});

test('test_14_the_bgm_level_has_three_choices', async ({ page }) => {
  await openEdit(page);
  await openTab(page, '영상 전체');
  await page.locator('[data-slot="bgm-change"]').click();
  await page.getByRole('combobox', { name: '크기' }).click();
  await expect(page.getByRole('option')).toHaveCount(3);
});

test('test_24_caption_mode_and_position_are_whole_video_values_without_a_second_layer', async ({ page }) => {
  await openEdit(page);
  await openTab(page, '영상 전체');
  await page.getByRole('button', { name: /^자막 방식/ }).click();
  const dialog = page.getByRole('dialog', { name: '자막 방식' });
  const group = dialog.getByRole('radiogroup', { name: '자막 방식' });
  await expect(group.getByRole('radio')).toHaveCount(3);
  await group.getByRole('radio', { name: '구절형' }).click();
  await dialog.getByRole('combobox', { name: '자막 위치' }).click();
  await expect(page.getByRole('option')).toHaveCount(5);
  await page.getByRole('option', { name: '위쪽' }).click();
  await expect(dialog.getByRole('combobox', { name: '자막 위치' })).toContainText('위쪽');
  await expect(dialog.getByText(/두 번째/)).toHaveCount(0);
  await expect(dialog.getByText(/겹침 확인에 쓴 가장 작은 글자 크기/)).toBeVisible();
  await dialog.getByRole('button', { name: '닫기' }).first().click();
  await openTab(page, '이 장면');
  await openTab(page, '영상 전체');
  await page.getByRole('button', { name: /^자막 방식/ }).click();
  await expect(page.getByRole('radio', { name: '구절형' })).toHaveAttribute('aria-checked', 'true');
});
