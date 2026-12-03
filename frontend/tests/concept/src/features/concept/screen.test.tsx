import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { ConceptScreen, type EntryComposerProps } from '@/features/concept/concept-screen';
import { ConceptApiError, createMockConceptApi, type MockConceptApi } from '@/features/concept/api';
import { PIXEL_REF } from '@/features/concept/model';
import {
  analyzeConceptReference,
  applyConceptPlan,
  beginConcept,
  chooseConcept,
  configureConceptApi,
  confirmConcept,
  createConceptStyle,
  getConceptSnapshot,
  reloadConcept,
  rejectConceptPlan,
  reloadConceptCatalog,
  resetConceptSessions,
  sendConcept,
  setConceptDraftQueued,
  setConceptTarget,
} from '@/features/concept/store';
import type { Attachment } from '@/features/concept/types';
import { LocaleProvider } from '@/shared/lib/i18n/locale';

let api: MockConceptApi;

function Composer({ placeholder, onSubmit }: EntryComposerProps) {
  return <button type="button" data-placeholder={placeholder} onClick={() => void onSubmit([]).catch(() => undefined)}>send</button>;
}

function renderConcept() {
  return render(
    <LocaleProvider language="ko" setLanguage={() => undefined}>
      <ConceptScreen ComposerComponent={Composer} />
    </LocaleProvider>,
  );
}

/** The plan window is a native dialog that jsdom never opens, so it is read from the document. */
function planWindow(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-testid="plan-window"]');
  if (found === null) throw new Error('The plan window is not there');
  return found;
}

const planWindows = () => document.querySelectorAll('[data-testid="plan-window"]');

function snapshot() {
  const value = getConceptSnapshot();
  if (value === null) throw new Error('No active concept session');
  return value;
}

function storedDocument() {
  const stored = api.sessions.get(snapshot().document.id);
  if (stored === undefined) throw new Error('The mock session is missing');
  return stored;
}

/** Writes the draft's picks into the stored document and loads them again. */
async function fillDraft(): Promise<void> {
  const stored = storedDocument();
  stored.settings.format.story_structure = 'hypothetical';
  stored.settings.format.card_id = 'what_if';
  stored.settings.origins['/format/story_structure'] = 'llm';
  stored.settings.origins['/format/card_id'] = 'llm';
  stored.settings.target_duration_s = 60;
  stored.settings.origins['/target_duration_s'] = 'llm';
  stored.settings.format.register = 'casual';
  stored.settings.origins['/format/register'] = 'card';
  stored.settings.format.scene_count = 8;
  stored.settings.origins['/format/scene_count'] = 'card';
  const flat = api.catalogValue().styles[1]?.ref;
  if (flat === undefined) throw new Error('The mock catalog has no second style');
  stored.settings.visual.art_style = flat;
  stored.settings.origins['/visual/art_style'] = 'llm';
  await reloadConcept(stored.id);
}

function markOf(selector: string): string | null {
  return document.querySelector(selector)?.getAttribute('data-changed') ?? null;
}

beforeEach(async () => {
  resetConceptSessions();
  api = createMockConceptApi();
  configureConceptApi(api);
  await beginConcept({ topic: '합성 주제', language: 'ko', duration: 30 });
  await reloadConceptCatalog();
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  cleanup();
});

/** jsdom has no modal dialog; this one opens like a browser's, so focus and roles work inside it. */
function openDialogsLikeABrowser(): void {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
}

test('test_5_the_draft_filled_controls_carry_the_changed_mark_once', async () => {
  await fillDraft();

  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });

  expect(markOf('.concept-card[data-card="what_if"]')).not.toBeNull();
  expect(markOf('[aria-label="플랫"]')).not.toBeNull();
  expect(screen.getByRole('combobox', { name: '목표 길이' }).closest('.concept-tune-slot')
    ?.getAttribute('data-changed')).not.toBeNull();
  // The draft's card fills the scene count even though its origin is `card`.
  expect(screen.getByRole('combobox', { name: '장면 수' }).closest('.concept-tune-slot')
    ?.getAttribute('data-changed')).not.toBeNull();
  // A card the draft did not pick stays unmarked.
  expect(markOf('.concept-card[data-card="just_three"]')).toBeNull();
});

test('test_5_a_user_pick_never_carries_the_changed_mark', async () => {
  await fillDraft();

  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  expect(markOf('.concept-card[data-card="what_if"]')).not.toBeNull();

  fireEvent.click(screen.getByRole('button', { name: '딱 3가지만' }));

  expect(markOf('.concept-card[data-card="just_three"]')).toBeNull();
  expect(markOf('.concept-card[data-card="what_if"]')).toBeNull();

  // The picked card's own values replace the draft's marks in the value row too.
  expect(screen.getByRole('combobox', { name: '말투' }).closest('.concept-tune-slot')
    ?.getAttribute('data-changed')).toBeNull();
  expect(screen.getByRole('combobox', { name: '유머' }).closest('.concept-tune-slot')
    ?.getAttribute('data-changed')).toBeNull();
});

test('test_5_a_remount_does_not_replay_the_changed_mark', async () => {
  await fillDraft();

  const first = renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  expect(markOf('.concept-card[data-card="what_if"]')).not.toBeNull();

  first.unmount();
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });

  expect(markOf('.concept-card[data-card="what_if"]')).toBeNull();
  expect(markOf('[aria-label="플랫"]')).toBeNull();
});

test('test_5_a_second_change_restarts_the_mark', async () => {
  await fillDraft();

  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  const duration = () => screen.getByRole('combobox', { name: '목표 길이' })
    .closest('.concept-tune-slot')?.getAttribute('data-changed') ?? null;
  const first = duration();
  expect(first).not.toBeNull();

  await act(async () => {
    await sendConcept('2분으로 해 줘');
    if (snapshot().pending !== null) {
      await applyConceptPlan();
    }
  });

  expect(duration()).not.toBeNull();
  expect(duration()).not.toBe(first);
});

