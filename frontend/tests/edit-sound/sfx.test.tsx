import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { renderEdit } from './support';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(cleanup);

test('test_9_the_sound_effect_window_keeps_its_height_and_every_choice', async () => {
  await renderEdit();
  fireEvent.click(screen.getByRole('button', { name: '효과음' }));
  const picker = await screen.findByRole('dialog', {
    name: '효과음 추가',
    description: '효과음은 요청할 때만 AI가 장면마다 두 개까지 더해요.',
  });
  const list = within(picker).getByRole('region', { name: '효과음 목록' });
  expect(list.closest('.scroll-pane')?.className).toContain('max-h-72');
  const names = Array.from(list.querySelectorAll('button')).map((button) => button.textContent);
  expect(names).toEqual(['팝 추가', '휙 추가', '딩 추가', '딸깍 추가', '반짝 추가', '쿵 추가', '짜잔 추가', '보잉 추가', '휙휙 추가', '삐 추가', '차임 추가', '휘익 추가']);
});

test('test_9_a_scene_effect_is_checked_in_its_scene_form', async () => {
  await renderEdit();
  fireEvent.click(screen.getByRole('button', { name: '효과음' }));
  const picker = await screen.findByRole('dialog', { name: '효과음 추가' });
  fireEvent.click(within(picker).getByRole('button', { name: '팝 추가' }));
  fireEvent.click(await screen.findByRole('button', { name: '효과음' }));
  expect(await screen.findByRole('button', { name: '팝 지우기' })).toBeTruthy();
});
