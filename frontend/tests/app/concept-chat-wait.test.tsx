import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { ConversationLog } from '@/app/shell/conversation';
import { createMockConceptApi, type MockConceptApi } from '@/features/concept/api';
import {
  beginConcept,
  configureConceptApi,
  reloadConceptCatalog,
  resetConceptSessions,
  sendConcept,
  setConceptDraft,
} from '@/features/concept/store';
import { LocaleProvider } from '@/shared/lib/i18n/locale';

let api: MockConceptApi;

beforeEach(() => {
  resetConceptSessions();
  api = createMockConceptApi();
  configureConceptApi(api);
});

afterEach(cleanup);

test('test_concept_chat_wait_shows_under_the_sent_words_with_the_shared_wait_sign', async () => {
  await beginConcept({ topic: '합성 주제', language: 'ko' });
  await reloadConceptCatalog();
  render(
    <LocaleProvider language="ko" setLanguage={() => undefined}>
      <ConversationLog stage="concept" sentence="합성 주제" draftWaiting={false} />
    </LocaleProvider>,
  );
  expect(screen.queryByRole('status')).toBeNull();

  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const message = api.message.bind(api);
  vi.spyOn(api, 'message').mockImplementation(async (...args) => {
    await gate;
    return message(...args);
  });
  let sending: Promise<void> = Promise.resolve();
  act(() => {
    setConceptDraft('말투를 더 가볍게');
    sending = sendConcept('말투를 더 가볍게');
  });
  const wait = await screen.findByRole('status');
  expect(wait.textContent).toBe('요청을 반영하는 중이에요.');
  expect(wait.querySelector('.spinner')).toBeTruthy();
  expect(wait.closest('li')?.previousElementSibling?.textContent).toBe('말투를 더 가볍게');

  await act(async () => {
    release();
    await sending;
  });
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText('말투를 더 가볍게')).toBeTruthy();
});
