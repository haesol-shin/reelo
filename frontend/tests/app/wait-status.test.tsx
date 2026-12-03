import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { LocaleProvider } from '@/shared/lib/i18n/locale';
import { elapsedSeconds, WaitStatus } from '@/shared/lib/wait-status';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('a wait shows no seconds before 3 s and whole seconds from then on', () => {
  expect(elapsedSeconds(2999)).toBeNull();
  expect(elapsedSeconds(3000)).toBe(3);
  expect(elapsedSeconds(12_900)).toBe(12);
});

test('the wait counts the seconds since it appeared in the language of the screen', () => {
  const view = (language: 'ko' | 'en') => (
    <LocaleProvider language={language} setLanguage={() => undefined}>
      <WaitStatus>Working</WaitStatus>
    </LocaleProvider>
  );
  const { rerender } = render(view('ko'));
  const wait = screen.getByRole('status');
  expect(wait.textContent).toBe('Working');

  act(() => { vi.advanceTimersByTime(2000); });
  expect(wait.textContent).toBe('Working');
  act(() => { vi.advanceTimersByTime(1000); });
  expect(wait.textContent).toBe('Working 3초째');
  act(() => { vi.advanceTimersByTime(7000); });
  expect(wait.textContent).toBe('Working 10초째');

  rerender(view('en'));
  expect(screen.getByRole('status').textContent).toBe('Working 10 s');
  expect(screen.getByRole('status').querySelector('.spinner')).toBeTruthy();
});