test('test_11_custom_story_stays_selected_and_names_the_steps_in_confirmation', async () => {
  renderConcept();
  const story = within(screen.getByRole('region', { name: '이야기 방식' }));
  const custom = story.getByRole('button', { name: '직접 쓰기' });
  const numbered = story.getByRole('button', { name: '딱 3가지만' });
  fireEvent.click(custom);
  await act(async () => {
    await sendConcept('질문 → Style, 반전 -> 이유\n정리');
    if (snapshot().pending !== null) await applyConceptPlan();
  });
  expect(snapshot().document.settings.format.story_beats).toEqual([
    { beat_id: 'b1', label: '질문' },
    { beat_id: 'b2', label: 'Style' },
    { beat_id: 'b3', label: '반전' },
    { beat_id: 'b4', label: '이유' },
    { beat_id: 'b5', label: '정리' },
  ]);
  expect(custom.getAttribute('aria-pressed')).toBe('true');
  expect(numbered.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: '정하고 대본 만들기' }));
  const summary = screen.getByText('이 컨셉으로 정할까요?').closest('dialog');
  if (summary === null) throw new Error('The concept summary dialog is missing');
  expect(within(summary).getByText('질문 → Style → 반전 → 이유 → 정리')).toBeTruthy();

  fireEvent.click(within(summary).getByText('취소'));
  fireEvent.click(numbered);
  expect(numbered.getAttribute('aria-pressed')).toBe('true');
  expect(snapshot().document.settings.format.story_beats).toBeNull();
  expect(snapshot().document.settings.origins['/format/story_beats']).toBeUndefined();
});

test('test_5_a_replacement_pick_clears_the_old_style_mark', async () => {
  // The draft marks the flat copy; the pixel pick then needs a character
  // replacement, and approving it must consume the flat mark.
  const flat = api.catalogValue().styles[1];
  if (flat === undefined) throw new Error('The mock catalog has no second style');
  await fillDraft();

  const catalog = snapshot().catalog;
  const pixel = catalog?.styles.find((style) => style.ref.id === 'pixel');
  if (pixel === undefined) throw new Error('The mock catalog has no pixel style');
  const body = pixel.manifest.assets.find((asset) => asset.kind === 'part' && asset.slot === 'body');
  if (body === undefined) throw new Error('The pixel style has no body asset');
  body.id = 'body_other';
  pixel.manifest.rig.slots.body = ['body_other'];

  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  expect(markOf(`[aria-label="${flat.manifest.label.ko}"]`)).not.toBeNull();

  chooseConcept('/visual/art_style', pixel.ref);
  expect(snapshot().pending?.source).toBe('direct');
  // The replacement candidate is valid against the store catalog; the mock
  // save would check its unmodified copy, which is not the point of this test.
  api.save = (videoId, settings) => Promise.resolve({
    ...snapshot().document,
    id: videoId,
    settings,
    revision: snapshot().document.revision + 1,
  });
  await act(async () => {
    await applyConceptPlan();
  });

  expect(markOf('[aria-label="픽셀"]')).toBeNull();
  expect(snapshot().changedPaths.map((entry) => entry.path)).not.toContain('/visual/art_style');

  // A later draft read must not take the approved replacement back to the
  // style the draft wrote.
  const stored = api.sessions.get(snapshot().document.id);
  if (stored === undefined) throw new Error('The mock session is missing');
  stored.settings.visual.art_style = flat.ref;
  await act(async () => {
    await reloadConcept(stored.id);
  });
  expect(snapshot().document.settings.visual.art_style.id).toBe('pixel');
});

test('test_5_a_character_slot_change_marks_only_its_field', async () => {
  await reloadConceptCatalog();
  const stored = storedDocument();
  const character = stored.settings.visual.character;
  if (character === null) throw new Error('The mock session has no character');
  const catalog = snapshot().catalog;
  if (catalog === null) throw new Error('The mock catalog is missing');
  const style = catalog.styles.find((entry) => entry.ref.id === stored.settings.visual.art_style.id);
  if (style === undefined) throw new Error('The mock style is missing');
  const template = style.manifest.assets.find((entry) => entry.kind === 'part');
  if (template === undefined) throw new Error('The mock style has no part asset');
  style.manifest.assets.push({ ...template, id: 'hat_test', slot: 'hat' });
  style.manifest.rig.slots.hat.push('hat_test');
  character.slots.hat = 'hat_test';
  await reloadConcept(stored.id);

  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  const changed = (name: string) => screen.getByRole('combobox', { name })
    .closest('.concept-tune-slot')?.getAttribute('data-changed') ?? null;
  expect(changed('모자')).not.toBeNull();
  for (const name of ['얼굴', '머리', '옷', '소품']) {
    expect(changed(name)).toBeNull();
  }
});

test('test_5_undo_drops_the_mark_with_the_restored_value', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  const duration = () => screen.getByRole('combobox', { name: '목표 길이' })
    .closest('.concept-tune-slot')?.getAttribute('data-changed') ?? null;

  await act(async () => {
    await sendConcept('2분으로 해 줘');
    if (snapshot().pending !== null) {
      await applyConceptPlan();
    }
  });
  expect(duration()).not.toBeNull();

  fireEvent.click(screen.getByRole('button', { name: '직전 선택 되돌리기' }));

  expect(duration()).toBeNull();
});

