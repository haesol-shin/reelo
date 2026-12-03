import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { DRAFT_JOB_PATH, draftAnswer, shellRoutes } from '../support/api';
import { renderApp, sendSentence } from '../support/render';

const initialTitle = document.title;

afterEach(() => {
  cleanup();
  document.title = initialTitle;
  vi.unstubAllGlobals();
});

test('test_10a_sidebar_shows_a_decorative_app_icon', async () => {
  await renderApp();

  const logo = document.querySelector('img[data-slot="logo"]');
  expect(logo?.getAttribute('src')).toBeTruthy();
  expect(logo?.getAttribute('aria-hidden')).toBe('true');
});

test('test_10a_sidebar_names_an_icon_on_hover', async () => {
  await renderApp();
  const icon = screen.getByRole('button', { name: '새 영상 만들기' });

  expect(screen.queryByRole('tooltip')).toBeNull();

  fireEvent.pointerEnter(icon, { pointerType: 'mouse' });
  fireEvent.mouseEnter(icon);
  fireEvent.mouseMove(icon);
  expect((await screen.findByRole('tooltip')).textContent).toContain('새 영상 만들기');

  fireEvent.pointerLeave(icon, { pointerType: 'mouse' });
  fireEvent.mouseLeave(icon);
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
});

test('test_10a_sidebar_names_an_icon_on_keyboard_focus', async () => {
  await renderApp();
  const icon = screen.getByRole('button', { name: '새 영상 만들기' });

  icon.focus();

  expect((await screen.findByRole('tooltip')).textContent).toContain('새 영상 만들기');
});

test('test_10a_first_screen_shows_no_step_indicator', async () => {
  await renderApp();

  expect(document.querySelector('[data-slot="stage-indicator"]')).toBeNull();
  expect(document.querySelector('[data-slot="stage-menu"]')).toBeNull();
});

test('test_10a_step_tabs_show_three_steps_and_export_keeps_edit_current', async () => {
  await renderApp();
  sendSentence('커피를 고르는 세 가지 기준');
  await screen.findByRole('heading', { name: '컨셉' });

  const tabs = () => screen.getByRole('navigation', { name: '단계' });
  const current = () => tabs().querySelector('[aria-current="step"]')?.textContent;
  expect([...tabs().querySelectorAll('button')].map((tab) => tab.textContent)).toEqual(['컨셉', '대본', '편집']);
  expect(current()).toBe('컨셉');

  fireEvent.click(within(tabs()).getByRole('button', { name: '편집' }));
  expect(current()).toBe('편집');

  fireEvent.click(screen.getByRole('button', { name: '단계 열기' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '내보내기' }));
  expect(current()).toBe('편집');
});

test('test_10a_the_concept_bar_draws_no_second_button_under_the_footer_action_name', async () => {
  await renderApp();
  expect(document.querySelector('[data-slot="next-action"]')).toBeNull();

  sendSentence('커피를 고르는 세 가지 기준');
  await screen.findByRole('heading', { name: '컨셉' });

  expect(document.querySelector('[data-slot="top-bar"] [data-slot="next-action"]')).toBeNull();
  expect(screen.queryByRole('button', { name: '정하고 대본 만들기', hidden: false })?.closest('[data-slot="top-bar"]') ?? null).toBeNull();
});

test('test_10a_top_bar_keeps_undo_only_and_names_the_menu_and_the_screen_language_on_hover', async () => {
  await renderApp();
  sendSentence('커피를 고르는 세 가지 기준');
  await screen.findByRole('heading', { name: '컨셉' });

  expect(screen.queryByRole('button', { name: '다시 하기' })).toBeNull();
  const title = document.querySelector<HTMLButtonElement>('[data-slot="video-title"]')!;
  title.focus();
  expect((await screen.findByRole('tooltip')).textContent).toBe('영상 메뉴 열기');
  title.blur();
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());

  screen.getByRole('button', { name: '한국어' }).focus();
  expect((await screen.findByRole('tooltip')).textContent).toBe('화면 언어 한국어');
});

