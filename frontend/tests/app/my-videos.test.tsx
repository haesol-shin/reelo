import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { editedDate, readLatestProjectVideo, savedStage } from '@/app/shell/saved-project';
import { translate } from '@/shared/lib/i18n/catalog';

import { makeView } from '../edit/fixtures';
import { shellRoutes, stubApi } from '../support/api';
import { FIRST_HEADING, renderApp, sendSentence } from '../support/render';

const name = '내 영상';
const rail = () => screen.getByRole('button', { name });
const panel = () => screen.getByRole('region', { name });

function openPanel() {
  fireEvent.click(rail());
  return panel();
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('test_my_videos_collects_every_cursor_page_and_lists_projects_newest_first', async () => {
  const first = { id: 'old', title: '하늘을 보는 법', updated_at: '2026-11-26T10:00:00Z', video_count: 1 };
  const second = { id: 'new', title: '별을 찾는 법', updated_at: '2026-11-27T10:00:00+09:00', video_count: 2 };
  const api = await renderApp({
    ...shellRoutes(),
    'GET /api/v1/projects': ({ query }) => ({
      status: 200,
      body: new URLSearchParams(query).has('cursor')
        ? { items: [second], next_cursor: null }
        : { items: [first], next_cursor: 'next+page' },
    }),
  });

  const list = within(openPanel());
  await list.findByText(second.title);
  const rows = list.getAllByRole('listitem');
  expect(rows.map((row) => row.querySelector('time')?.dateTime)).toEqual([second.updated_at, first.updated_at]);
  expect(within(rows[0]!).getAllByRole('button')[0]!.textContent).toContain(second.title);
  expect(rows[0]?.textContent).toContain('영상 2개');
  expect(rows[1]?.textContent).toContain('영상 1개');
  expect(api.calls.filter(({ path }) => path === '/api/v1/projects')
    .map(({ query }) => new URLSearchParams(query).get('cursor'))).toEqual([null, 'next+page']);
});

test('test_my_videos_keeps_the_first_screen_and_closes_on_escape_outside_or_toggle', async () => {
  await renderApp({
    ...shellRoutes(),
    'GET /api/v1/projects': () => ({ status: 200, body: { items: [], next_cursor: null } }),
  });
  const first = screen.getByRole('heading', { name: FIRST_HEADING });
  expect(await within(openPanel()).findByText('아직 저장한 영상이 없어요.')).not.toBeNull();
  expect(first.closest('[inert]')).not.toBeNull();
  expect(rail().getAttribute('aria-expanded')).toBe('true');
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
  expect(screen.queryByRole('region', { name })).toBeNull();
  expect(first.closest('[inert]')).toBeNull();
  expect(document.activeElement).toBe(rail());

  openPanel();
  fireEvent.click(document.querySelector('[data-slot="my-videos-dismiss"]')!);
  expect(screen.queryByRole('region', { name })).toBeNull();

  openPanel();
  fireEvent.click(rail());
  expect(rail().getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('region', { name })).toBeNull();
});

test('test_my_videos_title_menu_blocks_the_workspace_and_restores_the_title_trigger', async () => {
  await renderApp();
  sendSentence('별을 찾는 법');
  const concept = await screen.findByRole('heading', { name: '컨셉' });
  const title = document.querySelector<HTMLButtonElement>('[data-slot="video-title"]')!;
  const openFromTitle = async () => {
    fireEvent.click(title);
    fireEvent.click(await screen.findByRole('menuitem', { name }));
  };
  await openFromTitle();
  const list = within(await screen.findByRole('region', { name }));
  expect((await list.findByRole<HTMLButtonElement>('button', { name: /커피 시리즈.*영상 3개/ })).disabled).toBe(false);
  expect(concept.closest('[inert]')).not.toBeNull();
  expect(title.closest('[inert]')).not.toBeNull();
  expect(document.activeElement).toBe(list.getByRole('heading', { name }));
  expect(rail().getAttribute('aria-expanded')).toBe('true');

  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.queryByRole('region', { name })).toBeNull();
  expect(title.closest('[inert]')).toBeNull();
  expect(document.activeElement).toBe(title);

  await openFromTitle();
  fireEvent.click(within(panel()).getByRole('button', { name: '새 영상' }));
  expect(await screen.findByRole('heading', { name: FIRST_HEADING })).not.toBeNull();
  expect(screen.queryByRole('region', { name })).toBeNull();
});

test('test_my_videos_chooses_the_latest_head_over_creation_order_or_revision_number', async () => {
  const parent = makeView();
  parent.video.id = 'v_parent';
  parent.video.created_at = '2026-11-27T01:00:00Z';
  parent.video.revision = 2;
  const child = makeView();
  child.video.id = 'v_child';
  child.video.created_at = '2026-11-26T18:00:00+09:00';
  child.video.revision = 5;
  const project = parent.video.project_id;
  stubApi({
    [`GET /api/v1/projects/${project}`]: () => ({ status: 200, body: { video_ids: [parent.video.id, child.video.id] } }),
    [`GET /api/v1/videos/${parent.video.id}`]: () => ({ status: 200, body: parent }),
    [`GET /api/v1/videos/${child.video.id}`]: () => ({ status: 200, body: child }),
  });

  const latest = await readLatestProjectVideo(project, new AbortController().signal);
  expect(latest?.video.id).toBe(parent.video.id);
});

