import { useRef, type ReactNode } from 'react';

import { useConcept } from '@/features/concept/store';
import { useEditOptional } from '@/features/edit/edit-context';
import { EditNextAction } from '@/features/edit/next-action';
import { EditTopBarStatus } from '@/features/edit/top-bar-status';
import { ExportNextAction, SaveActions } from '@/features/export/next-action';
import { finalArtifactId, srtReady } from '@/features/export/model';
import { openResultCard } from '@/features/export/store';
import { waitingPercent } from '@/features/runtime/prepare';
import { useScript } from '@/features/script/store';
import { useLocale } from '@/shared/lib/i18n/locale';
import { MenuButton } from '@/components/MenuButton/MenuButton';
import { TopBarItem } from '@/components/TopBarItem/TopBarItem';

import { useEditPrepare } from './edit-prepare';
import { HistoryButtons } from './history-buttons';
import { type Stage, type View } from './shell-config';
import { StageIndicator, StageMenu } from './stage-nav';

/**
 * The edit stage's make-video button with what the voice models are doing. The
 * sentence for a download that cannot move floats over the work surface
 * (`EditPrepareNotice`), so the bar keeps its layout and the tabs stay free.
 */
function EditAction() {
  const prepare = useEditPrepare();
  const edit = useEditOptional();
  const script = useScript();
  const rewriting = script?.document.id.split('#')[0] === edit?.video?.id &&
    (script?.busy || (script?.rewrites.length ?? 0) > 0 || script?.settings != null || script?.tone != null);
  const held = edit?.phase !== 'video' && (edit?.chatBusy || edit?.pending != null || rewriting);
  // A finished video nothing has changed since keeps the result card's save actions in the bar;
  // the make button comes back with the first change.
  const finished = edit !== null && edit !== undefined && edit.video !== null && !edit.busy &&
    edit.phase !== 'video' && edit.phase !== 'stills' && edit.pending === null &&
    finalArtifactId(edit.view) !== null;
  if (finished) {
    return (
      <SaveActions
        videoId={edit.video?.id ?? null}
        mp4Ready
        captionReady={srtReady(edit.view)}
      />
    );
  }
  return (
    <fieldset disabled={held} className="contents">
      <EditNextAction preparePercent={waitingPercent(prepare.view)} />
    </fieldset>
  );
}

/**
 * The video's name after undo. The bar cuts a long name short, so the
 * menu heads with the whole name and offers the same actions as the rail.
 */
function VideoTitle({ onNewVideo, onMyVideos }: {
  onNewVideo?: () => void;
  onMyVideos?: (opener: HTMLButtonElement) => void;
}) {
  const { t } = useLocale();
  const concept = useConcept();
  const trigger = useRef<HTMLButtonElement>(null);
  const title = concept?.document.topic.trim() ?? '';
  if (title === '') return null;
  return (
    <MenuButton
      label={t('shell.title.menu')}
      heading={title}
      trigger={<TopBarItem ref={trigger} label={title} data-slot="video-title" className="max-w-80" />}
      triggerTip={t('shell.title.open')}
      items={[
        ...(onNewVideo === undefined ? [] : [{ value: 'new', label: t('shell.nav.newVideo') }]),
        ...(onMyVideos === undefined ? [] : [{ value: 'list', label: t('shell.nav.myVideos') }]),
      ]}
      onSelect={(value) => {
        if (value === 'new') onNewVideo?.();
        if (value === 'list' && trigger.current !== null) onMyVideos?.(trigger.current);
      }}
    />
  );
}

/**
 * The right-hand action of the edit and export steps (SPEC 10a.2). The concept
 * and script steps carry their next action at the foot of their own screen, so
 * the bar draws no second button under the same name.
 */
function NextAction({ stage, videoId }: { stage: Stage; videoId: string | null }) {
  if (stage === 'edit') return <EditAction />;
  if (stage === 'export') return <ExportNextAction videoId={videoId} />;
  return null;
}

/**
 * Undo and the video's name on the left, the step tabs in the middle, the
 * next action on the right. The app name is not written here: the rail's logo
 * carries it. The phone swaps the tabs for the step menu, and its middle seat
 * also carries the short job status while a phone keyboard covers the header,
 * so the step menu and the action keep their own space. The first screen has
 * no top bar at all (SPEC 10a.2).
 */
export function TopBar({
  view,
  videoId = null,
  onStage,
  onNewVideo,
  onMyVideos,
  status,
}: {
  view: View;
  videoId?: string | null;
  onStage: (stage: Stage) => void;
  onNewVideo?: () => void;
  onMyVideos?: (opener: HTMLButtonElement) => void;
  status?: ReactNode;
}) {
  if (view === 'first') return null;
  const stage: Stage = view;

  return (
    <header
      data-slot="top-bar"
      // The desktop bar is a white strip 56 high whose controls hang 6 from its top edge.
      className="relative flex min-h-[var(--layout-topbar-h)] shrink-0 items-center gap-3 bg-[var(--surface)] px-4 md:h-14 md:min-h-0 md:items-start md:gap-4 md:pt-1.5"
    >
      {/* The name sits 12 after undo. */}
      <div className="hidden min-w-0 gap-3 md:flex">
        <HistoryButtons view={view} />
        <VideoTitle onNewVideo={onNewVideo} onMyVideos={onMyVideos} />
      </div>
      <div className="shrink-0 md:hidden">
        <StageMenu current={stage} onSelect={onStage} />
      </div>
      <div className="absolute left-1/2 hidden -translate-x-1/2 md:block">
        <StageIndicator current={stage} onSelect={onStage} />
      </div>
      {view === 'edit' || view === 'export' ? (
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2 md:min-h-[var(--size-control)]">
          {view === 'edit' ? <EditTopBarStatus
              onShowResult={() => {
                if (videoId !== null) openResultCard(videoId);
                onStage('export');
              }}
            /> : status}
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 items-center md:min-h-[var(--size-control)]">{status}</div>
      )}
      <NextAction stage={stage} videoId={videoId} />
    </header>
  );
}
