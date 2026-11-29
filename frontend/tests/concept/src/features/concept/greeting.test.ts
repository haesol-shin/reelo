import { expect, test } from 'vitest';

import { createMockConceptApi } from '@/features/concept/api';
import { conceptGreeting } from '@/features/concept/greeting';
import type { Settings } from '@/features/concept/types';
import { translate } from '@/shared/lib/i18n/catalog';

function t(key: string, vars?: Record<string, string | number>): string {
  return translate('ko', key, vars);
}

async function settings(): Promise<Settings> {
  const api = createMockConceptApi();
  const document = await api.create({ topic: '합성 주제', language: 'ko', duration: 30 });
  return document.settings;
}

test('test_5_the_first_reply_distinguishes_picks_from_unchanged_values', async () => {
  const value = await settings();
  expect(conceptGreeting(value, t)).toBe([
    '이야기 방식은 딱 3가지만으로 골랐어요.',
    '길이는 30초, 장면은 5개로 했어요.',
    '그림체와 캐릭터는 그대로 두었어요.',
    '바꾸고 싶은 것만 말하거나 눌러 주세요.',
  ].join(' '));
});

test('test_5_the_first_reply_names_values_the_draft_picked', async () => {
  const value = await settings();
  value.format.story_structure = 'hypothetical';
  value.format.card_id = 'what_if';
  value.origins['/format/story_structure'] = 'llm';
  value.origins['/format/card_id'] = 'llm';
  value.origins['/visual/art_style'] = 'llm';
  value.origins['/visual/character'] = 'llm';
  expect(conceptGreeting(value, t)).toBe([
    '이야기 방식은 만약 ~라면?으로 골랐어요.',
    '길이는 30초, 장면은 5개로 했어요.',
    '그림체는 픽셀로 골랐어요.',
    '캐릭터는 기본 몸으로 골랐어요.',
    '바꾸고 싶은 것만 말하거나 눌러 주세요.',
  ].join(' '));
});

test('test_5_the_first_reply_identifies_an_unchanged_character', async () => {
  const value = await settings();
  value.origins['/visual/art_style'] = 'user';
  expect(conceptGreeting(value, t)).toContain('그림체는 픽셀로 골랐어요.');
  expect(conceptGreeting(value, t)).toContain('캐릭터는 그대로 두었어요.');
});

test('test_5_the_story_line_names_the_type_the_screen_shows_now', async () => {
  const opening = await settings();
  const current = structuredClone(opening);
  current.format.story_structure = 'hypothetical';
  current.format.card_id = 'what_if';

  const greeting = conceptGreeting(opening, t, current);

  expect(greeting).toContain('이야기 방식은 만약 ~라면?으로 골랐어요.');
  expect(greeting).not.toContain('딱 3가지만');
  expect(greeting).toContain('길이는');
});

test('test_5_a_video_started_from_saved_settings_says_so_once_and_names_the_saved_style', async () => {
  const api = createMockConceptApi();
  const base = (await api.create({ topic: '저장 기준', language: 'ko', duration: 30 })).settings;
  const flat = api.catalogValue().styles.find((item) => item.ref.id === 'flat')?.ref;
  if (flat === undefined) throw new Error('The mock catalog has no flat style');
  const { audio, caption, extra_instructions, format, locks, motion, visual } = base;
  const saved = {
    audio,
    caption: {
      font_id: caption.font_id,
      highlight: caption.highlight,
      mode: caption.mode,
      position: caption.position,
      typing_sound: caption.typing_sound,
    },
    extra_instructions,
    format,
    locks,
    motion,
    visual: { ...visual, art_style: flat },
  };
  const opened = (await createMockConceptApi().create({ topic: '다음 영상', language: 'ko', duration: 30, saved })).settings;
  expect(opened.visual.art_style.id).toBe('flat');
  expect(opened.origins['/visual/art_style']).toBe('preset');

  const reply = conceptGreeting(opened, t);
  expect(reply.split('저장해 둔 설정을 적용했어요.')).toHaveLength(2);
  expect(reply).toContain('그림체는 플랫으로 골랐어요.');
  // A video with no saved settings never claims them.
  expect(conceptGreeting(base, t)).not.toContain('저장해 둔 설정');
});

test('test_5_a_style_the_locale_has_no_name_for_shows_the_name_of_its_card', async () => {
  const value = await settings();
  value.origins['/visual/art_style'] = 'user';
  expect(conceptGreeting(value, t, value, '손그림')).toContain('그림체는 손그림으로 골랐어요.');
});
