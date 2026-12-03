import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { lineEntityId, sceneEntityId } from '@/features/script/fixture';
import { ScriptScreen } from '@/features/script/script-screen';
import { openServerScript } from '@/features/script/server-script';
import { confirmScript, deleteScene, ensureScript, getScriptSnapshot, resetScriptSessions, syncScriptSettings } from '@/features/script/store';
import { pairSession } from '@/shared/api/client';
import type { components } from '@/shared/api/generated/openapi';
import { LocaleProvider } from '@/shared/lib/i18n/locale';

import { DRAFT_JOB_PATH, DRAFT_VIDEO, DRAFT_VIDEO_PATH, draftJob, shellRoutes, stubApi, type Answer } from '../support/api';
import { renderApp, sendSentence } from '../support/render';
import { makeView } from './fixtures';

const CHANGE_ID = 'c_00000000000000000000000001';
const APPLY_PATH = `/api/v1/changes/${CHANGE_ID}/apply`;
const CONFIRM_PATH = `${DRAFT_VIDEO_PATH}/script/confirm`;

afterEach(() => {
  cleanup();
  resetScriptSessions();
  vi.unstubAllGlobals();
});

test('real Script waits for draft, saves edits, and enters Edit only after server confirmation', async () => {
  vi.stubEnv('VITE_API_MODE', 'server');
  let finishDraft!: (answer: Answer) => void;
  const draftReply = new Promise<Answer>((resolve) => { finishDraft = resolve; });
  const view = makeView();
  const initialOrder = view.video.scene_order;
  view.video = {
    ...view.video,
    id: DRAFT_VIDEO,
    revision: 2,
    stage: 'draft',
    settings: {
      ...view.video.settings,
      format: { ...view.video.settings.format, register: 'friendly', scene_count: initialOrder.length + 3 },
    },
  };
  let savedScript: components['schemas']['SetScriptOp'] | undefined;
  let confirmAttempts = 0;
  let finishConfirm!: (answer: Answer) => void;
  const confirmReply = new Promise<Answer>((resolve) => { finishConfirm = resolve; });
  const api = await renderApp({
    ...shellRoutes(),
    [`GET ${DRAFT_JOB_PATH}`]: () => draftReply,
    [`GET ${DRAFT_VIDEO_PATH}`]: () => ({ status: 200, body: view }),
    [`POST ${DRAFT_VIDEO_PATH}/changes`]: ({ body }) => {
      const request = body as components['schemas']['ChangeRequest'];
      expect(request.base_revision).toBe(2);
      expect(request.source).toBe('direct');
      expect(request.ops).toContainEqual({
        op: 'set', path: '/settings/format/scene_count', value: initialOrder.length, origin: 'user',
      });
      savedScript = request.ops.find((op) => op.op === 'set_script');
      return { status: 200, body: { id: CHANGE_ID, status: 'proposed', requires_confirmation: true } };
    },
    [`POST ${APPLY_PATH}`]: ({ body }) => {
      expect(body).toEqual({ base_revision: 2 });
      if (savedScript === undefined) throw new Error('Missing planned script');
      view.video = {
        ...view.video,
        revision: 3,
        script: savedScript.script,
        scene_order: savedScript.scenes.map((scene) => scene.id),
        scenes: Object.fromEntries(savedScript.scenes.map((scene) => [scene.id, scene])),
        settings: {
          ...view.video.settings,
          format: { ...view.video.settings.format, scene_count: savedScript.scenes.length },
        },
      };
      throw new Error('Connection dropped after saving the change');
    },
    [`POST ${CONFIRM_PATH}`]: ({ body }) => {
      expect(body).toEqual({ base_revision: 3 });
      confirmAttempts += 1;
      if (confirmAttempts === 1) return { status: 503 };
      return confirmReply;
    },
  });

  const original = '커피를 고르는 세 가지 기준';
  const edited = '좋은 커피를 고르는 방법을 알아봐요.';
  sendSentence(original);
  await screen.findByRole('heading', { name: '컨셉' });
  const conceptConfirm = document.querySelector<HTMLButtonElement>('.concept-footer button:last-child');
  expect(conceptConfirm?.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '단계 열기' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '대본' }));
  expect(screen.getByText('대본을 쓰고 있어요.').querySelector('.spinner')).toBeTruthy();
  expect(api.count('GET', DRAFT_VIDEO_PATH)).toBe(0);

  await act(async () => finishDraft({ status: 200, body: {
    ...draftJob, state: 'succeeded', result: { status: 'applied', applied_revision: 2 },
  } }));
  fireEvent.change(await screen.findByDisplayValue(original), { target: { value: edited } });
  fireEvent.click(screen.getAllByRole('button', { name: '아래로 옮기기' })[0]);
  const next = screen.getByRole('button', { name: '대본 확인하고 편집으로' });
  fireEvent.click(next);

  const failure = '대본을 확인하지 못했어요. 다시 눌러 주세요.';
  await waitFor(() => expect(api.count('POST', APPLY_PATH)).toBe(1));
  expect(await screen.findByText(failure)).toBeTruthy();
  expect(document.querySelector('[data-slot="edit-stage"]')).toBeNull();
  expect(api.count('POST', CONFIRM_PATH)).toBe(0);
  expect(savedScript?.script).toMatchObject({ raw_text: original, source: 'user' });
  expect(savedScript?.scenes.map((scene) => scene.id)).toEqual([
    initialOrder[1], initialOrder[0], initialOrder[2],
  ]);
  expect(savedScript?.scenes[1].lines[0]).toMatchObject({ display_text: edited, speech_text: edited });

  // Retry: the lost apply response is recovered from the head, not saved twice.
  fireEvent.click(next);
  await waitFor(() => expect(api.count('POST', CONFIRM_PATH)).toBe(1));
  await waitFor(() => expect((next as HTMLButtonElement).disabled).toBe(false));
  expect(await screen.findByText(failure)).toBeTruthy();
  expect(screen.getByDisplayValue(edited)).toBeTruthy();
  expect(document.querySelector('[data-slot="edit-stage"]')).toBeNull();
  expect(api.count('POST', `${DRAFT_VIDEO_PATH}/changes`)).toBe(1);
  expect(api.count('POST', APPLY_PATH)).toBe(1);

  fireEvent.click(next);
  await waitFor(() => expect(api.count('POST', CONFIRM_PATH)).toBe(2));
  expect(document.querySelector('[data-slot="edit-stage"]')).toBeNull();
  expect(api.count('POST', `${DRAFT_VIDEO_PATH}/previews`)).toBe(0);

  await act(async () => {
    view.video = { ...view.video, revision: 4, stage: 'script_confirmed' };
    finishConfirm({ status: 200, body: view.video });
  });
  await waitFor(() => expect(document.querySelector('[data-slot="edit-stage"]')).not.toBeNull());
  const generate = document.querySelector<HTMLButtonElement>('[data-slot="next-action"]');
  await waitFor(() => expect(generate?.disabled).toBe(false));
  expect(api.count('POST', `${DRAFT_VIDEO_PATH}/changes`)).toBe(1);
  vi.unstubAllEnvs();
});

