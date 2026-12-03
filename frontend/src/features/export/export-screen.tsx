import { Check } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { Button } from '@/components/Button/Button';
import { EmptyState } from '@/components/EmptyState/EmptyState';
import { Notice } from '@/components/Notice/Notice';
import { ApiProblemError, type Job, type Preset } from '@/shared/api/client';
import { useLocale } from '@/shared/lib/i18n/locale';

import { flushActivity } from './activity';
import { finalArtifactId, jobUsageMetrics, precheckFindsProblem } from './model';
import { PrecheckPanel } from './precheck-panel';
import { ResultCard } from './result-card';
import { Attribution } from './result-facts';
import { ResultPlayer } from './result-player';
import { SceneRail } from './scene-rail';
import {
  claimAutoStart,
  closeCard,
  refreshMetrics,
  reloadExport,
  retryPrecheck,
  saveForNextVideo,
  useExportState,
} from './store';
import './export.css';

/** The longest name a saved next-video setting may have. */
const NAME_LIMIT = 60;

const GENERATION_STAGES: Partial<Record<NonNullable<Job['progress']['stage']>, string>> = {
  tts: 'voice',
  align: 'captions',
  layer: 'scenes',
  still: 'scenes',
  clip: 'scenes',
  mix: 'sound',
  assemble: 'assemble',
  srt: 'captions',
};

/**
 * The export step. It reads the video the edit step made: before the mp4
 * exists it runs the check before output and shows the check when the check
 * finds something to look at or a start fails, otherwise it starts the making
 * by itself;
 * while a job runs it only says so (the progress belongs to the top bar of the
 * edit step) and once the mp4 is there it shows the preview and result card.
 */