test('test_7_the_head_row_stays_outside_the_scrolling_column', () => {
  renderConcept();

  const column = screen.getByRole('region', { name: '컨셉 문서' });
  const head = screen.getByRole('heading', { level: 1, name: '컨셉' });
  expect(column.contains(head)).toBe(false);
  expect(column.parentElement?.contains(head)).toBe(true);
  expect(column.contains(screen.getByRole('combobox', { name: /길이/u }))).toBe(false);
  expect(column.contains(screen.getAllByRole('heading', { level: 2 })[0] ?? null)).toBe(true);
});

test('test_8_reference_start_button_says_what_is_missing', async () => {
  renderConcept();
  fireEvent.click(screen.getByRole('button', { name: '참고 영상으로 채우기' }));
  const dialog = document.querySelector<HTMLDialogElement>('dialog.concept-dialog')!;
  expect(within(dialog).getByTestId('reference-start-reason').textContent).toBe('파일이나 링크가 필요해요');
  const link = within(dialog).getByLabelText<HTMLInputElement>('참고 영상 링크');
  await waitFor(() => expect(link.disabled).toBe(false));
  fireEvent.change(link, { target: { value: 'https://www.youtube.com/watch?v=abc123' } });
  expect(within(dialog).getByTestId('reference-start-reason').textContent).toBe('위 동의에 체크해 주세요');
  fireEvent.click(within(dialog).getByLabelText('위험을 확인했고 링크를 받는 데 동의해요.'));
  expect(within(dialog).queryByTestId('reference-start-reason')).toBeNull();
});

test('test_8_reference_entry_submits_only_the_selected_video', async () => {
  renderConcept();
  fireEvent.click(screen.getByRole('button', { name: '참고 영상으로 채우기' }));
  const dialog = document.querySelector<HTMLDialogElement>('dialog.concept-dialog')!;
  const picker = dialog.querySelector<HTMLInputElement>('input[type="file"]')!;
  const submit = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(picker.multiple).toBe(false);
  expect(submit.disabled).toBe(true);

  const first = new File(['video'], 'first.mp4', { type: 'video/mp4' });
  const second = new File(['video'], 'second.mp4', { type: 'video/mp4' });
  fireEvent.change(picker, { target: { files: [first, second] } });
  expect(within(dialog).getByText(/한 개만/u)).toBeTruthy();
  expect(submit.disabled).toBe(true);
  fireEvent.change(picker, { target: { files: [first] } });
  fireEvent.change(picker, { target: { files: [second] } });
  expect(within(dialog).getByText('second.mp4 · 참고 영상')).toBeTruthy();
  expect(within(dialog).queryByText(/first.mp4/u)).toBeNull();
  expect(submit.disabled).toBe(false);

  fireEvent.submit(dialog.querySelector('form')!);
  await waitFor(() => expect(dialog.isConnected).toBe(false));
  expect(api.requests.filter((request) => request.method === 'submitReference')).toHaveLength(1);
  expect(snapshot().document.attachments).toMatchObject([{ kind: 'reference', name: second.name }]);
});

test('test_8_reference_entry_submits_a_valid_link_only_after_consent', async () => {
  renderConcept();
  fireEvent.click(screen.getByRole('button', { name: '참고 영상으로 채우기' }));
  const dialog = document.querySelector<HTMLDialogElement>('dialog.concept-dialog')!;
  const link = within(dialog).getByLabelText<HTMLInputElement>('참고 영상 링크');
  const form = dialog.querySelector('form')!;
  await waitFor(() => expect(link.disabled).toBe(false));

  const url = 'https://www.youtube.com/watch?v=sample';
  fireEvent.change(link, { target: { value: `${url}#section` } });
  fireEvent.submit(form);
  expect(api.requests.some((request) => request.method === 'submitReference')).toBe(false);

  fireEvent.click(within(dialog).getByLabelText('위험을 확인했고 링크를 받는 데 동의해요.'));
  fireEvent.submit(form);
  await waitFor(() => expect(dialog.isConnected).toBe(false));
  expect(api.requests.find((request) => request.method === 'submitReference')?.payload).toMatchObject({
    attachment: { kind: 'link', url },
  });
});

function group(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

test('test_6_values_sit_in_rows_under_their_group_and_no_fine_tune_panel_remains', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });

  const story = within(group('이야기 방식')).getByRole('group', { name: '구성과 말투' });
  for (const name of ['화면 구성', '말투', '유머']) expect(within(story).getByRole('combobox', { name })).toBeTruthy();
  const character = within(group('캐릭터')).getByRole('group', { name: '캐릭터 꾸미기' });
  for (const name of ['얼굴', '머리', '모자', '옷', '소품']) expect(within(character).getByRole('combobox', { name })).toBeTruthy();
  expect(within(group('그림체')).queryByRole('group')).toBeNull();
  expect(screen.queryByText('세부 조정')).toBeNull();
  expect(document.querySelector('[data-slot="concept-detail"]')).toBeNull();
});

test('test_6_a_value_row_pick_stays_when_another_story_card_is_picked', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  chooseConcept('/format/register', 'neutral');

  fireEvent.click(within(group('이야기 방식')).getByRole('button', { name: '가정으로 풀기' }));

  expect(getConceptSnapshot()?.document.settings.format.card_id).toBe('what_if');
  expect(getConceptSnapshot()?.document.settings.format.register).toBe('neutral');
  expect(within(group('이야기 방식')).getByRole('combobox', { name: '말투' }).textContent).toContain('설명체');
});

