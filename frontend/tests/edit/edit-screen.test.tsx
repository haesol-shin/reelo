import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HistoryButtons } from '@/app/shell/history-buttons';
import { PlaceholderComposer } from '@/app/shell/composer';
import { ShellViewProvider } from '@/app/shell/shell-view';
import { createMockEditApi, stageRecord, type Job } from '@/features/edit/api';
import { EditChatHistory } from '@/features/edit/chat-history';
import { EditProvider, useEdit } from '@/features/edit/edit-context';
import { EditNoticeToast } from '@/features/edit/edit-notice';
import { EditScreen } from '@/features/edit/edit-screen';
import { EditNextAction } from '@/features/edit/next-action';
import { clearSceneConfirmRequest, requestSceneConfirm } from '@/features/edit/scene-confirm-request';
import { StillBuild } from '@/features/edit/still-build';
import { EditTopBarStatus } from '@/features/edit/top-bar-status';
import { LocaleProvider } from '@/shared/lib/i18n/locale';

import { makeView } from './fixtures';

afterEach(() => {
  cleanup();
  clearSceneConfirmRequest();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

const view = makeView();

function wrap(children: ReactNode, api = createMockEditApi(view), language: 'ko' | 'en' = 'ko') {
  return render(
    <LocaleProvider language={language} setLanguage={() => undefined}>
      <EditProvider active videoId="v_test" api={api}>
        <HistoryButtons view="edit" />
        {children}
      </EditProvider>
    </LocaleProvider>,
  );
}

async function renderScreen() {
  wrap(<EditScreen />);
  await screen.findByRole('heading', { name: '장면 1' });
  return document.querySelector<HTMLElement>('[data-slot="scene-column"]') as HTMLElement;
}

/** The window closes when the harness button outside it is pressed; the chip opens it again. */
async function progressWindow(): Promise<HTMLElement> {
  const chip = await screen.findByRole('button', { name: /영상 만드는 중/ }, { timeout: 5000 });
  if (screen.queryByRole('dialog', { name: '영상을 만들고 있어요' }) === null) fireEvent.click(chip);
  return screen.findByRole('dialog', { name: '영상을 만들고 있어요' });
}

function EditActions() {
  const edit = useEdit();
  return (
    <>
      <EditNextAction />
      {edit.confirmedForOutput && edit.video !== null ? (
        <button onClick={() => {
          const revision = edit.video?.revision;
          if (revision === undefined) return;
          void edit.generateVideo(revision).finally(edit.acknowledgeOutput);
        }}>확인 후 생성</button>
      ) : null}
      <EditTopBarStatus onShowResult={() => undefined} />
      <StillBuild edit={edit} />
    </>
  );
}

function openComposer(api = createMockEditApi(view), children?: ReactNode, language: 'ko' | 'en' = 'ko') {
  return wrap(
    <ShellViewProvider value="edit">
      <div className="flex h-96 flex-col">
        <EditChatHistory />
        <PlaceholderComposer label="편집 요청" placeholder="편집 요청" sendLabel="보내기" />
      </div>
      {children}
    </ShellViewProvider>,
    api,
    language,
  );
}

async function startVideo(label = '영상 만들기') {
  const action = await screen.findByRole('button', { name: label });
  await waitFor(() => expect((action as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(action);
  fireEvent.click(
    within(screen.getByRole('dialog', { name: '장면 확인' })).getByRole('button', {
      name: label,
    }),
  );
}

test('test_10a_the_scene_check_names_the_scenes_that_have_no_picture', async () => {
  wrap(<EditActions />);
  const action = await screen.findByRole('button', { name: '영상 만들기' });
  await waitFor(() => expect((action as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(action);
  const dialog = screen.getByRole('dialog', { name: '장면 확인' });
  expect(within(dialog).getByText('그림이 없는 장면 2개(장면 2, 3)는 만드는 동안 그려요.')).toBeTruthy();
});

test('test_fx21_the_scene_check_marks_the_scenes_without_a_picture_in_the_list', async () => {
  wrap(<EditActions />);
  const action = await screen.findByRole('button', { name: '영상 만들기' });
  await waitFor(() => expect((action as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(action);
  const rows = within(screen.getByRole('dialog', { name: '장면 확인' })).getAllByRole('listitem');
  expect(rows.map((row) => row.textContent?.includes('그림 없음'))).toEqual([false, true, true]);
});

test('test_fx21_the_scene_check_tells_how_long_making_takes_before_it_starts', async () => {
  const first = makeView();
  first.build.estimated_ms = 60_000;
  wrap(<EditActions />, createMockEditApi(first));
  const action = await screen.findByRole('button', { name: '영상 만들기' });
  await waitFor(() => expect((action as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(action);
  const dialog = screen.getByRole('dialog', { name: '장면 확인' });
  expect(within(dialog).getByText('만드는 데 약 4분 걸려요.')).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: '영상 만들기' })).toBeTruthy();
});

test('test_fx21_a_remake_is_named_for_what_it_redoes_and_uses_the_remake_estimate', async () => {
  const made = makeView();
  made.build.estimated_ms = 60_000;
  const [firstId] = made.video.scene_order;
  made.build.scenes[firstId].clip = { ...made.build.scenes[firstId].clip, state: 'fresh' };
  wrap(<EditActions />, createMockEditApi(made));
  const action = await screen.findByRole('button', { name: '바뀐 장면 다시 만들기' });
  expect(screen.queryByRole('button', { name: '영상 만들기' })).toBeNull();
  await waitFor(() => expect((action as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(action);
  const dialog = screen.getByRole('dialog', { name: '장면 확인' });
  expect(within(dialog).getByText('바뀐 장면 2개만 다시 만들어요. 나머지는 그대로 두어요.')).toBeTruthy();
  expect(within(dialog).getByText('만드는 데 약 3분 걸려요.')).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: '바뀐 장면 다시 만들기' })).toBeTruthy();
});

test('test_10a_the_edit_screen_lists_the_scene_cards', async () => {
  const column = await renderScreen();
  expect(column.querySelectorAll('[data-slot="scene-card"]')).toHaveLength(3);
  expect(column.querySelector('[data-slot="scene-still"]')).not.toBeNull();
  expect(screen.getByRole('heading', { name: '미리보기' })).toBeTruthy();
  expect(screen.getAllByText('첫 줄').length).toBeGreaterThan(0);
});

function positionField() {
  return screen.getByRole<HTMLButtonElement>('combobox', { name: '위치' });
}

async function choosePosition(name: string) {
  fireEvent.click(positionField());
  const option = await screen.findByRole('option', { name });
  fireEvent.pointerDown(option);
  fireEvent.pointerUp(option);
  fireEvent.mouseUp(option);
  fireEvent.click(option);
}

test('test_23_the_position_menu_shows_nine_places_and_undoes', async () => {
  await renderScreen();
  expect(positionField().textContent).toContain('가운데 아래');
  fireEvent.click(positionField());
  expect(await screen.findAllByRole('option')).toHaveLength(9);
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

  await choosePosition('왼쪽 위');
  await waitFor(() => expect(positionField().textContent).toContain('왼쪽 위'));
  await waitFor(() => expect((screen.getByRole('button', { name: '되돌리기' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
  await waitFor(() => expect(positionField().textContent).toContain('가운데 아래'));
});

test('test_fx8_a_failed_change_is_the_first_line_of_the_body_not_the_head_row', async () => {
  const api = createMockEditApi(view);
  api.change = async () => {
    throw new Error('refused');
  };
  wrap(<EditScreen />, api);
  await screen.findByRole('heading', { name: '장면 1' });
  const head = screen.getByRole('tab', { name: '영상 전체' }).closest('.tabs__head') as HTMLElement;
  await choosePosition('왼쪽 위');

  const notice = await screen.findByText('변경을 처리하지 못했어요.');
  expect(screen.getByRole('region', { name: '장면 설정' }).contains(notice)).toBe(true);
  expect(head.contains(notice)).toBe(false);
});

test('test_fx8_a_preview_that_finished_with_a_caption_fallback_shows_the_servers_message_once', async () => {
  const scriptView = makeView();
  scriptView.video.stage = 'script_confirmed';
  const api = createMockEditApi(scriptView);
  const readJob = api.readJob.bind(api);
  api.readJob = async (id) => {
    const job = await readJob(id);
    return job.state === 'succeeded'
      ? { ...job, result: { ...job.result, caption_notices: ['상자를 그리지 못해 기본 모양으로 내보냈어요'] } }
      : job;
  };
  wrap(
    <>
      <EditActions />
      <EditNoticeToast />
    </>,
    api,
  );
  await startVideo();

  expect(await screen.findByText('상자를 그리지 못해 기본 모양으로 내보냈어요', undefined, { timeout: 6000 })).toBeTruthy();
  expect(screen.getAllByText('상자를 그리지 못해 기본 모양으로 내보냈어요')).toHaveLength(1);
});

test('test_23_undo_applies_only_once', async () => {
  await renderScreen();
  const undo = screen.getByRole('button', { name: '되돌리기' }) as HTMLButtonElement;
  expect(undo.disabled).toBe(true);
  await choosePosition('왼쪽 위');
  await waitFor(() => expect(undo.disabled).toBe(false));
  fireEvent.click(undo);
  await waitFor(() => expect(undo.disabled).toBe(true));
  expect(positionField().textContent).toContain('가운데 아래');
});

test('test_23_a_current_scene_change_does_not_leave_an_unseen_dot', async () => {
  const column = await renderScreen();
  await choosePosition('왼쪽 위');
  await waitFor(() => expect(column.querySelectorAll('[data-slot="scene-unseen"]')).toHaveLength(0));
});

test('test_23_the_position_change_keeps_the_last_picture_until_the_new_one_exists', async () => {
  await renderScreen();
  const caption = document.querySelector('[data-slot="preview-caption"]');
  expect(caption?.textContent).toBe('첫 줄');
  expect(screen.getByRole('img', { name: '장면 1 정지 그림, 훅' }).contains(caption)).toBe(false);
  await choosePosition('왼쪽 위');
  await waitFor(() => expect(screen.getByRole('img', { name: '장면 1 정지 그림, 훅' }).getAttribute('data-state')).toBe('stale'));
  const picture = screen.getByRole('img', { name: '장면 1 정지 그림, 훅' });
  expect(picture.querySelector('[data-slot="preview-still"]')).not.toBeNull();
  expect(screen.getByText('바뀐 점이 있어요.', { selector: '[data-slot="preview-stale"]' })).toBeTruthy();
  expect(screen.queryByText('장면 그림이 아직 없어요.')).toBeNull();
  expect(document.querySelector('[data-slot="scene-column"] [data-slot="scene-still"][data-state="stale"]')).not.toBeNull();
});

test('test_23_a_changed_scene_draws_its_picture_again_without_locking_the_edit', async () => {
  // The edit step opens with previews on entry; the same call draws a changed scene again.
  render(
    <LocaleProvider language="ko" setLanguage={() => undefined}>
      <EditProvider active previewOnEntry videoId="v_test" api={createMockEditApi(view)}>
        <HistoryButtons view="edit" />
        <EditScreen />
      </EditProvider>
    </LocaleProvider>,
  );
  await screen.findByRole('heading', { name: '장면 1' });
  await choosePosition('왼쪽 위');
  const picture = () => screen.getByRole('img', { name: '장면 1 정지 그림, 훅' });
  await waitFor(() => expect(picture().getAttribute('data-state')).toBe('stale'));
  const wait = await screen.findByText('바뀐 그림을 그리는 중이에요.');
  expect(wait.closest('[data-slot="preview-wait"]')?.querySelector('.spinner')).not.toBeNull();
  expect(screen.queryByText('방금 바뀜')).toBeNull();
  // The thumbnail of the scene being drawn wears the busy card mark.
  const busyCard = () => document.querySelector(
    '[data-slot="scene-column"] [data-slot="scene-card"][data-scene-id="s_0scene1000000000000000000"] [data-busy]',
  );
  expect(busyCard()?.textContent).toContain('다시 그리는 중');
  // A second change while the picture is drawn is taken, not dropped.
  await choosePosition('오른쪽 위');
  await waitFor(() => expect(picture().getAttribute('data-state')).toBe('fresh'), { timeout: 8000 });
  expect(await screen.findByText('방금 바뀜', { selector: '[data-slot="preview-redrawn"]' })).toBeTruthy();
  expect(busyCard()).toBeNull();
  expect(screen.queryByText('바뀐 그림을 그리는 중이에요.')).toBeNull();
  expect(screen.queryByText('장면 그림이 아직 없어요.')).toBeNull();
});

test('test_10a_the_english_edit_screen_names_its_jump_control_in_english', async () => {
  wrap(<EditScreen />, createMockEditApi(view), 'en');
  await screen.findByRole('heading', { name: 'Scene 1' });

  const scenes = screen.getByRole('region', { name: 'Scenes' });
  for (const [name, value] of Object.entries({ scrollHeight: 1000, clientHeight: 400, scrollTop: 0 })) {
    Object.defineProperty(scenes, name, { configurable: true, value });
  }
  fireEvent.scroll(scenes);
  expect(within(scenes.parentElement as HTMLElement).getByRole('button', { name: 'Go to the bottom' })).toBeTruthy();
});

test('test_23_adding_a_scene_asks_for_the_server_rebuild_scope', async () => {
  const api = createMockEditApi(view);
  const first = wrap(<EditScreen />, api);
  await screen.findByRole('heading', { name: '장면 1' });
  const column = document.querySelector<HTMLElement>('[data-slot="scene-column"]')!;
  fireEvent.click(within(column).getByRole('button', { name: '선택한 장면 복제' }));
  const dialog = await screen.findByRole('dialog', { name: '장면을 복제할까요?' });
  expect(within(dialog).getByText('다시 만들 범위')).toBeTruthy();
  expect(dialog.querySelector('[data-slot="text-compare"]')).not.toBeNull();
  expect(within(dialog).getByText('장면 1 복제본을 지금 장면 뒤에 넣어요.')).toBeTruthy();
  expect(dialog.querySelector('[data-slot="rebuild-scope"]')?.textContent).toContain('2. 훅');
  expect(dialog.textContent).not.toMatch(/\bs_[0-9a-z]{6,}/u);
  await waitFor(() => expect(dialog.querySelector('[data-slot="preview-after"]')).not.toBeNull());
  const previewImage = dialog.querySelector<HTMLImageElement>('img[data-slot="preview-after"]');
  expect(previewImage?.src.startsWith('data:image/png')).toBe(true);
  const apply = within(dialog).getByRole('button', { name: '적용' });
  expect(apply).toHaveProperty('disabled', true);
  fireEvent.load(previewImage!);
  fireEvent.click(apply);
  await waitFor(() => expect(column.querySelectorAll('[data-slot="scene-card"]')).toHaveLength(4));
  expect(await screen.findByRole('heading', { name: '장면 2' })).toBeTruthy();
  first.unmount();
  wrap(<EditScreen />, api);
  expect(await screen.findByRole('heading', { name: '장면 2' })).toBeTruthy();
});

test.each(['image', 'job'] as const)('test_23_a_failed_%s_cannot_bypass_change_comparison', async (failure) => {
  const api = createMockEditApi(view);
  const originalPreview = api.previewChange.bind(api);
  if (failure === 'job') {
    api.previewChange = async (id) => ({ ...await originalPreview(id), state: 'failed', result: null });
  }
  wrap(<EditScreen />, api);
  await screen.findByRole('heading', { name: '장면 1' });
  const column = document.querySelector<HTMLElement>('[data-slot="scene-column"]')!;
  fireEvent.click(within(column).getByRole('button', { name: '선택한 장면 복제' }));
  const dialog = await screen.findByRole('dialog', { name: '장면을 복제할까요?' });
  if (failure === 'image') {
    const image = await waitFor(() => {
      const node = dialog.querySelector('[data-slot="preview-after"]');
      expect(node).not.toBeNull();
      return node!;
    });
    fireEvent.error(image);
  }
  await within(dialog).findByText('미리보기를 만들지 못했어요.');
  expect(within(dialog).getByRole('button', { name: '적용' })).toHaveProperty('disabled', true);
  fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(column.querySelectorAll('[data-slot="scene-card"]')).toHaveLength(3);
});

test('test_23_the_order_warning_precedes_even_an_auto_applied_server_change', async () => {
  const api = createMockEditApi(view);
  const originalChange = api.change.bind(api);
  const savedOrders: string[][] = [];
  api.change = async (id, body) => {
    for (const op of body.ops) if (op.op === 'reorder') savedOrders.push(op.order);
    return originalChange(id, body);
  };
  wrap(<EditScreen />, api);
  await screen.findByRole('heading', { name: '장면 1' });
  // The scene column is where the edit step reorders; the first card is dropped on the second.
  const grip = document.querySelector<HTMLElement>('[data-slot="scene-column"] [data-slot="edit-scene-grip"]')!;
  const nextTick = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 20); }));
  grip.focus();
  fireEvent.keyDown(grip, { code: 'Space', key: ' ' });
  await nextTick();
  fireEvent.keyDown(document, { code: 'ArrowDown', key: 'ArrowDown' });
  await nextTick();
  fireEvent.keyDown(document, { code: 'Space', key: ' ' });
  await nextTick();
  const dialog = await screen.findByRole('dialog', { name: '장면 순서를 바꿀까요?' });
  expect(within(dialog).getByText('장면 흐름이 끊길 수 있어요. 순서를 한 번 더 확인해 주세요.')).toBeTruthy();
  expect(savedOrders).toEqual([]);
  fireEvent.click(within(dialog).getByRole('button', { name: '적용' }));
  await waitFor(() => expect(savedOrders).toEqual([[view.video.scene_order[1], view.video.scene_order[0], view.video.scene_order[2]]]));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('test_26_the_edit_scene_panel_has_no_add_line_control', async () => {
  await renderScreen();
  expect(screen.queryByRole('button', { name: '대사 줄 추가' })).toBeNull();
  expect(document.querySelector('[data-slot="line-draft"]')).toBeNull();
});

test('test_23_deleting_a_scene_asks_first_and_can_be_kept', async () => {
  const column = await renderScreen();
  fireEvent.click(screen.getAllByRole('button', { name: '장면 1 삭제' })[0] as HTMLElement);
  const dialog = await screen.findByRole('dialog', { name: '장면을 삭제할까요?' });
  fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '장면을 삭제할까요?' })).toBeNull());
  expect(column.querySelectorAll('[data-slot="scene-card"]')).toHaveLength(3);

  fireEvent.click(screen.getAllByRole('button', { name: '장면 1 삭제' })[0] as HTMLElement);
  const second = await screen.findByRole('dialog', { name: '장면을 삭제할까요?' });
  expect(within(second).getByText('삭제될 장면')).toBeTruthy();
  fireEvent.click(within(second).getByRole('button', { name: '적용' }));
  await waitFor(() => expect(column.querySelectorAll('[data-slot="scene-card"]')).toHaveLength(2));
});

test('test_10a_the_preview_advances_the_last_line_and_stops_at_the_end', async () => {
  await renderScreen();
  const preview = within(document.querySelector('[data-slot="preview"]') as HTMLElement);
  expect(preview.getAllByText('첫 줄')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '재생' }));
  expect(await preview.findByText('둘째 줄', {}, { timeout: 2500 })).toBeTruthy();
  expect(preview.queryByText('첫 줄')).toBeNull();
  await waitFor(() => expect(screen.getByRole('button', { name: '재생' })).toBeTruthy(), {
    timeout: 3500,
  });
});

test('test_10a_the_scene_picture_build_modal_blocks_and_only_cancels', async () => {
  const scriptView = makeView();
  scriptView.video.stage = 'script_confirmed';
  wrap(<><EditScreen /><EditNextAction /></>, createMockEditApi(scriptView));
  await startVideo();
  const stills = await screen.findByRole('dialog', { name: '장면 그림을 만들고 있어요' });
  expect(within(stills).getByRole('button', { name: '만들기 멈추기' })).toBeTruthy();
  expect(within(stills).queryByRole('button', { name: '닫기' })).toBeNull();
  expect(document.querySelectorAll('[data-slot="scene-column"] [data-busy]')).toHaveLength(3);
  expect(await within(stills).findByText('1 / 3')).toBeTruthy();
  fireEvent.click(within(stills).getByRole('button', { name: '만들기 멈추기' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '장면 그림을 만들고 있어요' })).toBeNull());
});

test('test_10a_script_confirmed_previews_and_waits_for_output_confirmation_to_generate', async () => {
  const scriptView = makeView();
  scriptView.video.stage = 'script_confirmed';
  wrap(
    <LocaleProvider language="ko" setLanguage={() => undefined}>
      <EditProvider active videoId="v_test" api={createMockEditApi(scriptView)}>
        <EditActions />
      </EditProvider>
    </LocaleProvider>,
  );
  await startVideo();
  expect(await screen.findByRole('dialog', { name: '장면 그림을 만들고 있어요' })).toBeTruthy();
  expect(await within(screen.getByRole('dialog', { name: '장면 그림을 만들고 있어요' })).findByText('1 / 3')).toBeTruthy();
  const confirmed = await screen.findByRole('button', { name: '확인 후 생성' });
  expect(await screen.findByRole('dialog', { name: '영상을 만들고 있어요' })).toBeTruthy();
  fireEvent.click(confirmed);
  expect(await screen.findByRole('button', { name: /^영상 만드는 중 1\/3/u }, { timeout: 6000 })).toBeTruthy();
  expect(screen.queryByRole('dialog', { name: '장면 그림을 만들고 있어요' })).toBeNull();
});

test('test_10a_a_comparison_preview_is_not_resumed_as_scene_picture_work', async () => {
  const scriptView = makeView();
  scriptView.video.stage = 'script_confirmed';
  const api = createMockEditApi(scriptView);
  const originalLoad = api.load.bind(api);
  api.load = async (videoId) => {
    const view = await originalLoad(videoId);
    view.open_jobs = ['j_compare'];
    return view;
  };
  api.readJob = async () => ({
    id: 'j_compare',
    kind: 'preview',
    state: 'running',
    stages: [],
    checkpoints: [],
  } as unknown as Job);
  const calls: string[] = [];
  api.confirmScenes = async () => {
    calls.push('confirm');
    return scriptView.video;
  };
  api.generate = async () => {
    calls.push('generate');
    return {} as Job;
  };
  wrap(
    <LocaleProvider language="ko" setLanguage={() => undefined}>
      <EditProvider active videoId="v_test" api={api}>
        <EditActions />
      </EditProvider>
    </LocaleProvider>,
  );
  await screen.findByRole('button', { name: '영상 만들기' });
  await new Promise((resolve) => setTimeout(resolve, 700));
  expect(calls).toEqual([]);
});

test('test_10a_the_progress_window_has_no_stop_control', async () => {
  const api = createMockEditApi(view);
  const originalGenerate = api.generate.bind(api);
  api.generate = async (id, revision) => {
    const job = await originalGenerate(id, revision);
    const started = { ...job, stages: [stageRecord('clip', 'running')] };
    api.readJob = async () => started;
    return started;
  };
  wrap(<EditActions />, api);
  await startVideo();
  fireEvent.click(await screen.findByRole('button', { name: '확인 후 생성' }));
  const status = await screen.findByRole('button', { name: /영상 만드는 중/ }, { timeout: 5000 });
  const dialog = await progressWindow();
  expect(status.textContent).toContain('0/3');
  await waitFor(() => {
    const scenes = dialog.querySelectorAll('[data-slot="progress-scene"]');
    expect([...scenes].map((scene) => scene.getAttribute('data-state'))).toEqual(['running', 'waiting', 'waiting']);
  });
  expect(within(dialog).getAllByRole('button')).toHaveLength(1);
  expect(within(dialog).getByRole('button', { name: /닫기/ })).toBeTruthy();
});

test('test_fx12_the_progress_window_shows_the_time_left_from_the_build_estimate', async () => {
  const measured = makeView();
  measured.build.estimated_ms = 60_000;
  const api = createMockEditApi(measured);
  const originalGenerate = api.generate.bind(api);
  api.generate = async (id, revision) => {
    const job = await originalGenerate(id, revision);
    const started = { ...job, stages: [stageRecord('clip', 'running')] };
    api.readJob = async () => started;
    return started;
  };
  wrap(<EditActions />, api);
  await startVideo();
  fireEvent.click(await screen.findByRole('button', { name: '확인 후 생성' }));
  const dialog = await progressWindow();
  expect(await within(dialog).findByText(/^남은 시간 약 \d+(분|초)$/u)).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '영상을 만들고 있어요' })).toBeNull());
  expect(screen.getByRole('button', { name: /^영상 만드는 중 0\/3 · 약 \d+(분|초)$/u })).toBeTruthy();
});

test('test_fx13_a_one_scene_remake_counts_only_that_scene_in_the_chip_and_window', async () => {
  const remake = makeView();
  const [first, changed, last] = remake.video.scene_order;
  const cached = remake.build.scenes[first].still;
  remake.build.scenes[first].clip = cached;
  remake.build.scenes[last].clip = cached;
  const api = createMockEditApi(remake);
  const generate = api.generate.bind(api);
  let checked = 0;
  api.generate = async (...args) => {
    const job = await generate(...args);
    const progress = () => ({
      ...job,
      stages: [stageRecord('clip', 'running')],
      progress: { ...job.progress, stage: 'clip' as const, done: checked, total: remake.video.scene_order.length },
    });
    api.readJob = async () => progress();
    return progress();
  };
  wrap(<EditActions />, api);
  await startVideo('바뀐 장면 다시 만들기');
  const dialog = await screen.findByRole('dialog', { name: '영상을 만들고 있어요' });
  expect(within(dialog).getByText('0/1')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '확인 후 생성' }));
  checked = 1;
  const live = await progressWindow();
  await waitFor(() => {
    expect(within(live).getByText(/장면 2 ·/u).closest('[data-slot="progress-scene"]')?.getAttribute('data-state')).toBe('running');
  }, { timeout: 5000 });
  expect(within(live).getAllByText('그대로 두었어요')).toHaveLength(remake.video.scene_order.length - 1);
  expect(screen.getByRole('button', { name: '영상 만드는 중 0/1' })).toBeTruthy();
  checked = remake.video.scene_order.indexOf(changed) + 1;
  expect(await within(live).findByText('1/1')).toBeTruthy();
  expect(screen.getByRole('button', { name: '영상 만드는 중 1/1' })).toBeTruthy();
}, 15_000);

test('test_10a_the_top_bar_stop_works_while_the_progress_window_is_open', async () => {
  wrap(<EditActions />);
  await startVideo();
  fireEvent.click(await screen.findByRole('button', { name: '확인 후 생성' }));
  const status = await screen.findByRole('button', { name: /영상 만드는 중/ }, { timeout: 5000 });
  fireEvent.click(status);
  const dialog = await screen.findByRole('dialog', { name: '영상을 만들고 있어요' });
  expect(dialog).toBeTruthy();
  const stop = screen.getByRole('button', { name: /만들기 멈추기/ });
  fireEvent.click(stop);
  await waitFor(() => expect(screen.getByRole('button', { name: '영상 만들기' })).toBeTruthy());
});

test('test_23_the_sfx_picker_uses_catalog_references', async () => {
  await renderScreen();
  fireEvent.click(screen.getByRole('button', { name: '효과음' }));
  const picker = await screen.findByRole('dialog', { name: '효과음 추가' });
  fireEvent.click(within(picker).getByRole('button', { name: '팝' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '효과음 추가' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: '효과음' }));
  const second = await screen.findByRole('dialog', { name: '효과음 추가' });
  fireEvent.click(within(second).getByRole('button', { name: '휙' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '효과음 추가' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: '효과음' }));
  const third = await screen.findByRole('dialog', { name: '효과음 추가' });
  expect((within(third).getByRole('button', { name: '딩' }) as HTMLButtonElement).disabled).toBe(true);
});

test('test_26_a_line_has_one_caption_box_and_the_voice_follows_it', async () => {
  const api = createMockEditApi(view);
  wrap(<EditScreen />, api);
  await screen.findByRole('heading', { name: '장면 1' });
  fireEvent.click(screen.getByRole('button', { name: '대사 1 수정' }));
  const display = screen.getByRole('textbox', { name: '화면 글 1' }) as HTMLTextAreaElement;
  expect(screen.queryByRole('textbox', { name: /말할 글/ })).toBeNull();
  fireEvent.change(display, { target: { value: '고친 첫 줄' } });
  fireEvent.click(within(display.closest('[data-slot="line-editor"]') as HTMLElement).getByRole('button', { name: '줄 저장' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '되돌리기' })).toHaveProperty('disabled', false));
  const saved = (await api.load('v_test')).video.scenes[view.video.scene_order[0] ?? '']?.lines[0];
  expect(saved?.display_text).toBe('고친 첫 줄');
  expect(saved?.speech_text).toBe('고친 첫 줄');
});