test('test_my_videos_resumes_each_saved_stage_and_requires_a_fresh_result', () => {
  const view = makeView();
  view.video.stage = 'draft';
  expect(savedStage(view)).toBe('concept');
  view.video.stage = 'concept_confirmed';
  expect(savedStage(view)).toBe('script');
  view.video.stage = 'script_confirmed';
  expect(savedStage(view)).toBe('edit');
  view.video.stage = 'scenes_confirmed';
  expect(savedStage(view)).toBe('edit');
  const still = view.build.scenes[view.video.scene_order[0]]!.still;
  view.build.final = still;
  expect(savedStage(view)).toBe('export');
});

test('test_my_videos_uses_seoul_dates_across_midnight', () => {
  const today = new Date('2026-11-29T15:01:00Z');
  const t = (key: string, vars?: Record<string, string | number>) => translate('ko', key, vars);
  expect(editedDate('2026-11-29T15:00:00Z', today, 'ko', t)).toBe('오늘 00:00 수정');
  expect(editedDate('2026-11-29T14:59:00Z', today, 'ko', t)).toBe('어제 23:59 수정');
  expect(editedDate('2026-11-27T19:00:00Z', today, 'ko', t)).toBe('11월 28일 수정');
});

const PROJECT = 'p_06pxfteaw88hs93kkckw5j51ng';
const PROJECT_PATH = `/api/v1/projects/${PROJECT}`;

function listing(titles: Record<string, string>) {
  return {
    'GET /api/v1/projects': () => ({
      status: 200,
      body: {
        items: Object.entries(titles).map(([id, title], index) => ({
          id, title, updated_at: `2026-11-2${index + 1}T10:00:00Z`, video_count: 1,
        })),
        next_cursor: null,
      },
    }),
  };
}

async function chooseAction(list: ReturnType<typeof within>, title: string, action: string) {
  fireEvent.click(await list.findByRole('button', { name: `${title} 작업` }));
  fireEvent.click(await screen.findByRole('menuitem', { name: action }));
}

test('test_my_videos_rename_saves_the_trimmed_title_and_keeps_the_row_order', async () => {
  const api = await renderApp({
    ...shellRoutes(),
    ...listing({ p_other: '하늘을 보는 법', [PROJECT]: '별을 찾는 법' }),
    [`PATCH ${PROJECT_PATH}`]: ({ body }) => ({
      status: 200,
      body: { id: PROJECT, title: (body as { title: string }).title },
    }),
  });
  const list = within(openPanel());
  await chooseAction(list, '별을 찾는 법', '이름 바꾸기');

  const dialog = within(await screen.findByRole('dialog', { name: '프로젝트 이름 바꾸기' }));
  const field = dialog.getByRole<HTMLInputElement>('textbox', { name: '프로젝트 이름' });
  expect(field.value).toBe('별을 찾는 법');
  fireEvent.change(field, { target: { value: '  밤하늘 지도  ' } });
  fireEvent.click(dialog.getByRole('button', { name: '저장' }));

  await list.findByText('밤하늘 지도');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(api.calls.filter(({ method }) => method === 'PATCH').map(({ path, body }) => [path, body]))
    .toEqual([[PROJECT_PATH, { title: '밤하늘 지도' }]]);
  expect(list.getAllByRole('listitem').map((row) => within(row).getAllByRole('button')[0]!.textContent))
    .toEqual([expect.stringContaining('밤하늘 지도'), expect.stringContaining('하늘을 보는 법')]);
});

