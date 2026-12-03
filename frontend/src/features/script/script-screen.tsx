import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Trash2,
  X,
} from 'lucide-react';

import type { Language } from '@/shared/api/client';
import { Button } from '@/components/Button/Button';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { IconButton } from '@/components/IconButton/IconButton';
import { MenuButton } from '@/components/MenuButton/MenuButton';
import { ReorderGrip, SortableItem, SortableList } from '@/components/ReorderList/ReorderList';
import { ScrollPane } from '@/components/ScrollPane/ScrollPane';
import { useTextFieldFocus } from '@/components/TextField/TextField';
import '@/components/TextField/TextField.css';
import { ValueField } from '@/components/ValueField/ValueField';
import { WaitStatus } from '@/shared/lib/wait-status';
import { useLocale } from '@/shared/lib/i18n/locale';

import {
  addLine,
  acknowledgeLineFocus,
  applyRewrite,
  applyScriptSettings,
  applyToneScene,
  confirmScript,
  deleteLine,
  deleteScene,
  dismissRewrite,
  discardScriptSettings,
  dismissToneScene,
  editLine,
  ensureScript,
  moveLineTo,
  moveScene,
  moveSceneTo,
  proposeScriptSettings,
  setRegister,
  stopRewrite,
  targetScene,
  undo,
  useScript,
  useScriptLoadFailed,
} from './store';
import {
  DURATIONS,
  estimateLineSeconds,
  getScriptSceneCounts,
  MAX_DISPLAY_CHARS,
  MAX_SCENE_LINES,
  minSceneCount,
  REGISTERS,
  sceneSeconds,
  textLength,
} from './model';
import type { Register, ScriptDraftState, TargetDuration, ToneSceneReview } from './types';
import './script.css';

