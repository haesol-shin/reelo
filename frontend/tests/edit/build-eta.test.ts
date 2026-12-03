import { expect, test } from 'vitest';

import { BUILD_MS_PER_VIDEO_MS, buildEta, buildEtaText, expectedBuildMs, makeTimeEta, makeTimeText } from '@/features/edit/build-eta';

const MINUTE = 60_000;
const first = { estimatedMs: MINUTE, sceneCount: 6, scenesToBuild: 6 };

test('the first run of a one minute video is expected to take about 4 min 28 s', () => {
  expect(expectedBuildMs(first)).toBeCloseTo(268_000, -2);
  expect(BUILD_MS_PER_VIDEO_MS).toBeGreaterThan(4);
});

test('a one scene rebuild is expected to take a share of the first run', () => {
  const rebuild = expectedBuildMs({ ...first, scenesToBuild: 1 });
  expect(rebuild).toBeGreaterThan(30_000);
  expect(rebuild).toBeLessThan(60_000);
});

test('the time left is the expected time minus the time passed, rounded to minutes', () => {
  expect(buildEta({ ...first, elapsedMs: 0 })).toEqual({ kind: 'minutes', value: 4 });
  expect(buildEta({ ...first, elapsedMs: 60_000 })).toEqual({ kind: 'minutes', value: 3 });
});

test('below a minute the time left is shown in seconds, rounded up to ten', () => {
  const eta = buildEta({ ...first, elapsedMs: 268_000 - 34_000 });
  expect(eta).toEqual({ kind: 'seconds', value: 40 });
});

test('past the estimate it shows the wait phrase, never a negative time', () => {
  expect(buildEta({ ...first, elapsedMs: 10 * MINUTE })).toEqual({ kind: 'overdue' });
});

test('it shows nothing without an estimate, a start time, or scenes to make', () => {
  expect(buildEta({ ...first, estimatedMs: 0, elapsedMs: 0 })).toEqual({ kind: 'none' });
  expect(buildEta({ ...first, elapsedMs: null })).toEqual({ kind: 'none' });
  expect(buildEta({ ...first, scenesToBuild: 0, elapsedMs: 0 })).toEqual({ kind: 'none' });
  expect(buildEta({ ...first, sceneCount: 0, elapsedMs: 0 })).toEqual({ kind: 'none' });
});

test('a clock set before the start does not add time', () => {
  expect(buildEta({ ...first, elapsedMs: -5_000 })).toEqual(buildEta({ ...first, elapsedMs: 0 }));
});

test('the text keys match the kind', () => {
  expect(buildEtaText({ kind: 'none' })).toBeNull();
  expect(buildEtaText({ kind: 'overdue' })).toEqual({ key: 'edit.status.etaOverdue' });
  expect(buildEtaText({ kind: 'seconds', value: 40 })).toEqual({ key: 'edit.status.etaSeconds', values: { count: 40 } });
  expect(buildEtaText({ kind: 'minutes', value: 3 })).toEqual({ key: 'edit.status.etaMinutes', values: { count: 3 } });
});

test('test_fx21_the_make_time_told_first_is_the_estimate_the_window_starts_from', () => {
  expect(makeTimeEta(first)).toEqual(buildEta({ ...first, elapsedMs: 0 }));
  expect(makeTimeText(makeTimeEta(first))).toEqual({ key: 'edit.confirm.makeTimeMinutes', values: { count: 4 } });
  expect(makeTimeText(makeTimeEta({ ...first, scenesToBuild: 1, sceneCount: 20 }))).toEqual({
    key: 'edit.confirm.makeTimeSeconds',
    values: { count: 20 },
  });
  expect(makeTimeText(makeTimeEta({ ...first, estimatedMs: 0 }))).toBeNull();
});