test('test_8a_scene_message_uses_the_saved_draft_but_keeps_the_rewrite_proposed', async () => {
  vi.stubEnv('VITE_API_MODE', 'server');
  const view = makeView();
  const [sceneId, otherId] = view.video.scene_order;
  const original = '커피를 고르는 세 가지 기준';
  const draftLine = '직접 쓴 문장을 더 간결하게 고쳐요.';
  const otherLine = '이 장면의 편집은 그대로 둬요.';
  const updated = '직접 쓴 문장을 고쳐요.';
  const job = { ...draftJob, id: 'j_00000000000000000000000002', kind: 'chat', state: 'succeeded', result: { change_id: CHANGE_ID } };
  const changePath = `/api/v1/changes/${CHANGE_ID}`;
  view.video = { ...view.video, id: DRAFT_VIDEO, stage: 'concept_confirmed' };
  const api = await renderApp({
    ...shellRoutes(),
    [`GET ${DRAFT_JOB_PATH}`]: () => ({ status: 200, body: { ...draftJob, state: 'succeeded', result: { status: 'applied' } } }),
    [`GET ${DRAFT_VIDEO_PATH}`]: () => ({ status: 200, body: view }),
    [`POST ${DRAFT_VIDEO_PATH}/changes`]: ({ body }) => {
      const request = body as components['schemas']['ChangeRequest'];
      const op = request.ops.find((item) => item.op === 'set_script');
      if (op === undefined) throw new Error('The draft was not saved');
      view.video = {
        ...view.video, revision: view.video.revision + 1, script: op.script,
        scenes: Object.fromEntries(op.scenes.map((scene) => [scene.id, scene])),
      };
      return { status: 200, body: { status: 'applied', applied_revision: view.video.revision } };
    },
    [`POST ${DRAFT_VIDEO_PATH}/messages`]: ({ body }) => {
      expect(body).toEqual({
        base_revision: view.video.revision, text: '더 짧게',
        target: { scene_id: sceneId, pointer: `/scenes/${sceneId}/lines` },
      });
      expect(view.video.scenes[sceneId].lines[0].display_text).toBe(draftLine);
      expect(view.video.scenes[otherId].lines[0].display_text).toBe(otherLine);
      return { status: 202, body: job };
    },
    [`GET ${changePath}`]: () => ({
      status: 200,
      body: {
        id: CHANGE_ID, status: 'proposed',
        ops: [
          { op: 'set', path: `/scenes/${sceneId}/lines`, value: [
            { ...view.video.scenes[sceneId].lines[0], display_text: updated, speech_text: updated },
          ] },
          { op: 'set', path: `/scenes/${sceneId}/beat_label`, value: '새 제목' },
        ],
        notes: ['제목은 편집 단계에서 바꿔요.'],
        unsupported: ['장면 순서는 대화에서 바꿀 수 없어요. 장면 카드를 끌어 주세요.'],
      },
    }),
    [`POST ${changePath}/reject`]: () => ({ status: 200 }),
  });
  sendSentence(original);
  await screen.findByRole('heading', { name: '컨셉' });
  fireEvent.click(screen.getByRole('button', { name: '단계 열기' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '대본' }));
  fireEvent.change(await screen.findByDisplayValue(original), { target: { value: draftLine } });
  const otherInput = document.querySelector(`[data-scene-id="${otherId}"] [data-slot="script-line-input"]`);
  if (otherInput === null) throw new Error('The other scene is missing');
  fireEvent.change(otherInput, { target: { value: otherLine } });
  fireEvent.click(screen.getByRole('button', { name: '장면 1 메뉴' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'AI에게 고칠 점 말하기' }));
  const composer = screen.getAllByRole('textbox', { name: '고칠 점을 적어 주세요' })[0];
  fireEvent.change(composer, { target: { value: '더 짧게' } });
  fireEvent.keyDown(composer, { key: 'Enter' });

  expect(await screen.findByText(updated)).toBeTruthy();
  expect(screen.getAllByText(/장면 카드를 끌어 주세요/u).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/제목은 편집 단계에서 바꿔요/u).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/장면 제목과 효과음 변경은 대본에서 적용하지 않아요/u).length).toBeGreaterThan(0);
  expect(view.video.scenes[sceneId].lines[0].display_text).toBe(draftLine);
  expect(api.count('POST', APPLY_PATH)).toBe(0);
  fireEvent.click(screen.getByRole('button', { name: /^적용$/u }));
  expect(screen.getByDisplayValue(updated)).toBeTruthy();
  expect(screen.getByDisplayValue(otherLine)).toBeTruthy();
  vi.unstubAllEnvs();
});

