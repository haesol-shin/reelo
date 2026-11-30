import { cleanup, fireEvent, screen, within } from '@testing-library/react';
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
  expect(within(rows[0]!).getByRole('button').textContent).toContain(second.title);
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
  expect((await list.findByRole<HTMLButtonElement>('button', { name: /커피 시리즈/ })).disabled).toBe(false);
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
