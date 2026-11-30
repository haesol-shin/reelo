import { expect, test, vi } from 'vitest';

import { createProject, createVideo, getCsrfToken, listProjects, pairSession, readProject, readVideo, resetTransport } from '@/shared/api/client';
import { installMockApi, mockFixtureCount, mockResponse } from '@/shared/api/mock';
import { markMockVideoEdited } from '@/shared/api/mock/video-settings';
import { resetSession } from '@/shared/lib/session';

test('test_6_mock_mode_answers_from_the_recorded_fixtures', () => {
  expect(mockFixtureCount).toBeGreaterThan(40);

  expect(mockResponse({ method: 'GET', path: '/session/csrf' })).toMatchObject({ status: 200 });
  expect(mockResponse({ method: 'GET', path: '/runtime' })).toMatchObject({ status: 200 });
  expect(mockResponse({ method: 'GET', path: '/catalog/format_card' })).toMatchObject({
    status: 200,
  });
  expect(mockResponse({ method: 'POST', path: '/videos/v_1/draft' })).toMatchObject({
    status: 202,
  });
  expect(mockResponse({ method: 'GET', path: '/videos/v_1/revisions' })).toMatchObject({
    status: 200,
  });
});

test('test_6_mock_mode_leaves_an_unrecorded_call_unanswered', () => {
  expect(mockResponse({ method: 'DELETE', path: '/nothing/here' })).toEqual({
    status: 404,
    headers: {},
    body: null,
  });
});

test('test_13_mock_mode_pairing_hands_a_token_to_the_client', async () => {
  resetSession();
  installMockApi();

  const paired = await pairSession('paircode-0123456789');

  expect(paired.ui_language).toBe('ko');
  expect(getCsrfToken()).toBe(paired.csrf_token);
});

test('test_my_videos_mock_tracks_project_membership_and_head_edit_times', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-27T09:00:00Z'));
  installMockApi();
  try {
    await pairSession('paircode-0123456789');
    expect(await listProjects()).toEqual([]);
    const project = await createProject({ language: 'ko', title: '별을 찾는 법' });
    const first = await createVideo(project.id);
    vi.setSystemTime(new Date('2026-11-27T10:00:00Z'));
    const second = await createVideo(project.id);
    await createProject({ language: 'en', title: 'The tides' });

    vi.setSystemTime(new Date('2026-11-27T11:00:00Z'));
    const updated = markMockVideoEdited(first.id);
    expect((await listProjects())[0]).toEqual({
      id: project.id, title: '별을 찾는 법', updated_at: updated, video_count: 2,
    });
    expect((await readProject(project.id)).video_ids).toEqual([first.id, second.id]);
    expect((await readVideo(first.id)).video.created_at).toBe(updated);
  } finally {
    vi.useRealTimers();
    resetTransport();
  }
});
