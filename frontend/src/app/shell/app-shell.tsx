import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react';

import { useEditOptional, type EditValue } from '@/features/edit/edit-context';
import { EditNoticeToast } from '@/features/edit/edit-notice';
import { SceneConfirmNoticeContext } from '@/features/edit/scene-confirm';
import { useActivityReporting } from '@/features/export/activity';
import { precheckFindsProblem } from '@/features/export/model';
import { claimAutoStart, rearmAutoStart, useExportSession, useExportState } from '@/features/export/store';
import { PrepareNotice } from '@/features/runtime/prepare-notice';
import { Notice } from '@/components/Notice/Notice';
import { ReorderMessagesContext, type ReorderMessages } from '@/components/ReorderList/ReorderList';
import { ScrollPane } from '@/components/ScrollPane/ScrollPane';
import { StageScrollProvider } from '@/shared/lib/stage-scroll';
import { useLocale } from '@/shared/lib/i18n/locale';
import { cn } from '@/shared/lib/utils';
import { useViewportInsets } from '@/shared/lib/visual-viewport';

import { ConversationLog } from './conversation';
import { EditBridge } from './edit-bridge';
import { ToastAnchor } from '@/components/Toast/Toast';
import { MyVideosPanel } from './my-videos-panel';
import { EditPrepareNotice, EditPrepareProvider, useEditPrepare } from './edit-prepare';
import { ShellViewProvider } from './shell-view';
import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';
import { type Stage, type View } from './shell-config';

/** Below this a scroll is a stray pixel, not a reader moving down the screen. */
const SCROLLED_AT = 24;

/**
 * The widest work face: the scene list, the 9:16 preview at 462 / 796 of the
 * face height with a gutter on each side, and the editor at its widest.
 */
const STAGE_MAX_WIDTH =
  'calc(var(--layout-scene-col-w) + var(--layout-gutter) * 2 + 100cqh * 462 / 796 * 9 / 16 + var(--layout-scene-panel-max-w))';
const EDIT_STAGE_MAX_WIDTH =
  'calc(var(--layout-scene-col-w) + var(--layout-gutter) * 2 + 318px + var(--layout-scene-panel-max-w))';

/**
 * The scene check's own word about the voice files: the notice a stopped or
 * retrying download owes, or a sentence while the files are still coming.
 */
function SceneConfirmVoiceNotice() {
  const { t } = useLocale();
  const prepare = useEditPrepare();
  if (prepare.view.state === 'waiting' && !prepare.retrying) {
    return <Notice>{t('shell.prepare.waiting')}</Notice>;
  }
  return <PrepareNotice status={prepare} />;
}

/**
 * After the scene check the edit screen stays in place while the output check
 * runs and the making starts. Only a check that finds something to look at, or
 * a start that does not go through, hands over to the export screen.
 */
function EditStart({ videoId, edit, onDone, onProblem }: {
  videoId: string;
  edit: EditValue;
  onDone: () => void;
  onProblem: () => void;
}) {
  const [seed] = useState(edit.view);
  useExportSession(videoId, seed);
  const state = useExportState();
  const settled = useRef(false);

  useEffect(() => {
    if (settled.current || state.videoId !== videoId) return;
    const { phase, precheck, view } = state;
    if (phase === 'loading') return;
    if (phase === 'incomplete' && view !== null) {
      // This is a new confirmation in edit, not a retry of the retained job.
      settled.current = true;
      edit.generateVideo(view.video.revision).then((started) => (started ? onDone() : onProblem()), onProblem);
      return;
    }
    if (phase !== 'idle' || view === null) {
      settled.current = true;
      onProblem();
      return;
    }
    if (precheck.status === 'idle' || precheck.status === 'running') return;
    settled.current = true;
    if (precheck.report !== null && !precheckFindsProblem(view, precheck.report) && claimAutoStart(view)) {
      edit.generateVideo(view.video.revision).then((started) => (started ? onDone() : onProblem()), onProblem);
    } else {
      onProblem();
    }
  });

  return null;
}

