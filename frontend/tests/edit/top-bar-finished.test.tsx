import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';

import { EditPrepareProvider } from '@/app/shell/edit-prepare';
import { TopBar } from '@/app/shell/top-bar';
import { createMockEditApi } from '@/features/edit/api';
import { EditProvider, useEdit } from '@/features/edit/edit-context';
import { LocaleProvider } from '@/shared/lib/i18n/locale';

import { makeView } from './fixtures';

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

const SCENE = 's_0scene1000000000000000000';
const LINE = 'l_0line10000000000000000000';

/** The export step starts the job after the scenes are confirmed; this stands in for it, and for a line edit. */
function Actions() {
  const edit = useEdit();
  return (
    <>
      {edit.confirmedForOutput && edit.video !== null ? (
        <button
          onClick={() => {
            void edit.generateVideo(edit.video?.revision ?? 0).finally(edit.acknowledgeOutput);
          }}
        >
          start
        </button>
      ) : null}
      <button onClick={() => edit.applyLine(SCENE, LINE, '고친 첫 줄', '고친 첫 줄')}>edit line</button>
    </>
  );
}

test('a finished video keeps the save actions in the top bar until something changes', async () => {
  render(
    <LocaleProvider language="ko" setLanguage={() => undefined}>
      <EditProvider active videoId="v_test" api={createMockEditApi(makeView())}>
        <EditPrepareProvider active>
          <TopBar view="edit" videoId="v_test" onStage={() => undefined} />
        </EditPrepareProvider>
        <Actions />
      </EditProvider>
    </LocaleProvider>,
  );

  const make = await screen.findByRole('button', { name: '영상 만들기' });
  await waitFor(() => expect((make as HTMLButtonElement).disabled).toBe(false));
  expect(screen.queryByRole('button', { name: 'mp4 내려받기' })).toBeNull();
  fireEvent.click(make);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '영상 만들기' }));
  fireEvent.click(await screen.findByRole('button', { name: 'start' }));

  const save = await screen.findByRole('button', { name: 'mp4 내려받기' }, { timeout: 10_000 });
  expect((save as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole('button', { name: '자막 내려받기' }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.queryByRole('button', { name: '영상 만들기' })).toBeNull();

  // The window says the video is done, not that it is being made, and every scene of this first run was made.
  // The harness button outside the window closed it, so the finished chip opens it again.
  if (screen.queryByRole('dialog', { name: '영상을 다 만들었어요', hidden: true }) === null) {
    fireEvent.click(await screen.findByRole('button', { name: '영상이 완성됐어요' }));
  }
  const progress = await screen.findByRole('dialog', { name: '영상을 다 만들었어요', hidden: true });
  expect(within(progress).getByText('영상을 다 만들었어요')).toBeTruthy();
  expect(within(progress).getByText('장면이 모두 준비됐어요')).toBeTruthy();
  expect(within(progress).queryByText('영상 만드는 중')).toBeNull();
  expect(within(progress).queryByText('그대로 두었어요')).toBeNull();
  fireEvent.click(within(progress).getByRole('button', { name: '닫기', hidden: true }));

  fireEvent.click(screen.getByRole('button', { name: 'edit line' }));
  const again = await screen.findByRole('button', { name: '바뀐 장면 다시 만들기' });
  expect(screen.queryByRole('button', { name: 'mp4 내려받기' })).toBeNull();

  // A run after one scene changed makes that scene and says the others were kept.
  await waitFor(() => expect((again as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(again);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '바뀐 장면 다시 만들기' }));
  fireEvent.click(await screen.findByRole('button', { name: 'start' }));
  await screen.findByRole('button', { name: 'mp4 내려받기' }, { timeout: 10_000 });
  if (screen.queryByRole('dialog', { name: '영상을 다 만들었어요', hidden: true }) === null) {
    fireEvent.click(await screen.findByRole('button', { name: '영상이 완성됐어요' }));
  }
  const second = await screen.findByRole('dialog', { name: '영상을 다 만들었어요', hidden: true });
  expect(within(second).getAllByText('그대로 두었어요')).toHaveLength(2);
  expect(within(second).getAllByText('완료')).toHaveLength(1);
}, 30_000);
