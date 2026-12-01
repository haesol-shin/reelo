import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { ConceptScreen, type EntryComposerProps } from '@/features/concept/concept-screen';
import { createMockConceptApi, type MockConceptApi } from '@/features/concept/api';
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
  cleanup();
});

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

test('test_6_every_group_ends_with_a_write_your_own_card_after_its_other_cards', async () => {
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });

  for (const name of ['이야기 방식', '그림체', '캐릭터']) {
    const cards = [...group(name).querySelectorAll<HTMLElement>('.concept-rail__cards > .concept-card')];
    expect(cards.length).toBeGreaterThan(1);
    expect(cards.at(-1)?.getAttribute('aria-label')).toBe('직접 쓰기');
    expect(cards.at(-1)?.querySelector('.concept-card__picture svg')).not.toBeNull();
    expect(cards.slice(0, -1).some((card) => card.getAttribute('aria-label') === '직접 쓰기')).toBe(false);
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
  expect(document.querySelector('#concept-confirm-note')?.textContent).toBe(wait?.textContent);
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
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  renderConcept();
  await screen.findByRole('heading', { name: '컨셉' });
  const footer = () => document.querySelector<HTMLElement>('footer.concept-footer')!;
  expect(within(footer()).queryByRole('status')).toBeNull();

  await act(async () => {
    await analyzeConceptReference({ id: 'a_ref', kind: 'link', name: 'youtube.com', url: 'https://www.youtube.com/watch?v=abc123', state: 'ready' });
  });

  const note = await within(footer()).findByRole('status');
  expect(note.textContent).toBe('참고 영상에서 찾은 값을 적용하거나 취소한 뒤에 정할 수 있어요.');
  const confirm = within(footer()).getByRole('button', { name: '정하고 대본 만들기' });
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  expect(confirm.getAttribute('aria-describedby')).toBe(note.id);
  // The result card scrolls itself into view so its buttons are not left below the fold.
  expect(scroll).toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '적용' })).toBeTruthy();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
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

test('test_11_the_card_list_leaves_a_request_result_to_the_conversation', async () => {
  await sendConcept('말투를 반말로 바꿔 줘', []);
  const withResults = renderConcept();
  await waitFor(() => expect(snapshot().job).not.toBeNull());
  expect(screen.getByText(/완료/u, { selector: '[role="status"]' })).toBeTruthy();
  withResults.unmount();

  render(
    <LocaleProvider language="ko" setLanguage={() => undefined}>
      <ConceptScreen ComposerComponent={Composer} resultsInConversation />
    </LocaleProvider>,
  );
  await screen.findByRole('heading', { name: '컨셉' });
  expect(screen.queryByText(/완료/u, { selector: '[role="status"]' })).toBeNull();
  expect(screen.queryByRole('region', { name: '바뀌는 값과 영향' })).toBeNull();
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
  expect(image.getAttribute('src')).toBe(`/api/v1/videos/${snapshot().document.id}/reference/frames/0`);

  fireEvent.error(image);
  expect(picture().querySelector('img')).toBeNull();
  expect(picture().querySelectorAll('[data-slot="concept-reference-palette"] > span')).toHaveLength(3);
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
