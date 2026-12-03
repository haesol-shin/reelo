import { afterEach, expect, test, vi } from 'vitest';

import { ConceptApiError } from '@/features/concept/api';
import { createHttpConceptApi } from '@/features/concept/http-api';
import { referenceFailureText } from '@/features/concept/labels';
import { refreshSession } from '@/shared/api/client';

import { stubApi } from '../../../../support/api';

const VIDEO_PATH = '/api/v1/videos/v_ref';
const video = {
  id: 'v_ref', project_id: 'p_ref', revision: 2, stage: 'draft', topic: '합성 주제', material: [],
  scenes: {}, scene_order: [], script: null, reference: null,
  settings: { language: 'ko', target_duration_s: 30, origins: {}, format: {}, visual: {} },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const failedJob = (code: string, detail: object): object => ({
  id: 'j_ref',
  kind: 'reference',
  state: 'failed',
  stages: [],
  progress: {},
  video_id: 'v_ref',
  error: { code, detail, retryable: false, scene_id: null, stage: null },
});

async function stub(routes: Parameters<typeof stubApi>[0]) {
  stubApi({ 'GET /api/v1/session/csrf': () => ({ status: 200, body: { csrf_token: 'c'.repeat(40) } }), ...routes });
  await refreshSession();
}

test.each([
  ['too_long', { max_ms: 90000 }, 90000],
  ['too_large', { max_bytes: 1000 }, 1000],
] as const)('test_a_failed_reference_job_carries_%s_only_in_the_structured_failure', async (reason, detail, limit) => {
  await stub({
    'GET /api/v1/jobs/j_ref': () => ({
      status: 200,
      body: failedJob('upload_invalid', { reason, ...detail }),
    }),
  });

  const job = await createHttpConceptApi().getJob('j_ref');

  expect(job.failure).toEqual({ code: 'upload_invalid', reason, limit });
  expect(job.result).toBeUndefined();
});

test('test_an_upload_refused_for_size_carries_the_servers_byte_limit', async () => {
  await stub({
    [`GET ${VIDEO_PATH}`]: () => ({ status: 200, body: { video } }),
    [`POST ${VIDEO_PATH}/references`]: () => ({
      status: 413,
      body: { code: 'payload_too_large', message_key: 'error.payload_too_large', max_bytes: 524288 },
    }),
  });

  await expect(createHttpConceptApi().submitReference('v_ref', {
    id: 'a_ref', kind: 'reference', name: 'clip.mp4', state: 'ready',
    file: new File(['video'], 'clip.mp4', { type: 'video/mp4' }),
  })).rejects.toMatchObject({ code: 'payload_too_large', limit: 524288 });
});

test('test_a_style_request_passes_the_failed_reference_reason_and_limit_to_its_caller', async () => {
  await stub({
    [`GET ${VIDEO_PATH}`]: () => ({ status: 200, body: { video } }),
    [`POST ${VIDEO_PATH}/references`]: () => ({
      status: 202, body: failedJob('upload_invalid', { reason: 'too_long', max_ms: 90000 }),
    }),
  });

  await expect(createHttpConceptApi().submitStyle('v_ref', '참고 영상처럼', {
    id: 'a_ref', kind: 'reference', name: 'clip.mp4', state: 'ready',
    file: new File(['video'], 'clip.mp4', { type: 'video/mp4' }),
  })).rejects.toMatchObject({ code: 'upload_invalid', reason: 'too_long', limit: 90000 });
});

test('test_a_message_with_a_reference_and_text_retains_the_reference_failure', async () => {
  const failed = failedJob('media_invalid_input', { reason: 'too_long', max_ms: 90500 });
  const chat = { id: 'j_chat', kind: 'chat', state: 'succeeded', video_id: null, result: { unsupported: ['설정 없음'] } };
  await stub({
    [`GET ${VIDEO_PATH}`]: () => ({ status: 200, body: { video } }),
    [`POST ${VIDEO_PATH}/references/link`]: () => ({ status: 202, body: failed }),
    [`POST ${VIDEO_PATH}/messages`]: () => ({ status: 202, body: chat }),
    'GET /api/v1/jobs/j_ref': () => ({ status: 200, body: failed }),
    'GET /api/v1/jobs/j_chat': () => ({ status: 200, body: chat }),
  });

  const job = await createHttpConceptApi().message('v_ref', '참고해 주세요', [{
    id: 'a_ref', kind: 'link', name: '참고 영상', state: 'ready', url: 'https://www.youtube.com/watch?v=synthetic',
  }]);

  expect(job).toMatchObject({
    state: 'failed', failure: { code: 'media_invalid_input', reason: 'too_long', limit: 90500 },
  });
  expect(job.result).toBeUndefined();
});

test.each([
  ['a file over the limit', new ConceptApiError('payload_too_large', 413, '', { limit: 314572800 }), 'reference',
    'concept.reference.error.tooLarge', { max: 300 }],
  ['a sub-MiB limit divisible into KiB', new ConceptApiError('payload_too_large', 413, '', { limit: 524288 }),
    'reference', 'concept.reference.error.tooLarge.kib', { max: 512 }],
  ['a limit not divisible into KiB', new ConceptApiError('upload_invalid', 0, '', { reason: 'too_large', limit: 1000 }),
    'reference', 'concept.reference.error.tooLarge.bytes', { max: 1000 }],
  ['a file whose size limit the server did not name', new ConceptApiError('payload_too_large', 413, ''), 'reference',
    'concept.error.jobFailed', undefined],
  ['a video past the length limit', new ConceptApiError('upload_invalid', 0, '', { reason: 'too_long', limit: 180000 }), 'reference',
    'concept.reference.error.tooLong', { max: 3 }],
  ['a link to a video past the length limit',
    new ConceptApiError('media_invalid_input', 0, '', { reason: 'too_long', limit: 90000 }), 'link',
    'concept.reference.error.tooLong.seconds', { max: 90 }],
  ['a time limit not divisible into seconds',
    new ConceptApiError('media_invalid_input', 0, '', { reason: 'too_long', limit: 90500 }), 'link',
    'concept.reference.error.tooLong.ms', { max: 90500 }],
  ['an unreadable file', new ConceptApiError('upload_invalid', 0, '', { reason: 'undecodable' }), 'reference',
    'concept.reference.error.unreadable', undefined],
  ['a link to an unreadable video', new ConceptApiError('media_invalid_input', 0, '', { reason: 'undecodable' }), 'link',
    'concept.reference.error.unreadable', undefined],
  ['a link that is not a video', new ConceptApiError('media_invalid_input', 0, '', { reason: 'no_video' }), 'link',
    'concept.composer.link.media_invalid_input', undefined],
  ['any other failure', new ConceptApiError('internal', 0, ''), 'reference', 'concept.error.jobFailed', undefined],
] as const)('test_the_reference_window_text_for_%s', (_name, error, kind, key, vars) => {
  expect(referenceFailureText(error, kind)).toEqual(vars === undefined ? { key } : { key, vars });
});