export function ExportScreen({
  unseen,
  onPickScene,
  onEdit,
  onStart,
  onRetryGeneration,
  onSavePreset,
  jobReadFailed,
  preparePercent = null,
  prepareNotice = null,
}: {
  /** Scenes with a change the user has not looked at yet. */
  unseen: readonly string[];
  /** A scene the user pressed to change; the caller makes it the request target. */
  onPickScene: (sceneId: string) => void;
  onEdit: () => void;
  onStart: (revision: number) => Promise<boolean>;
  onRetryGeneration: (job: Job) => Promise<boolean>;
  onSavePreset: (preset: Preset) => void;
  jobReadFailed: boolean;
  /** The percent the voice models are at while the start button waits for them; `null` when it does not wait. */
  preparePercent?: number | null;
  /** What the caller says about models that cannot move: a retry sentence or a failure with its retry. */
  prepareNotice?: ReactNode;
}) {
  const { t } = useLocale();
  const state = useExportState();
  const [playerSeconds, setPlayerSeconds] = useState<number | null>(null);
  const [submission, setSubmission] = useState<'idle' | 'starting' | 'failed' | 'not-retryable'>('idle');
  const { videoId, phase } = state;
  const measured = useMemo(() => jobUsageMetrics(videoId ?? '', state.history), [videoId, state.history]);
  useEffect(() => {
    if (phase === 'ready' && videoId !== null) flushActivity(videoId);
  }, [phase, videoId]);

  const view = state.view;
  const artifactId = finalArtifactId(view);
  const estimated = view !== null && view.build.estimated_ms > 0 ? Math.round(view.build.estimated_ms / 1000) : null;
  const seconds = playerSeconds ?? estimated;
  const exact = playerSeconds !== null;

  const submit = async (action: () => Promise<boolean>) => {
    if (submission === 'starting') return;
    setSubmission('starting');
    try {
      if (await action()) {
        setSubmission('idle');
        onEdit();
      } else {
        setSubmission('failed');
      }
    } catch (error) {
      setSubmission(error instanceof ApiProblemError && error.code === 'job_not_retryable'
        ? 'not-retryable'
        : 'failed');
    }
  };

  /*
   * The check before output shows when it finds something to look at. A clean
   * check starts the making itself, once per revision however often this screen
   * mounts, so the edit step's confirmation is the only press; a refused start
   * shows the check with its own sentence and both next actions.
   */
  const { precheck } = state;
  const confirmed = view !== null && view.video.stage === 'scenes_confirmed';
  const clean = precheck.status === 'done' && precheck.report !== null && view !== null &&
    !precheckFindsProblem(view, precheck.report);
  useEffect(() => {
    if (phase !== 'idle' || !confirmed || !clean || view === null) return;
    if (!claimAutoStart(view)) return;
    void submit(() => onStart(view.video.revision));
  });

  const refreshUsage = () => {
    if (videoId !== null) flushActivity(videoId);
    refreshMetrics();
  };

  /** Dismissing the card always goes back to the finished edit view. */
  const returnToEdit = () => {
    closeCard();
    onEdit();
  };

  const body = (() => {
    if (state.phase === 'empty' || (state.phase === 'idle' && view?.video.scene_order.length === 0)) {
      return (
        <EmptyState
          title={t('export.empty.title')}
          actions={<Button onClick={onEdit}>{t('export.toEdit')}</Button>}
        >
          {t('export.empty.body')}
        </EmptyState>
      );
    }
    if (state.phase === 'loading') {
      return (
        <p role="status" className="export-muted">
          {t('export.loading')}
        </p>
      );
    }
    if (state.phase === 'failed' || view === null) {
      return (
        <EmptyState
          tone="error"
          title={t('export.failed.title')}
          actions={<Button onClick={reloadExport}>{t('export.failed.retry')}</Button>}
        >
          {t('export.failed.body')}
        </EmptyState>
      );
    }
    if (state.phase === 'making') {
      return (
        <EmptyState
          title={t('export.making.title')}
          actions={<Button variant="secondary" onClick={onEdit}>{t('export.toEdit')}</Button>}
        >
          {t('export.making.body')}
          {jobReadFailed ? ` ${t('export.generation.readFailed')}` : null}
        </EmptyState>
      );
    }
    if (state.phase === 'incomplete' && state.stopped !== null) {
      const job = state.stopped;
      const failed = job.state === 'failed';
      const stage = job.error?.stage ?? job.progress.stage;
      const label = stage === null ? undefined : GENERATION_STAGES[stage];
      const retryBlock = job.attempt >= job.max_attempts ? 'retryLimit'
        : submission === 'not-retryable' ? 'retryRefused'
        : failed && job.error?.retryable !== true ? 'retryNeedsChange'
        : null;
      const explanation = [
        failed ? t(`errors.job.${job.error?.code ?? 'unknown'}`) : null,
        job.error?.code === 'disk_full' ? t('export.generation.freeSpace') : null,
        retryBlock !== null ? t(`export.generation.${retryBlock}`)
          : submission === 'failed' ? t('export.start.failed')
          : failed ? t('export.generation.tryAgain') : null,
        label === undefined ? null : t('export.generation.stage', { stage: t(`export.generation.${label}`) }),
      ].filter(Boolean).join(' ');
      return (
        <EmptyState
          tone={failed ? 'error' : 'neutral'}
          title={t(failed ? 'export.generation.failed' : 'export.generation.cancelled')}
          actions={
            <>
              <Button variant="secondary" onClick={onEdit}>{t('export.toEdit')}</Button>
              {retryBlock === null ? (
                <Button disabled={submission === 'starting'} onClick={() => void submit(() => onRetryGeneration(job))}>
                  {t('export.generation.retry')}
                </Button>
              ) : null}
            </>
          }
        >
          {explanation}
        </EmptyState>
      );
    }
    if (state.phase === 'idle') {
      const checking = precheck.status === 'idle' || precheck.status === 'running';
      const startError = submission === 'failed' || submission === 'not-retryable' ? submission : null;
      if (confirmed && startError === null && (checking || clean)) {
        return (
          <>
            {prepareNotice}
            <p role="status" className="export-muted">
              {t(clean ? 'export.start.starting' : 'export.precheck.running')}
            </p>
          </>
        );
      }
      return (
        <PrecheckPanel
          view={view}
          status={state.precheck.status}
          report={state.precheck.report}
          starting={submission === 'starting'}
          startError={startError}
          preparePercent={preparePercent}
          prepareNotice={prepareNotice}
          onRetry={retryPrecheck}
          onStart={() => void submit(() => onStart(view.video.revision))}
          onEdit={onEdit}
        />
      );
    }
    return null;
  })();

  const name = Array.from(view?.video.topic.trim() ?? '').slice(0, NAME_LIMIT).join('') || t('export.next.name');
  // The saved mark stays until the video's settings change.
  const presetKept = state.preset === 'saved' && view !== null &&
    state.presetSettings === JSON.stringify(view.video.settings);
  const nextVideoAction = (
    <>
      <div className="export-actions export-actions--start">
        <Button
          variant="ghost"
          disabled={state.preset === 'saving' || presetKept}
          iconStart={presetKept ? <Check aria-hidden size={16} /> : undefined}
          onClick={() => saveForNextVideo(name, onSavePreset)}
        >
          {state.preset === 'saving' ? t('export.next.saving') : t(presetKept ? 'export.next.kept' : 'export.next.save')}
        </Button>
      </div>
      {state.preset === 'failed' ? <Notice tone="error">{t('export.next.failed')}</Notice> : null}
    </>
  );

  return (
    <section
      data-slot="stage-panel"
      data-stage="export"
      data-phase={state.phase}
      aria-label={t('export.screen')}
      className="export-stage"
    >
      {view === null || state.phase === 'loading' ? null : (
        <SceneRail view={view} unseen={unseen} onPick={onPickScene} />
      )}
      {view !== null && state.phase === 'ready' && artifactId !== null ? (
        <>
          <div data-slot="export-main" className="export-main">
            <h2 className="export-title">{t('export.card.title')}</h2>
            <ResultPlayer artifactId={artifactId} estimateSeconds={estimated} onDuration={setPlayerSeconds} />
            {state.cardOpen ? null : <Attribution view={view} />}
          </div>
          {state.cardOpen && (
            <ResultCard
              key={artifactId}
              view={view}
              artifactId={artifactId}
              seconds={seconds}
              exact={exact}
              metrics={state.metrics}
              measured={measured}
              onDuration={setPlayerSeconds}
              onClose={returnToEdit}
              onShowUsage={refreshUsage}
              nextVideoAction={nextVideoAction}
            />
          )}
        </>
      ) : (
        <div data-slot="export-main" className="export-main export-main--wide">
          {body}
        </div>
      )}
    </section>
  );
}