test('test_6_the_story_rail_leads_with_write_your_own_and_the_other_groups_end_with_it', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });

  for (const name of ['이야기 방식', '그림체', '캐릭터']) {
    const cards = [...group(name).querySelectorAll<HTMLElement>('.concept-rail__cards > .concept-card')];
    expect(cards.length).toBeGreaterThan(1);
    const free = name === '이야기 방식' ? cards.at(0) : cards.at(-1);
    const others = name === '이야기 방식' ? cards.slice(1) : cards.slice(0, -1);
    expect(free?.getAttribute('aria-label')).toBe('직접 쓰기');
    expect(free?.querySelector('.concept-card__picture svg')).not.toBeNull();
    expect(others.some((card) => card.getAttribute('aria-label') === '직접 쓰기')).toBe(false);
  }
  expect(within(group('이야기 방식')).getByText('원하는 흐름을 직접 적어요')).toBeTruthy();
  expect(within(group('그림체')).getByText('말이나 사진으로 만들어요')).toBeTruthy();
  expect(within(group('캐릭터')).getByText('말로 캐릭터를 알려요')).toBeTruthy();
});

test('test_6_pressing_write_your_own_sets_the_group_target_and_opens_no_window', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  const free = within(group('그림체')).getByRole('button', { name: '직접 쓰기' });
  expect(free.getAttribute('aria-pressed')).toBe('false');

  fireEvent.click(free);

  expect(getConceptSnapshot()?.target).toBe('style');
  expect(document.querySelector('dialog[open]')).toBeNull();
  expect(free.getAttribute('aria-pressed')).toBe('true');
  expect(within(group('그림체')).getByText('대화 대상')).toBeTruthy();
  expect(within(group('그림체')).getByText('왼쪽 대화창에 입력')).toBeTruthy();
  // The chosen style card reads as not chosen while the target is attached.
  expect(within(group('그림체')).getByRole('button', { name: '픽셀' }).getAttribute('aria-pressed')).toBe('false');

  fireEvent.click(within(group('그림체')).getByRole('button', { name: '플랫' }));

  expect(getConceptSnapshot()?.target).toBeNull();
  expect(within(group('그림체')).queryByText('대화 대상')).toBeNull();
  expect(within(group('그림체')).getByRole('button', { name: '플랫' }).getAttribute('aria-pressed')).toBe('true');

  act(() => setConceptTarget('story'));
  expect(within(group('이야기 방식')).getByRole('button', { name: '직접 쓰기' }).getAttribute('aria-pressed')).toBe('true');
  act(() => setConceptTarget(null));
  expect(within(group('이야기 방식')).getByRole('button', { name: '직접 쓰기' }).getAttribute('aria-pressed')).toBe('false');
});

test('test_6_a_card_group_scrolls_sideways_with_arrows_on_the_side_that_has_more', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  const rail = group('그림체').querySelector<HTMLElement>('.concept-rail__cards')!;
  const holder = rail.parentElement!;
  let left = 0;
  Object.defineProperties(rail, {
    clientWidth: { configurable: true, get: () => 456 },
    scrollWidth: { configurable: true, get: () => 912 },
    scrollLeft: { configurable: true, get: () => left, set: (value: number) => { left = value; } },
  });

  fireEvent.scroll(rail);
  expect(holder.getAttribute('data-scroll')).toBe('start');
  expect(rail.style.getPropertyValue('--rail-fade-start')).toBe('0px');
  expect(rail.style.getPropertyValue('--rail-fade-end')).not.toBe('0px');

  left = 200;
  fireEvent.scroll(rail);
  expect(holder.getAttribute('data-scroll')).toBe('mid');

  left = 456;
  fireEvent.scroll(rail);
  expect(holder.getAttribute('data-scroll')).toBe('end');
  expect(rail.style.getPropertyValue('--rail-fade-start')).not.toBe('0px');
  expect(rail.style.getPropertyValue('--rail-fade-end')).toBe('0px');
});

test('test_6_the_cards_wait_with_the_first_draft_under_the_chat_phrase', async () => {
  setConceptDraftQueued(snapshot().document.id, true);
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });

  const wait = document.querySelector('[data-slot="concept-draft-wait"] [role="status"]');
  expect(wait?.querySelector('.spinner')).toBeTruthy();
  expect(wait?.textContent).toBe('문장으로 컨셉 초안을 쓰고 있어요. 다 쓰면 값이 바뀔 수 있어요.');
  expect(document.querySelector('#concept-confirm-note')?.textContent).toBe('초안이 끝나면 정할 수 있어요.');
  expect(document.querySelectorAll('.concept-card .skeleton').length).toBe(document.querySelectorAll('.concept-card:not(.concept-card--free)').length);

  act(() => setConceptDraftQueued(snapshot().document.id, false));
  expect(document.querySelectorAll('.concept-card .skeleton').length).toBe(0);
  expect(screen.queryByText('문장으로 컨셉 초안을 쓰고 있어요. 다 쓰면 값이 바뀔 수 있어요.')).toBeNull();
});

test('test_6_cards_show_the_picture_of_the_picked_art_style_or_the_quiet_mark_when_none_exists', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });

  const story = within(group('이야기 방식')).getByRole('button', { name: '딱 3가지만' });
  expect(story.querySelector('img')?.getAttribute('src')).toContain('story-just_three-pixel');
  expect(within(group('그림체')).getByRole('button', { name: '플랫' }).querySelector('img')?.getAttribute('src'))
    .toContain('style-flat');
  expect(within(group('캐릭터')).getAllByRole('button')[0]?.querySelector('img')).toBeNull();
  expect(within(group('캐릭터')).getAllByRole('button')[0]?.querySelector('.concept-card__picture svg')).not.toBeNull();
});

test('test_9_a_blocked_confirm_button_says_why_beside_it', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  const footer = () => document.querySelector<HTMLElement>('footer.concept-footer')!;
  expect(within(footer()).queryByRole('status')).toBeNull();

  await act(async () => {
    await analyzeConceptReference({ id: 'a_ref', kind: 'link', name: 'youtube.com', url: 'https://www.youtube.com/watch?v=abc123', state: 'ready' });
  });

  const note = await within(footer()).findByRole('status');
  expect(note.textContent).toBe('바뀌는 값을 적용하거나 취소한 뒤에 정할 수 있어요.');
  const confirm = within(footer()).getByRole('button', { name: '정하고 대본 만들기' });
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  expect(confirm.getAttribute('aria-describedby')).toBe(note.id);
  // The buttons of the plan sit in its window, not in the document.
  expect(within(planWindow()).getByRole('button', { name: '적용', hidden: true })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '적용' })).toBeNull();
});