test('test_10a_the_edit_composer_targets_a_scene_and_sends', async () => {
  openComposer();
  await screen.findByRole('textbox', { name: '편집 요청' });
  const target = screen.getAllByText('장면 1')[0];
  expect(target).toBeTruthy();
  const input = screen.getByRole('textbox', { name: '편집 요청' }) as HTMLTextAreaElement;
  expect(input.disabled).toBe(false);
  expect(input.placeholder).toMatch(/무엇을 바꿀까요/u);
  fireEvent.change(input, { target: { value: '신나는 BGM 만들어 줘' } });
  fireEvent.click(screen.getByRole('button', { name: '보내기' }));
  expect(await screen.findByText('이 장면에서는 대사 글, 말투, 배경, 표정, 위치, 옆 인물, 소품, 말풍선을 바꿀 수 있어요. 예: 「대사를 더 짧게 줄여줘」「왕을 옆에 세워 줘」「물음표 띄워 줘」', {}, { timeout: 3000 })).toBeTruthy();
  expect(screen.getByText('신나는 BGM 만들어 줘')).toBeTruthy();
});

test.each([
  { language: 'ko', stopName: '요청 멈추기', cancellation: '요청을 멈췄어요.', waiting: '요청을 반영하는 중이에요.' },
  { language: 'en', stopName: 'Stop the request', cancellation: 'The request was stopped.', waiting: 'Applying your request.' },
] as const)('test_10a_a_chat_request_can_be_stopped_in_$language_and_keeps_the_composer_open', async ({
  language, stopName, cancellation, waiting,
}) => {
  openComposer(undefined, undefined, language);
  await screen.findByRole('textbox', { name: '편집 요청' });
  const input = screen.getByRole('textbox', { name: '편집 요청' });
  fireEvent.change(input, { target: { value: '이 장면을 더 짧게' } });
  const send = screen.getByRole('button', { name: '보내기' }) as HTMLButtonElement;
  await waitFor(() => expect(send.disabled).toBe(false));
  fireEvent.click(send);
  const stop = await screen.findByRole('button', { name: stopName });
  const status = await screen.findByText(waiting);
  expect(status.querySelector('.spinner')).toBeTruthy();
  expect(status.closest('li')?.previousElementSibling?.textContent).toContain('이 장면을 더 짧게');
  expect((input as HTMLTextAreaElement).disabled).toBe(false);
  fireEvent.click(stop);
  await waitFor(() => expect(screen.getByRole('button', { name: '보내기' })).toBeTruthy());
  expect((screen.getByRole('textbox', { name: '편집 요청' }) as HTMLTextAreaElement).disabled).toBe(false);
  expect(await screen.findByText(cancellation)).toBeTruthy();
  expect(screen.queryByText(waiting)).toBeNull();
});