test('test_8a_a_setting_changed_by_chat_is_adopted_without_losing_unsaved_lines', async () => {
  const view = makeView();
  view.video = {
    ...view.video, id: DRAFT_VIDEO,
    settings: { ...view.video.settings, format: { ...view.video.settings.format, register: 'friendly' } },
  };
  stubApi({ ...shellRoutes(), [`GET ${DRAFT_VIDEO_PATH}`]: () => ({ status: 200, body: view }) });
  const { document, sync } = await openServerScript(DRAFT_VIDEO, { id: DRAFT_VIDEO, topic: null, script: null });
  const sceneId = document.scene_order[0];
  const typed = { ...document, scenes: { ...document.scenes, [sceneId]: {
    ...document.scenes[sceneId],
    lines: [{ ...document.scenes[sceneId].lines[0], display_text: '아직 저장하지 않은 줄', speech_text: '아직 저장하지 않은 줄' }],
  } } };

  view.video = {
    ...view.video, revision: view.video.revision + 1,
    settings: {
      ...view.video.settings,
      target_duration_s: 60,
      format: { ...view.video.settings.format, register: 'casual', scene_count: view.video.scene_order.length + 3 },
    },
  };
  const synced = await sync(typed);

  expect(synced.register).toBe('casual');
  expect(synced.target_duration_s).toBe(60);
  expect(synced.scenes[sceneId].lines[0].display_text).toBe('아직 저장하지 않은 줄');
});