test('test_9_the_confirm_window_names_the_style_the_way_its_card_does', async () => {
  const flat = api.catalogValue().styles.find((item) => item.ref.id === 'flat')?.ref;
  if (flat === undefined) throw new Error('The mock catalog has no flat style');
  chooseConcept('/visual/art_style', flat);

  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  fireEvent.click(screen.getByRole('button', { name: '정하고 대본 만들기' }));

  // The window is a native dialog that jsdom never opens, so it is read from the document.
  const dialog = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('dialog.concept-dialog');
    if (found === null) throw new Error('The confirm window is not there');
    return found;
  });
  expect(within(dialog).getByText('그림체').nextElementSibling?.textContent).toBe('플랫');
});

test('test_4_the_confirm_window_shows_the_beats_a_reference_filled_with_its_source', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await act(async () => {
    await analyzeConceptReference({ id: 'a_ref', kind: 'link', name: 'youtube.com', url: 'https://www.youtube.com/watch?v=abc123', state: 'ready' });
  });
  await act(async () => {
    await applyConceptPlan();
  });
  expect(snapshot().document.settings.origins['/format/story_beats']).toBe('reference');
  fireEvent.click(screen.getByRole('button', { name: '정하고 대본 만들기' }));

  const dialog = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('dialog.concept-dialog');
    if (found === null) throw new Error('The confirm window is not there');
    return found;
  });
  expect(within(dialog).getByText('이야기 방식').nextElementSibling?.textContent)
    .toBe('질문 → 통념 → 뒤집기 → 이유 → 넓히기 · 참고 영상');
});

test('test_11_the_card_list_holds_no_request_result_and_no_plan', async () => {
  await sendConcept('말투를 반말로 바꿔 줘', []);
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  expect(screen.queryByText(/완료/u, { selector: '[role="status"]' })).toBeNull();
  expect(screen.queryByRole('region', { name: '바뀌는 값과 영향' })).toBeNull();
  expect(document.querySelector('.concept-content .concept-review')).toBeNull();
});

const REFERENCE_LINK: Attachment = {
  id: 'a_ref', kind: 'link', name: 'example.invalid', url: 'https://www.youtube.com/watch?v=abc123', state: 'ready',
};

const referenceCard = () => screen.queryByRole('button', { name: '이 영상 느낌으로' });
const styleCards = () => [...document.querySelectorAll<HTMLElement>('[data-group="style"] .concept-card')]
  .map((card) => card.getAttribute('aria-label'));

async function analyze(): Promise<void> {
  await act(async () => {
    await analyzeConceptReference(REFERENCE_LINK);
  });
}

test('test_12_the_reference_style_card_waits_for_a_kept_look_and_for_the_plan_to_be_settled', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  expect(referenceCard()).toBeNull();

  await analyze();
  expect(snapshot().pending).not.toBeNull();
  expect(referenceCard()).toBeNull();

  await act(async () => {
    await applyConceptPlan();
  });
  const names = styleCards();
  expect(names.at(-1)).toBe('직접 쓰기');
  expect(names.at(-2)).toBe('이 영상 느낌으로');
  const card = referenceCard()!;
  expect(card.hasAttribute('aria-pressed')).toBe(false);
  expect(card.textContent).toContain('참고 영상 그림체를 만들어요');
});

test('test_12_a_rejected_or_empty_reference_plan_still_leaves_the_card', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  expect(referenceCard()).toBeNull();

  act(() => rejectConceptPlan());
  expect(referenceCard()).not.toBeNull();

  // Once its values are applied, a second analysis proposes nothing new: the plan is null and the look stays.
  await analyze();
  await act(async () => {
    await applyConceptPlan();
  });
  await analyze();
  expect(snapshot().pending).toBeNull();
  expect(snapshot().job?.result?.plan).toBeNull();
  expect(referenceCard()).not.toBeNull();
});

test('test_12_the_reference_style_card_is_off_once_the_concept_is_confirmed', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  act(() => rejectConceptPlan());
  expect((referenceCard() as HTMLButtonElement).disabled).toBe(false);

  await act(async () => {
    await confirmConcept();
  });
  expect((referenceCard() as HTMLButtonElement).disabled).toBe(true);
});

test.each([
  ['ko', '참고 영상의 그림체를 따라 해 주세요', '이 영상 느낌으로'],
  ['en', 'Follow the drawing style of the reference video.', 'Like this video'],
] as const)('test_12_the_reference_style_card_asks_for_the_kept_look_once_without_an_upload_%s', async (language, instruction, name) => {
  render(
    <LocaleProvider language={language} setLanguage={() => undefined}>
      <ConceptScreen ComposerComponent={Composer} />
    </LocaleProvider>,
  );
  await screen.findByRole('heading', { name: language === 'ko' ? '컨셉' : 'Concept' });
  await analyze();
  act(() => rejectConceptPlan());
  const before = api.requests.length;

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
  await waitFor(() => expect(snapshot().job?.state).toBe('succeeded'));

  const sent = api.requests.slice(before);
  expect(sent.filter((request) => request.method === 'submitStyle')).toHaveLength(1);
  expect(sent.find((request) => request.method === 'submitStyle')?.payload)
    .toMatchObject({ prompt: instruction, attachment: null, useReference: true });
  expect(sent.some((request) => request.method === 'submitReference' || request.method === 'message')).toBe(false);
});

