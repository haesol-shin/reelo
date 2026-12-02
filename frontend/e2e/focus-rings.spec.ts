import { expect, test, type Locator, type Page } from '@playwright/test';

import { galleryParts, inlineCases, portalCases } from '../src/gallery/items';
import { assertFocusRings, auditFocusRings, type FocusFinding } from '../tests/e2e/focus-ring-audit';

const TOPIC = '커피를 고르는 세 가지 기준';
const FIRST_INPUT = '만들고 싶은 영상을 한 문장으로 적어 주세요';
const NEXT_SCRIPT = '정하고 대본 만들기';
const NEXT_EDIT = '대본 확인하고 편집으로';
const GALLERY = '/src/gallery/index.html';
const PROGRESS = '[data-slot="progress-window"]';
const MENU = { scope: '[role="menu"]', arrows: true, popup: true } as const;
const LISTBOX = { scope: '[role="listbox"]', arrows: true, popup: true } as const;

const button = (root: Page | Locator, name: string | RegExp) =>
  root.getByRole('button', { name, exact: true });
const combo = (root: Page | Locator, name: string) => root.getByRole('combobox', { name, exact: true });
const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name, exact: true });
const menu = (page: Page) => page.getByRole('menu');
const listbox = (page: Page) => page.getByRole('listbox');
const composer = (page: Page) => page.locator('[data-slot="composer"]').filter({ visible: true });
const composerInput = (page: Page) => composer(page).locator('[data-slot="composer-input"]');
const sceneCheck = (page: Page) => dialog(page, '장면 확인');
const conceptCheck = (page: Page) => dialog(page, '이 컨셉으로 정할까요?');
const review = (page: Page) => page.getByTestId('plan-window');
const myVideos = (page: Page) => page.getByRole('region', { name: '내 영상', exact: true });
const myVideosOpener = (page: Page) => button(page.locator('[data-slot="sidebar"]'), '내 영상');

async function activate(control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeEnabled();
  await control.press('Enter');
}

async function open(control: Locator, surface: Locator): Promise<void> {
  await activate(control);
  await expect(surface).toBeVisible();
}

async function expectPopupFocus(page: Page, scope: string): Promise<void> {
  await expect(page.locator(`${scope}:focus-visible, ${scope} :focus-visible`)).toBeVisible();
}

async function first(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await expect(page.getByRole('heading', { name: '한 문장으로 영상을 만들어요' })).toBeVisible();
  await expect(page.locator('[data-slot="first-cards"] button')).toHaveCount(3);
}

async function concept(page: Page): Promise<void> {
  await page.getByRole('textbox', { name: FIRST_INPUT, exact: true }).fill(TOPIC);
  await button(page, '보내기').click();
  await expect(page.getByRole('heading', { name: '컨셉', exact: true })).toBeVisible();
  await expect(page.getByText(/이야기 방식은 .+ 골랐어요\./u)).toBeVisible({ timeout: 10_000 });
}

async function script(page: Page): Promise<void> {
  await open(button(page, NEXT_SCRIPT), conceptCheck(page));
  await activate(button(conceptCheck(page), NEXT_SCRIPT));
  await expect(page.getByRole('textbox', { name: '장면 1 대사 1', exact: true })).toHaveValue(TOPIC);
  await expect(button(page, NEXT_EDIT)).toBeEnabled();
}

async function edit(page: Page): Promise<void> {
  await open(button(page, NEXT_EDIT), sceneCheck(page));
  await expect(button(sceneCheck(page), '영상 만들기')).toBeEnabled();
}

async function closeSceneCheck(page: Page): Promise<void> {
  await activate(button(sceneCheck(page), '취소'));
  await expect(sceneCheck(page)).toBeHidden();
}

