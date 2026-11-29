import { Toast } from '@/components/Toast/Toast';
import { useLocale } from '@/shared/lib/i18n/locale';

import { useEditOptional } from './edit-context';

/**
 * The one toast of the edit and export steps: what a voice or BGM change does,
 * and the note that a caption box was drawn as the plain band. It stays mounted
 * across both steps, so a note from a finished video survives the hand-off.
 */
export function EditNoticeToast() {
  const { t, language } = useLocale();
  const edit = useEditOptional();
  const notice = edit?.notice ?? null;
  if (edit === null || notice === null) return null;

  let text: string;
  if (notice.kind === 'caption') {
    text = notice.message;
  } else if (notice.kind === 'bgm') {
    text = t('edit.settings.appliedBgm');
  } else {
    const name = edit.voices.find((voice) => voice.id === notice.voiceId)?.label[language] ?? notice.voiceId ?? '';
    text = t('edit.settings.appliedVoice', { name });
  }
  return <Toast key={notice.id} open durationMs={4000}>{text}</Toast>;
}
