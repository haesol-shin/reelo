import { useCallback, useEffect, useRef, useState } from 'react';

import {
  ApiProblemError,
  RevisionConflictError,
  createProject,
  createVideo,
  messageKeyOf,
  readJob,
  submitDraft,
  type Language,
  type Preset,
} from '@/shared/api/client';
import {
  attachConceptExtras,
  beginConcept,
  getConceptSnapshot,
  reloadConcept,
  resumeConcept,
  setConceptDraftQueued,
  useConcept,
} from '@/features/concept/store';
import type { Attachment } from '@/features/concept/types';
import { resetRememberedScene } from '@/features/edit/edit-context';
import { clearSceneConfirmRequest, requestSceneConfirm } from '@/features/edit/scene-confirm-request';
import { openResultCard } from '@/features/export/store';
import { useRuntimeHead } from '@/features/runtime/use-runtime-head';
import { LocaleProvider, useLocale } from '@/shared/lib/i18n/locale';
import { useSession, type SessionResult } from '@/shared/lib/session';
import { useJob } from '@/shared/lib/use-job';
import { VisualViewportProvider } from '@/shared/lib/visual-viewport';
import { CloseButton } from '@/components/CloseButton/CloseButton';
import { Notice, type NoticeTone } from '@/components/Notice/Notice';

import { FirstScreen } from './first-screen';
import { ConceptRoute } from './routes/concept';
import { EditRoute } from './routes/edit';
import { ExportRoute } from './routes/export';
import { ScriptRoute } from './routes/script';
import { AppShell } from './shell/app-shell';
import { PlaceholderComposer } from './shell/composer';
import { JobAnnouncer, JobBanner, JobStatusShort } from './shell/job-banner';
import { draftStateOf } from './shell/draft-state';
import { readLatestProjectVideo, savedStage } from './shell/saved-project';
import { DEFAULT_LANGUAGE, type CardPick, type View } from './shell/shell-config';

/** The language the pair answer asked for, until the user picks one. */
export function Workspace() {
  const session = useSession();
  const [picked, setPicked] = useState<Language | null>(null);
  const language = picked ?? session.uiLanguage ?? DEFAULT_LANGUAGE;

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return (
    <LocaleProvider language={language} setLanguage={setPicked}>
      <VisualViewportProvider>
        <WorkspaceBody session={session} />
      </VisualViewportProvider>
    </LocaleProvider>
  );
}

/** One notice row above the stage; a dismissible one carries its own close control. */
function HeaderNotice({
  tone = 'neutral',
  onDismiss,
  dismissLabel,
  children,
}: {
  tone?: NoticeTone;
  onDismiss?: () => void;
  dismissLabel?: string;
  children: string;
}) {
  return (
    <div className="flex items-start gap-2 px-4 pb-2">
      <Notice tone={tone}>{children}</Notice>
      {onDismiss !== undefined && dismissLabel !== undefined ? (
        <CloseButton label={dismissLabel} onClick={onDismiss} />
      ) : null}
    </div>
  );
}

