import { useId, useState, type ReactNode } from 'react';

import { Button } from '@/components/Button/Button';
import { CloseButton } from '@/components/CloseButton/CloseButton';
import { Dialog, DialogClose } from '@/components/Dialog/Dialog';
import type { VideoView } from '@/shared/api/client';
import { useLocale } from '@/shared/lib/i18n/locale';

import { downloadUrl, type Metrics } from './api';
import { startDownload } from './download';
import type { JobUsage } from './model';
import { Attribution, ResultFacts, UsageSection } from './result-facts';
import { ResultPlayer } from './result-player';
import { WindowNotice } from './save-toast';

/** The finished video, its facts and usage, and the actions that leave or save it. */
export function ResultCard({
  view,
  artifactId,
  seconds,
  exact,
  metrics,
  measured,
  onDuration,
  onClose,
  onShowUsage,
  nextVideoAction,
}: {
  view: VideoView;
  artifactId: string;
  seconds: number | null;
  exact: boolean;
  metrics: Metrics | null;
  measured: JobUsage;
  onDuration: (seconds: number) => void;
  onClose: () => void;
  onShowUsage: () => void;
  nextVideoAction?: ReactNode;
}) {
  const { t } = useLocale();
  const titleId = useId();
  const usageId = useId();
  const [usageOpen, setUsageOpen] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      labelledBy={titleId}
      className="export-result-dialog"
    >
      <div data-slot="result-card" className="export-result">
        <WindowNotice />
        <div className="export-result__media">
          <ResultPlayer artifactId={artifactId} estimateSeconds={seconds} onDuration={onDuration} />
          <Attribution view={view} />
        </div>
        <div className="export-result__side">
          <div className="export-result__head">
            <h2 id={titleId} className="export-result__title">
              {t('export.card.doneTitle')}
            </h2>
            <DialogClose
              render={<CloseButton label={t('export.card.close')} className="focus-ring--inset" />}
            />
          </div>
          <p className="export-result__description">{t('export.card.description')}</p>
          <div className="export-result__facts">
            <ResultFacts
              view={view}
              seconds={seconds}
              exact={exact}
              usageOpen={usageOpen}
              usageId={usageId}
              onToggleUsage={() => {
                setUsageOpen(!usageOpen);
                if (!usageOpen) onShowUsage();
              }}
            />
            {usageOpen ? (
              <UsageSection id={usageId} videoId={view.video.id} metrics={metrics} measured={measured} />
            ) : null}
          </div>
          {nextVideoAction == null ? null : (
            <div className="export-result__next">{nextVideoAction}</div>
          )}
          <div className="export-result__actions" data-toast-above>
            <DialogClose render={<Button variant="secondary">{t('export.toEdit')}</Button>} />
            <Button onClick={() => startDownload(downloadUrl(view.video.id, 'mp4'))}>
              {t('export.save.mp4')}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
