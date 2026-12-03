import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { createMockConceptApi } from '@/features/concept/api';
import { configureConceptApi, resetConceptSessions } from '@/features/concept/store';

import { DRAFT_JOB_PATH, DRAFT_VIDEO_PATH, draftAnswer, draftJob, shellRoutes } from '../support/api';
import { renderApp, sendSentence } from '../support/render';

const RETRY_JOB = 'j_retry';

beforeEach(() => {
  configureConceptApi(createMockConceptApi());
});

afterEach(() => {
  resetConceptSessions();
  cleanup();
  vi.unstubAllGlobals();
});

function failedAnswer(code: string) {
  return {
    ...draftAnswer('failed'),
    error: { code, detail: {}, retryable: false, scene_id: null, stage: null },
  };
}

function banner(): HTMLElement {
  const node = document.querySelector<HTMLElement>('[data-slot="job-banner"]');
  if (node === null) throw new Error('The job banner is missing');
  return node;
}

test.each([
  ['llm_auth', '모델 로그인이 풀려서 만들지 못했어요. 로그인한 뒤 다시 만들어 주세요.'],
  ['llm_timeout', '시간이 너무 걸려서 멈췄어요. 다시 만들어 주세요.'],
  ['llm_rate_limited', '모델이 바빠서 만들지 못했어요. 잠시 뒤에 다시 만들어 주세요.'],
  ['llm_quota', '모델 사용 한도를 모두 썼어요. 다시 만들기 전에 이용 요금제나 사용 한도를 확인해 주세요.'],
  ['llm_invalid_output', '만들지 못했어요. 다시 만들어 주세요.'],
])('test_fx24_a_draft_that_failed_with_%s_says_why', async (code, reason) => {
  const routes = shellRoutes();
  routes[`GET ${DRAFT_JOB_PATH}`] = () => ({ status: 200, body: failedAnswer(code) });
  await renderApp(routes);
  sendSentence('커피를 고르는 세 가지 기준');

  await waitFor(() => expect(banner().textContent).toContain(reason));
  expect(banner().textContent).toContain('컨셉 초안');
});

test('test_fx24_the_failed_draft_banner_sends_the_same_sentence_again', async () => {
  const routes = shellRoutes();
  routes[`GET ${DRAFT_JOB_PATH}`] = () => ({ status: 200, body: failedAnswer('llm_timeout') });
  let posts = 0;
  routes[`POST ${DRAFT_VIDEO_PATH}/draft`] = () => {
    posts += 1;
    return { status: 202, body: posts === 1 ? draftJob : { ...draftJob, id: RETRY_JOB } };
  };
  routes[`GET /api/v1/jobs/${RETRY_JOB}`] = () => ({ status: 200, body: { ...draftJob, id: RETRY_JOB, state: 'running' } });
  const api = await renderApp(routes);
  sendSentence('커피를 고르는 세 가지 기준');

  await waitFor(() => expect(banner().textContent).toContain('시간이 너무 걸려서'));
  fireEvent.click(screen.getByRole('button', { name: '다시 만들기' }));

  await waitFor(() => expect(banner().dataset.state).toBe('running'));
  const drafts = api.calls.filter((call) => call.method === 'POST' && call.path === `${DRAFT_VIDEO_PATH}/draft`);
  expect(drafts).toHaveLength(2);
  expect(drafts[1].body).toMatchObject({ message: '커피를 고르는 세 가지 기준', card_id: null });
  expect(screen.queryByRole('button', { name: '다시 만들기' })).toBeNull();
});
