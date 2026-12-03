import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { createMockConceptApi } from '@/features/concept/api';
import { createHttpConceptApi } from '@/features/concept/http-api';
import { configureConceptApi, resetConceptSessions } from '@/features/concept/store';
import type { DraftRequest, Video } from '@/shared/api/client';

import videoFixture from '../../../fixtures/api/createVideo.json';
import styleFixture from '../../../fixtures/api/getCatalogItem.json';
import { DRAFT_JOB, DRAFT_JOB_PATH, DRAFT_VIDEO, DRAFT_VIDEO_PATH, draftAnswer, draftJob, draftVideo, shellRoutes, type Answer } from '../support/api';
import { renderApp, sendSentence } from '../support/render';

const topic = '종이비행기가 오래 나는 방법';
const confirmLabel = '정하고 대본 만들기';
const retryLabel = '다시 만들기';
const retryJobId = 'j_retry';
const retryJobPath = `/api/v1/jobs/${retryJobId}`;
const draftPath = `${DRAFT_VIDEO_PATH}/draft`;
const readSucceeded = '다른 곳에서 먼저 바뀌었어요. 새 내용을 불러왔어요.';
const blueprint = videoFixture.response.body as unknown as Video;

beforeEach(() => {
  vi.stubEnv('VITE_API_MODE', 'server');
  configureConceptApi(createHttpConceptApi());
});

afterEach(() => {
  cleanup();
  resetConceptSessions();
  configureConceptApi(createMockConceptApi());
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function problem(code: string, status: number): Answer {
  return { status, body: { code, status, message_key: `error.${code}`, retryable: false, errors: [] } };
}

function videoView(video: Video, open_jobs: string[] = []) {
  return { video, open_jobs, build: null, pending_change: null };
}

/** A stateful fetch boundary: the draft never writes anything, and rebuilding the script does not set the topic. */
function draftServer() {
  const video: Video = {
    ...structuredClone(blueprint), ...draftVideo, stage: 'draft', topic: '', script: null, scene_order: [], scenes: {},
    settings: {
      ...structuredClone(blueprint.settings),
      target_duration_s: 60,
      format: { ...blueprint.settings.format, card_id: null },
      origins: {},
    },
  };
  const state = { draft: 'failed' };
  const { art_style } = video.settings.visual;
  const { layout } = video.settings.format;
  const font = video.settings.caption.font_id;
  const routes = shellRoutes();
  Object.assign(routes, {
    'GET /api/v1/catalog/art_style': () => ({ status: 200, body: { items: [art_style], next_cursor: null } }),
    [`GET /api/v1/catalog/art_style/${art_style.id}`]: () => styleFixture.response,
    'GET /api/v1/catalog/template': () => ({ status: 200, body: { items: [layout], next_cursor: null } }),
    [`GET /api/v1/catalog/template/${layout.id}`]: () => ({ status: 200, body: { dialog_box: false } }),
    'GET /api/v1/catalog/font': () => ({ status: 200, body: { items: [font], next_cursor: null } }),
    [`GET /api/v1/projects/${draftVideo.project_id}`]: () => ({ status: 200, body: { video_ids: [DRAFT_VIDEO] } }),
    [`GET ${DRAFT_VIDEO_PATH}`]: () => ({
      status: 200, body: videoView(video, state.draft === 'running' ? [DRAFT_JOB] : []),
    }),
    [`GET ${DRAFT_JOB_PATH}`]: () => ({
      status: 200,
      body: {
        ...draftAnswer(state.draft), video_id: DRAFT_VIDEO,
        error: state.draft === 'failed' ? { code: 'llm_timeout', detail: {}, retryable: true } : null,
      },
    }),
    [`GET ${retryJobPath}`]: () => ({ status: 200, body: { ...draftJob, id: retryJobId, state: 'running' } }),
  });
  routes[`POST ${DRAFT_VIDEO_PATH}/changes`] = ({ body }) => {
    const { base_revision, ops } = body as { base_revision: number; ops: { path: string; value: string; origin: string }[] };
    if (base_revision !== video.revision) return problem('revision_conflict', 409);
    const chosen = ops.find(({ path, origin }) => path === '/topic' && origin === 'user');
    if (chosen !== undefined) video.topic = chosen.value;
    video.revision += 1;
    return { status: 200, body: { status: 'applied' } };
  };
  routes[`POST ${draftPath}`] = ({ body }) => {
    const { base_revision, message } = body as DraftRequest;
    if (base_revision !== video.revision) return problem('revision_conflict', 409);
    if (message.trim() === '') return problem('validation_failed', 422);
    return { status: 202, body: { ...draftJob, id: state.draft === 'failed' ? retryJobId : DRAFT_JOB } };
  };
  routes[`POST ${DRAFT_VIDEO_PATH}/script`] = ({ body }) => {
    const { base_revision } = body as { base_revision: number };
    if (base_revision !== video.revision) return problem('revision_conflict', 409);
    const { script, scene_order, scenes } = blueprint;
    Object.assign(video, { script, scene_order, scenes, revision: video.revision + 1 });
    return { status: 202, body: { state: 'succeeded', result: { status: 'applied', applied_revision: video.revision } } };
  };
  routes[`POST ${DRAFT_VIDEO_PATH}/concept/confirm`] = ({ body }) => {
    const { base_revision } = body as { base_revision: number };
    if (base_revision !== video.revision) return problem('revision_conflict', 409);
    if (video.topic === '') return problem('concept_missing', 422);
    video.stage = 'concept_confirmed';
    video.revision += 1;
    return { status: 200, body: video };
  };
  return { routes, state, video };
}

async function openSavedVideo(project: RegExp): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: '내 영상' }));
  const [row] = await within(screen.getByRole('region', { name: '내 영상' })).findAllByRole('button', { name: project });
  fireEvent.click(row!);
}

