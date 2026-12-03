import { expect, test } from 'vitest';

import type { Job } from '@/features/edit/api';
import { buildStage, previewProgress } from '@/features/edit/build-stage';
import { jobFailureKey } from '@/shared/lib/job-error';

function job(stages: [string, 'running' | 'done'][], progress: { stage: string | null; done: number; total: number }): Job {
  return {
    stages: stages.map(([stage, state]) => ({ stage, state, started_ms: 1, ended_ms: null, cache_hits: 0, rebuilt_scene_ids: [] })),
    progress: { ...progress, waiting_on: null },
    error: null,
  } as unknown as Job;
}

test('the make names the stage that is running and counts it when the server does', () => {
  expect(buildStage(job([['tts', 'running']], { stage: 'tts', done: 3, total: 8 })))
    .toEqual({ name: 'voice', counts: { done: 3, total: 8 } });
  expect(buildStage(job([['tts', 'done'], ['align', 'running']], { stage: 'align', done: 1, total: 8 })))
    .toEqual({ name: 'captions', counts: { done: 1, total: 8 } });
  expect(buildStage(job([['clip', 'running']], { stage: 'clip', done: 2, total: 8 })))
    .toEqual({ name: 'clips', counts: { done: 2, total: 8 } });
});

test('a stage without its own count shows its name and not the count of the stage before', () => {
  expect(buildStage(job([['align', 'done'], ['layer', 'running']], { stage: 'align', done: 8, total: 8 })))
    .toEqual({ name: 'scenes', counts: null });
  expect(buildStage(job([['mix', 'running']], { stage: 'clip', done: 8, total: 8 })))
    .toEqual({ name: 'sound', counts: null });
  expect(buildStage(job([], { stage: null, done: 0, total: 0 }))).toBeNull();
  expect(buildStage(null)).toBeNull();
});

test('the scene preview counts the scene data first and the pictures after it', () => {
  expect(previewProgress(job([['llm_scene_data', 'running']], { stage: 'llm_scene_data', done: 3, total: 8 }), 8))
    .toEqual({ stage: 'choosing', done: 3, total: 8 });
  expect(previewProgress(job([['llm_scene_data', 'running']], { stage: null, done: 0, total: 0 }), 8))
    .toEqual({ stage: 'choosing', done: 0, total: 8 });
  expect(previewProgress(job([['llm_scene_data', 'done'], ['layer', 'running']], { stage: 'llm_scene_data', done: 8, total: 8 }), 8))
    .toEqual({ stage: 'drawing', done: 0, total: 8 });
  expect(previewProgress(job([['llm_scene_data', 'done'], ['still', 'running']], { stage: 'still', done: 5, total: 8 }), 8))
    .toEqual({ stage: 'drawing', done: 5, total: 8 });
  expect(previewProgress(job([['still', 'done']], { stage: 'still', done: 8, total: 8 }), 8))
    .toEqual({ stage: 'drawing', done: 8, total: 8 });
  expect(previewProgress(null, 8)).toEqual({ stage: 'drawing', done: 0, total: 8 });
});

test('a failed job says why by its error code and keeps the caller sentence without one', () => {
  expect(jobFailureKey({ error: { code: 'llm_timeout' } } as unknown as Job, 'edit.error.videoStart')).toBe('errors.job.llm_timeout');
  expect(jobFailureKey({ error: { code: 'llm_auth' } } as unknown as Job, 'edit.error.videoStart')).toBe('errors.job.llm_auth');
  expect(jobFailureKey({ error: null } as unknown as Job, 'edit.error.videoStart')).toBe('edit.error.videoStart');
});
