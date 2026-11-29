import { expect, test } from 'vitest';

import { createSyntheticDocument } from '@/features/script/fixture';
import { mockBeat } from '@/shared/api/mock/story';

const ORDER = ['hook', 'first', 'second', 'third', 'recap'];

test('mock scene roles open on the hook, close on the recap and keep the structure order at any scene count', () => {
  for (const count of [2, 5, 8, 11]) {
    const ids = Array.from({ length: count }, (_, index) => mockBeat(index, count).id);
    expect(ids[0]).toBe('hook');
    expect(ids.at(-1)).toBe('recap');
    expect(ids.filter((id) => id === 'hook')).toHaveLength(1);
    expect(ids.filter((id) => id === 'recap')).toHaveLength(1);
    const ranks = ids.map((id) => ORDER.indexOf(id));
    expect(ranks).toEqual([...ranks].sort((left, right) => left - right));
  }
  expect(Array.from({ length: 8 }, (_, index) => mockBeat(index, 8).label)).toEqual([
    '훅', '첫 번째', '첫 번째', '두 번째', '두 번째', '세 번째', '세 번째', '한 줄 요약',
  ]);
});

test('the mock script names its five scenes with the roles the server uses', () => {
  const document = createSyntheticDocument('ko');
  expect(document.scene_order.map((id) => document.scenes[id]?.beat_label)).toEqual([
    '훅', '첫 번째', '두 번째', '세 번째', '한 줄 요약',
  ]);
});
