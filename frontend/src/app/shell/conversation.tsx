import { Check, X } from 'lucide-react';

import { Button } from '@/components/Button/Button';
import { conceptGreeting } from '@/features/concept/greeting';
import { catalogStyleName } from '@/features/concept/labels';
import { useConcept } from '@/features/concept/store';
import { ChatAppLine, ChatLog, ChatUserLine, EditChatHistory } from '@/features/edit/chat-history';
import { useEditOptional } from '@/features/edit/edit-context';
import { sceneNumber } from '@/features/script/model';
import { applyRewrite, applyTone, dismissRewrite, dismissTone, useScript } from '@/features/script/store';
import { useLocale } from '@/shared/lib/i18n/locale';
import { WaitStatus } from '@/shared/lib/wait-status';

import type { Stage } from './shell-config';

/**
 * The conversation column's log. Every step opens with the sentence the video
 * started from and the app's line for that step, once the step has something
 * to show; edit and export go on with the edit conversation, and the script's
 * tone change is decided here, under the line that offers it.
 */
export function ConversationLog({
  stage,
  sentence,
  draftWaiting,
}: {
  stage: Stage;
  sentence: string | null;
  draftWaiting: boolean;
}) {
  const { t, language } = useLocale();
  const edit = useEditOptional();
  const script = useScript();
  const concept = useConcept();
  const said = sentence === null || sentence.trim() === '' ? null : <ChatUserLine>{sentence}</ChatUserLine>;

  if (stage === 'edit' || stage === 'export') {
    const count = edit?.video?.scene_order.length ?? 0;
    return (
      <EditChatHistory
        lead={said === null && count === 0 ? undefined : (
          <>
            {said}
            {count === 0 ? null : <ChatAppLine muted>{t('shell.conversation.edit', { count })}</ChatAppLine>}
          </>
        )}
      />
    );
  }

  const writingConcept = stage === 'concept' && (draftWaiting || concept?.readState === 'waiting');
  const ready =
    stage === 'concept'
      ? !writingConcept && concept?.readState === 'ready'
      : script !== null && script.document.scene_order.length > 0;
  return (
    <ChatLog slot="chat-log" label={t('edit.chat.label')}>
      {said}
      {ready ? (
        <ChatAppLine muted>
          {stage === 'concept'
            ? concept === null ? null : conceptGreeting(
              concept.opening,
              t,
              concept.document.settings,
              catalogStyleName(concept.catalog, concept.opening.visual.art_style, language) ?? undefined,
            )
            : t(`shell.conversation.${stage}`)}
        </ChatAppLine>
      ) : null}
      {stage === 'concept' ? concept?.sent.map((message) => (
        <ChatUserLine key={message.id}>{message.text}</ChatUserLine>
      )) : null}
      {stage === 'concept' && concept?.requesting === true ? (
        <ChatAppLine><WaitStatus>{t('shell.conversation.requestWaiting')}</WaitStatus></ChatAppLine>
      ) : null}
      {stage === 'script' ? script?.messages.map((message) => {
        if (message.role === 'app') {
          return <ChatAppLine key={message.id}>{t(message.key ?? '', message.vars)}</ChatAppLine>;
        }
        const number = message.sceneId == null || script === null ? null : sceneNumber(script.document, message.sceneId);
        return (
          <ChatUserLine key={message.id}>
            <span className="flex flex-col items-start gap-1">
              {number === null ? null : (
                <span className="text-[13px] text-[var(--text-muted)]">{t('edit.chat.target', { number })}</span>
              )}
              <span>{message.text}</span>
            </span>
          </ChatUserLine>
        );
      }) : null}
      {stage === 'script' && script !== null && script.workingSceneId !== null && script.messages.at(-1)?.role === 'user' ? (
        <ChatAppLine><WaitStatus>{t('shell.conversation.requestWaiting')}</WaitStatus></ChatAppLine>
      ) : null}
      {stage === 'script' && script !== null && script.rewrites.length > 1 ? (
        <ChatAppLine>
          <span className="leading-[22px]">{t('script.review.all', { count: script.rewrites.length })}</span>
          <span className="flex flex-wrap gap-2">
            <Button size="36" variant="ghost" iconStart={<X aria-hidden size={16} />} onClick={() => dismissRewrite()}>
              {t('edit.tone.keepAll')}
            </Button>
            <Button size="36" iconStart={<Check aria-hidden size={16} />} onClick={() => applyRewrite()}>
              {t('edit.tone.applyAll')}
            </Button>
          </span>
        </ChatAppLine>
      ) : null}
      {stage === 'script' && script?.tone != null ? (
        <ChatAppLine>
          {/* A line that asks for a choice reads on the 22 line, as the canon's question lines do. */}
          <span className="leading-[22px]">{t('script.tone.preview')}</span>
          <span className="flex flex-wrap gap-2">
            <Button size="36" variant="ghost" iconStart={<X aria-hidden size={16} />} onClick={dismissTone}>
              {t('edit.tone.keepAll')}
            </Button>
            <Button size="36" iconStart={<Check aria-hidden size={16} />} onClick={applyTone}>
              {t('edit.tone.applyAll')}
            </Button>
          </span>
        </ChatAppLine>
      ) : null}
    </ChatLog>
  );
}