test('test_10a_top_bar_names_the_video_and_its_menu_starts_a_new_one', async () => {
  await renderApp();
  sendSentence('커피를 고르는 세 가지 기준');
  await screen.findByRole('heading', { name: '컨셉' });

  const title = document.querySelector<HTMLButtonElement>('[data-slot="video-title"]');
  expect(title?.textContent).toBe('커피를 고르는 세 가지 기준');
  fireEvent.click(title!);
  const menu = await screen.findByRole('menu', { name: '영상 메뉴' });
  expect(menu.textContent).toContain('커피를 고르는 세 가지 기준');

  fireEvent.click(within(menu).getByRole('menuitem', { name: '새 영상 만들기' }));
  await screen.findByRole('heading', { name: '한 문장으로 영상을 만들어요' });
  expect(document.querySelector('[data-slot="top-bar"]')).toBeNull();
});

test('test_10a_the_conversation_opens_with_the_sent_sentence', async () => {
  const routes = shellRoutes();
  let state = 'queued';
  routes[`GET ${DRAFT_JOB_PATH}`] = () => ({ status: 200, body: draftAnswer(state) });
  await renderApp(routes);
  sendSentence('커피를 고르는 세 가지 기준');
  await screen.findByRole('heading', { name: '컨셉' });

  const conversation = document.querySelector<HTMLElement>('[data-slot="conversation"]')!;
  const said = conversation.querySelector('[data-slot="chat-user"]');
  expect(said?.textContent).toBe('커피를 고르는 세 가지 기준');
  // The concept line waits for the draft, so the step never claims a pick it has not made.
  expect(conversation.textContent).not.toContain('이야기 방식은');
  // The wait shows once, at the cards, not again in the conversation.
  expect(conversation.textContent).not.toContain('문장으로 컨셉 초안을 쓰고 있어요.');
  expect(document.querySelector('[data-slot="concept-draft-wait"]')?.textContent)
    .toContain('문장으로 컨셉 초안을 쓰고 있어요.');

  state = 'succeeded';
  await waitFor(() => expect(conversation.textContent).toContain(
    '이야기 방식은 딱 3가지만으로 골랐어요.',
  ), {
    timeout: 5000,
  });
  expect(conversation.textContent).toContain('길이는 1분, 장면은 8개로 했어요.');
  expect(conversation.textContent).toContain('그림체와 캐릭터는 그대로 두었어요.');
  expect(conversation.textContent).not.toContain('문장으로 컨셉 초안을 쓰고 있어요.');
});

test('test_10a_confirming_the_concept_opens_the_script_step', async () => {
  let state = 'queued';
  await renderApp({
    ...shellRoutes(),
    [`GET ${DRAFT_JOB_PATH}`]: () => ({ status: 200, body: draftAnswer(state) }),
  });
  sendSentence('커피를 고르는 세 가지 기준');
  await screen.findByRole('heading', { name: '컨셉' });

  const footer = () => document.querySelector<HTMLElement>('footer.concept-footer')!;
  const confirm = () => within(footer()).getByRole<HTMLButtonElement>('button', { name: '정하고 대본 만들기' });
  expect(confirm().disabled).toBe(true);
  state = 'succeeded';
  await waitFor(() => expect(confirm().disabled).toBe(false), { timeout: 5000 });
  fireEvent.click(confirm());
  const dialog = document.querySelector<HTMLElement>('dialog.concept-dialog')!;
  fireEvent.click(within(dialog).getByRole('button', { name: '정하고 대본 만들기', hidden: true }));

  const tabs = screen.getByRole('navigation', { name: '단계' });
  await waitFor(() => expect(tabs.querySelector('[aria-current="step"]')?.textContent).toBe('대본'));
});

test('test_10a_runtime_brand_names_the_sidebar_and_browser_tab_in_the_screen_language', async () => {
  await renderApp();
  await waitFor(() => expect(document.title).toBe('테스트 앱'));
  expect(document.querySelector('[data-slot="brand"]')?.textContent).toBe('테스트 앱');

  fireEvent.click(screen.getByRole('button', { name: 'English' }));
  await waitFor(() => expect(document.title).toBe('Test app'));
});
