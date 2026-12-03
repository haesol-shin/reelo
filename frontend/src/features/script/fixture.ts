import type { Language } from '@/shared/api/client';
import { mockBeat, MOCK_STORY_LINES } from '@/shared/api/mock/story';

import { estimateLineSeconds, MAX_SCENE_LINES, minSceneCount } from './model';
import type { ScriptDocument, ScriptScene, ScriptTarget, TargetDuration } from './types';

/** Synthetic material only: the mock screen never reads user files. */
const DEFAULT_TOPIC = '커피를 고르는 세 가지 기준';
const TOPIC_IN_LINE = 60;
const DEFAULT_DURATION: TargetDuration = 30;

/** The length and scene count the concept step settled on. */
export interface MockScriptSettings {
  target_duration_s: TargetDuration;
  scene_count: number;
  storyBeatCount?: number;
}

let settingsSource: () => MockScriptSettings | null = () => null;

/**
 * The app route reads the concept settings through this hook so the mock script
 * opens with the same length and scene count; the feature keeps no concept import.
 */
export function configureScriptMockSettings(source: () => MockScriptSettings | null): void {
  settingsSource = source;
}

export function sceneEntityId(value: number): string {
  return `s_${String(value).padStart(26, '0')}`;
}

export function lineEntityId(value: number): string {
  return `l_${String(value).padStart(26, '0')}`;
}

function line(id: number, text: string) {
  return { id: lineEntityId(id), display_text: text, speech_text: text };
}

function topicLine(topic: string): string {
  const trimmed = topic.replace(/\s+/gu, ' ').trim().slice(0, TOPIC_IN_LINE);
  return `「${trimmed}」 이야기를 확인해요.`;
}

/** The line the draft adds after a one-line opening, so the first scene has two lines as the story scenes do. */
const OPENING_LEAD = '하나씩 살펴봐요.';

/** The synthetic scenes after the user's first lines: the shared mock story from its second scene. */
const SYNTHETIC_TAIL = MOCK_STORY_LINES.slice(1);

/** Short synthetic lines that lengthen a scene until the chosen length fits the scene count. */
const PADDING_LINES = [
  '핵심만 짚어서 말해요.',
  '예시 하나를 같이 봐요.',
  '차근차근 따라와 주세요.',
  '여기서 잠깐 정리해 봐요.',
] as const;

function sceneLength(texts: readonly string[]): number {
  return texts.reduce((sum, text) => sum + estimateLineSeconds(text), 0);
}

/**
 * The user's lines open unchanged; the synthetic draft fills only the rest. A
 * one-line opening, such as the sentence the user sent, gets a second line.
 * With a chosen length and scene count, each scene is padded toward its share
 * of the length, so the screen's estimate follows what the concept settled.
 */
function seedTexts(
  topic: string,
  script: string | null,
  settings: MockScriptSettings | null,
): readonly (readonly string[])[] {
  const opening = script !== null && script.trim() !== '' ? script.split(/\r?\n/u) : [topicLine(topic)];
  const texts = [opening.length < 2 ? [...opening, OPENING_LEAD] : opening, ...SYNTHETIC_TAIL];
  if (settings === null) return texts;
  const sceneCount = Math.max(settings.scene_count, minSceneCount(settings.storyBeatCount ?? 0));
  const sized = texts.slice(0, sceneCount).map((scene) => [...scene]);
  for (let index = sized.length; index < sceneCount; index += 1) {
    sized.push([`${index + 1}번째 장면을 이어가요.`]);
  }
  const share = Math.round(settings.target_duration_s / Math.max(1, sceneCount));
  return sized.map((scene, index) => {
    const padded = [...scene];
    if (index === 0 && script !== null && script.trim() !== '') return padded;
    for (let pad = 0; pad < PADDING_LINES.length && padded.length < MAX_SCENE_LINES && sceneLength(padded) < share; pad += 1) {
      padded.push(PADDING_LINES[(index + pad) % PADDING_LINES.length]);
    }
    return padded;
  });
}

function seedScenes(topic: string, script: string | null, settings: MockScriptSettings | null): ScriptScene[] {
  let lineNumber = 0;
  const seeded = seedTexts(topic, script, settings);
  return seeded.map((texts, index) => {
    const beat = mockBeat(index, seeded.length);
    const scene: ScriptScene = {
      id: sceneEntityId(index + 1),
      beat_id: beat.id,
      beat_label: beat.label,
      lines: texts.map((text) => {
        lineNumber += 1;
        return line(lineNumber, text);
      }),
    };
    return scene;
  });
}

/**
 * A scene the scene count added. Its line is empty, so the screen shows a
 * placeholder and the confirmation gate waits for a real line.
 */
export function createAppendedScene(sceneId: string, lineId: string): ScriptScene {
  return {
    id: sceneId,
    beat_id: 'more',
    beat_label: '이어서',
    lines: [{ id: lineId, display_text: '', speech_text: '' }],
  };
}

export function createSyntheticDocument(
  language: Language,
  target: ScriptTarget = { id: null, topic: null, script: null },
): ScriptDocument {
  const topic = (target.topic ?? '').trim() || DEFAULT_TOPIC;
  const script = target.script !== null && target.script.trim() !== '' ? target.script : null;
  const settings = settingsSource();
  const scenes = seedScenes(topic, script, settings);
  return {
    id: target.id ?? `v_${String(1).padStart(26, '0')}`,
    revision: 1,
    topic,
    stage: 'concept_confirmed',
    script: { title: topic, raw_text: script, source: script === null ? 'llm' : 'user' },
    register: 'friendly',
    target_duration_s: settings?.target_duration_s ?? DEFAULT_DURATION,
    storyBeatCount: settings?.storyBeatCount ?? 0,
    scene_order: scenes.map((scene) => scene.id),
    scenes: Object.fromEntries(scenes.map((scene) => [scene.id, scene])),
    language,
  };
}