test('test_8a_settings_applied_after_a_pending_chat_plan_do_not_block_confirm', async () => {
  const view = makeView();
  view.video = {
    ...view.video, id: DRAFT_VIDEO, revision: 2, stage: 'concept_confirmed',
    settings: {
      ...view.video.settings,
      format: { ...view.video.settings.format, register: 'friendly', scene_count: view.video.scene_order.length },
    },
  };
  let confirms = 0;
  stubApi({
    ...shellRoutes(),
    [`GET ${DRAFT_VIDEO_PATH}`]: () => ({ status: 200, body: view }),
    [`POST ${CONFIRM_PATH}`]: ({ body }) => {
      confirms += 1;
      expect(body).toEqual({ base_revision: view.video.revision });
      return { status: 200, body: { ...view.video, stage: 'script_confirmed', revision: view.video.revision + 1 } };
    },
  });
  await pairSession('000000');
  await ensureScript('ko', { id: `${DRAFT_VIDEO}#1`, topic: null, script: null }, DRAFT_VIDEO);
  await syncScriptSettings(5);

  // The plan was pending when the first read ran; applying it moves the concept revision later.
  view.video = {
    ...view.video, revision: 3,
    settings: { ...view.video.settings, format: { ...view.video.settings.format, register: 'casual' } },
  };
  await syncScriptSettings(6);

  expect(getScriptSnapshot()?.document.register).toBe('casual');
  expect(await confirmScript()).toBe(true);
  expect(confirms).toBe(1);
});

function fourBeatDraft() {
  const view = makeView();
  const story_beats = ['시작', '사건', '해결', '마무리'].map((label, index) => ({ beat_id: `b${index + 1}`, label }));
  const template = view.video.scenes[view.video.scene_order[0]];
  const scenes = [...story_beats, story_beats[3], story_beats[3]].map(({ beat_id, label }, index) => ({
    ...template,
    id: sceneEntityId(index + 1),
    beat_id,
    beat_label: label,
    lines: [{ ...template.lines[0], id: lineEntityId(index + 1) }],
  }));
  view.video = {
    ...view.video,
    id: DRAFT_VIDEO,
    stage: 'concept_confirmed',
    scene_order: scenes.map(({ id }) => id),
    scenes: Object.fromEntries(scenes.map((scene) => [scene.id, scene])),
    settings: {
      ...view.video.settings,
      format: { ...view.video.settings.format, register: 'friendly', scene_count: scenes.length, story_beats },
    },
  };
  return view;
}

async function openFourBeatScript() {
  const onNext = vi.fn();
  await pairSession('000000');
  render(createElement(LocaleProvider, {
    language: 'ko',
    setLanguage: () => undefined,
    children: createElement(ScriptScreen, { videoId: DRAFT_VIDEO, serverVideoId: DRAFT_VIDEO, onNext }),
  }));
  await screen.findByRole('heading', { name: '대본' });
  await syncScriptSettings(1);
  return onNext;
}

