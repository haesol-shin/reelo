import { createContext, useContext, type ReactNode } from 'react';

import { Button } from '@/components/Button/Button';
import { Dialog } from '@/components/Dialog/Dialog';
import { Notice } from '@/components/Notice/Notice';
import { useLocale } from '@/shared/lib/i18n/locale';

import type { EditValue } from './edit-context';
import { makeTimeEta, makeTimeText } from './build-eta';
import { estimatedSeconds, isRemake, scenesToGenerate, stillIsReady } from './model';

/**
 * What the shell says about the voice files before the video starts. Only the
 * shell reads the runtime, so it hands the sentence down through this seat.
 */
export const SceneConfirmNoticeContext = createContext<ReactNode>(null);

export function SceneConfirm({
  edit,
  onOpenChange,
  onStart,
}: {
  edit: EditValue;
  onOpenChange: (open: boolean) => void;
  onStart: () => void;
}) {
  const { t } = useLocale();
  const missing = edit.scenes.flatMap((scene, index) => (stillIsReady(edit.build, scene.id) ? [] : [index + 1]));
  const voiceNotice = useContext(SceneConfirmNoticeContext);
  const remake = isRemake(edit.view);
  const toBuild = scenesToGenerate(edit.view).length;
  const makeTime = edit.view === null
    ? null
    : makeTimeText(makeTimeEta({
      estimatedMs: edit.view.build.estimated_ms,
      sceneCount: edit.scenes.length,
      scenesToBuild: toBuild,
    }));

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title={t('edit.confirm.title')}
      description={remake ? t('edit.confirm.descriptionRemake', { count: toBuild }) : t('edit.confirm.description')}
      label={t('edit.confirm.title')}
      actions={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('edit.confirm.cancel')}
          </Button>
          <Button disabled={!edit.canStartVideo || edit.busy || edit.entryPreview} onClick={onStart}>
            {remake ? t('edit.confirm.restart') : t('edit.confirm.start')}
          </Button>
        </>
      }
    >
      <div data-slot="scene-confirm" className="flex flex-col gap-3">
        {missing.length === 0 ? null : (
          <Notice>{t('edit.confirm.missing', { count: missing.length, numbers: missing.join(', ') })}</Notice>
        )}
        {voiceNotice}
        {edit.canStartVideo ? null : <Notice>{t('edit.error.notConfirmed')}</Notice>}
        {makeTime === null ? null : (
          <p data-slot="scene-confirm-make-time" className="text-[15px] font-bold">
            {t(makeTime.key, makeTime.values)}
          </p>
        )}
        <ol className="flex flex-col gap-1">
          {edit.scenes.map((scene, index) => (
            <li
              key={scene.id}
              className="flex min-h-11 items-center justify-between gap-2 rounded-[var(--radius-row)] bg-[var(--surface-muted)] px-3 text-[15px]"
            >
              <span className="min-w-0 truncate">
                {t('edit.scene.number', { number: index + 1 })} · {scene.beat_label}
              </span>
              <span className="shrink-0 text-[var(--text-muted)]">
                {missing.includes(index + 1) ? `${t('edit.confirm.noPicture')} · ` : ''}
                {t('edit.scene.estimated', { seconds: estimatedSeconds(scene) })}
              </span>
            </li>
          ))}
        </ol>
        <div className="flex items-center justify-between gap-2 text-[15px]">
          <span className="font-bold">{t('edit.confirm.total')}</span>
          <span>{t('edit.confirm.totalValue', { seconds: edit.totalSeconds })}</span>
        </div>
      </div>
    </Dialog>
  );
}