test('test_my_videos_rename_refuses_a_blank_name_and_shows_a_server_refusal', async () => {
  let refuse = true;
  const api = await renderApp({
    ...shellRoutes(),
    ...listing({ [PROJECT]: '별을 찾는 법' }),
    [`PATCH ${PROJECT_PATH}`]: ({ body }) => refuse
      ? { status: 404, body: { code: 'not_found', message_key: 'error.not_found' } }
      : { status: 200, body: { id: PROJECT, title: (body as { title: string }).title } },
  });
  const list = within(openPanel());
  await chooseAction(list, '별을 찾는 법', '이름 바꾸기');
  const dialog = within(await screen.findByRole('dialog'));
  const field = dialog.getByRole('textbox', { name: '프로젝트 이름' });

  fireEvent.change(field, { target: { value: '   ' } });
  fireEvent.click(dialog.getByRole('button', { name: '저장' }));
  expect(await dialog.findByText('이름을 한 글자 이상 적어 주세요.')).not.toBeNull();
  expect(api.calls.some(({ method }) => method === 'PATCH')).toBe(false);

  fireEvent.change(field, { target: { value: '새 이름' } });
  fireEvent.click(dialog.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(api.calls.filter(({ method }) => method === 'PATCH')).toHaveLength(1));
  expect(screen.getByRole('dialog')).not.toBeNull();
  expect(list.getByText('별을 찾는 법')).not.toBeNull();

  refuse = false;
  fireEvent.click(dialog.getByRole('button', { name: '저장' }));
  await list.findByText('새 이름');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('test_my_videos_delete_names_the_project_and_removes_the_row_only_after_confirming', async () => {
  const api = await renderApp({
    ...shellRoutes(),
    ...listing({ p_other: '하늘을 보는 법', [PROJECT]: '별을 찾는 법' }),
    [`DELETE ${PROJECT_PATH}`]: () => ({ status: 204 }),
  });
  const list = within(openPanel());
  await chooseAction(list, '별을 찾는 법', '삭제');

  const dialog = within(await screen.findByRole('alertdialog'));
  expect(dialog.getByText('「별을 찾는 법」 프로젝트를 삭제할까요?')).not.toBeNull();
  expect(dialog.getByText(/영상도 함께 삭제돼요/)).not.toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: '취소' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(api.calls.some(({ method }) => method === 'DELETE')).toBe(false);
  expect(list.getByText('별을 찾는 법')).not.toBeNull();

  await chooseAction(list, '별을 찾는 법', '삭제');
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '삭제' }));
  await waitFor(() => expect(list.queryByText('별을 찾는 법')).toBeNull());
  expect(api.calls.filter(({ method }) => method === 'DELETE').map(({ path }) => path)).toEqual([PROJECT_PATH]);
  expect(list.getByText('하늘을 보는 법')).not.toBeNull();
  expect(screen.getByRole('region', { name })).not.toBeNull();
});

test('test_my_videos_delete_keeps_the_row_and_says_why_when_the_server_refuses', async () => {
  await renderApp({
    ...shellRoutes(),
    ...listing({ [PROJECT]: '별을 찾는 법' }),
    [`DELETE ${PROJECT_PATH}`]: () => ({
      status: 409,
      body: { code: 'job_running', message_key: 'error.job_running' },
    }),
  });
  const list = within(openPanel());
  await chooseAction(list, '별을 찾는 법', '삭제');
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '삭제' }));
  expect(await list.findByText('같은 작업이 이미 돌고 있어요.')).not.toBeNull();
  expect(list.getByText('별을 찾는 법')).not.toBeNull();
});

test('test_my_videos_delete_of_the_open_project_goes_to_the_new_video_screen', async () => {
  const api = await renderApp({
    ...shellRoutes(),
    [`DELETE ${PROJECT_PATH}`]: () => ({ status: 204 }),
  });
  sendSentence('별을 찾는 법');
  await screen.findByRole('heading', { name: '컨셉' });
  const list = within(openPanel());
  await chooseAction(list, '커피 시리즈', '삭제');
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '삭제' }));

  expect(await screen.findByRole('heading', { name: FIRST_HEADING })).not.toBeNull();
  expect(screen.queryByRole('region', { name })).toBeNull();
  expect(api.count('DELETE', PROJECT_PATH)).toBe(1);
});

test('test_my_videos_delete_of_another_project_leaves_the_open_video', async () => {
  await renderApp({
    ...shellRoutes(),
    ...listing({ p_other: '하늘을 보는 법', [PROJECT]: '별을 찾는 법' }),
    'DELETE /api/v1/projects/p_other': () => ({ status: 204 }),
  });
  sendSentence('별을 찾는 법');
  const concept = await screen.findByRole('heading', { name: '컨셉' });
  const list = within(openPanel());
  await chooseAction(list, '하늘을 보는 법', '삭제');
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '삭제' }));
  await waitFor(() => expect(list.queryByText('하늘을 보는 법')).toBeNull());
  expect(screen.getByRole('region', { name })).not.toBeNull();
  expect(concept.isConnected).toBe(true);
});

test('test_my_videos_escape_closes_the_dialog_before_the_panel', async () => {
  await renderApp({ ...shellRoutes(), ...listing({ [PROJECT]: '별을 찾는 법' }) });
  const list = within(openPanel());
  await chooseAction(list, '별을 찾는 법', '이름 바꾸기');
  const dialog = await screen.findByRole('dialog');
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('region', { name })).not.toBeNull();
});

test('test_my_videos_escape_closes_an_open_actions_menu_before_the_panel', async () => {
  await renderApp({ ...shellRoutes(), ...listing({ [PROJECT]: '별을 찾는 법' }) });
  const list = within(openPanel());
  fireEvent.click(await list.findByRole('button', { name: '별을 찾는 법 작업' }));
  const menu = await screen.findByRole('menu');
  fireEvent.keyDown(menu, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  expect(screen.getByRole('region', { name })).not.toBeNull();
});