test('test_12_a_style_job_waits_in_the_group_head_and_the_card_picture_only', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  act(() => rejectConceptPlan());
  // The job is held where the screen sees it queued, until the test lets it poll on.
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const poll = api.getJob.bind(api);
  vi.spyOn(api, 'getJob').mockImplementation(async (id) => { await gate; return poll(id); });

  let started: Promise<void> = Promise.resolve();
  await act(async () => {
    started = createConceptStyle('참고 영상의 그림체를 따라 해 주세요', undefined, { useReference: true });
    await Promise.resolve();
  });
  const head = document.querySelector('[data-group="style"] .concept-group__head')!;
  await waitFor(() => expect(within(head as HTMLElement).getByText('그림체 작업')).toBeTruthy());
  const card = document.querySelector<HTMLElement>('[data-card="reference-style"]')!;
  expect(card.querySelector('.concept-card__picture img')).toBeNull();
  const others = [...document.querySelectorAll<HTMLElement>('[data-group="style"] .concept-card')].filter((entry) => entry !== card);
  expect(others.every((entry) => entry.querySelector('.concept-card__picture img') !== null
    || entry.classList.contains('concept-card--free'))).toBe(true);

  await act(async () => {
    release();
    await started;
  });
  await waitFor(() => expect(within(head as HTMLElement).queryByText('그림체 작업')).toBeNull());
  // The style was not the user's own pick, so the result applies by itself and sits before this card.
  expect(snapshot().pending).toBeNull();
  const active = snapshot().catalog!.styles.find((item) => item.ref.id === snapshot().document.settings.visual.art_style.id)!;
  expect(active.ref.id).toMatch(/^style_gen_/u);
  const names = styleCards();
  expect(names.at(-2)).toBe('이 영상 느낌으로');
  expect(names.at(-3)).toBe(active.manifest.label.ko);
  expect(document.querySelector('[data-card="reference-style"]')!.querySelector('img')).not.toBeNull();
  expect(screen.getByRole('button', { name: active.manifest.label.ko }).getAttribute('aria-pressed')).toBe('true');
});

test('test_12_a_style_the_user_chose_waits_for_a_review_before_the_kept_look_replaces_it', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  act(() => rejectConceptPlan());
  const flat = api.catalogValue().styles.find((item) => item.ref.id === 'flat')!.ref;
  act(() => chooseConcept('/visual/art_style', flat));

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '이 영상 느낌으로' }));
  });
  await waitFor(() => expect(snapshot().job?.state).toBe('succeeded'));

  expect(snapshot().pending?.requires_confirmation).toBe(true);
  expect(snapshot().document.settings.visual.art_style.id).toBe('flat');
  expect(referenceCard()).toBeNull();
  await act(async () => {
    await applyConceptPlan();
  });
  expect(snapshot().document.settings.visual.art_style.id).toMatch(/^style_gen_/u);
  expect(styleCards().at(-2)).toBe('이 영상 느낌으로');
});

test('test_12_the_picture_is_the_first_kept_frame_and_falls_back_to_the_palette', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  act(() => rejectConceptPlan());

  const picture = () => document.querySelector<HTMLElement>('[data-card="reference-style"] .concept-card__picture')!;
  const image = picture().querySelector('img')!;
  expect(new URL(image.src).pathname).toBe(`/api/v1/videos/${snapshot().document.id}/reference/frames/0`);

  fireEvent.error(image);
  expect(picture().querySelector('img')).toBeNull();
  expect(picture().querySelectorAll('[data-slot="concept-reference-palette"] > span')).toHaveLength(3);
});

test('test_12_reanalysis_requests_a_fresh_picture_for_the_same_video', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  act(() => rejectConceptPlan());
  const image = () => referenceCard()?.querySelector('img');
  const original = image()!;
  const first = new URL(original.src);
  fireEvent.error(original);
  expect(image()).toBeNull();

  await analyze();
  act(() => rejectConceptPlan());

  const second = new URL(image()!.src);
  expect(second.pathname).toBe(first.pathname);
  expect(second.href).not.toBe(first.href);
});

test('test_12_a_style_job_that_lost_its_kept_frames_shows_the_usual_failure', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  act(() => rejectConceptPlan());
  storedDocument().reference = null;

  await act(async () => {
    await createConceptStyle('참고 영상의 그림체를 따라 해 주세요', undefined, { useReference: true }).catch(() => undefined);
  });

  expect(screen.getByRole('alert').textContent).toContain('작업을 마치지 못했어요');
});

test('test_13_a_pending_plan_opens_one_window_with_one_row_per_field_and_only_new_values', async () => {
  openDialogsLikeABrowser();
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();

  expect(planWindows()).toHaveLength(1);
  const dialog = planWindow();
  expect(dialog.getAttribute('aria-label')).toBe('바뀌는 값');
  expect(within(dialog).getByText('확인한 뒤 적용해 주세요')).toBeTruthy();
  const rows = [...dialog.querySelectorAll('[data-testid="plan-row"]')];
  expect(rows.map((row) => row.getAttribute('data-field'))).toEqual(['story', '/format/layout', '/caption/mode', '/format/humor']);
  expect(rows.map((row) => row.querySelector('dt')?.textContent)).toEqual(['이야기 방식', '화면 구성', '자막 방식', '유머']);
  expect([...dialog.querySelectorAll('[data-testid="plan-value"]')].map((value) => value.textContent))
    .toEqual(['질문 → 통념 → 뒤집기 → 이유 → 넓히기', '장면 중심', '구절형', '가볍게']);
  // Only the new value: no struck line and none of the values the plan replaces.
  expect(dialog.querySelector('s, del, [style*="line-through"]')).toBeNull();
  expect(dialog.textContent).not.toContain('고정 무대');
  expect(dialog.textContent).not.toContain('→ 가볍게');
  // The apply button takes the focus as the window opens.
  expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '적용', hidden: true }));
  // The chat-side notes of the plan stay out of the document too.
  expect(screen.queryByText('참고 영상에서 채울 값을 찾았어요.')).toBeNull();
});

