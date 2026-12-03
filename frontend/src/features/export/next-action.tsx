import { Button } from '@/components/Button/Button';
import { Tooltip } from '@/components/Tooltip/Tooltip';
import { useLocale } from '@/shared/lib/i18n/locale';

import { downloadUrl } from './api';
import { startDownload } from './download';
import { srtReady } from './model';
import { BarNotice } from './save-toast';
import { useExportState } from './store';

/**
 * The caption file button beside the mp4 seat, named for the file's use only;
 * the file type stays in the tooltip. It waits until the caption file exists.
 */
function CaptionSave({ videoId, ready }: { videoId: string | null; ready: boolean }) {
  const { t } = useLocale();
  const button = (
    <Button
      variant="ghost"
      className="shrink-0 whitespace-nowrap"
      disabled={!ready}
      onClick={() => {
        if (ready && videoId !== null) startDownload(downloadUrl(videoId, 'srt'));
      }}
    >
      {t('export.caption.save')}
    </Button>
  );
  // The seat mounts before the file exists; a fresh tooltip per state keeps it bound to the current trigger.
  return (
    <Tooltip key={ready ? 'ready' : 'waiting'} content={t('export.caption.saveReason')} side="bottom">
      {ready ? button : <span tabIndex={0} className="inline-flex shrink-0">{button}</span>}
    </Tooltip>
  );
}

/**
 * The two save actions of a finished video: the caption file beside a named
 * primary button that saves the mp4. Until a file exists its button stays dimmed
 * and the reason shows on hover and on focus. The seat also holds the notice
 * every save button shows.
 */
export function SaveActions({ videoId, mp4Ready, captionReady }: {
  videoId: string | null;
  mp4Ready: boolean;
  captionReady: boolean;
}) {
  const { t } = useLocale();
  const state = useExportState();
  // While the result window is open it holds the notice itself, so only one shows.
  const windowOpen = state.cardOpen && state.phase === 'ready';
  const button = (
    <Button
      data-slot="next-action"
      className="min-w-[calc(var(--space-48)*3)] shrink-0 px-4 whitespace-nowrap"
      disabled={!mp4Ready}
      onClick={() => {
        if (mp4Ready && videoId !== null) startDownload(downloadUrl(videoId, 'mp4'));
      }}
    >
      {t('export.save.mp4')}
    </Button>
  );

  return (
    <>
      <CaptionSave videoId={videoId} ready={captionReady} />
      {mp4Ready ? (
        button
      ) : (
        <Tooltip content={t('export.save.mp4Reason')} side="bottom">
          <span tabIndex={0} className="inline-flex shrink-0" data-slot="next-action-seat">
            {button}
          </span>
        </Tooltip>
      )}
      {windowOpen ? null : <BarNotice />}
    </>
  );
}

/**
 * The top bar seat of the export step. A result is downloadable only for the
 * current workspace video. The seat stays for the whole export step.
 */
export function ExportNextAction({ videoId }: { videoId: string | null }) {
  const state = useExportState();
  const current = videoId !== null && state.videoId === videoId;
  return (
    <SaveActions
      videoId={videoId}
      mp4Ready={current && state.phase === 'ready'}
      captionReady={current && state.phase !== 'making' && srtReady(state.view)}
    />
  );
}
