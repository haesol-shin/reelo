import { expect, test } from 'vitest';

import { createMockEditApi, type EditApi, type Job } from '@/features/edit/api';

import { makeView } from './fixtures';

const view = makeView();
const [first, second] = view.video.scene_order as [string, string, string];

async function settle(api: EditApi, job: Job): Promise<Job> {
  let current = job;
  for (let poll = 0; poll < 40 && current.state === 'running'; poll += 1) current = await api.readJob(current.id);
  return current;
}

async function editLine(api: EditApi, sceneId: string, text: string): Promise<void> {
  const loaded = await api.load('v_test');
  const scene = loaded.video.scenes[sceneId]!;
  await api.change('v_test', {
    base_revision: loaded.video.revision,
    source: 'direct',
    target: { scene_id: sceneId, pointer: null },
    ops: [{
      op: 'set',
      path: `/scenes/${sceneId}/lines`,
      value: scene.lines.map((line, index) => (index === 0 ? { ...line, display_text: text, speech_text: text } : line)),
      origin: 'user',
    }],
  });
}

test('a rebuild after one scene changed records and keeps only that scene', async () => {
  const api = createMockEditApi(view);
  const made = await settle(api, await api.generate('v_test', 1));
  expect(made.result?.rebuilt_scene_ids).toEqual(view.video.scene_order);

  await editLine(api, first, '고친 첫 줄');
  const afterChange = await api.load('v_test');
  // The picture stays as the stale one until a new still exists.
  expect(afterChange.build.scenes[first]?.still.state).toBe('stale');
  expect(afterChange.build.scenes[first]?.still.artifact).not.toBeNull();
  expect(afterChange.build.final.state).toBe('missing');

  const remade = await settle(api, await api.generate('v_test', afterChange.video.revision));
  expect(remade.state).toBe('succeeded');
  expect(remade.result?.rebuilt_scene_ids).toEqual([first]);
  for (const stage of ['tts', 'clip']) {
    expect(remade.stages.find((record) => record.stage === stage)?.rebuilt_scene_ids).toEqual([first]);
  }
  const done = await api.load('v_test');
  expect(done.build.scenes[first]?.still.state).toBe('fresh');
  expect(done.build.final.state).toBe('fresh');
  expect(done.build.srt.state).toBe('fresh');
});

test('a request about the wording of a line becomes a proposal with a preview', async () => {
  const api = createMockEditApi(view);
  const loaded = await api.load('v_test');
  const job = await settle(api, await api.sendMessage('v_test', {
    base_revision: loaded.video.revision,
    text: '이 장면 대사를 더 짧게 줄여줘',
    target: { scene_id: second, pointer: null },
  }));
  const changeId = job.result?.change_id as string;
  const plan = await api.readChange(changeId);
  expect(plan.status).toBe('proposed');
  expect(plan.confirmation_reasons).toEqual(['script_rewrite']);
  const [op] = plan.ops;
  expect(op?.op === 'set' ? (op.value as Array<{ display_text: string }>)[0]?.display_text : null).toBe('커피를 고르는 기준은');
  expect((await api.load('v_test')).video.revision).toBe(loaded.video.revision);
  expect((await api.previewChange(changeId)).result?.rebuilt_scene_ids).toEqual([second]);
});

test('a request the scene form cannot take changes nothing', async () => {
  const api = createMockEditApi(view);
  const loaded = await api.load('v_test');
  const job = await settle(api, await api.sendMessage('v_test', {
    base_revision: loaded.video.revision,
    text: '신나는 BGM 만들어 줘',
    target: { scene_id: second, pointer: null },
  }));
  expect(job.result?.change_id).toBeNull();
});
