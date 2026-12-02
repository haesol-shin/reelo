import { expect, test, type Locator, type Page } from '@playwright/test';

import { capture } from '../support/capture';

const sizes = [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
];
const prompt = '만들고 싶은 영상을 한 문장으로 적어 주세요';
const jump = '맨 아래로 가기';

async function sendDraft(page: Page, topic: string): Promise<void> {
  await page.getByRole('textbox', { name: prompt }).fill(topic);
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  await expect(page.getByRole('heading', { name: '컨셉', exact: true })).toBeVisible();
}

async function computed(locator: Locator, properties: string[]): Promise<Record<string, string>> {
  return locator.evaluate((node, keys) => {
    const style = getComputedStyle(node);
    return Object.fromEntries(keys.map((key) => [key, style.getPropertyValue(key)]));
  }, properties);
}

async function measureMenu(popup: Locator, rows: Locator) {
  await expect(popup).toBeVisible();
  await expect(rows).toHaveCount(2);
  const spacing = await rows.evaluateAll(([first, second]) => {
    const surface = first.closest('.field-menu, .menu-surface')!;
    const one = first.getBoundingClientRect();
    const two = second.getBoundingClientRect();
    const bounds = surface.getBoundingClientRect();
    return { before: one.top - bounds.top, between: two.top - one.bottom, after: bounds.bottom - two.bottom };
  });
  expect(spacing.before).toBeCloseTo(spacing.between, 1);
  expect(spacing.after).toBeCloseTo(spacing.between, 1);
  return computed(popup, ['padding', 'border-radius', 'background-color', 'border', 'box-shadow', 'font-family']);
}

