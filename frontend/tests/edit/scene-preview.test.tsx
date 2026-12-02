import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { LocaleProvider } from '@/shared/lib/i18n/locale';
import { EMPTY_EDIT_VALUE } from '@/features/edit/edit-context';
import type { Scene } from '@/features/edit/model';
import { ScenePreview } from '@/features/edit/scene-preview';

afterEach(cleanup);

const SCENE: Scene = {
  id: 's_0scene1000000000000000000',
  beat_id: 'hook',
  beat_label: 'Hook',
  lines: [
    {
      id: 'l_0line10000000000000000000',
      display_text: 'Hello world',
      speech_text: 'Hello world',
      speaker: 'narrator',
      highlight: [],
    },
  ],
  visual: {
    background_id: 'bg_village',
    characters: [{ anchor: 'center', expression_id: 'expr_happy', pose_id: 'pose_idle', motion: 'none' }],
    elements: [],
    sfx: [],
    transition_in: 'cut',
  },
} as unknown as Scene;

test('test_scene_preview_duration_has_no_hangul_in_english', () => {
  render(
    <LocaleProvider language="en" setLanguage={() => undefined}>
      <ScenePreview
        collapsed={false}
        edit={{
          ...EMPTY_EDIT_VALUE,
          selectedId: SCENE.id,
          selectedScene: SCENE,
        }}
      />
    </LocaleProvider>,
  );

  expect(screen.getByText(/About 0:\d{2}/)).toBeTruthy();
  expect(document.body.textContent ?? '').not.toMatch(/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/);
});
