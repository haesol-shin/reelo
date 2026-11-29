import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { ConversationLog } from '@/app/shell/conversation';
import { PlaceholderComposer } from '@/app/shell/composer';
import { ShellViewProvider } from '@/app/shell/shell-view';
import { recommendedSceneCount } from '@/features/concept/model';
import { MockScriptApi } from '@/features/script/api';
import { configureScriptSceneCounts, DURATIONS } from '@/features/script/model';
import { ScriptScreen } from '@/features/script/script-screen';
import { createMockConceptApi } from '@/features/concept/api';
import { beginConcept, configureConceptApi, confirmConcept, reloadConceptCatalog, resetConceptSessions } from '@/features/concept/store';
import { configureScriptApi, ensureScript, getScriptSnapshot } from '@/features/script/store';
import { LocaleProvider } from '@/shared/lib/i18n/locale';

function Harness() {
  return (
    <LocaleProvider language="ko" setLanguage={() => undefined}>
      <ShellViewProvider value="script">
        <ConversationLog stage="script" sentence="커피 이야기" draftWaiting={false} />
        <PlaceholderComposer label="요청" placeholder="요청" sendLabel="보내기" />
        <ScriptScreen />
      </ShellViewProvider>
    </LocaleProvider>
  );
}

async function send(text: string): Promise<void> {
  const box = await screen.findByRole('textbox', { name: '요청' });
  fireEvent.change(box, { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: '보내기' }));
}

function log(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-slot="chat-log"]')!;
}

beforeEach(async () => {
  configureScriptSceneCounts(DURATIONS.map((seconds) => recommendedSceneCount(seconds)));
  configureScriptApi(new MockScriptApi({ rewriteDelayMs: 5 }));
  await ensureScript('ko');
  render(<Harness />);
  await screen.findByRole('heading', { name: '대본' });
});

afterEach(cleanup);

describe('script chat focus and proposals', () => {
  test('aiming a scene from its menu moves the cursor into the conversation box', async () => {
    fireEvent.click(screen.getByRole('button', { name: '장면 2 메뉴' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'AI에게 고칠 점 말하기' }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '요청' })));
  });

  test('the card button aims the scene at the chat box without rewriting', async () => {
    const card = document.querySelectorAll<HTMLElement>('[data-slot="script-scene"]')[1]!;
    const before = card.querySelector<HTMLTextAreaElement>('[data-slot="script-line-input"]')!.value;
    expect(card.querySelector('[data-slot="script-aimed-label"]')).toBeNull();
    expect(card.querySelector('[data-slot="script-aimed-direction"]')).toBeNull();

    fireEvent.click(within(card).getByRole('button', { name: 'AI에게 고칠 점 말하기' }));

    const input = screen.getByRole('textbox', { name: '요청' }) as HTMLTextAreaElement;
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(input.placeholder).toBe('장면 2를 어떻게 바꿀까요?');
    expect(card.getAttribute('data-aimed')).toBe('true');
    expect(within(card).getByText('대화 대상')).toBeTruthy();
    expect(within(card).getByText('왼쪽 대화창에 입력')).toBeTruthy();
    expect(getScriptSnapshot()?.targetSceneId).toBe(card.dataset.sceneId);
    expect(getScriptSnapshot()?.workingSceneId).toBeNull();
    expect(card.querySelector<HTMLTextAreaElement>('[data-slot="script-line-input"]')!.value).toBe(before);

    fireEvent.click(screen.getByRole('button', { name: /^장면 \d+ 빼기$/ }));
    await waitFor(() => expect(card.getAttribute('data-aimed')).toBeNull());
    expect(card.querySelector('[data-slot="script-aimed-label"]')).toBeNull();
    expect(card.querySelector('[data-slot="script-aimed-direction"]')).toBeNull();
    expect((screen.getByRole('textbox', { name: '요청' }) as HTMLTextAreaElement).placeholder).not.toContain('어떻게 바꿀까요');
  });

  test('the scene menu keeps one row for the chat and the card button uses the same name', () => {
    fireEvent.click(screen.getByRole('button', { name: '장면 1 메뉴' }));
    const rows = screen.getAllByRole('menuitem').map((row) => row.textContent);
    expect(rows.filter((text) => text === 'AI에게 고칠 점 말하기')).toHaveLength(1);
    expect(rows).not.toContain('AI로 다시 쓰기');
  });

  test('a proposal comes into view with its cancel and apply buttons', async () => {
    const reached: Array<string | null> = [];
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value(this: Element) {
        reached.push(this.className);
      },
    });
    try {
      await send('더 짧게 해 줘');
      await waitFor(() => expect(getScriptSnapshot()?.rewrites.length).toBeGreaterThan(1), { timeout: 3000 });
      await waitFor(() => expect(reached).toContain('script-review-actions'));
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });
});