test('test_13_a_plan_window_shows_the_unsupported_line_and_the_rebuild_lines_only_when_there_are_any', async () => {
  openDialogsLikeABrowser();
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  expect(planWindow().querySelectorAll('[data-testid="plan-extra"]')).toHaveLength(0);
  act(() => rejectConceptPlan());

  const submit = api.submitReference.bind(api);
  vi.spyOn(api, 'submitReference').mockImplementation(async (id, attachment) => {
    const job = await submit(id, attachment);
    const stored = api.jobs.get(job.id);
    if (stored === undefined) throw new Error('The mock job is missing');
    const complete = stored.complete;
    stored.complete = () => {
      const result = complete();
      const line = '타자기 자막은 대화창 화면 구성에서만 쓸 수 있어요.';
      result.plan?.unsupported.push(line);
      result.unsupported.push(line);
      return result;
    };
    return job;
  });
  await act(async () => {
    await analyzeConceptReference(REFERENCE_LINK);
  });
  const extras = [...planWindow().querySelectorAll('[data-testid="plan-extra"]')].map((line) => line.textContent);
  expect(extras).toEqual(expect.arrayContaining([expect.stringContaining('처리하지 못한 내용: ')]));
});

test('test_13_apply_closes_the_window_and_cancel_applies_nothing', async () => {
  openDialogsLikeABrowser();
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  fireEvent.click(within(planWindow()).getByRole('button', { name: '취소', hidden: true }));
  expect(planWindows()).toHaveLength(0);
  expect(snapshot().document.settings.format.humor).not.toBe('light');
  expect((screen.getByRole('button', { name: '정하고 대본 만들기' }) as HTMLButtonElement).disabled).toBe(false);

  await analyze();
  expect(planWindows()).toHaveLength(1);
  await act(async () => {
    fireEvent.click(within(planWindow()).getByRole('button', { name: '적용', hidden: true }));
  });
  await waitFor(() => expect(planWindows()).toHaveLength(0));
  expect(snapshot().document.settings.format.humor).toBe('light');
  expect(snapshot().notes).toEqual([]);
  expect(snapshot().unsupported).toEqual([]);
});

test('test_13_a_plan_that_cannot_be_applied_keeps_its_window_with_the_error_and_a_close_button_that_drops_it', async () => {
  openDialogsLikeABrowser();
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  // Another change landed meanwhile: the plan is for an older revision.
  const stored = storedDocument();
  stored.revision += 1;
  await act(async () => {
    await reloadConcept(stored.id);
  });
  await act(async () => {
    fireEvent.click(within(planWindow()).getByRole('button', { name: '적용', hidden: true }));
  });

  const dialog = planWindow();
  expect(within(dialog).getByRole('alert', { hidden: true }).textContent).toContain('이 변경은 오래됐어요');
  expect(within(dialog).queryByRole('button', { name: '적용', hidden: true })).toBeNull();
  expect(within(dialog).queryByRole('button', { name: '취소', hidden: true })).toBeNull();
  expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '닫기', hidden: true }));
  expect((screen.getByRole('button', { name: '정하고 대본 만들기' }) as HTMLButtonElement).disabled).toBe(true);

  fireEvent.click(within(dialog).getByRole('button', { name: '닫기', hidden: true }));
  expect(planWindows()).toHaveLength(0);
  expect(snapshot().pending).toBeNull();
  expect(snapshot().error).toBeNull();
  expect((screen.getByRole('button', { name: '정하고 대본 만들기' }) as HTMLButtonElement).disabled).toBe(false);
});

test('test_13_a_failed_save_keeps_the_plan_proposed_and_the_apply_button_for_another_try', async () => {
  openDialogsLikeABrowser();
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  vi.spyOn(api, 'applyPlan').mockRejectedValueOnce(new Error('offline'));
  await act(async () => {
    fireEvent.click(within(planWindow()).getByRole('button', { name: '적용', hidden: true }));
  });

  const dialog = planWindow();
  expect(within(dialog).getByRole('alert', { hidden: true }).textContent).toContain('저장하지 못했어요');
  expect(snapshot().pending?.status).toBe('proposed');
  await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '적용', hidden: true })));
  expect(within(dialog).getByRole('button', { name: '취소', hidden: true })).toBeTruthy();

  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: '적용', hidden: true }));
  });
  await waitFor(() => expect(planWindows()).toHaveLength(0));
  expect(snapshot().document.settings.format.humor).toBe('light');
});

test('test_13_the_window_names_the_entry_that_made_the_plan_and_never_overlaps_it', async () => {
  openDialogsLikeABrowser();
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  fireEvent.click(screen.getByRole('button', { name: '참고 영상으로 채우기' }));
  const entry = document.querySelector<HTMLElement>('dialog.concept-dialog')!;
  const link = within(entry).getByRole('textbox');
  await waitFor(() => expect((link as HTMLInputElement).disabled).toBe(false));
  fireEvent.change(link, { target: { value: REFERENCE_LINK.url } });
  fireEvent.click(within(entry).getByRole('checkbox'));
  await act(async () => {
    fireEvent.click(within(entry).getByRole('button', { name: '분석 시작', hidden: true }));
  });

  await waitFor(() => expect(planWindows()).toHaveLength(1));
  expect(document.querySelectorAll('dialog.concept-dialog')).toHaveLength(1);
  expect(planWindow().getAttribute('aria-label')).toBe('참고 영상으로 채우기');
  expect(within(planWindow()).getByText('참고 영상에서 찾은 값이에요')).toBeTruthy();
});

