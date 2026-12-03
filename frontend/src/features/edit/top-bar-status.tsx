import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { Check, Clock } from 'lucide-react';

import { Button } from '@/components/Button/Button';
import { CloseButton } from '@/components/CloseButton/CloseButton';
import { Progress } from '@/components/Progress/Progress';
import { ScrollPane } from '@/components/ScrollPane/ScrollPane';
import { TopBarStatus } from '@/components/TopBarStatus/TopBarStatus';
import { useLocale } from '@/shared/lib/i18n/locale';

import { buildEta, buildEtaText } from './build-eta';
import { useEdit } from './edit-context';

/** The clock the time left counts down on; it ticks only while `active`. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

/**
 * The 480 progress window is non-modal: its scrim starts under the top bar, so
 * the same top bar can still stop the job while the window stays open.
 */
export function EditTopBarStatus({ onShowResult }: { onShowResult: () => void }) {
  const { t } = useLocale();
  const edit = useEdit();
  const [open, setOpen] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const clock = edit.buildClock;
  const now = useNow(clock !== null);

  const running = edit.phase === 'video' || edit.startingOutput;
  const finished = !running && edit.phase === 'done';
  const previous = useRef(false);
  // The same window opens for the check and stays put when the generation job starts.
  useLayoutEffect(() => {
    if (running && !previous.current) setOpen(true);
    previous.current = running;
  }, [running, finished]);

  if (!running && !finished) return null;

  const { done, total } = edit.progress;
  const eta = clock === null
    ? null
    : buildEta({ ...clock, elapsedMs: Number.isNaN(clock.startedAtMs) ? null : now - clock.startedAtMs });
  const etaText = eta === null ? null : buildEtaText(eta);
  const shortEta = eta?.kind === 'minutes' || eta?.kind === 'seconds'
    ? t(eta.kind === 'minutes' ? 'edit.status.shortMinutes' : 'edit.status.shortSeconds', { count: eta.value })
    : null;
  const progressLabel = t('edit.status.making', { done, total });
  const label = finished ? t('edit.status.done') : shortEta === null
    ? progressLabel
    : t('edit.status.makingWithEta', { progress: progressLabel, eta: shortEta });
  const close = () => {
    setOpen(false);
    window.requestAnimationFrame(() => {
      frame.current?.querySelector<HTMLButtonElement>('.top-bar-status__trigger')?.focus();
    });
  };

  return (
    <div ref={frame} className="contents">
      <TopBarStatus
        label={label}
        tone={finished ? 'saved' : 'working'}
        title={t('edit.status.title')}
        description={t('edit.status.description')}
        open={false}
        onOpenChange={(next) => {
          if (next) setOpen(true);
        }}
        className={`min-w-0 [&_.top-bar-status__label]:block [&_.top-bar-status__label]:truncate ${finished ? '' : '[&_.top-bar-status__label]:text-[length:var(--font-size-body)] [&_.top-bar-status__label]:font-[number:var(--font-weight-bold)]'} ${open ? 'top-bar-status__trigger--open' : ''}`}
      />
      <DialogPrimitive.Root open={open} onOpenChange={setOpen} modal={false}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop
            data-slot="progress-scrim"
            className="fixed inset-x-0 top-[var(--layout-topbar-h)] bottom-0 z-[var(--z-panel)] bg-[var(--overlay-dialog-scrim)]"
          />
          <div className="pointer-events-none fixed inset-x-0 top-[var(--layout-topbar-h)] bottom-0 z-[calc(var(--z-panel)+1)] flex items-center justify-center p-4">
            <DialogPrimitive.Popup
              data-slot="progress-window"
              role="dialog"
              aria-label={t('edit.status.title')}
              className="pointer-events-auto relative flex max-h-[calc(100dvh-var(--layout-topbar-h)-32px)] w-[480px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[var(--radius-surface)] bg-[var(--popover)] p-6 shadow-[var(--shadow-float)] outline-none"
            >
              {/* Inside the window progress is drawn in the foreground; only the top bar item is blue. */}
              <div className="flex h-[var(--size-control)] items-center justify-between gap-3">
                <DialogPrimitive.Title className="flex items-center gap-[10px] text-[length:var(--font-size-title)] leading-[var(--line-height-body)] font-bold text-[var(--text-strong)]">
                  {finished ? (
                    <Check aria-hidden className="size-[var(--icon-title)] text-[var(--foreground)]" />
                  ) : (
                    <span className="spinner text-[var(--foreground)] [--icon-inline:var(--icon-title)]" aria-hidden="true" />
                  )}
                  {finished ? t('edit.status.doneTitle') : t('edit.status.title')}
                </DialogPrimitive.Title>
                <DialogPrimitive.Close
                  render={
                    <CloseButton
                      label={t('edit.status.close')}
                      data-slot="progress-close"
                      onClick={close}
                    />
                  }
                />
              </div>
              <DialogPrimitive.Description className="mt-[10px] text-[length:var(--font-size-body)] leading-[var(--line-height-body)] text-[var(--text-muted)]">
                {t('edit.status.description')}
              </DialogPrimitive.Description>
              {finished && edit.video !== null ? (
                <Button
                  data-slot="progress-show-result"
                  className="mt-4 self-start"
                  onClick={() => {
                    setOpen(false);
                    onShowResult();
                  }}
                >
                  {t('edit.status.showResult')}
                </Button>
              ) : null}
              <Progress
                className="mt-6"
                value={done}
                max={Math.max(1, total)}
                label={finished ? t('edit.status.progressDone') : t('edit.status.progressTitle')}
                valueText={`${done}/${total}`}
              />
              {edit.progress.stage === null ? null : (
                <p
                  data-slot="progress-stage"
                  className="mt-3 text-[length:var(--font-size-body)] leading-[var(--line-height-body)] text-[var(--text-strong)]"
                >
                  {edit.progress.stage.counts === null
                    ? t(`edit.status.stage.${edit.progress.stage.name}`)
                    : t('edit.status.stageCount', { stage: t(`edit.status.stage.${edit.progress.stage.name}`), ...edit.progress.stage.counts })}
                </p>
              )}
              {etaText === null ? null : (
                <p
                  data-slot="progress-eta"
                  className="mt-3 text-[length:var(--font-size-body)] leading-[var(--line-height-body)] text-[var(--text-muted)]"
                >
                  {t(etaText.key, etaText.values)}
                </p>
              )}
              <ScrollPane label={t('edit.status.progressLabel')} jumpLabel={t('shell.scroll.jump')} className="mt-4 max-h-80">
                <ul className="flex flex-col gap-3">
                {edit.progress.scenes.map((scene, index) => (
                  <li
                    key={scene.id}
                    data-slot="progress-scene"
                    data-state={scene.state}
                    className="flex h-5 items-center gap-[10px] text-[15px] leading-[18px]"
                  >
                    <span className="inline-flex size-[var(--icon-default)] shrink-0 items-center justify-center" aria-hidden="true">
                      {scene.state === 'done' ? (
                        <Check className="size-[var(--icon-default)] text-[var(--foreground)]" />
                      ) : scene.state === 'running' ? (
                        <span className="spinner text-[var(--foreground)] [--icon-inline:var(--icon-default)]" />
                      ) : (
                        <Clock className="size-[var(--icon-default)] text-[var(--sub)]" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[var(--text-muted)]">
                      {t('edit.scene.number', { number: index + 1 })}
                      {edit.scenes[index] === undefined ? null : ` · ${edit.scenes[index].beat_label}`}
                    </span>
                    <span
                      className={
                        scene.state === 'waiting'
                          ? 'shrink-0 text-[var(--text-muted)]'
                          : 'shrink-0 text-[var(--foreground)]'
                      }
                    >
                      {scene.kept
                        ? t('edit.status.kept')
                        : scene.state === 'done'
                        ? t('edit.status.finished')
                        : scene.state === 'running'
                          ? t('edit.status.working')
                          : t('edit.status.waiting')}
                    </span>
                  </li>
                ))}
                </ul>
              </ScrollPane>
            </DialogPrimitive.Popup>
          </div>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  );
}
