/**
 * Estimated time left while a video is being made.
 *
 * `estimated_ms` of the build view is the spoken length of the whole video. A real first
 * run of a one minute Korean video took about 4 min 28 s, so making takes this many
 * milliseconds per millisecond of video. A scene made again costs its share of that.
 */
export const BUILD_MS_PER_VIDEO_MS = 268_000 / 60_000;

/** Seconds are shown in steps of this many seconds below a minute. */
const SECOND_STEP = 10;

export type BuildEtaInput = {
  /** `build.estimated_ms`; 0 when the server has no estimate. */
  estimatedMs: number;
  sceneCount: number;
  /** Scenes whose clip is not fresh when making starts. */
  scenesToBuild: number;
  /** Milliseconds since the job started; `null` while it has not started. */
  elapsedMs: number | null;
};

export type BuildEta =
  | { kind: 'none' }
  | { kind: 'overdue' }
  | { kind: 'seconds'; value: number }
  | { kind: 'minutes'; value: number };

/** The whole making time expected for this run, or 0 when there is nothing to base it on. */
export function expectedBuildMs({ estimatedMs, sceneCount, scenesToBuild }: Omit<BuildEtaInput, 'elapsedMs'>): number {
  if (!(estimatedMs > 0) || sceneCount <= 0 || scenesToBuild <= 0) return 0;
  const share = Math.min(1, scenesToBuild / sceneCount);
  return estimatedMs * BUILD_MS_PER_VIDEO_MS * share;
}

/** What to say about the time left: nothing without an estimate, a rounded time, or a wait phrase once it is past. */
export function buildEta(input: BuildEtaInput): BuildEta {
  const expected = expectedBuildMs(input);
  if (expected === 0 || input.elapsedMs === null) return { kind: 'none' };
  const remaining = expected - Math.max(0, input.elapsedMs);
  if (remaining <= 0) return { kind: 'overdue' };
  if (remaining < 60_000) {
    return { kind: 'seconds', value: Math.ceil(remaining / 1000 / SECOND_STEP) * SECOND_STEP };
  }
  return { kind: 'minutes', value: Math.round(remaining / 60_000) };
}

/** The locale key and values for an estimate, or null when nothing is shown. */
export function buildEtaText(eta: BuildEta): { key: string; values?: { count: number } } | null {
  switch (eta.kind) {
    case 'none':
      return null;
    case 'overdue':
      return { key: 'edit.status.etaOverdue' };
    case 'seconds':
      return { key: 'edit.status.etaSeconds', values: { count: eta.value } };
    case 'minutes':
      return { key: 'edit.status.etaMinutes', values: { count: eta.value } };
  }
}

/** The time a make is expected to take before it starts, from the same estimate the progress window counts down. */
export function makeTimeEta(input: Omit<BuildEtaInput, 'elapsedMs'>): BuildEta {
  return buildEta({ ...input, elapsedMs: 0 });
}

/** The locale key for the make time told before the make, or null without an estimate. */
export function makeTimeText(eta: BuildEta): { key: string; values: { count: number } } | null {
  switch (eta.kind) {
    case 'seconds':
      return { key: 'edit.confirm.makeTimeSeconds', values: { count: eta.value } };
    case 'minutes':
      return { key: 'edit.confirm.makeTimeMinutes', values: { count: eta.value } };
    default:
      return null;
  }
}