function LineBox({
  label,
  lineId,
  placeholder,
  value,
  disabled,
  onChange,
}: {
  label: string;
  lineId: string;
  placeholder: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const node = useRef<HTMLTextAreaElement>(null);
  const focus = useTextFieldFocus();

  // The box grows with Enter-made lines only; a long line scrolls sideways.
  useLayoutEffect(() => {
    const textarea = node.current;
    if (textarea === null) {
      return;
    }
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      {...focus}
      ref={node}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      rows={1}
      wrap="off"
      disabled={disabled}
      data-slot="script-line-input"
      data-line-id={lineId}
      onChange={(event) => onChange(event.target.value)}
      className="script-line-input text-field__control"
    />
  );
}

/**
 * The script step: scene cards without pictures, a document head with length,
 * scene count and tone, and one step button at the bottom right. The screen
 * only writes Scene.lines; the conversation pane owns the chat answer, the
 * target chip and the tone decision buttons (exported from the store).
 */
export function ScriptScreen({
  writing = false,
  videoId = null,
  serverVideoId = null,
  draftState = 'ready',
  topic = null,
  userScript = null,
  language = 'ko',
  onNext,
}: {
  writing?: boolean;
  videoId?: string | null;
  serverVideoId?: string | null;
  draftState?: ScriptDraftState;
  topic?: string | null;
  userScript?: string | null;
  /** The video's language; the interface language is not the session. */
  language?: Language;
  onNext?: () => void;
}) {
  const { t } = useLocale();
  const snapshot = useScript();
  const loadFailed = useScriptLoadFailed();
  const cardRefs = useRef(new Map<string, HTMLLIElement>());
  const noteId = useId();
  const sceneCountNoteId = useId();
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (draftState === 'ready') {
      void ensureScript(language, { id: videoId, topic, script: userScript }, serverVideoId);
    }
  }, [draftState, language, videoId, topic, userScript, serverVideoId]);

  // Undo by keyboard outside a text box; inside one, the box keeps its own typing history.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        (event.key !== 'z' && event.key !== 'Z') ||
        !(event.ctrlKey || event.metaKey) ||
        event.shiftKey ||
        event.altKey ||
        (target instanceof HTMLElement &&
          (target.isContentEditable || target.closest('input, textarea, select') !== null))
      ) {
        return;
      }
      event.preventDefault();
      undo();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const highlighted = snapshot?.highlightedSceneId ?? null;
  const focusToken = snapshot?.focusToken ?? 0;
  useEffect(() => {
    if (highlighted === null) {
      return;
    }
    cardRefs.current.get(highlighted)?.scrollIntoView?.({ block: 'nearest' });
  }, [highlighted, focusToken]);

  // A just-added line takes the cursor, so the next keys land in it.
  const focusLineId = snapshot?.focusLineId ?? null;
  useEffect(() => {
    if (focusLineId === null) {
      return;
    }
    const inputs = document.querySelectorAll<HTMLTextAreaElement>('[data-slot="script-line-input"]');
    Array.from(inputs).find((input) => input.dataset.lineId === focusLineId)?.focus();
    acknowledgeLineFocus();
  }, [focusLineId]);

  // A proposal opens with its cancel and apply buttons in view, so a short window never hides the decision.
  const proposals = snapshot === null ? '' : [
    ...snapshot.rewrites.map((rewrite) => rewrite.sceneId),
    snapshot.settings === null ? '' : 'settings',
    snapshot.tone === null ? '' : 'tone',
  ].join('|');
  const screen = useRef<HTMLElement>(null);
  useEffect(() => {
    if (proposals === '') return;
    const actions = screen.current?.querySelector<HTMLElement>(
      '[data-slot="script-review"] .script-review-actions, [data-slot="script-settings-review"] .script-review-actions, [data-slot="script-tone-preview"] .script-review-actions',
    );
    actions?.scrollIntoView?.({ block: 'nearest' });
  }, [proposals]);

  if (draftState !== 'ready' || snapshot === null ||
      (videoId !== null && snapshot.document.id !== videoId)) {
    return (
      <section
        data-slot="stage-panel"
        data-stage="script"
        aria-label={t('script.title')}
        className="script-screen"
      >
        {loadFailed ? (
          <div role="alert" className="script-message">
            <p>{t('script.error.load')}</p>
            <Button
              variant="secondary"
              onClick={() => void ensureScript(language, { id: videoId, topic, script: userScript }, serverVideoId)}
            >
              {t('script.reload')}
            </Button>
          </div>
        ) : (
          <div className="script-opening">
            <WaitStatus>{t(writing || draftState === 'pending' ? 'script.writing' : 'script.loading')}</WaitStatus>
          </div>
        )}
      </section>
    );
  }

  const script = snapshot.document;
  const sceneCount = script.scene_order.length;
  const minScenes = minSceneCount(script.storyBeatCount);
  const atSceneFloor = sceneCount <= minScenes;
  const sceneCountReason = t(
    minScenes > minSceneCount(0) ? 'script.scene.deleteBeatMin' : 'script.scene.deleteMin',
    { min: minScenes },
  );
  const confirmed = snapshot.confirmed;
  const confirming = snapshot.busy && snapshot.workingSceneId === null;
  const structureLocked =
    snapshot.busy || snapshot.rewrites.length > 0 || snapshot.tone !== null || snapshot.settings !== null;
  const toneLocked = snapshot.busy || snapshot.rewrites.length > 0 || snapshot.settings !== null;
  const toneValue = snapshot.tone?.to ?? script.register;
  const toneByScene = new Map<string, ToneSceneReview>(
    (snapshot.tone?.scenes ?? []).map((review) => [review.sceneId, review]),
  );
  const note =
    snapshot.error !== null
      ? t(snapshot.error)
      : confirmed
        ? t('script.confirm.done')
        : snapshot.nextBlockedReason !== null
          ? t(snapshot.nextBlockedReason)
          : null;

  // A confirmed script is confirmed again, so lines changed after the first confirmation go along too.
  const goNext = async () => {
    if (await confirmScript() && mounted.current) {
      onNext?.();
    }
  };

  const durationItems = DURATIONS.map((seconds) => ({
    value: String(seconds),
    label: t(`script.length.${seconds}`),
  }));
  const sceneItems = getScriptSceneCounts().map((count) => ({
    value: String(count),
    label: t('script.scenes.display', { count }),
    disabled: count < minScenes,
  }));
  const showSceneCountReason = atSceneFloor || sceneItems.some((item) => item.disabled);
  const toneItems = REGISTERS.map((register) => ({
    value: register,
    label: t(`script.tone.name.${register}`),
  }));

  return (
    <section
      ref={screen}
      data-slot="stage-panel"
      data-stage="script"
      aria-label={t('script.title')}
      className="script-screen"
    >
      <div data-slot="script-document" className="script-document">
        <ScrollPane
          label={t('script.document')}
          jumpLabel={t('shell.scroll.jump')}
          className="script-document-pane"
          header={(
          <header className="script-head" data-slot="script-head">
            <div className="script-head-row">
              <h2>{t('script.title')}</h2>
              <div className="script-fields" data-slot="script-fields">
                <ValueField
                  label={t('script.field.length')}
                  name={t('script.field.length')}
                  display={t('script.length.display', {
                    seconds: snapshot.totalSeconds,
                    target: t(`script.length.${script.target_duration_s}`),
                  })}
                  items={durationItems}
                  value={String(script.target_duration_s)}
                  onValueChange={(value) => proposeScriptSettings({ duration: Number(value) as TargetDuration })}
                  disabled={structureLocked}
                />
                <div
                  className="script-scene-count-field"
                  role="group"
                  aria-label={t('script.field.scenes')}
                  aria-describedby={showSceneCountReason ? sceneCountNoteId : undefined}
                >
                  <ValueField
                    label={t('script.field.scenes')}
                    name={t('script.field.scenes')}
                    display={t('script.scenes.display', { count: sceneCount })}
                    items={sceneItems}
                    value={String(sceneCount)}
                    onValueChange={(value) => proposeScriptSettings({ count: Number(value) })}
                    disabled={structureLocked}
                  />
                  {showSceneCountReason ? (
                    <span className="script-scene-count-note" id={sceneCountNoteId}>{sceneCountReason}</span>
                  ) : null}
                </div>
                <ValueField
                  className="script-tone-field"
                  label={t('script.field.tone')}
                  name={t('script.field.tone')}
                  display={t(`script.tone.name.${toneValue}`)}
                  items={toneItems}
                  value={toneValue}
                  onValueChange={(value) => setRegister(value as Register)}
                  disabled={toneLocked}
                />
              </div>
            </div>
          </header>
          )}
        >
          {snapshot.tone === null && snapshot.settings === null ? null : (
          <div className="script-notes">
            {snapshot.tone === null ? null : (
              <p className="script-tone-note" role="status">
                {t('script.tone.preview')}
              </p>
            )}
            {snapshot.settings === null ? null : (
              <div data-slot="script-settings-review" className="script-review">
                <p>{t('script.settings.preview', {
                  from: t(`script.length.${script.target_duration_s}`),
                  to: t(`script.length.${snapshot.settings.duration}`),
                  before: script.scene_order.length,
                  after: snapshot.settings.count,
                })}</p>
                <div className="script-review-actions">
                  <Button size="36" variant="ghost" onClick={discardScriptSettings}>{t('script.review.keep')}</Button>
                  <Button size="36" onClick={() => void applyScriptSettings()}>{t('script.settings.apply')}</Button>
                </div>
              </div>
            )}
          </div>
          )}

          <SortableList
            ids={script.scene_order}
            onMove={(id, index) => {
              if (!structureLocked) moveSceneTo(id, index);
            }}
          >
            <ol className="script-scenes" data-slot="script-scenes">
              {script.scene_order.map((sceneId, index) => {
                const scene = script.scenes[sceneId];
                if (scene === undefined) {
                  return null;
                }
                const number = index + 1;
                const working = snapshot.workingSceneId === sceneId;
                const aimed = snapshot.targetSceneId === sceneId;
                const review = snapshot.rewrites.find((entry) => entry.sceneId === sceneId) ?? null;
                const toneReview = toneByScene.get(sceneId) ?? null;
                return (
                  <SortableItem key={sceneId} id={sceneId} disabled={structureLocked}>
                    {({ setNodeRef, style, dragging, grip }) => (
                      <li
                        ref={(node) => {
                          setNodeRef(node);
                          if (node === null) {
                            cardRefs.current.delete(sceneId);
                          } else {
                            cardRefs.current.set(sceneId, node);
                          }
                        }}
                        data-slot="script-scene"
                        data-scene-id={sceneId}
                        data-changed={snapshot.changedSceneIds.includes(sceneId) ? 'true' : undefined}
                        data-highlighted={highlighted === sceneId ? 'true' : undefined}
                        data-aimed={aimed ? 'true' : undefined}
                        className="script-scene"
                        style={style}
                        data-row-state={dragging ? 'dragging' : undefined}
                      >
                        <div
                          className="script-card"
                          data-working={working ? 'true' : undefined}
                        >
                          {working ? (
                            <svg className="script-rewrite-band" aria-hidden="true">
                              <rect pathLength={100} fill="none" strokeLinecap="round" />
                            </svg>
                          ) : null}
                          <div className="script-card-head">
                            <ReorderGrip
                              {...grip}
                              aria-label={t('script.scene.grip', { number })}
                              data-slot="script-grip"
                              className="script-scene-grip"
                            />
                            <span className="script-card-number">
                              {t('script.scene.label', { number })}
                            </span>
                            {aimed ? (
                              <span data-slot="script-aimed-label" className="script-aimed-label">
                                {t('script.scene.chatLabel')}
                              </span>
                            ) : null}
                            <span className="script-card-seconds" data-slot="script-scene-seconds">
                              {t('script.line.seconds', { seconds: sceneSeconds(script, sceneId) })}
                            </span>
                            {working ? (
                              <span data-slot="script-working" className="script-working">
                                <span aria-hidden className="spinner script-spinner" />
                                {t('script.working')}
                              </span>
                            ) : null}
                            {snapshot.changedSceneIds.includes(sceneId) ? (
                              <span data-slot="script-changed" className="script-changed">
                                <Check aria-hidden size={20} />
                                {t('script.changed')}
                              </span>
                            ) : null}
                            <div className="script-tools">
                              <IconButton
                                size="36"
                                label={t('script.scene.moveUp')}
                                disabled={structureLocked || index === 0}
                                onClick={() => moveScene(sceneId, -1)}
                              >
                                <ChevronUp aria-hidden size={20} />
                              </IconButton>
                              <IconButton
                                size="36"
                                label={t('script.scene.moveDown')}
                                disabled={structureLocked || index === script.scene_order.length - 1}
                                onClick={() => moveScene(sceneId, 1)}
                              >
                                <ChevronDown aria-hidden size={20} />
                              </IconButton>
                              <ConfirmDialog
                                title={t('script.scene.deleteTitle')}
                                confirmLabel={t('script.scene.deleteConfirm')}
                                cancelLabel={t('script.review.keep')}
                                onConfirm={() => deleteScene(sceneId)}
                                trigger={
                                  <IconButton
                                    size="36"
                                    label={atSceneFloor ? sceneCountReason : t('script.scene.delete', { number })}
                                    data-slot="script-scene-delete"
                                    disabled={structureLocked || atSceneFloor}
                                  >
                                    <Trash2 aria-hidden size={20} />
                                  </IconButton>
                                }
                              >
                                {t('script.scene.deleteBody', { number })}
                              </ConfirmDialog>
                              <MenuButton
                                label={t('script.scene.menu', { number })}
                                trigger={
                                  <IconButton
                                    size="36"
                                    label={t('script.scene.menu', { number })}
                                    data-slot="script-scene-menu"
                                    disabled={structureLocked}
                                  >
                                    <MoreHorizontal aria-hidden size={20} />
                                  </IconButton>
                                }
                                items={[
                                  { value: 'target', label: t('script.scene.chat') },
                                  {
                                    value: 'up',
                                    label: t('script.scene.moveUp'),
                                    disabled: structureLocked || index === 0,
                                  },
                                  {
                                    value: 'down',
                                    label: t('script.scene.moveDown'),
                                    disabled: structureLocked || index === script.scene_order.length - 1,
                                  },
                                ]}
                                onSelect={(value) => {
                                  if (value === 'target') {
                                    targetScene(sceneId);
                                  } else {
                                    moveScene(sceneId, value === 'up' ? -1 : 1);
                                  }
                                }}
                              />
                            </div>
                          </div>

                          {review !== null ? (
                            <div
                              data-slot="script-review"
                              aria-label={t('script.review.title')}
                              className="script-review"
                            >
                              <ul className="script-review-lines" aria-label={t('script.tone.old')}>
                                {review.before.map((text, lineIndex) => (
                                  <li key={`before-${lineIndex}`}>
                                    <del>{text}</del>
                                  </li>
                                ))}
                              </ul>
                              <ul
                                className="script-review-lines script-review-new"
                                aria-label={t('script.tone.new')}
                              >
                                {review.after.map((line) => (
                                  <li key={line.id}>{line.display_text}</li>
                                ))}
                              </ul>
                              <p>{t('script.review.rebuild')}</p>
                              <div className="script-review-actions">
                                <Button
                                  size="36"
                                  variant="ghost"
                                  iconStart={<X aria-hidden size={16} />}
                                  onClick={() => dismissRewrite(sceneId)}
                                >
                                  {t('script.review.keep')}
                                </Button>
                                <Button size="36" iconStart={<Check aria-hidden size={16} />} onClick={() => applyRewrite(sceneId)}>
                                  {t('script.review.apply')}
                                </Button>
                              </div>
                            </div>
                          ) : toneReview !== null ? (
                            <div
                              data-slot="script-tone-preview"
                              aria-label={t('script.tone.label')}
                              className="script-review"
                            >
                              <ul className="script-review-lines" aria-label={t('script.tone.old')}>
                                {scene.lines.map((line) => {
                                  const tone = toneReview.lines.find((entry) => entry.lineId === line.id);
                                  return (
                                    <li key={line.id}>{tone === undefined ? line.display_text : <del>{tone.before}</del>}</li>
                                  );
                                })}
                              </ul>
                              <ul
                                className="script-review-lines script-review-new"
                                aria-label={t('script.tone.new')}
                              >
                                {toneReview.lines.map((line) => (
                                  <li key={line.lineId}>{line.after}</li>
                                ))}
                              </ul>
                              <div className="script-review-actions">
                                <Button
                                  size="36"
                                  variant="ghost"
                                  disabled={snapshot.busy}
                                  iconStart={<X aria-hidden size={16} />}
                                  onClick={() => dismissToneScene(sceneId)}
                                >
                                  {t('script.review.keep')}
                                </Button>
                                <Button
                                  size="36"
                                  disabled={snapshot.busy}
                                  iconStart={<Check aria-hidden size={16} />}
                                  onClick={() => applyToneScene(sceneId)}
                                >
                                  {t('script.review.apply')}
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <SortableList
                              ids={scene.lines.map((line) => line.id)}
                              onMove={(id, index) => {
                                if (!structureLocked) moveLineTo(sceneId, id, index);
                              }}
                            >
                              <div className="script-lines">
                                {scene.lines.map((line, lineIndex) => (
                                  <SortableItem key={line.id} id={line.id} disabled={structureLocked || scene.lines.length < 2}>
                                    {({ setNodeRef, style, dragging, grip }) => (
                                      <div
                                        ref={setNodeRef}
                                        data-slot="script-line"
                                        data-line-id={line.id}
                                        data-row-state={dragging ? 'dragging' : undefined}
                                        style={style}
                                        className="script-line"
                                      >
                                        <ReorderGrip
                                          {...grip}
                                          aria-label={t('script.line.grip', { scene: number, line: lineIndex + 1 })}
                                          data-slot="script-line-grip"
                                          className="script-line-grip"
                                        />
                                        <div className="script-line-row text-field__surface">
                                          <LineBox
                                            label={t('script.line.label', {
                                              scene: number,
                                              line: lineIndex + 1,
                                            })}
                                            lineId={line.id}
                                            placeholder={t('script.line.placeholder')}
                                            value={line.display_text}
                                            disabled={confirming || working}
                                            onChange={(text) => editLine(sceneId, line.id, text)}
                                          />
                                          {line.display_text.trim() === '' ? null : (
                                            <span className="script-seconds" data-slot="script-line-seconds">
                                              {t('script.line.seconds', {
                                                seconds: estimateLineSeconds(line.display_text),
                                              })}
                                            </span>
                                          )}
                                          <IconButton
                                            size="36"
                                            label={t('script.line.delete', { scene: number, line: lineIndex + 1 })}
                                            data-slot="script-line-delete"
                                            className="script-line-delete"
                                            disabled={structureLocked || scene.lines.length < 2}
                                            onClick={() => deleteLine(sceneId, line.id)}
                                          >
                                            <Trash2 aria-hidden size={20} />
                                          </IconButton>
                                        </div>
                                        {textLength(line.display_text) > MAX_DISPLAY_CHARS ? (
                                          <p
                                            className="script-line-error"
                                            data-slot="script-line-error"
                                            role="alert"
                                          >
                                            {t('script.line.tooLong')}
                                          </p>
                                        ) : null}
                                      </div>
                                    )}
                                  </SortableItem>
                                ))}
                              </div>
                            </SortableList>
                          )}

                          {review === null && toneReview === null ? (
                            <div className="script-card-actions">
                              <div className="script-card-actions-main">
                                <Button
                                  data-slot="script-rewrite"
                                  size="36"
                                  variant="secondary"
                                  iconStart={<MessageCircle aria-hidden size={16} />}
                                  running={working}
                                  stopLabel={t('script.stop')}
                                  onStop={stopRewrite}
                                  disabled={!working && structureLocked}
                                  onClick={() => targetScene(sceneId)}
                                >
                                  {t('script.scene.chat')}
                                </Button>
                                {aimed && !working ? (
                                  <span data-slot="script-aimed-direction" className="script-aimed-direction">
                                    {t('script.scene.chatDirection')}
                                  </span>
                                ) : null}
                              </div>
                              <IconButton
                                data-slot="script-add-line"
                                size="36"
                                label={t('script.addLine')}
                                disabled={
                                  structureLocked ||
                                  scene.lines.length >= MAX_SCENE_LINES
                                }
                                onClick={() => addLine(sceneId)}
                              >
                                <Plus aria-hidden size={20} />
                              </IconButton>
                            </div>
                          ) : null}
                        </div>
                      </li>
                    )}
                  </SortableItem>
                );
              })}
            </ol>
          </SortableList>
        </ScrollPane>
      </div>

      <footer className="script-footer" data-slot="script-footer">
        {note === null ? null : (
          <p id={noteId} role="status" className="script-footer-note">
            {note}
          </p>
        )}
        <Button
          data-slot="script-next"
          disabled={
            snapshot.busy ||
            snapshot.nextBlockedReason !== null ||
            (confirmed && onNext === undefined)
          }
          aria-describedby={note === null ? undefined : noteId}
          onClick={() => void goNext()}
        >
          {t('script.next')}
        </Button>
      </footer>
    </section>
  );
}