async function confirmDeletion(number: number) {
  fireEvent.click(screen.getByRole('button', { name: `장면 ${number} 삭제` }));
  const dialog = await screen.findByRole('alertdialog', { name: '장면을 삭제할까요?' });
  fireEvent.click(within(dialog).getByRole('button', { name: '삭제' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
}

test('a four-step story keeps four scenes and sends only the remaining scenes when confirmed', async () => {
  const view = fourBeatDraft();
  const original = [...view.video.scene_order];
  let reply: Promise<Answer> | undefined;
  const api = stubApi({
    ...shellRoutes(),
    [`GET ${DRAFT_VIDEO_PATH}`]: () => reply ?? { status: 200, body: view },
    [`POST ${DRAFT_VIDEO_PATH}/changes`]: ({ body }) => {
      const request = body as components['schemas']['ChangeRequest'];
      expect(request.base_revision).toBe(2);
      expect(request.ops).toContainEqual({
        op: 'set', path: '/settings/format/scene_count', value: 4, origin: 'user',
      });
      const script = request.ops.find((op) => op.op === 'set_script');
      if (script === undefined) throw new Error('Expected the remaining scenes');
      expect(script.scenes.map(({ id, beat_id }) => [id, beat_id]))
        .toEqual(original.slice(0, 4).map((id, index) => [id, `b${index + 1}`]));
      view.video = {
        ...view.video, revision: 3, script: script.script,
        scene_order: script.scenes.map(({ id }) => id),
        scenes: Object.fromEntries(script.scenes.map((scene) => [scene.id, scene])),
        settings: {
          ...view.video.settings,
          format: { ...view.video.settings.format, scene_count: 4 },
        },
      };
      return { status: 200, body: { status: 'applied', applied_revision: 3 } };
    },
    [`POST ${CONFIRM_PATH}`]: ({ body }) => {
      expect(body).toEqual({ base_revision: 3 });
      return { status: 200, body: { ...view.video, stage: 'script_confirmed', revision: 4 } };
    },
  });
  const onNext = await openFourBeatScript();
  await confirmDeletion(6);

  let finishRead!: (answer: Answer) => void;
  // The ES2022 test target does not provide Promise.withResolvers.
  reply = new Promise<Answer>((resolve) => { finishRead = resolve; });
  let syncing!: Promise<void>;
  act(() => { syncing = syncScriptSettings(2); });
  expect((screen.getByRole('button', { name: '장면 5 삭제' }) as HTMLButtonElement).disabled).toBe(true);
  act(() => deleteScene(original[4]));
  view.video = {
    ...view.video, revision: 2, settings: { ...view.video.settings, target_duration_s: 60 },
  };
  await act(async () => {
    finishRead({ status: 200, body: view });
    reply = undefined;
    await syncing;
  });
  expect(getScriptSnapshot()?.document.scene_order).toEqual(original.slice(0, 5));
  expect(getScriptSnapshot()?.document.target_duration_s).toBe(60);

  await confirmDeletion(5);
  const reason = '이야기 단계마다 장면이 필요해요. 최소 4개를 남겨 주세요.';
  const sceneField = within(screen.getByRole('group', { name: '장면 수' }));
  expect(sceneField.getByRole('combobox').textContent).toContain('4개');
  expect(sceneField.getByText(reason)).toBeTruthy();
  const disabled = screen.getAllByRole('button', { name: reason }) as HTMLButtonElement[];
  expect(disabled).toHaveLength(4);
  expect(disabled.every((button) => button.disabled)).toBe(true);
  act(() => deleteScene(original[3]));
  expect(getScriptSnapshot()?.document.scene_order).toEqual(original.slice(0, 4));

  fireEvent.click(screen.getByRole('button', { name: '대본 확인하고 편집으로' }));
  await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
  expect(api.count('POST', CONFIRM_PATH)).toBe(1);
});

test('a changed server scene order reports a conflict without restoring or saving a local deletion', async () => {
  const view = fourBeatDraft();
  const original = [...view.video.scene_order];
  const api = stubApi({
    ...shellRoutes(),
    [`GET ${DRAFT_VIDEO_PATH}`]: () => ({ status: 200, body: view }),
  });
  const onNext = await openFourBeatScript();
  await confirmDeletion(6);
  view.video = { ...view.video, revision: 2, scene_order: [original[1], original[0], ...original.slice(2)] };

  const conflict = '서버에서 대본이 바뀌어 편집한 내용을 저장할 수 없어요. 여기서 바꾼 내용은 그대로예요.';
  await act(async () => syncScriptSettings(2));
  expect(screen.getByText(conflict).getAttribute('role')).toBe('status');
  expect(getScriptSnapshot()?.document.scene_order).toEqual(original.slice(0, 5));
  expect(getScriptSnapshot()?.document.scenes[original[5]]).toBeUndefined();

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '대본 확인하고 편집으로' }));
  });
  expect(screen.getByText(conflict)).toBeTruthy();
  expect(api.count('POST', `${DRAFT_VIDEO_PATH}/changes`)).toBe(0);
  expect(api.count('POST', CONFIRM_PATH)).toBe(0);
  expect(onNext).not.toHaveBeenCalled();
});
