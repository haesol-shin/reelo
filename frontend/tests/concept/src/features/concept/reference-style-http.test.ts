import { afterEach, expect, test, vi } from 'vitest';

import { createHttpConceptApi } from '@/features/concept/http-api';
import { refreshSession } from '@/shared/api/client';

import { stubApi } from '../../../../support/api';

afterEach(() => {
  vi.unstubAllGlobals();
});

const PATH = '/api/v1/videos/v_kept';

function serverVideo(reference: object | null): object {
  return {
    id: 'v_kept',
    project_id: 'p_kept',
    revision: 3,
    stage: 'draft',
    topic: '합성 주제',
    material: [],
    scenes: {},
    scene_order: [],
    script: null,
    reference,
    settings: {
      language: 'ko',
      target_duration_s: 30,
      origins: {},
      format: { card_id: null, story_structure: 'single_analogy', story_beats: null },
      visual: { art_style: { id: 'pixel', revision: 'r1' } },
    },
  };
}

const summary = (style: object | null): object => ({
  id: 'rf_kept', kind: 'file', host: null, status: 'analyzed', source_deleted: true, measured: null, style,
});

async function stub(video: object) {
  const api = stubApi({
    'GET /api/v1/session/csrf': () => ({ status: 200, body: { csrf_token: 'c'.repeat(40) } }),
    [`GET ${PATH}`]: () => ({ status: 200, body: { video } }),
    'POST /api/v1/styles': () => ({
      status: 202,
      body: { id: 'j_style', kind: 'style', state: 'queued', stages: [], progress: {}, video_id: 'v_kept', error: null },
    }),
  });
  await refreshSession();
  return api;
}

test('test_reference_look_keeps_the_identity_without_frame_filenames', async () => {
  await stub(serverVideo(summary({ palette: ['#112233', '#445566'], frames: ['frame_0.png', 'frame_1.png'], caption_box: null })));

  expect((await createHttpConceptApi().load('v_kept')).reference).toEqual({ id: 'rf_kept', palette: ['#112233', '#445566'], frames: 2 });
});

test.each([
  ['no reference', null],
  ['a reference that kept no look', summary(null)],
])('test_reference_look_is_empty_for_%s', async (_name, reference) => {
  await stub(serverVideo(reference));

  expect((await createHttpConceptApi().load('v_kept')).reference).toBeNull();
});

test('test_the_kept_look_style_request_names_the_look_and_uploads_nothing', async () => {
  const stubbed = await stub(serverVideo(summary({ palette: ['#112233'], frames: ['frame_0.png'], caption_box: null })));

  await createHttpConceptApi().submitStyle('v_kept', '참고 영상의 그림체를 따라 해 주세요', undefined, undefined, true);

  const styles = stubbed.calls.filter((call) => call.method === 'POST' && call.path === '/api/v1/styles');
  expect(styles).toHaveLength(1);
  expect(styles[0].body).toMatchObject({
    video_id: 'v_kept', base_revision: 3, instruction: '참고 영상의 그림체를 따라 해 주세요', use_reference: true,
  });
  expect(stubbed.calls.filter((call) => call.path.includes('/references'))).toEqual([]);
});

test('test_a_plain_style_request_does_not_ask_for_the_kept_look', async () => {
  const stubbed = await stub(serverVideo(summary({ palette: ['#112233'], frames: ['frame_0.png'], caption_box: null })));

  await createHttpConceptApi().submitStyle('v_kept', '눈을 가늘게');

  expect(stubbed.calls.find((call) => call.path === '/api/v1/styles')?.body).toMatchObject({ use_reference: false });
});