function ExportHandoff({ videoId, view, draftWaiting, onStage }: {
  videoId: string | null;
  view: View;
  draftWaiting: boolean;
  onStage: (stage: Stage) => void;
}) {
  const edit = useEditOptional();
  const output = useExportState();
  const delivered = useRef<string | null>(null);
  const [starting, setStarting] = useState(false);
  const editForVideo = edit?.video?.id === videoId ? edit : null;
  const checking = view === 'export' && output.videoId === videoId && output.precheck.status === 'running';
  useActivityReporting(videoId, draftWaiting || checking || editForVideo?.jobWaiting === true);

  useEffect(() => {
    if (editForVideo === null) return;
    if (view === 'edit' && editForVideo.confirmedForOutput && !starting) {
      // A new confirmation starts the making again; coming back to the result never does.
      if (videoId !== null) rearmAutoStart(videoId);
      setStarting(true);
    } else if (view !== 'edit' && starting) {
      editForVideo.acknowledgeOutput();
      setStarting(false);
    }
    const finished = editForVideo.finishedGeneration;
    if (finished != null) {
      const attempt = `${finished}:${editForVideo.job?.attempt}`;
      if (attempt !== delivered.current) {
        delivered.current = attempt;
        if (view === 'edit' && editForVideo.job?.state !== 'cancelled') onStage('export');
      }
    }
  }, [editForVideo, onStage, starting, videoId, view]);

  return starting && view === 'edit' && videoId !== null && editForVideo !== null ? (
    <EditStart
      videoId={videoId}
      edit={editForVideo}
      onDone={() => {
        editForVideo.acknowledgeOutput();
        setStarting(false);
      }}
      onProblem={() => {
        editForVideo.acknowledgeOutput();
        setStarting(false);
        onStage('export');
      }}
    />
  ) : null;
}

/**
 * The frame: a collapsed rail, the top bar, one body area and, on a phone, the
 * input docked at the bottom. The conversation column keeps the phone ratio of
 * its height, so the picture beside it never has to be squashed, and its log
 * opens with the sentence the video started from.
 */
