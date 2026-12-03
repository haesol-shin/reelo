import { expect, test } from 'vitest';

import { draftStateOf } from '@/app/shell/draft-state';
import type { Job } from '@/shared/api/client';

const job = (state: Job['state']): Job => ({ id: 'j_draft', kind: 'draft', state }) as Job;

test.each([
  ['running', 'pending'],
  ['queued', 'pending'],
  ['cancelling', 'pending'],
  ['failed', 'ready'],
  ['cancelled', 'ready'],
  ['succeeded', 'ready'],
] as const)('test_fx24_a_%s_draft_leaves_the_script_screen_%s', (state, expected) => {
  expect(draftStateOf(true, 'j_draft', job(state))).toBe(expected);
});

test('test_fx24_a_draft_not_read_yet_holds_the_script_back_but_no_draft_never_does', () => {
  expect(draftStateOf(true, 'j_draft', null)).toBe('pending');
  expect(draftStateOf(true, null, null)).toBe('ready');
  expect(draftStateOf(false, 'j_draft', null)).toBe('ready');
});