test('test_10a_a_message_sent_while_chat_waits_runs_after_it', async () => {
  openComposer();
  await screen.findAllByText('장면 1');
  const input = screen.getByRole('textbox', { name: '편집 요청' }) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: '첫 요청' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByRole('button', { name: '요청 멈추기' });
  fireEvent.change(input, { target: { value: '둘째 요청' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(await screen.findByText('둘째 요청')).toBeTruthy();
  await waitFor(() => expect(screen.getAllByText('이 장면에서는 대사 글, 말투, 배경, 표정, 위치, 옆 인물, 소품, 말풍선을 바꿀 수 있어요. 예: 「대사를 더 짧게 줄여줘」「왕을 옆에 세워 줘」「물음표 띄워 줘」').length).toBeGreaterThanOrEqual(2), { timeout: 5000 });
  expect((screen.getByRole('textbox', { name: '편집 요청' }) as HTMLTextAreaElement).disabled).toBe(false);
});

test('test_10a_stopping_a_later_post_cancels_that_job_and_discards_only_the_waiting_requests', async () => {
  const api = createMockEditApi(view);
  const originalSend = api.sendMessage.bind(api);
  const originalCancel = api.cancelJob.bind(api);
  const sent: string[] = [];
  const cancelled: string[] = [];
  let releaseSecond!: () => void;
  const secondResponse = new Promise<void>((resolve) => { releaseSecond = resolve; });
  let secondJob: Job | undefined;
  api.sendMessage = async (videoId, body) => {
    sent.push(body.text);
    const job = await originalSend(videoId, body);
    if (body.text !== '둘째 요청') return job;
    secondJob = job;
    await secondResponse;
    return job;
  };
  api.cancelJob = async (id) => {
    cancelled.push(id);
    const job = await originalCancel(id);
    return { ...job, state: 'cancelling' };
  };

  openComposer(api);
  await screen.findAllByText('장면 1');
  const input = screen.getByRole('textbox', { name: '편집 요청' });
  const send = (message: string) => {
    fireEvent.change(input, { target: { value: message } });
    fireEvent.keyDown(input, { key: 'Enter' });
  };
  send('첫 요청');
  await screen.findByRole('button', { name: '요청 멈추기' });
  send('둘째 요청');
  await waitFor(() => expect(secondJob).toBeDefined());
  send('버릴 요청');
  expect(screen.getByText('요청을 반영하는 중이에요.').closest('li')?.previousElementSibling?.textContent)
    .toContain('둘째 요청');
  fireEvent.click(screen.getByRole('button', { name: '요청 멈추기' }));
  expect(await screen.findByText('대기 중이던 요청은 보내지 않았어요.')).toBeTruthy();
  expect(cancelled).toEqual([]);
  expect(input).toHaveProperty('disabled', false);
  releaseSecond();

  expect(await screen.findByText('요청을 멈췄어요.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '요청 멈추기' })).toBeNull();
  expect(cancelled).toEqual([secondJob!.id]);
  send('멈춘 뒤 새 요청');
  await waitFor(() => expect(screen.getAllByText('이 장면에서는 대사 글, 말투, 배경, 표정, 위치, 옆 인물, 소품, 말풍선을 바꿀 수 있어요. 예: 「대사를 더 짧게 줄여줘」「왕을 옆에 세워 줘」「물음표 띄워 줘」')).toHaveLength(2));
  expect(sent).toEqual(['첫 요청', '둘째 요청', '멈춘 뒤 새 요청']);
});

test('test_10a_scene_chat_uses_the_change_and_reports_unsupported_parts_of_the_same_result', async () => {
  const api = createMockEditApi(view);
  const originalSend = api.sendMessage.bind(api);
  let target: string | null = null;
  api.sendMessage = async (videoId, body) => {
    target = body.target.scene_id;
    const job = await originalSend(videoId, body);
    const plan = await api.change(videoId, {
      base_revision: body.base_revision,
      source: 'direct',
      target: body.target,
      ops: [{ op: 'set', path: `/scenes/${target}/beat_label`, value: '새 진행 제목', origin: 'user' }],
    });
    return { ...job, state: 'succeeded', result: {
      change_id: plan.id,
      unsupported: ['영상 언어는 장면 대화에서 바꿀 수 없어요. 첫 화면에서 영상 언어를 선택해 주세요.'],
    } };
  };
  openComposer(api);
  await screen.findAllByText('장면 1');
  fireEvent.change(screen.getByRole('textbox', { name: '편집 요청' }), { target: { value: '진행 제목과 영상 언어를 바꿔 주세요.' } });
  fireEvent.click(screen.getByRole('button', { name: '보내기' }));

  expect(await screen.findByText('장면을 바꿨어요.')).toBeTruthy();
  expect(await screen.findByText(/첫 화면에서 영상 언어를 선택해 주세요/u)).toBeTruthy();
  expect(screen.queryByRole('button', { name: '요청 멈추기' })).toBeNull();
  expect(target).toBe(view.video.scene_order[0]);
});

test.each(['적용', '취소'])('test_10a_queued_chat_waits_for_the_first_proposal_to_be_decided_with_%s', async (decision) => {
  const api = createMockEditApi(view);
  const originalSend = api.sendMessage.bind(api);
  const firstResult = new Map<string, Job>();
  const sentRevisions: number[] = [];
  const originalRead = api.readJob.bind(api);
  api.sendMessage = async (videoId, body) => {
    const job = await originalSend(videoId, body);
    sentRevisions.push(body.base_revision);
    if (sentRevisions.length === 1) {
      const plan = await api.change(videoId, {
        base_revision: body.base_revision,
        source: 'direct',
        target: body.target,
        ops: [{ op: 'remove_scene', scene_id: view.video.scene_order[2] }],
      });
      firstResult.set(job.id, { ...job, state: 'succeeded', result: { change_id: plan.id } });
    }
    return job;
  };
  api.readJob = async (id) => firstResult.get(id) ?? originalRead(id);
  openComposer(api, <EditScreen />);
  await screen.findByRole('heading', { name: '장면 1' });
  const input = screen.getByRole('textbox', { name: '편집 요청' });
  fireEvent.change(input, { target: { value: '마지막 장면 삭제' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByRole('button', { name: '요청 멈추기' });
  fireEvent.change(input, { target: { value: '두 번째 요청' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  const dialog = await screen.findByRole('dialog', { name: '장면을 삭제할까요?' }, { timeout: 5000 });
  expect(sentRevisions).toEqual([view.video.revision]);
  fireEvent.click(within(dialog).getByRole('button', { name: decision }));
  await screen.findByText('이 장면에서는 대사 글, 말투, 배경, 표정, 위치, 옆 인물, 소품, 말풍선을 바꿀 수 있어요. 예: 「대사를 더 짧게 줄여줘」「왕을 옆에 세워 줘」「물음표 띄워 줘」', {}, { timeout: 5000 });
  expect(sentRevisions).toEqual([view.video.revision, view.video.revision + (decision === '적용' ? 1 : 0)]);
});

test('test_10a_a_stale_chat_change_is_neither_proposed_nor_reported_as_applied', async () => {
  const api = createMockEditApi(view);
  const originalSend = api.sendMessage.bind(api);
  const originalReadChange = api.readChange.bind(api);
  api.readChange = async (id) => ({ ...await originalReadChange(id), status: 'stale' });
  api.sendMessage = async (videoId, body) => {
    const job = await originalSend(videoId, body);
    const plan = await api.change(videoId, {
      base_revision: body.base_revision,
      source: 'direct',
      target: body.target,
      ops: [{ op: 'remove_scene', scene_id: view.video.scene_order[2] }],
    });
    return { ...job, state: 'succeeded', result: { change_id: plan.id } };
  };
  openComposer(api, <EditScreen />);
  await screen.findByRole('heading', { name: '장면 1' });
  const input = screen.getByRole('textbox', { name: '편집 요청' });
  fireEvent.change(input, { target: { value: '마지막 장면 삭제' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByText('다른 편집이 먼저 저장됐어요. 바꿀 내용을 다시 요청해 주세요.');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('장면을 바꿨어요.')).toBeNull();
  expect(screen.queryByText('확인할 변경이 있어요.')).toBeNull();
});

test('test_23_a_field_edit_survives_reopening', async () => {
  const api = createMockEditApi(view);
  const first = wrap(<EditScreen />, api);
  await screen.findByRole('heading', { name: '장면 1' });
  await choosePosition('왼쪽 위');
  await waitFor(() => expect(positionField().textContent).toContain('왼쪽 위'));
  first.unmount();
  cleanup();
  wrap(<EditScreen />, api);
  await screen.findByRole('heading', { name: '장면 1' });
  await waitFor(() => expect(positionField().textContent).toContain('왼쪽 위'));
});

test('test_10a_the_make_button_keeps_one_look_while_the_edit_session_loads', async () => {
  const api = createMockEditApi(view);
  const load = api.load.bind(api);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  api.load = async (...args) => {
    await gate;
    return load(...args);
  };
  wrap(<EditNextAction />, api);

  const action = screen.getByRole('button', { name: '영상 만들기' }) as HTMLButtonElement;
  expect(action.disabled).toBe(false);
  fireEvent.click(action);
  expect(screen.queryByRole('dialog', { name: '장면 확인' })).toBeNull();

  release();
  await waitFor(() => expect(action.getAttribute('aria-busy')).toBeNull());
  expect(action.disabled).toBe(false);
  fireEvent.click(action);
  expect(await screen.findByRole('dialog', { name: '장면 확인' })).toBeTruthy();
});

test('test_10a_a_confirmed_script_opens_the_scene_check_once_the_scenes_load', async () => {
  requestSceneConfirm('v_test');
  wrap(<EditNextAction />);

  const dialog = await screen.findByRole('dialog', { name: '장면 확인' });
  fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '장면 확인' })).toBeNull());
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(screen.queryByRole('dialog', { name: '장면 확인' })).toBeNull();
});

test('test_fx13_the_scene_check_waits_for_an_open_change_review_to_close', async () => {
  wrap(<><EditScreen /><EditNextAction /></>);
  await screen.findByRole('heading', { name: '장면 1' });
  fireEvent.click(screen.getAllByRole('button', { name: '장면 1 삭제' })[0]);
  const review = await screen.findByRole('dialog', { name: '장면을 삭제할까요?' });
  act(() => requestSceneConfirm('v_test'));
  expect(within(review).getByText('삭제될 장면')).toBeTruthy();
  expect(document.querySelector('[data-slot="scene-confirm"]')).toBeNull();
  fireEvent.click(within(review).getByRole('button', { name: '취소' }));
  expect(await screen.findByRole('dialog', { name: '장면 확인' })).toBeTruthy();
});

test('test_fx13_confirming_ready_scenes_opens_progress_before_the_request_finishes', async () => {
  const ready = makeView();
  ready.video.stage = 'script_confirmed';
  const still = ready.build.scenes[ready.video.scene_order[0]].still;
  for (const id of ready.video.scene_order) ready.build.scenes[id].still = still;
  const api = createMockEditApi(ready);
  const confirm = api.confirmScenes.bind(api);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  api.confirmScenes = async (...args) => {
    await gate;
    return confirm(...args);
  };
  wrap(<EditActions />, api);
  await startVideo();
  const progress = await screen.findByRole('dialog', { name: '영상을 만들고 있어요' });
  expect(screen.queryByRole('dialog', { name: '장면 그림을 만들고 있어요' })).toBeNull();
  expect(screen.queryByRole('dialog', { name: '장면 확인' })).toBeNull();
  fireEvent.click(within(progress).getByRole('button', { name: '닫기' }));
  release();
  fireEvent.click(await screen.findByRole('button', { name: '확인 후 생성' }));
  expect(await screen.findByRole('button', { name: /만들기 멈추기/u })).toBeTruthy();
  expect(screen.queryByRole('dialog', { name: '영상을 만들고 있어요' })).toBeNull();
});

test('test_10a_a_scene_check_asked_for_another_video_stays_closed', async () => {
  requestSceneConfirm('v_other');
  wrap(<EditNextAction />);

  await waitFor(() => expect((screen.getByRole('button', { name: '영상 만들기' }) as HTMLButtonElement).getAttribute('aria-busy')).toBeNull());
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(screen.queryByRole('dialog', { name: '장면 확인' })).toBeNull();
});

test('test_10a_stopping_the_video_says_so_in_the_conversation', async () => {
  wrap(<><EditActions /><EditChatHistory /></>);
  await startVideo();
  fireEvent.click(await screen.findByRole('button', { name: '확인 후 생성' }));
  fireEvent.click(await screen.findByRole('button', { name: /만들기 멈추기/ }, { timeout: 5000 }));

  expect(await screen.findByText('영상 만들기를 멈췄어요.')).toBeTruthy();
  expect(screen.getAllByText('영상 만들기를 멈췄어요.')).toHaveLength(1);
});

function SettingsProbe() {
  const edit = useEdit();
  return (
    <button onClick={() => edit.applySettings([{ path: '/settings/audio/bgm/enabled', value: false }])}>
      소리 바꾸기
    </button>
  );
}

test('test_ed2_an_audio_only_change_marks_no_scene_and_opens_no_scene_review', async () => {
  const column = await renderScreenWith(<SettingsProbe />);
  fireEvent.click(screen.getByRole('button', { name: '소리 바꾸기' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '되돌리기' })).toHaveProperty('disabled', false));
  expect(column.querySelectorAll('[data-slot="scene-unseen"]')).toHaveLength(0);
  expect(screen.queryByRole('dialog', { name: '장면을 바꿀까요?' })).toBeNull();
});

async function renderScreenWith(extra: ReactNode) {
  wrap(<><EditScreen />{extra}</>);
  await screen.findByRole('heading', { name: '장면 1' });
  return document.querySelector<HTMLElement>('[data-slot="scene-column"]') as HTMLElement;
}

test('test_ed2_an_audio_change_keeps_every_made_picture', async () => {
  const api = createMockEditApi(view);
  const first = view.video.scene_order[0] ?? '';
  const before = await api.load('v_test');
  expect(before.build.scenes[first]?.still.state).toBe('fresh');
  await api.change('v_test', {
    base_revision: before.video.revision,
    source: 'direct',
    target: { scene_id: null, pointer: null },
    ops: [{ op: 'set', path: '/settings/audio/voice', value: { id: 'supertonic_m1', revision: 'r' }, origin: 'user' }],
  });
  const after = await api.load('v_test');
  expect(after.video.revision).toBe(before.video.revision + 1);
  expect(after.build.scenes[first]?.still.state).toBe('fresh');
  expect(after.build.scenes[first]?.still.artifact).not.toBeNull();
});

test('test_ed2_a_scene_change_drops_only_that_scenes_picture', async () => {
  const api = createMockEditApi(view);
  const [first = '', second = ''] = view.video.scene_order;
  const before = await api.load('v_test');
  await api.change('v_test', {
    base_revision: before.video.revision,
    source: 'direct',
    target: { scene_id: second, pointer: null },
    ops: [{ op: 'set', path: `/scenes/${second}/visual/background_id`, value: 'bg_stars', origin: 'user' }],
  });
  const after = await api.load('v_test');
  expect(after.build.scenes[first]?.still.state).toBe('fresh');
  expect(after.build.scenes[second]?.still.state).toBe('missing');
});

test('test_ed2_chat_changes_the_expression_by_the_name_the_list_shows', async () => {
  const api = createMockEditApi(view);
  const first = view.video.scene_order[0] ?? '';
  const before = await api.load('v_test');
  const job = await api.sendMessage('v_test', {
    base_revision: before.video.revision,
    text: '표정을 놀란 얼굴로 바꿔 줘',
    target: { scene_id: first, pointer: null },
  });
  await api.readJob(job.id);
  const done = await api.readJob(job.id);
  expect(done.state).toBe('succeeded');
  expect((done.result as { change_id: string | null }).change_id).not.toBeNull();
  const after = await api.load('v_test');
  expect(after.video.scenes[first]?.visual?.characters[0]?.expression_id).toBe('expr_surprised');
});

test('test_ed2_chat_with_no_listed_value_still_says_nothing_to_change', async () => {
  const api = createMockEditApi(view);
  const first = view.video.scene_order[0] ?? '';
  const before = await api.load('v_test');
  const job = await api.sendMessage('v_test', {
    base_revision: before.video.revision,
    text: '이 장면을 더 짧게',
    target: { scene_id: first, pointer: null },
  });
  await api.readJob(job.id);
  const done = await api.readJob(job.id);
  expect((done.result as { change_id: string | null }).change_id).toBeNull();
});

test('test_ed2_the_progress_window_opens_by_itself_when_making_starts_and_the_chip_reopens_it', async () => {
  wrap(<EditActions />);
  await startVideo();
  fireEvent.click(await screen.findByRole('button', { name: '확인 후 생성' }));
  const dialog = await progressWindow();
  fireEvent.click(within(dialog).getByRole('button', { name: /닫기/ }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '영상을 만들고 있어요' })).toBeNull());
  fireEvent.click(await screen.findByRole('button', { name: /영상 만드는 중/ }));
  expect(await screen.findByRole('dialog', { name: '영상을 만들고 있어요' })).toBeTruthy();
});

test('test_ed2_a_finished_video_chip_window_offers_the_result_card_again', async () => {
  const onShowResult = vi.fn();
  wrap(
    <>
      <EditNextAction />
      <EditActionsWith onShowResult={onShowResult} />
    </>,
  );
  await startVideo();
  fireEvent.click(await screen.findByRole('button', { name: '확인 후 생성' }));
  const chip = await screen.findByRole('button', { name: '영상이 완성됐어요' }, { timeout: 12000 });
  fireEvent.click(chip);
  const dialog = await screen.findByRole('dialog', { name: '영상을 다 만들었어요' });
  fireEvent.click(within(dialog).getByRole('button', { name: '완성된 영상 보기' }));
  expect(onShowResult).toHaveBeenCalledTimes(1);
}, 20000);

function EditActionsWith({ onShowResult }: { onShowResult: () => void }) {
  const edit = useEdit();
  return (
    <>
      {edit.confirmedForOutput && edit.video !== null ? (
        <button onClick={() => {
          const revision = edit.video?.revision;
          if (revision === undefined) return;
          void edit.generateVideo(revision).finally(edit.acknowledgeOutput);
        }}>확인 후 생성</button>
      ) : null}
      <EditTopBarStatus onShowResult={onShowResult} />
    </>
  );
}

test('test_fx26_a_chat_request_sent_before_a_reload_keeps_its_wait_sign_and_its_result', async () => {
  const api = createMockEditApi(view);
  const job = await api.sendMessage(view.video.id, {
    base_revision: view.video.revision,
    text: '이 장면을 더 짧게',
    target: { scene_id: null, pointer: null },
  });
  const originalLoad = api.load.bind(api);
  api.load = async (videoId) => {
    const loaded = await originalLoad(videoId);
    loaded.open_jobs = [job.id];
    return loaded;
  };
  openComposer(api);
  expect(await screen.findByText('요청을 반영하는 중이에요.')).toBeTruthy();
  expect(await screen.findByText(
    '이 장면에서는 대사 글, 말투, 배경, 표정, 위치, 옆 인물, 소품, 말풍선을 바꿀 수 있어요. 예: 「대사를 더 짧게 줄여줘」「왕을 옆에 세워 줘」「물음표 띄워 줘」',
    {},
    { timeout: 3000 },
  )).toBeTruthy();
  expect(screen.queryByText('요청을 반영하는 중이에요.')).toBeNull();
});

test('test_fx26_a_chat_request_that_cannot_be_picked_up_says_it_stopped', async () => {
  const api = createMockEditApi(view);
  const job = await api.sendMessage(view.video.id, {
    base_revision: view.video.revision,
    text: '이 장면을 더 짧게',
    target: { scene_id: null, pointer: null },
  });
  const originalLoad = api.load.bind(api);
  api.load = async (videoId) => {
    const loaded = await originalLoad(videoId);
    loaded.open_jobs = [job.id];
    return loaded;
  };
  api.readJob = async () => ({ ...job, state: 'failed' });
  openComposer(api);
  expect(await screen.findByText('요청이 중단됐어요. 다시 보내 주세요.')).toBeTruthy();
  expect(screen.queryByText('요청을 반영하는 중이에요.')).toBeNull();
});