test('test_13_a_plan_left_pending_opens_its_window_again_when_the_screen_comes_back', async () => {
  openDialogsLikeABrowser();
  const first = renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  expect(planWindows()).toHaveLength(1);
  first.unmount();

  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  expect(planWindows()).toHaveLength(1);
  expect(planWindow().getAttribute('aria-label')).toBe('바뀌는 값');
});

test('test_13_while_applying_both_buttons_are_disabled_and_the_window_stays', async () => {
  openDialogsLikeABrowser();
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  await analyze();
  const original = api.applyPlan.bind(api);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  vi.spyOn(api, 'applyPlan').mockImplementationOnce(async (...args) => {
    await gate;
    return original(...args);
  });
  const dialog = planWindow();
  fireEvent.click(within(dialog).getByRole('button', { name: '적용', hidden: true }));

  await waitFor(() => expect(snapshot().busy).toBe(true));
  expect((within(dialog).getByRole('button', { name: '적용', hidden: true }) as HTMLButtonElement).disabled).toBe(true);
  expect((within(dialog).getByRole('button', { name: '취소', hidden: true }) as HTMLButtonElement).disabled).toBe(true);
  expect(planWindows()).toHaveLength(1);

  await act(async () => {
    release();
    await gate;
  });
  await waitFor(() => expect(planWindows()).toHaveLength(0));
});

test('test_13_a_replacement_plan_for_missing_style_parts_opens_the_same_window_with_part_names', async () => {
  openDialogsLikeABrowser();
  await createConceptStyle('새 그림체');
  await applyConceptPlan();
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  expect(planWindows()).toHaveLength(0);

  act(() => {
    chooseConcept('/visual/art_style', PIXEL_REF);
  });
  const dialog = planWindow();
  expect(dialog.getAttribute('aria-label')).toBe('바뀌는 값');
  const names = [...dialog.querySelectorAll('[data-testid="plan-row"] dt')].map((node) => node.textContent);
  expect(names).toContain('그림체');
  expect(dialog.textContent).not.toMatch(/slots|body:|face:/u);
  expect(dialog.textContent).not.toContain('/visual');
  // The note that only repeats the window is not shown while it is open.
  expect(screen.queryByText(/대체안을 확인한 뒤 적용하세요/u)).toBeNull();
});

test.each([
  ['a file over the upload limit', new ConceptApiError('payload_too_large', 413, '', { limit: 314572800 }), '파일이 너무 커요 (최대 300MiB)'],
  ['a video past the length limit', new ConceptApiError('upload_invalid', 0, '', { reason: 'too_long', limit: 90000 }), '영상이 너무 길어요 (최대 90초)'],
  ['a video that cannot be decoded', new ConceptApiError('upload_invalid', 0, '', { reason: 'undecodable' }), '영상을 읽지 못했어요'],
])('test_8_reference_window_tells_%s_apart', async (_name, failure, message) => {
  vi.spyOn(api, 'submitReference').mockRejectedValue(failure);
  renderConcept();
  fireEvent.click(screen.getByRole('button', { name: '참고 영상으로 채우기' }));
  const dialog = document.querySelector<HTMLDialogElement>('dialog.concept-dialog')!;
  fireEvent.change(dialog.querySelector<HTMLInputElement>('input[type="file"]')!, {
    target: { files: [new File(['video'], 'clip.mp4', { type: 'video/mp4' })] },
  });
  await act(async () => {
    fireEvent.submit(dialog.querySelector('form')!);
  });

  expect((await within(dialog).findByRole('alert', { hidden: true })).textContent).toBe(message);
});

test('test_15_the_confirm_window_shows_the_wait_and_the_failure_inside_itself', async () => {
  openDialogsLikeABrowser();
  const referenceError = '작업을 마치지 못했어요. 지금 값과 재료는 그대로 두었어요.';
  vi.spyOn(api, 'submitReference').mockRejectedValue(new ConceptApiError('internal', 500, 'Reference failed'));
  await expect(analyzeConceptReference({
    id: 'a_ref', kind: 'reference', name: 'clip.mp4', state: 'ready',
    file: new File(['video'], 'clip.mp4', { type: 'video/mp4' }),
  })).rejects.toThrow('Reference failed');
  let fail: (error: Error) => void = () => undefined;
  vi.spyOn(api, 'confirm').mockImplementation(() => new Promise((_resolve, reject) => {
    fail = reject;
  }));
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  expect(screen.getByRole('alert').textContent).toBe(referenceError);
  fireEvent.click(screen.getByRole('button', { name: '정하고 대본 만들기' }));
  const dialog = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('dialog.concept-dialog');
    if (found === null) throw new Error('The confirm window is not there');
    return found;
  });
  expect(within(dialog).queryByRole('alert', { hidden: true })).toBeNull();

  fireEvent.click(within(dialog).getByRole('button', { name: '정하고 대본 만들기', hidden: true }));
  await waitFor(() => expect(within(dialog).queryByText('컨셉을 정하고 대본을 맞추는 중이에요.')).not.toBeNull());
  expect(within(dialog).getByText('창을 닫아도 계속돼요. 성공하면 대본 화면으로 가요.')).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: '창 닫기', hidden: true })).toBeTruthy();

  await act(async () => {
    fail(new ConceptApiError('script_invalid', 422, 'Could not rebuild the draft'));
  });
  expect(within(dialog).queryByText('컨셉을 정하고 대본을 맞추는 중이에요.')).toBeNull();
  expect(within(dialog).getByRole('alert', { hidden: true }).textContent)
    .toBe('대본을 새로 쓰지 못했어요. 컨셉은 그대로예요. 다시 눌러 주세요.');
});