export function AppShell({
  view,
  videoId = null,
  projectId = null,
  sentence = null,
  brand,
  onNewVideo,
  onOpenProject,
  onStage,
  draftWaiting = false,
  header,
  jobStatus,
  announcer,
  composer,
  children,
}: {
  view: View;
  videoId?: string | null;
  projectId?: string | null;
  /** The sentence the user sent on the first screen. */
  sentence?: string | null;
  brand: ReactNode;
  onNewVideo: () => void;
  onOpenProject: (projectId: string) => void;
  onStage: (stage: Stage) => void;
  draftWaiting?: boolean;
  header?: ReactNode;
  jobStatus?: ReactNode;
  /** Stays mounted in every state so a screen reader hears each change once. */
  announcer?: ReactNode;
  composer: ReactNode | null;
  children: ReactNode;
}) {
  const { t } = useLocale();
  const reorderMessages = useMemo<ReorderMessages>(() => ({
    instructions: t('shell.reorder.instructions'),
    pickedUp: (position, total) => t('shell.reorder.pickedUp', { position, total }),
    movedTo: (position, total) => t('shell.reorder.movedTo', { position, total }),
    droppedAt: (position, total) => t('shell.reorder.droppedAt', { position, total }),
    cancelled: t('shell.reorder.cancelled'),
  }), [t]);
  const { inset, keyboardOpen } = useViewportInsets();
  const [scrolled, setScrolled] = useState(false);
  const [myVideosOpen, setMyVideosOpen] = useState(false);
  const myVideosTrigger = useRef<HTMLButtonElement>(null);
  const myVideosOpener = useRef<HTMLButtonElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const openMyVideos = (opener: HTMLButtonElement) => {
    myVideosOpener.current = opener;
    setMyVideosOpen(true);
  };
  const closeMyVideos = () => setMyVideosOpen(false);
  useLayoutEffect(() => {
    workspaceRef.current?.toggleAttribute('inert', myVideosOpen);
    if (myVideosOpen || myVideosOpener.current === null) return;
    const opener = myVideosOpener.current;
    myVideosOpener.current = null;
    (opener.isConnected ? opener : myVideosTrigger.current)?.focus({ preventScroll: true });
  }, [myVideosOpen]);
  const newVideo = () => {
    if (myVideosOpen) closeMyVideos();
    onNewVideo();
  };
  const stage: Stage | null = view === 'first' ? null : view;
  const [work, setWork] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setScrolled(false);
  }, [view]);

  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const next = event.currentTarget.scrollTop > SCROLLED_AT;
    setScrolled((previous) => (previous === next ? previous : next));
  };

  return (
    <ReorderMessagesContext.Provider value={reorderMessages}>
    <ShellViewProvider value={view}>
      <ToastAnchor.Provider value={work}>
      <EditBridge key={videoId} active={view === 'edit' || view === 'export'} previewOnEntry={view === 'edit'} videoId={videoId}>
        <ExportHandoff videoId={videoId} view={view} draftWaiting={draftWaiting} onStage={onStage} />
        <EditNoticeToast />
        <main
          data-screen="app"
          className="relative flex w-full overflow-hidden bg-[var(--surface)] md:bg-[var(--background)]"
          onClickCapture={(event) => {
            if (!myVideosOpen || !(event.target instanceof Element)) return;
            if (event.target.closest('[data-slot="sidebar"]') !== null &&
                !myVideosTrigger.current?.contains(event.target)) closeMyVideos();
          }}
          // A phone keyboard covers the bottom of the layout viewport without
          // resizing it, so the shell gives up exactly the covered height. The dock
          // then ends at the top of the keys instead of riding over the stage.
          style={{ height: keyboardOpen ? `calc(100dvh - ${inset}px)` : '100dvh' }}
        >
          {announcer}
          <Sidebar
            view={view}
            onNewVideo={newVideo}
            onMyVideos={() => {
              if (myVideosOpen) closeMyVideos();
              else if (myVideosTrigger.current !== null) openMyVideos(myVideosTrigger.current);
            }}
            myVideosOpen={myVideosOpen}
            myVideosRef={myVideosTrigger}
            brand={brand}
          />
          {myVideosOpen ? (
            <MyVideosPanel
              openProjectId={projectId}
              onClose={closeMyVideos}
              onNewVideo={newVideo}
              onOpenProject={(id) => {
                closeMyVideos();
                onOpenProject(id);
              }}
            />
          ) : null}
          <div ref={workspaceRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
            <EditPrepareProvider active={view === 'edit'}>
              <SceneConfirmNoticeContext.Provider value={<SceneConfirmVoiceNotice />}>
                <TopBar
                  view={view}
                  videoId={videoId}
                  onStage={onStage}
                  onNewVideo={newVideo}
                  onMyVideos={openMyVideos}
                  status={keyboardOpen ? jobStatus : null}
                />
              </SceneConfirmNoticeContext.Provider>
              {view === 'edit' && !keyboardOpen ? <EditPrepareNotice /> : null}
            </EditPrepareProvider>
            {/* While the keys are up the phone shows the sheet: step, panel and input. */}
            {keyboardOpen ? null : header}
            {/*
              From the first draft on, the conversation and the work area are two
              white faces on the app backdrop, a gap apart, so the eye never reads
              them as one sheet. The first screen has neither face.
            */}
            <div
              data-slot="workspace"
              style={stage === null ? undefined : { containerType: 'size' }}
              className={cn(
                'flex min-h-0 flex-1',
                stage !== null && 'md:gap-[var(--space-24)] md:bg-[var(--background)] md:p-[var(--space-24)]',
              )}
            >
              {stage !== null && composer !== null ? (
                <div
                  data-slot="conversation"
                  className="hidden shrink-0 flex-col rounded-[var(--radius-card)] bg-[var(--surface)] p-[var(--layout-gutter)] md:flex md:shadow-[var(--shadow-float)]"
                  // The width follows the face height (the row is the size container), so the
                  // 380 / 796 phone ratio of the layout tokens holds at every window size and engine.
                  style={{ width: 'calc(100cqh * 380 / 796)' }}
                >
                  <h2 className="mb-[calc(14px-(var(--size-control)-26px)/2)] pt-[calc((var(--size-control)-26px)/2)] text-[22px] leading-[26px] font-bold text-[var(--text-strong)]">
                    {t('shell.conversation.title')}
                  </h2>
                  <div className="flex min-h-0 flex-1 flex-col gap-2">
                    <ConversationLog stage={stage} sentence={sentence} draftWaiting={draftWaiting} />
                    {composer}
                  </div>
                </div>
              ) : null}
              <section
                ref={setWork}
                data-slot="stage"
                className={cn(
                  'relative flex min-h-0 min-w-0 flex-1 flex-col',
                  stage !== null &&
                    'md:mx-auto md:overflow-hidden md:rounded-[var(--radius-card)] md:bg-[var(--surface)] md:shadow-[var(--shadow-float)]',
                )}
                // The work face is as wide as the scene list, the 9:16 preview with its
                // side gutters and the widest editor; the rest of the row is split on
                // both sides so the face sits in the middle of the room beside the chat.
                style={stage === null ? undefined : { maxWidth: view === 'edit' ? EDIT_STAGE_MAX_WIDTH : STAGE_MAX_WIDTH }}
              >
                {stage === 'edit' || stage === 'export' ? (
                  <ScrollPane
                    key={stage}
                    className="min-h-0 flex-1"
                    viewportSlot="stage-scroll"
                    label={t(`shell.stage.${stage}`)}
                    jumpLabel={t('shell.scroll.jump')}
                    onScroll={onScroll}
                  >
                    <StageScrollProvider scrolled={scrolled}>{children}</StageScrollProvider>
                  </ScrollPane>
                ) : (
                  <div
                    data-slot="stage-scroll"
                    className={cn('flex min-h-0 flex-1 flex-col', stage === null && 'overflow-y-auto [scroll-padding-block:var(--focus-ring-room)]')}
                  >
                    <StageScrollProvider scrolled={false}>{children}</StageScrollProvider>
                  </div>
                )}
                {stage !== null && composer !== null ? (
                  <div data-slot="composer-dock" className="shrink-0 px-3 pb-3 md:hidden">
                    {composer}
                  </div>
                ) : null}
              </section>
            </div>
          </div>
        </main>
      </EditBridge>
      </ToastAnchor.Provider>
    </ShellViewProvider>
    </ReorderMessagesContext.Provider>
  );
}