for (const size of sizes) {
  test.describe(`${size.width}px`, () => {
    test.use({ viewport: size, reducedMotion: 'reduce' });

    test('test_menu_and_send_share_insets_and_show_the_unavailable_action_without_a_warning_cursor', async ({ page }, testInfo) => {
      await page.goto('/');
      const send = page.getByRole('button', { name: '보내기', exact: true });
      await expect(send).toBeDisabled();
      await expect(send).toHaveCSS('cursor', 'default');
      const disabledFill = await computed(send, ['background-color']);
      await page.getByRole('textbox', { name: prompt }).fill('별자리 이야기');
      await expect(send).toBeEnabled();
      expect(await computed(send, ['background-color'])).not.toEqual(disabledFill);

      await page.locator('[data-kind="language"]').getByRole('combobox').click();
      const select = page.getByRole('listbox').filter({ has: page.getByRole('option', { name: 'English' }) });
      const language = await measureMenu(select.locator('xpath=ancestor::*[contains(@class,"field-menu")][1]'), select.getByRole('option'));
      await capture(page, testInfo, testInfo.outputPath(`language-${size.width}.png`));
      await page.keyboard.press('Escape');
      await sendDraft(page, '별자리 이야기');
      await page.locator('[data-slot="video-title"]').click();
      const menu = page.getByRole('menu');
      const rows = menu.getByRole('menuitem');
      await expect(rows).toHaveCount(2);
      expect(await computed(menu, Object.keys(language))).toEqual(language);
      // The title menu adds its heading before the rows; only that leading gap differs.
      expect(await computed(rows.nth(1), ['margin-top'])).toEqual({ 'margin-top': language.padding });
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    });

    test('test_saved_projects_only_offers_the_same_jump_as_the_script_when_content_overflows', async ({ page }, testInfo) => {
      test.setTimeout(120_000);
      await page.goto('/');
      const library = page.getByRole('button', { name: '내 영상', exact: true });
      const panel = page.getByRole('region', { name: '내 영상', exact: true });
      const projects = panel.getByRole('region', { name: '저장한 프로젝트' });
      const panelJump = panel.getByRole('button', { name: jump });

      await sendDraft(page, '별자리 이야기');
      await library.click();
      await expect(projects.getByRole('listitem')).toHaveCount(1);
      await expect(panelJump).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(library).toBeFocused();

      // Populate the mock library through the same save flow as a single video.
      for (let number = 2; number <= 19; number += 1) {
        await page.getByRole('button', { name: '새 영상 만들기', exact: true }).click();
        await sendDraft(page, `별자리 이야기 ${number}`);
      }
      await library.click();
      await expect(projects.getByRole('listitem')).toHaveCount(19);
      await expect(projects).toHaveCSS('scrollbar-width', 'none');
      await expect(projects).not.toHaveCSS('mask-image', 'none');
      await expect(panelJump).toBeVisible();
      const properties = ['width', 'height', 'padding', 'border-radius', 'background-color', 'border', 'box-shadow', 'font-family', 'font-size', 'cursor'];
      const libraryJump = await computed(panelJump, properties);
      const viewportProperties = ['scrollbar-width', 'mask-image', 'scroll-behavior'];
      const libraryViewport = await computed(projects, viewportProperties);
      await capture(page, testInfo, testInfo.outputPath(`saved-projects-${size.width}.png`));
      await panelJump.focus();
      await panelJump.press('Enter');
      await expect(panelJump).toHaveCount(0);
      await expect(projects).toBeFocused();
      await page.keyboard.press('Escape');

      await page.locator('[data-slot="stage-indicator"]').getByRole('button', { name: '대본', exact: true }).click();
      const script = page.locator('[data-slot="stage-panel"][data-stage="script"]');
      await script.getByRole('combobox', { name: '장면 수', exact: true }).click();
      await page.getByRole('option', { name: '11개', exact: true }).click();
      await script.getByRole('button', { name: '대본 새로 쓰기' }).click();
      await expect(script.locator('[data-slot="script-scene"]')).toHaveCount(11);
      const scroll = script.getByRole('region', { name: '대본 문서', exact: true });
      const scriptJump = script.getByRole('button', { name: jump });
      await expect(scriptJump).toBeVisible();
      expect(await computed(scriptJump, properties)).toEqual(libraryJump);
      expect(await computed(scroll, viewportProperties)).toEqual(libraryViewport);
    });

    test('test_pending_concept_and_edit_use_the_same_status_spinner', async ({ page }) => {
      await page.clock.install({ time: new Date('2025-01-01T00:00:00Z') });
      await page.goto('/');
      await page.getByRole('textbox', { name: prompt }).fill('밤하늘을 보는 법');
      const send = page.getByRole('button', { name: '보내기', exact: true });
      await expect(send).toBeEnabled();
      // Hold both draft and chat polling; keyboard activation does not wait for animation frames.
      await page.clock.pauseAt(new Date('2025-01-01T01:00:00Z'));
      await send.press('Enter');
      const concept = page.getByRole('region', { name: '이야기 방식', exact: true })
        .getByRole('status').filter({ hasText: '문장으로 컨셉 초안을 쓰고 있어요.' });
      const conceptSpinner = concept.locator('.spinner');
      await expect(conceptSpinner).toBeVisible();
      await expect(conceptSpinner).toHaveAttribute('aria-hidden', 'true');
      const properties = ['width', 'height', 'color', 'border-radius', 'animation-name'];
      const appearance = await computed(conceptSpinner, properties);

      await page.locator('[data-slot="stage-indicator"]').getByRole('button', { name: '편집', exact: true }).press('Enter');
      await expect(page.locator('[data-slot="edit-stage"]')).toBeVisible();
      const composer = page.locator('[data-slot="conversation"] [data-slot="composer"]');
      await composer.getByRole('textbox').fill('이 장면을 더 짧게');
      const sendEdit = composer.getByRole('button', { name: '보내기', exact: true });
      await expect(sendEdit).toBeEnabled();
      await sendEdit.press('Enter');
      const edit = page.locator('[data-slot="edit-chat"]').getByRole('status')
        .filter({ hasText: '바꿀 내용을 살펴보고 있어요.' });
      const editSpinner = edit.locator('.spinner');
      await expect(editSpinner).toBeVisible();
      await expect(editSpinner).toHaveAttribute('aria-hidden', 'true');
      expect(await computed(editSpinner, properties)).toEqual(appearance);
    });

    test('test_shared_close_buttons_panel_headers_inputs_and_reorder_handles_match_across_screens', async ({ page }) => {
      await page.goto('/');
      await sendDraft(page, '밤하늘을 보는 법');
      await page.getByRole('button', { name: '참고 영상으로 채우기', exact: true }).click();
      const reference = page.getByRole('dialog', { name: '참고 영상으로 채우기', exact: true });
      await expect(reference).toBeVisible();
      const surfaceProperties = ['border-radius', 'border-width', 'border-style', 'border-color', 'background-color'];
      const field = await computed(reference.locator('.text-field__surface'), surfaceProperties);
      await reference.getByRole('button', { name: '취소', exact: true }).click();
      const stages = page.locator('[data-slot="stage-indicator"]');
      await stages.getByRole('button', { name: '대본', exact: true }).click();
      const script = page.locator('[data-stage="script"]');
      await expect(script.locator('[data-slot="script-line-input"]').first()).toBeVisible();
      expect(await computed(script.locator('.text-field__surface').first(), surfaceProperties)).toEqual(field);
      const controlProperties = ['width', 'height', 'padding', 'border-radius', 'background-color', 'border', 'box-shadow', 'font-family', 'font-size', 'cursor'];
      const grip = await computed(script.locator('[data-slot="script-grip"]').first(), controlProperties);
      expect(await computed(script.locator('[data-slot="script-line-grip"]').first(), controlProperties)).toEqual(grip);

      await stages.getByRole('button', { name: '편집', exact: true }).click();
      const edit = page.locator('[data-slot="edit-stage"]');
      await expect(edit).toBeVisible();
      expect(await computed(edit.locator('[data-slot="edit-scene-grip"]').first(), controlProperties)).toEqual(grip);
      const headerProperties = ['min-height', 'padding', 'color', 'font-family', 'font-size', 'font-weight', 'line-height'];
      const listHeader = edit.locator('[data-slot="scene-column"]').getByRole('heading', { name: '장면', exact: true });
      const previewHeader = edit.getByRole('heading', { name: '미리보기', exact: true });
      expect(await computed(listHeader, headerProperties)).toEqual(await computed(previewHeader, headerProperties));

      await page.getByRole('tab', { name: '영상 전체', exact: true }).click();
      const voiceTrigger = edit.locator('[data-slot="voice-change"]');
      await voiceTrigger.click();
      const voice = page.getByRole('dialog', { name: '목소리 고르기' });
      await expect(voice).toBeVisible();
      const closeStyle = await computed(voice.locator('[data-slot="choice-close"]'), controlProperties);
      await voice.locator('[data-slot="choice-close"]').click();
      await expect(voiceTrigger).toBeFocused();
      await edit.locator('[data-slot="bgm-change"]').click();
      const music = page.getByRole('dialog', { name: /곡 고르기$/u });
      expect(await computed(music.locator('[data-slot="choice-close"]'), controlProperties)).toEqual(closeStyle);
      await music.getByRole('button', { name: '취소', exact: true }).click();
      await page.getByRole('tab', { name: '이 장면', exact: true }).click();
      await edit.getByRole('button', { name: '효과음', exact: true }).click();
      const effects = page.getByRole('dialog', { name: '효과음 추가' });
      expect(await computed(effects.locator('[data-slot="sfx-close"]'), controlProperties)).toEqual(closeStyle);
      await effects.getByRole('button', { name: '닫기', exact: true }).click();
    });
  });
}