test('a failed first draft still lets the saved topic reach concept confirmation over HTTP', async () => {
  const { routes, state } = draftServer();
  state.draft = 'running';
  const api = await renderApp(routes);
  sendSentence(topic);
  await screen.findByRole('heading', { name: '컨셉' });
  state.draft = 'failed';
  await screen.findByRole('button', { name: retryLabel }, { timeout: 3000 });

  const confirm = screen.getByRole<HTMLButtonElement>('button', { name: confirmLabel });
  await waitFor(() => expect(confirm.disabled).toBe(false));
  fireEvent.click(confirm);
  const dialog = document.querySelector<HTMLElement>('dialog.concept-dialog')!;
  fireEvent.click(within(dialog).getByRole('button', { name: confirmLabel, hidden: true }));

  const nav = screen.getByRole('navigation', { name: '단계' });
  await waitFor(() => expect(nav.querySelector('[aria-current="step"]')?.textContent).toBe('대본'));
  expect(api.calls.find(({ method, path }) => method === 'POST' && path === draftPath)?.body)
    .toMatchObject({ base_revision: 2, message: topic });
  expect(screen.queryByRole('button', { name: retryLabel })).toBeNull();
});

test('reopening a running draft then seeing it fail resends the saved topic over HTTP', async () => {
  const { routes, state } = draftServer();
  const longTopic = `${topic}. `.repeat(40).trim();
  state.draft = 'running';
  await renderApp(routes);
  sendSentence(longTopic);
  await screen.findByRole('heading', { name: '컨셉' });
  cleanup();
  resetConceptSessions();

  const api = await renderApp(routes);
  await openSavedVideo(/커피 시리즈/);
  await screen.findByRole('heading', { name: '컨셉' });
  state.draft = 'failed';
  fireEvent.click(await screen.findByRole('button', { name: retryLabel }, { timeout: 3000 }));

  await waitFor(() => expect(api.count('GET', retryJobPath)).toBe(1));
  expect(api.calls.find(({ method, path }) => method === 'POST' && path === draftPath)?.body)
    .toMatchObject({ base_revision: 2, message: longTopic });
});

test('a late retry response does not replace the newly opened video’s draft status', async () => {
  const { routes, state, video } = draftServer();
  state.draft = 'running';
  const other = { ...video, id: 'v_other', project_id: 'p_other', topic: '별을 찾는 법' };
  routes['GET /api/v1/projects'] = () => ({ status: 200, body: { items: [
    { id: other.project_id, title: '별 관찰', updated_at: other.created_at, video_count: 1 },
  ], next_cursor: null } });
  routes[`GET /api/v1/projects/${other.project_id}`] = () => ({ status: 200, body: { video_ids: [other.id] } });
  routes[`GET /api/v1/videos/${other.id}`] = () => ({ status: 200, body: videoView(other) });
  let release!: (answer: Answer) => void;
  // The project's ES2022 target does not include Promise.withResolvers.
  const delayed = new Promise<Answer>((resolve) => { release = resolve; });
  const initialDraft = routes[`POST ${draftPath}`];
  routes[`POST ${draftPath}`] = (call) => state.draft === 'failed' ? delayed : initialDraft(call);

  const api = await renderApp(routes);
  sendSentence(topic);
  await screen.findByRole('heading', { name: '컨셉' });
  state.draft = 'failed';
  const retry = await screen.findByRole('button', { name: retryLabel }, { timeout: 3000 });
  const confirm = screen.getByRole<HTMLButtonElement>('button', { name: confirmLabel });
  await waitFor(() => expect(confirm.disabled).toBe(false));
  fireEvent.click(retry);
  await waitFor(() => expect(api.count('POST', draftPath)).toBe(2));
  expect(confirm.disabled).toBe(true);
  await openSavedVideo(/별 관찰/);
  await waitFor(() => expect(document.querySelector('[data-slot="video-title"]')?.textContent).toContain(other.topic));
  await act(async () => { release({ status: 202, body: { ...draftJob, id: retryJobId } }); });

  expect(api.count('GET', retryJobPath)).toBe(0);
  expect(screen.queryByRole('button', { name: retryLabel })).toBeNull();
});

test.each([true, false])('a stale retry reports the real reload result (reload succeeds: %s)', async (reloadSucceeds) => {
  const { routes, state, video } = draftServer();
  state.draft = 'running';
  const api = await renderApp(routes);
  sendSentence(topic);
  await screen.findByRole('heading', { name: '컨셉' });
  state.draft = 'failed';
  const retry = await screen.findByRole('button', { name: retryLabel }, { timeout: 3000 });

  video.revision += 1;
  if (!reloadSucceeds) {
    const read = routes[`GET ${DRAFT_VIDEO_PATH}`];
    let reads = 0;
    // The mutation client obtains the newer head, but the concept refresh itself fails.
    routes[`GET ${DRAFT_VIDEO_PATH}`] = (call) => ++reads === 1 ? read(call) : problem('internal', 500);
  }
  fireEvent.click(retry);
  if (!reloadSucceeds) {
    await screen.findByText('다른 곳에서 먼저 바뀌었지만 새 내용을 불러오지 못했어요.');
    expect(screen.queryByText(readSucceeded)).toBeNull();
    return;
  }

  await screen.findByText(readSucceeded);
  fireEvent.click(screen.getByRole('button', { name: retryLabel }));
  await waitFor(() => expect(api.count('GET', retryJobPath)).toBe(1));
  expect(api.calls.filter(({ method, path }) => method === 'POST' && path === draftPath).at(-1)?.body)
    .toMatchObject({ base_revision: 3, message: topic });
});