describe('script chat without a scene', () => {
  test('a tone request keeps the sentence and offers the tone preview', async () => {
    await send('말투를 반말로 바꿔 줘');

    await waitFor(() => expect(within(log()).getByText('말투를 반말로 바꿔 줘')).toBeTruthy());
    expect(log().querySelector('[data-slot="chat-user"]')).not.toBeNull();
    expect(within(log()).getByText('말투를 바꾸면 이렇게 돼요')).toBeTruthy();
    expect(within(log()).getByRole('button', { name: '모두 적용' })).toBeTruthy();
    expect(log().textContent).not.toContain('컨셉 값에 반영');
    expect(getScriptSnapshot()?.tone?.to).toBe('casual');
  });

  test('a request for every scene shows a preview per changed scene and then decides them', async () => {
    await send('더 짧게 해 줘');

    await waitFor(() => expect(getScriptSnapshot()?.rewrites.length).toBeGreaterThan(1), { timeout: 3000 });
    const count = getScriptSnapshot()!.rewrites.length;
    expect(document.querySelectorAll('[data-slot="script-review"]')).toHaveLength(count);
    expect(within(log()).getByText(`${count}개 장면의 대사를 새로 써 봤어요. 장면마다 적용이나 취소를 눌러 주세요.`)).toBeTruthy();

    fireEvent.click(within(log()).getByRole('button', { name: '모두 적용' }));

    expect(getScriptSnapshot()?.rewrites).toEqual([]);
    expect(getScriptSnapshot()?.changedSceneIds).toHaveLength(count);
  });

  test('a request nothing can apply says so plainly and leaves the lines', async () => {
    const before = getScriptSnapshot()!.document;

    await send('분위기를 바꿔 줘');

    await waitFor(() => expect(within(log()).getByText('이 요청은 대본에 적용하지 못했어요. 대사는 그대로예요.')).toBeTruthy(), { timeout: 3000 });
    expect(getScriptSnapshot()?.document).toBe(before);
    expect(log().textContent).not.toContain('컨셉 값에 반영');
  });

  test('a tone the script already has is answered instead of ignored', async () => {
    await send('해요체로 써 줘');

    await waitFor(() => expect(within(log()).getByText('지금 대본이 이미 그 말투예요. 대사는 그대로예요.')).toBeTruthy());
  });

  test('a concept value that is locked after confirming is answered plainly', async () => {
    resetConceptSessions();
    configureConceptApi(createMockConceptApi());
    await beginConcept({ topic: '합성 주제', language: 'ko', duration: 30 });
    await reloadConceptCatalog();
    await confirmConcept();
    const before = getScriptSnapshot()!.document;

    await send('이야기 방식을 만약 ~라면으로 바꿔 줘');

    await waitFor(() => expect(within(log()).getByText(/확정한 뒤에는 바꿀 수 없어요/)).toBeTruthy());
    expect(within(log()).getByText('이야기 방식을 만약 ~라면으로 바꿔 줘')).toBeTruthy();
    expect(getScriptSnapshot()?.document).toBe(before);
    expect(log().textContent).not.toContain('컨셉 값에 반영');
  });
});