function WorkspaceBody({ session }: { session: SessionResult }) {
  const { t, language } = useLocale();
  // The runtime answers with the display name and the key state, and it needs a
  // session, so this reads only after the pairing or the cookie has settled.
  const runtimeHead = useRuntimeHead(session.state === 'ready');
  const { brand } = runtimeHead;
  const displayName = brand === null ? null : language === 'ko' ? brand.display_name_ko : brand.display_name_en;
  useEffect(() => {
    if (displayName !== null) document.title = displayName;
  }, [displayName]);
  const [view, setView] = useState<View>('first');
  const nextPreset = useRef<{ projectId: string; presetId: string; settings: Preset['settings'] } | null>(null);
  const [video, setVideo] = useState<{
    id: string;
    projectId: string;
    scriptSessionId: string;
    topic: string;
    script: string | null;
    language: Language;
  } | null>(null);
  const sessionSeq = useRef(0);
  const resumeRequest = useRef<AbortController | null>(null);
  const retryRequest = useRef<{ videoId: string } | null>(null);
  useEffect(() => () => {
    resumeRequest.current?.abort();
    retryRequest.current = null;
  }, []);
  const pendingExtras = useRef<Attachment[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  // The concept reload after a finished draft lands after the job state; the
  // first reply waits for it so it never reads the pre-draft defaults.
  const [draftRead, setDraftRead] = useState<'idle' | 'waiting' | 'done' | 'failed'>('idle');
  const [draft, setDraft] = useState('');
  const [card, setCard] = useState<CardPick | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [actionErrorKey, setActionErrorKey] = useState<string | null>(null);
  // When the profile uses the user's own key an `llm_auth` failure asks for the key again on the first screen; other profiles keep the header notice.
  const [authFailureKey, setAuthFailureKey] = useState<string | null>(null);
  const concept = useConcept();
  const job = useJob(jobId);
  const draftJob = job.job?.id === jobId ? job.job : null;
  const conceptIsOpen = view === 'concept' && video !== null && concept?.document.id === video.id;
  const unconfirmedConcept = conceptIsOpen && !concept.document.confirmed;
  const canRetryDraft = unconfirmedConcept && concept.document.topic.trim() !== '';
  const serverScriptVideoId = import.meta.env.VITE_API_MODE === 'mock' ? null : video?.id ?? null;
  const draftState = draftStateOf(serverScriptVideoId !== null, jobId, draftJob);

  const discardDraftRetry = useCallback(() => {
    const attempt = retryRequest.current;
    if (attempt === null) return;
    retryRequest.current = null;
    setConceptDraftQueued(attempt.videoId, false);
    setRetrying(false);
  }, []);

  const openStage = useCallback((stage: View) => {
    if (stage !== 'concept') discardDraftRetry();
    setView(stage);
  }, [discardDraftRetry]);

  /**
   * One sentence starts a video: a project holds it, the video is the unit the
   * screens read, and the draft job fills the concept from the sentence.
   */
  const startFromSentence = async (
    attachments: Attachment[],
    options: { language: Language; duration: number },
  ) => {
    const message = draft.trim();
    if (message === '' || submitting) {
      return;
    }
    resumeRequest.current?.abort();
    setSubmitting(true);
    setActionErrorKey(null);
    setAuthFailureKey(null);
    try {
      const preset = nextPreset.current;
      const projectId = preset?.projectId ?? (await createProject({ language: options.language, title: message })).id;
      const created = await createVideo(projectId, preset?.presetId);
      // The concept screen opens the video that exists now, with the texts the
      // draft should read; files and links wait until the draft has been written.
      const opened = await beginConcept({
        videoId: created.id,
        topic: message,
        cardId: card?.id ?? null,
        language: options.language,
        duration: options.duration,
        attachments: attachments.filter((attachment) => attachment.kind === 'text'),
        saved: preset?.settings,
      });
      pendingExtras.current = attachments.filter((attachment) => attachment.kind !== 'text');
      const started = await submitDraft(created.id, {
        base_revision: opened?.revision ?? created.revision,
        message,
        card_id: card?.id ?? null,
      });
      if (nextPreset.current === preset) nextPreset.current = null;
      setConceptDraftQueued(created.id, true);
      setDraftRead('waiting');
      setJobId(started.id);
      sessionSeq.current += 1;
      setVideo({
        id: created.id,
        projectId,
        scriptSessionId: `${created.id}#${sessionSeq.current}`,
        topic: message,
        script: message,
        language: options.language,
      });
      setDraft('');
      setCard(null);
      setView('concept');
    } catch (error) {
      if (
        runtimeHead.llmKey.ownKey &&
        error instanceof ApiProblemError &&
        error.code === 'llm_auth_required'
      ) {
        setAuthFailureKey(error.messageKey);
      } else {
        setActionErrorKey(`errors.${messageKeyOf(error)}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const draftWritten = draftJob?.state === 'succeeded' ? draftJob.id : null;
  const draftApplied = draftJob?.result?.status === 'applied';
  const openVideoId = video?.id ?? null;
  const openVideoSession = video?.scriptSessionId ?? null;
  const draftFailed = draftJob?.state === 'failed' || draftJob?.state === 'cancelled';
  useEffect(() => {
    if (openVideoId !== null && draftFailed) setConceptDraftQueued(openVideoId, false);
  }, [openVideoId, openVideoSession, draftFailed]);
  // The draft job writes the concept values, so the screen reads the video
  // again before it starts the files and links held back at the start.
  useEffect(() => {
    if (draftWritten === null || openVideoId === null || getConceptSnapshot()?.document.confirmed) return;
    const sequence = sessionSeq.current;
    const extras = pendingExtras.current;
    pendingExtras.current = [];
    let cancelled = false;
    const ownsRead = () => !cancelled && sessionSeq.current === sequence &&
      getConceptSnapshot()?.document.id === openVideoId;
    void reloadConcept(openVideoId, draftApplied)
      .then((ok) => {
        if (ownsRead()) setDraftRead(ok ? 'done' : 'failed');
      })
      .catch(() => {
        if (ownsRead()) setDraftRead('failed');
      })
      .finally(() => {
        // The reply state is settled above; the held files and links start on
        // their own so a slow upload never keeps the first reply waiting.
        if (ownsRead()) {
          void attachConceptExtras(extras).catch(() => undefined);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [draftApplied, draftWritten, openVideoId, openVideoSession]);

  // The job started with no usable key: back to the first screen with the
  // sentence the user typed, so the key can be replaced and the sentence sent again.
  // Only where the key block renders; dev on the CLI and an unread runtime keep the job banner.
  const authFailed =
    canRetryDraft && runtimeHead.llmKey.ownKey && draftJob?.state === 'failed' && draftJob.error?.code === 'llm_auth';
  const typedSentence = video?.topic ?? null;
  useEffect(() => {
    if (!authFailed || typedSentence === null) return;
    discardDraftRetry();
    sessionSeq.current += 1;
    setView('first');
    setVideo(null);
    setJobId(null);
    setDraft(typedSentence);
    setAuthFailureKey('error.llm_auth_required');
  }, [authFailed, discardDraftRetry, typedSentence]);

  // Match the active concept, not just the video ID: opening the same video again starts a new session.
  const retryDraft = async () => {
    const current = getConceptSnapshot();
    if (!canRetryDraft || !draftFailed || current === null || current.document.id !== video?.id ||
        current.document.confirmed || current.busy || resumeRequest.current !== null ||
        retryRequest.current !== null) return;
    const { id, revision, topic, settings } = current.document;
    const attempt = { videoId: id };
    retryRequest.current = attempt;
    const isCurrent = () => retryRequest.current === attempt && getConceptSnapshot()?.document.id === id;
    setRetrying(true);
    setActionErrorKey(null);
    // While the POST is in flight, confirmation must wait just as it does for an accepted draft.
    setConceptDraftQueued(id, true);
    try {
      const started = await submitDraft(id, {
        base_revision: revision,
        message: topic,
        card_id: settings.origins['/format/card_id'] === 'user' ? settings.format.card_id ?? null : null,
      });
      if (!isCurrent() || getConceptSnapshot()?.document.confirmed) return;
      setDraftRead('waiting');
      setJobId(started.id);
    } catch (error) {
      if (!isCurrent() || getConceptSnapshot()?.document.confirmed) return;
      setConceptDraftQueued(id, false);
      if (error instanceof RevisionConflictError) {
        const reloaded = await reloadConcept(id);
        if (isCurrent()) {
          setActionErrorKey(reloaded ? `errors.${error.messageKey}` : 'shell.job.retryReloadFailed');
        }
      } else {
        setActionErrorKey(`errors.${messageKeyOf(error)}`);
      }
    } finally {
      if (retryRequest.current === attempt) {
        retryRequest.current = null;
        setRetrying(false);
      }
    }
  };

  const openNewVideo = () => {
    resumeRequest.current?.abort();
    discardDraftRetry();
    sessionSeq.current += 1;
    setView('first');
    setVideo(null);
    setJobId(null);
    setDraftRead('idle');
    setDraft('');
    setCard(null);
    setActionErrorKey(null);
    setAuthFailureKey(null);
  };

  const openSavedProject = async (projectId: string) => {
    if (submitting) return;
    resumeRequest.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    resumeRequest.current = controller;
    setActionErrorKey(null);
    try {
      const saved = await readLatestProjectVideo(projectId, signal);
      if (signal.aborted) return;
      if (saved === null) {
        setActionErrorKey('errors.error.not_found');
        return;
      }
      const head = saved.video;
      const stage = savedStage(saved);
      const openDraft = stage === 'concept' && saved.open_jobs.length > 0
        ? (await Promise.all(saved.open_jobs.map((id) => readJob(id, null, signal))))
          .find(({ job }) => job?.kind === 'draft')?.job ?? null
        : null;
      if (signal.aborted) return;
      await resumeConcept(head.id, signal);
      if (signal.aborted) return;
      discardDraftRetry();
      clearSceneConfirmRequest();
      const draftActive = openDraft?.state === 'queued' || openDraft?.state === 'running' || openDraft?.state === 'cancelling';
      if (draftActive) setConceptDraftQueued(head.id, true);
      setJobId(openDraft?.id ?? null);
      setDraftRead(draftActive ? 'waiting' : 'idle');
      pendingExtras.current = [];
      setAuthFailureKey(null);
      sessionSeq.current += 1;
      setVideo({
        id: head.id,
        projectId: head.project_id,
        scriptSessionId: `${head.id}#${sessionSeq.current}`,
        topic: head.topic,
        script: null,
        language: head.settings.language,
      });
      if (stage === 'export') openResultCard(head.id);
      setView(stage);
    } catch (error) {
      if (!signal.aborted) setActionErrorKey(`errors.${messageKeyOf(error)}`);
    } finally {
      if (resumeRequest.current === controller) resumeRequest.current = null;
    }
  };

  // Confirming the script leads to the scene check, the one confirmation that starts the video.
  const openEditAfterScriptConfirm = () => {
    if (video !== null) {
      resetRememberedScene(video.id);
      requestSceneConfirm(video.id);
    }
    setView('edit');
  };

  // A request the edit step never showed must not open a check on a later visit.
  useEffect(() => {
    if (view !== 'edit') clearSceneConfirmRequest();
  }, [view]);

  const header = (
    <div className="flex flex-col">
      {session.state === 'pending' ? (
        <HeaderNotice>{t('shell.session.connecting')}</HeaderNotice>
      ) : null}
      {session.state === 'missing' ? (
        <HeaderNotice tone="error">{t('shell.session.missing')}</HeaderNotice>
      ) : null}
      {session.state === 'failed' && session.errorKey !== null ? (
        <HeaderNotice tone="error">{t(`errors.${session.errorKey}`)}</HeaderNotice>
      ) : null}
      {actionErrorKey === null ? null : (
        <HeaderNotice
          tone="error"
          onDismiss={() => setActionErrorKey(null)}
          dismissLabel={t('shell.notice.dismiss')}
        >
          {t(actionErrorKey)}
        </HeaderNotice>
      )}
      {!unconfirmedConcept || jobId === null || job.failureKey === null || (job.job !== null && draftJob === null) ? null : (
        <HeaderNotice tone="error">{t(`errors.${job.failureKey}`)}</HeaderNotice>
      )}
      {/* A finished job leaves the line to the announcer, so the faces keep their place under the top bar. */}
      {!unconfirmedConcept || draftJob === null || draftJob.state === 'succeeded' ? null : (
        <JobBanner
          job={draftJob}
          onRetry={canRetryDraft ? () => void retryDraft() : undefined}
          retrying={retrying || concept.busy}
        />
      )}
    </div>
  );

  return (
    <AppShell
      view={view}
      videoId={video?.id ?? null}
      projectId={video?.projectId ?? null}
      sentence={video?.topic ?? null}
      brand={displayName}
      onNewVideo={openNewVideo}
      onOpenProject={(projectId) => void openSavedProject(projectId)}
      onStage={openStage}
      draftWaiting={draftJob === null ? jobId !== null : (
        draftJob.state === 'queued' || draftJob.state === 'running' || draftJob.state === 'cancelling' ||
        (draftJob.state === 'succeeded' && draftRead === 'waiting')
      )}
      header={header}
      jobStatus={!unconfirmedConcept || draftJob === null ? null : <JobStatusShort job={draftJob} />}
      announcer={<JobAnnouncer job={unconfirmedConcept ? draftJob : null} />}
      composer={
        view === 'first' ? null : (
          <PlaceholderComposer
            label={t('shell.stage.composerPlaceholder')}
            placeholder={t('edit.composer.placeholder')}
            sendLabel={t('shell.first.send')}
          />
        )
      }
    >
      {view === 'first' ? (
        <FirstScreen
          draft={draft}
          card={card}
          submitting={submitting}
          ready={session.state === 'ready'}
          llmKey={runtimeHead.llmKey}
          authFailureKey={authFailureKey}
          onKeySaved={() => setAuthFailureKey(null)}
          onDraftChange={setDraft}
          onPickCard={setCard}
          onClearCard={() => setCard(null)}
          onSubmit={(_text, attachments, options) => void startFromSentence(attachments, options)}
        />
      ) : view === 'concept' ? (
        <ConceptRoute key={video?.scriptSessionId} onNext={(scriptRebuilt) => {
          if (video === null || video.scriptSessionId !== `${video.id}#${sessionSeq.current}` ||
              getConceptSnapshot()?.document.id !== video.id) return;
          discardDraftRetry();
          if (scriptRebuilt) {
            sessionSeq.current += 1;
            // The rebuilt draft is the chosen story; the typed sentence must not overwrite its first line.
            setVideo({ ...video, script: null, scriptSessionId: `${video.id}#${sessionSeq.current}` });
          }
          setView('script');
        }} />
      ) : view === 'script' ? (
        <ScriptRoute
          key={video?.scriptSessionId}
          videoId={video?.scriptSessionId ?? null}
          serverVideoId={serverScriptVideoId}
          draftState={draftState}
          writing={jobId !== null && video?.script != null}
          topic={video?.topic ?? null}
          userScript={video?.script ?? null}
          language={video?.language ?? language}
          onNext={openEditAfterScriptConfirm}
        />
      ) : view === 'edit' ? (
        <EditRoute />
      ) : (
        <ExportRoute
          key={video?.id}
          videoId={video?.id ?? null}
          onStage={setView}
          onSavePreset={(preset) => {
            nextPreset.current = { projectId: preset.project_id, presetId: preset.id, settings: preset.settings };
          }}
        />
      )}
    </AppShell>
  );
}