async function editTab(page: Page, name: string): Promise<void> {
  const tab = page.getByRole('tab', { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

async function plusMenu(page: Page): Promise<void> {
  await open(button(page, '더하기 메뉴 열기'), menu(page));
}

async function enterPlusMenu(page: Page): Promise<void> {
  await plusMenu(page);
  // The composer leaves focus on the trigger when it opens its inline menu.
  await page.keyboard.press('Tab');
}

async function composerLink(page: Page): Promise<void> {
  await plusMenu(page);
  await open(
    menu(page).getByRole('menuitem', { name: '링크 주소 입력', exact: true }),
    composer(page).locator('[data-slot="composer-link"]'),
  );
}

async function titleMenu(page: Page): Promise<void> {
  await open(page.locator('[data-slot="video-title"]'), menu(page));
}

async function styleWindow(page: Page, request: string): Promise<Locator> {
  await plusMenu(page);
  const style = dialog(page, '그림체를 말로 만들기');
  await open(menu(page).getByRole('menuitem', { name: '그림체를 말로 만들기', exact: true }), style);
  await style.getByRole('textbox').fill(request);
  return style;
}

async function referenceWindow(page: Page): Promise<Locator> {
  const window = dialog(page, '참고 영상으로 채우기');
  await open(button(page, '참고 영상으로 채우기'), window);
  return window;
}

async function referenceLink(page: Page, mode: 'invalid' | 'consent' | 'ready' | 'review'): Promise<void> {
  const window = await referenceWindow(page);
  const input = window.getByRole('textbox');
  const submit = button(window, '분석 시작');
  if (mode === 'invalid') {
    await input.fill('https://example.invalid/clip');
    await input.press('Tab');
    await expect(window.getByText('링크만 넣을 수 있어요.', { exact: false })).toBeVisible();
    await expect(submit).toBeDisabled();
    return;
  }
  await input.fill('https://www.youtube.com/watch?v=sample');
  const consent = window.getByRole('checkbox');
  await expect(consent).toBeVisible();
  await expect(consent).not.toBeChecked();
  await expect(submit).toBeDisabled();
  if (mode === 'consent') return;
  await consent.press('Space');
  await expect(submit).toBeEnabled();
  if (mode === 'review') {
    await activate(submit);
    await expect(review(page)).toBeVisible({ timeout: 10_000 });
  }
}

type Setup = (page: Page) => Promise<void>;
type State = readonly [name: string, enter?: Setup, options?: Parameters<typeof auditFocusRings>[3]];

const listboxState = (name: string): State => [name, (page) => open(combo(page, name), listbox(page)), LISTBOX];
const buttonDialog = (label: string | RegExp, name: string | RegExp): Setup =>
  (page) => open(button(page, label), dialog(page, name));

// Each state is its own test with its own page: a slow host cannot push one
// long walk over the timeout, and no state inherits another's leftovers.
function group(name: string, setup: Setup, states: readonly State[]): void {
  for (const [state, enter, options] of states) {
    test(`keyboard focus rings: ${name} · ${state}`, async ({ page }) => {
      const findings: FocusFinding[] = [];
      await setup(page);
      await enter?.(page);
      if (options?.popup) await expectPopupFocus(page, options.scope);
      await auditFocusRings(page, findings, state, options);
      assertFocusRings(findings);
    });
  }
}

test.skip(({ browserName }) => browserName !== 'chromium', 'Keyboard ring paint is audited in Chromium.');
// A retry must not turn an intermittent audit failure into a green CI shard.
test.describe.configure({ timeout: 120_000, retries: 0 });
test.use({ reducedMotion: 'reduce' });

test.beforeEach(async ({ page, baseURL }) => {
  if (baseURL === undefined) throw new Error('The mock app needs a Playwright base URL');
  const origin = new URL(baseURL).origin;
  await page.route((url) => /^https?:$/u.test(url.protocol) && url.origin !== origin, (route) => route.abort());
});

group('first screen', first, [
  ['first-base'],
  ['first-plus-menu', enterPlusMenu, MENU],
  listboxState('영상 언어'),
  listboxState('영상 길이'),
  ['first-composer-link', composerLink],
  ['first-my-videos', async (page) => {
    const panel = myVideos(page);
    await open(myVideosOpener(page), panel);
    await expect(panel.getByText('아직 저장한 영상이 없어요.', { exact: true })).toBeVisible();
  }],
]);

test('keyboard focus rings: Tab leaves the video language listbox for video length', async ({ page }) => {
  await first(page);
  const popup = listbox(page);
  await open(combo(page, '영상 언어'), popup);
  await expect(popup.getByRole('option').and(page.locator(':focus-visible'))).toBeVisible();

  await page.keyboard.press('Tab');

  await expect(popup).toBeHidden();
  await expect(combo(page, '영상 길이')).toBeFocused();
});

group('API key needed', (page) => first(page, '?mock_llm=missing'), [
  ['api-key-needed', async (page) => {
    await expect(page.locator('[data-slot="first-api-key"]')).toBeVisible();
  }],
]);

const setupConcept = async (page: Page) => { await first(page); await concept(page); };

group('concept and value menus', setupConcept, [
  ['concept-base'],
  ['concept-title-menu', titleMenu, MENU],
  ['concept-plus-menu', enterPlusMenu, MENU],
  ['concept-composer-link', composerLink],
  ['concept-confirm', (page) => open(button(page, NEXT_SCRIPT), conceptCheck(page))],
  ...['story', 'style', 'character'].map((kind): State => [`concept-direct-write-${kind}`, async (page) => {
    const card = button(page.locator(`[data-group="${kind}"]`), '직접 쓰기');
    await activate(card);
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await expect(composerInput(page)).toBeFocused();
  }]),
  ...['목표 길이', '장면 수', '화면 구성', '말투', '유머', '얼굴', '머리', '모자', '옷', '소품'].map(listboxState),
  ['concept-change-review', async (page) => {
    await composerInput(page).fill('말투를 반말로 바꿔 줘');
    await activate(button(composer(page), '보내기'));
    await expect(combo(page, '말투')).toContainText('반말', { timeout: 10_000 });
  }],
]);

group('reference video and custom art style', setupConcept, [
  ['concept-reference-empty', async (page) => { await referenceWindow(page); }],
  ...(['invalid', 'consent', 'ready', 'review'] as const).map((mode): State => [
    `concept-reference-${mode}`, (page) => referenceLink(page, mode),
  ]),
  ['concept-reference-applied', async (page) => {
    await referenceLink(page, 'review');
    await activate(button(review(page), '적용'));
    await expect(review(page)).toBeHidden();
    await expect(button(page, '이 영상 느낌으로')).toBeVisible();
  }],
  ['concept-style-window', async (page) => { await styleWindow(page, '파스텔 색의 평면 그림체'); }],
  ['concept-style-review', async (page) => {
    const style = await styleWindow(page, '눈을 가늘게');
    await activate(button(style, '그림체 만들기'));
    await expect(review(page)).toBeVisible({ timeout: 10_000 });
  }],
]);

const setupScript = async (page: Page) => { await setupConcept(page); await script(page); };
const askScriptAi = async (page: Page) => {
  await activate(button(page.locator('[data-slot="script-scene"]').first(), 'AI에게 고칠 점 말하기'));
  await expect(composerInput(page)).toBeFocused();
  await expect(composerInput(page)).toHaveAttribute('placeholder', '장면 1을 어떻게 바꿀까요?');
};

group('script and scene menus', setupScript, [
  ['script-base'],
  ...['길이', '장면 수', '말투'].map(listboxState),
  ...Array.from({ length: 8 }, (_, index): State => {
    const name = `장면 ${index + 1} 메뉴`;
    return [name, (page) => open(button(page, name), page.getByRole('menu', { name, exact: true })), MENU];
  }),
  ['script-ai-fix', askScriptAi],
]);

group('script reviews', setupScript, [
  ['script-length-review', async (page) => {
    await open(combo(page, '길이'), listbox(page));
    await listbox(page).getByRole('option', { name: '2분', exact: true }).click();
    await expect(page.locator('[data-slot="script-settings-review"]')).toBeVisible();
  }],
  ['script-tone-review', async (page) => {
    await open(combo(page, '말투'), listbox(page));
    await listbox(page).getByRole('option', { name: '설명체', exact: true }).click();
    await expect(page.locator('[data-slot="script-tone-preview"]').first()).toBeVisible();
  }],
  ['script-rewrite-review', async (page) => {
    await askScriptAi(page);
    await composerInput(page).fill('더 짧게');
    await composerInput(page).press('Enter');
    await expect(page.locator('[data-slot="script-review"]')).toBeVisible({ timeout: 10_000 });
  }],
]);

const setupEdit = async (page: Page) => { await setupScript(page); await edit(page); };
const setupScene = async (page: Page) => {
  await setupEdit(page);
  await closeSceneCheck(page);
  await editTab(page, '이 장면');
  await expect(page.getByRole('region', { name: '장면 설정' })).toBeVisible();
};
const setupWhole = async (page: Page) => {
  await setupEdit(page);
  await closeSceneCheck(page);
  await editTab(page, '영상 전체');
  await expect(page.locator('[data-slot="whole-panel"]')).toBeVisible();
};

const bgm = buttonDialog(/^BGM /u, /곡 고르기$/u);
const captions = buttonDialog(/^자막 방식 /u, '자막 방식');

group('edit scene controls', setupScene, [
  ['edit-base-scene'],
  listboxState('표정'),
  listboxState('위치'),
  ['edit-background', buttonDialog('배경', '배경')],
  ['edit-sound-effects', buttonDialog('효과음', '효과음 추가')],
  ['edit-preview', buttonDialog('미리보기 크게 보기', '미리보기')],
  ['edit-delete-scene', buttonDialog('장면 1 삭제', '장면을 삭제할까요?')],
  ['edit-line-editor', (page) => open(button(page, '대사 1 수정'), page.getByRole('textbox', { name: '화면 글 1', exact: true }))],
  ['edit-plus-menu', enterPlusMenu, MENU],
  ['edit-composer-link', composerLink],
  ['edit-change-review', async (page) => {
    await composerInput(page).fill('이 장면을 핵심만 짧게 줄여 줘');
    await open(button(composer(page), '보내기'), dialog(page, '장면을 바꿀까요?'));
  }],
]);

group('whole video controls', setupWhole, [
  ['edit-base-whole'],
  ['edit-voice', buttonDialog(/^목소리 /u, '목소리 고르기')],
  ['edit-bgm', bgm],
  ['edit-caption-mode', captions],
  listboxState('글꼴'),
  ...['분위기', '크기'].map((name): State => [`edit-bgm-${name}`, async (page) => {
    await bgm(page);
    await open(combo(dialog(page, /곡 고르기$/u), name), listbox(page));
  }, LISTBOX]),
  ['edit-caption-position', async (page) => {
    await captions(page);
    await open(combo(dialog(page, '자막 방식'), '자막 위치'), listbox(page));
  }, LISTBOX],
]);

for (const prepare of ['downloading', 'retrying', 'failed'] as const) {
  test(`keyboard focus rings: voice preparation ${prepare}`, async ({ page }) => {
    const findings: FocusFinding[] = [];
    await first(page, `?mock_prepare=${prepare}`);
    await auditFocusRings(page, findings, `prepare-${prepare}-first`);
    await concept(page);
    await auditFocusRings(page, findings, `prepare-${prepare}-concept`);
    await script(page);
    await auditFocusRings(page, findings, `prepare-${prepare}-script`);
    await edit(page);
    const message = {
      downloading: '음성 파일을 준비하는 중이에요',
      retrying: '인터넷 연결이 끊겨서 음성 파일을 다시 받으려고 해요.',
      failed: '음성 파일을 받지 못했어요',
    }[prepare];
    if (prepare !== 'failed') await expect(sceneCheck(page)).toContainText(message);
    await closeSceneCheck(page);
    if (prepare !== 'downloading') {
      await expect(page.locator(`[data-slot="prepare-notice"][data-state="${prepare}"]`)).toContainText(message);
    }
    if (prepare === 'failed') await editTab(page, '이 장면');
    await auditFocusRings(page, findings, `prepare-${prepare}-edit`);
    if (prepare === 'failed') {
      // In this state the notice floats over the right panel; audit both specific stops.
      const panel = page.getByRole('region', { name: '장면 설정' });
      const pending = new Set(['배경', '효과음']);
      const report = `prepare-${prepare}-edit`;
      for (let tab = 0; tab < 200 && pending.size > 0; tab++) {
        await page.keyboard.press('Tab');
        const name = await panel.locator('button:focus').evaluateAll((controls) =>
          controls[0]?.getAttribute('aria-label') ?? controls[0]?.textContent?.trim(),
        );
        if (name === undefined || !pending.delete(name)) continue;
        const control = button(panel, name);
        await expect(control).toBeFocused();
        await expect.configure({ soft: true }).poll(() => control.evaluate((node) => {
          const notice = document.querySelector('[data-slot="prepare-notice"][data-state="failed"]');
          if (notice === null || !node.matches(':focus-visible')) return Infinity;
          const style = getComputedStyle(node);
          const ringOutset = Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
          return node.getBoundingClientRect().bottom + ringOutset - notice.getBoundingClientRect().top;
        }), { message: `${report}: keyboard ring on ${name} must clear the notice` }).toBeLessThanOrEqual(0.5);
      }
      expect.soft([...pending], 'Both controls must be reached by Tab with the failure notice open').toEqual([]);
    }
    assertFocusRings(findings);
  });
}

test('keyboard focus rings: scene check, generation, result and project shell', async ({ page }) => {
  const findings: FocusFinding[] = [];
  await setupEdit(page);
  await auditFocusRings(page, findings, 'edit-scene-check');

  await test.step('active generation', async () => {
    // Keep the mock polling timer from completing the job mid-audit, without freezing paint.
    const nativeFrame = await page.evaluateHandle(() => window.requestAnimationFrame.bind(window));
    const time = new Date();
    await page.clock.install({ time });
    await page.clock.pauseAt(new Date(+time + 1000));
    try {
      await page.evaluate((frame) => { window.requestAnimationFrame = frame; }, nativeFrame);
      await activate(button(sceneCheck(page), '영상 만들기'));
      await page.clock.runFor(500);
      const progress = page.locator(PROGRESS);
      const close = progress.locator('[data-slot="progress-close"]');
      const working = page.locator('.top-bar-status__trigger[data-tone="working"]');
      await expect(working).toBeVisible();
      await expect(close).toBeVisible();
      await auditFocusRings(page, findings, 'export-active-progress', { scope: PROGRESS });
      // Tab leaves the non-modal window, which closes it; the job itself must still be running.
      await expect(working).toBeVisible();
    } finally {
      await page.clock.resume();
      await nativeFrame.dispose();
    }
  });

  const result = dialog(page, '영상을 다 만들었어요');
  await expect(result).toBeVisible({ timeout: 20_000 });
  await auditFocusRings(page, findings, 'export-result');
  await open(button(result, '사용량 보기'), result.locator('[data-slot="export-usage"]'));
  await auditFocusRings(page, findings, 'export-result-usage');
  await activate(button(result, '편집으로'));
  await expect(result).toBeHidden();
  await expect(page.locator('[data-slot="edit-stage"]')).toBeVisible();
  await auditFocusRings(page, findings, 'edit-finished');

  const progress = page.locator(PROGRESS);
  await open(page.locator('.top-bar-status__trigger[data-tone="saved"]'), progress);
  await expect(progress.locator('[data-slot="progress-show-result"]')).toBeVisible();
  await auditFocusRings(page, findings, 'edit-finished-status', { scope: PROGRESS });
  // Tab out of the non-modal window closes it; Escape covers a build where it stays.
  if (await progress.isVisible()) await page.keyboard.press('Escape');
  await expect(progress).toBeHidden();

  const opener = myVideosOpener(page);
  const panel = myVideos(page);
  await open(opener, panel);
  await expect(button(panel, new RegExp(TOPIC, 'u'))).toBeEnabled();
  // Audit the whole page so controls under the panel cannot escape measurement.
  await auditFocusRings(page, findings, 'shell-my-videos-with-project');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(opener).toBeFocused();

  await titleMenu(page);
  await expectPopupFocus(page, MENU.scope);
  await auditFocusRings(page, findings, 'shell-project-menu', MENU);
  if (await menu(page).isVisible()) await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();

  await titleMenu(page);
  await open(menu(page).getByRole('menuitem', { name: '내 영상', exact: true }), panel);
  const project = button(panel, new RegExp(TOPIC, 'u'));
  await expect(project).toBeEnabled();
  await expect(panel.getByRole('heading', { name: '내 영상', exact: true })).toBeFocused();
  const focusLog = await page.evaluateHandle(() => {
    const controller = new AbortController();
    const covered: string[] = [];
    let reachedProject = false;
    document.addEventListener('focusin', (event) => {
      const node = event.target;
      if (node instanceof HTMLElement && node.closest('[data-slot="workspace"], [data-slot="top-bar"]')) {
        covered.push(node.getAttribute('aria-label') ?? node.textContent?.trim() ?? node.tagName);
      }
      if (node instanceof HTMLElement && node.matches('#my-videos .my-videos__row')) reachedProject = true;
    }, { signal: controller.signal });
    return { controller, covered, reachedProject: () => reachedProject };
  });
  try {
    await auditFocusRings(page, findings, 'shell-my-videos-from-title');
    expect.soft(await focusLog.evaluate(({ covered }) => covered), 'Tab must not reach the covered workspace').toEqual([]);
    expect.soft(await focusLog.evaluate((log) => log.reachedProject()), 'Tab must reach the saved project').toBe(true);
  } finally {
    await focusLog.evaluate(({ controller }) => controller.abort());
    await focusLog.dispose();
  }
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.locator('[data-slot="video-title"]')).toBeFocused();
  await activate(button(page.locator('[data-slot="sidebar"]'), '새 영상 만들기'));
  await expect(page.getByRole('textbox', { name: FIRST_INPUT, exact: true })).toBeVisible();
  await auditFocusRings(page, findings, 'shell-new-video');
  assertFocusRings(findings);
});

// These gallery examples render content, not a keyboard control. Keep this
// explicit so a missing focus stop in an interactive case is still a failure.
const STATIC_GALLERY_PARTS: Record<string, true> = {
  'file-drop': true,
  notice: true,
  progress: true,
  skeleton: true,
  tag: true,
  'video-preview': true,
};

for (const part of galleryParts) {
  test(`keyboard focus rings: gallery ${part.id}`, async ({ page }) => {
    const findings: FocusFinding[] = [];
    const inline = inlineCases(part);
    const targets = [
      ...(inline.length > 0 ? [{ param: 'group', value: part.id, cases: inline }] : []),
      ...portalCases(part).map((entry) => ({ param: 'case', value: entry.label, cases: [entry] })),
    ];
    for (const { param, value, cases } of targets) {
      const params = new URLSearchParams([[param, value]]);
      const state = `gallery-${param}-${value}`;
      await test.step(state, async () => {
        await page.goto(`${GALLERY}?${params}`);
        const rendered = page.locator('[data-case]');
        await expect(rendered).toHaveCount(cases.length);
        expect((await rendered.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-case')))).sort())
          .toEqual(cases.map((entry) => entry.label).sort());
        if (STATIC_GALLERY_PARTS[part.id] === true || (part.id === 'toast' && cases[0]?.slug !== 'action')) return;
        // A gallery popup starts open without an opening keypress. Start
        // its roving cycle inside it before Tab can move focus out.
        if (param === 'case' && (part.id === 'menu' || part.id === 'top-bar-item')) {
          await menu(page).getByRole('menuitem').first().press('Home');
          await expect(menu(page).locator(':focus-visible')).toBeVisible();
          await auditFocusRings(page, findings, state, MENU);
        } else if (param === 'case' && part.id === 'value-field') {
          await listbox(page).getByRole('option').first().press('Home');
          await expect(listbox(page).locator(':focus-visible')).toBeVisible();
          await auditFocusRings(page, findings, state, LISTBOX);
        } else {
          await auditFocusRings(page, findings, state, { arrows: true });
        }
      });
    }
    assertFocusRings(findings);
  });
}
