import { afterEach, expect, test, vi } from 'vitest';

import { createHttpConceptApi } from '@/features/concept/http-api';
import type { Settings } from '@/features/concept/types';
import { refreshSession } from '@/shared/api/client';

import { stubApi, type RecordedCall } from '../../../../support/api';

afterEach(() => {
  vi.unstubAllGlobals();
});

const PATH = '/api/v1/videos/v_origin';

interface ChangeOp {
  op: string;
  path: string;
  value: unknown;
  origin: string;
}

function serverVideo(origin: string, cardId: string | null): object {
  return {
    id: 'v_origin',
    project_id: 'p_origin',
    revision: 2,
    stage: 'draft',
    topic: '합성 주제',
    material: [],
    scenes: {},
    scene_order: [],
    script: null,
    settings: {
      language: 'ko',
      target_duration_s: 30,
      origins: cardId === null ? {} : { '/format/card_id': origin },
      format: { card_id: cardId, story_structure: 'single_analogy', story_beats: null },
    },
  };
}

function changeOps(calls: RecordedCall[]): ChangeOp[] {
  return calls
    .filter((call) => call.method === 'POST' && call.path === `${PATH}/changes`)
    .flatMap((call) => {
      const body = call.body as { ops: ChangeOp[] };
      return body.ops;
    });
}

async function stub(video: object) {
  const api = stubApi({
    'GET /api/v1/session/csrf': () => ({ status: 200, body: { csrf_token: 'c'.repeat(40) } }),
    [`GET ${PATH}`]: () => ({ status: 200, body: { video } }),
    [`POST ${PATH}/changes`]: () => ({ status: 200, body: { id: 'c_origin', status: 'applied', ops: [] } }),
  });
  await refreshSession();
  return api;
}

test('test_3_the_first_screen_card_is_saved_as_the_users_before_the_draft', async () => {
  const calls = await stub(serverVideo('default', null));
  await createHttpConceptApi().create({ videoId: 'v_origin', topic: '합성 주제', cardId: 'its_like', duration: 30 });

  expect(changeOps(calls.calls)).toEqual([
    { op: 'set', path: '/settings/format/card_id', value: 'its_like', origin: 'user' },
  ]);
});

test('test_3_the_same_card_picked_again_sends_a_user_op_with_the_same_id', async () => {
  const calls = await stub(serverVideo('llm', 'its_like'));
  const api = createHttpConceptApi();
  const loaded = await api.load('v_origin');
  const local = JSON.parse(JSON.stringify(loaded.settings)) as Settings;
  local.origins['/format/card_id'] = 'user';
  await api.save('v_origin', local);

  expect(changeOps(calls.calls)).toEqual([
    { op: 'set', path: '/settings/format/card_id', value: 'its_like', origin: 'user' },
  ]);
});

test('test_3_a_card_the_server_already_holds_as_the_users_sends_nothing', async () => {
  const calls = await stub(serverVideo('user', 'its_like'));
  const api = createHttpConceptApi();
  const loaded = await api.load('v_origin');
  await api.save('v_origin', loaded.settings);

  expect(changeOps(calls.calls)).toEqual([]);
});
