import type { Job } from './api';

type JobStage = NonNullable<Job['progress']['stage']>;

/** The steps of a make, as the progress window names them. */
export type BuildStageName = 'voice' | 'captions' | 'scenes' | 'clips' | 'sound';

const BUILD_STAGES: Partial<Record<JobStage, BuildStageName>> = {
  tts: 'voice',
  align: 'captions',
  layer: 'scenes',
  still: 'scenes',
  clip: 'clips',
  mix: 'sound',
  assemble: 'sound',
  srt: 'sound',
};

export interface BuildStage {
  name: BuildStageName;
  /** The scenes done in this step, or null while the server has no count for it. */
  counts: { done: number; total: number } | null;
}

/** The stage a job is in: its open stage record, else the stage of its last count. */
function currentStage(job: Job): JobStage | null {
  for (let index = job.stages.length - 1; index >= 0; index -= 1) {
    if (job.stages[index].state === 'running') return job.stages[index].stage;
  }
  return job.progress.stage;
}

/** The step a running make is in, with its per-scene count when the server reports one. */
export function buildStage(job: Job | null): BuildStage | null {
  if (job === null) return null;
  const stage = currentStage(job);
  const name = stage === null ? undefined : BUILD_STAGES[stage];
  if (stage === null || name === undefined) return null;
  const { progress } = job;
  return {
    name,
    counts: progress.stage === stage && progress.total > 0 ? { done: progress.done, total: progress.total } : null,
  };
}

/** The two parts of a scene preview: choosing what each scene shows, then drawing it. */
export type PreviewStageName = 'choosing' | 'drawing';

export interface PreviewProgress {
  stage: PreviewStageName;
  done: number;
  total: number;
}

/**
 * The count of a scene preview. The scene data of the missing scenes is asked one scene at a
 * time before any picture is drawn, so that count leads and the picture count follows it.
 */
export function previewProgress(job: Job | null, sceneCount: number): PreviewProgress {
  if (job === null) return { stage: 'drawing', done: 0, total: sceneCount };
  const { progress } = job;
  if (job.stages.some((record) => record.stage === 'llm_scene_data' && record.state === 'running')) {
    return progress.stage === 'llm_scene_data' && progress.total > 0
      ? { stage: 'choosing', done: progress.done, total: progress.total }
      : { stage: 'choosing', done: 0, total: sceneCount };
  }
  if (progress.stage === 'still' && progress.total > 0) {
    return { stage: 'drawing', done: progress.done, total: progress.total };
  }
  if (job.stages.some((record) => record.stage === 'still' && record.state === 'done')) {
    return { stage: 'drawing', done: sceneCount, total: sceneCount };
  }
  return { stage: 'drawing', done: 0, total: sceneCount };
}
