import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { AlertTriangle, Check, FileText, Film, Info, Link2, Music, Plus, RotateCw, X } from 'lucide-react';

import type { Language } from '@/shared/api/client';
import { referenceWaitKey } from '@/features/concept/labels';
import { chatProposal, isConceptLockedPath } from '@/features/concept/model';
import {
  applyConceptPlan,
  getConceptSnapshot,
  loadConceptDeployment,
  requestConceptStyleEntry,
  sendConcept,
  setConceptDraft,
  setConceptTarget,
  useConcept,
} from '@/features/concept/store';
import { useEditOptional } from '@/features/edit/edit-context';
import { sceneNumber } from '@/features/edit/model';
import { ChangeReview } from '@/features/concept/concept-screen';
import {
  MAX_TEXT_ATTACHMENTS,
  attachmentKindOf,
  formatDurationMs,
  linkPolicy,
  newAttachmentId,
  readTextFile,
  validateReferenceUrl,
  type Deployment,
} from '@/features/concept/attachments';
import type { Attachment, ConceptJob, ConceptSnapshot } from '@/features/concept/types';
import { requestedRegister, sceneNumber as scriptSceneNumber, sceneObjectParticle } from '@/features/script/model';
import {
  clearTarget as clearScriptTarget,
  getScriptSnapshot,
  postScriptAppMessage,
  postScriptUserMessage,
  rewriteScene,
  rewriteScript,
  setRegister,
  stopRewrite,
  syncScriptSettings,
  useScript,
} from '@/features/script/store';
import { LANGUAGES } from '@/shared/lib/i18n/catalog';
import { useLocale } from '@/shared/lib/i18n/locale';
import { useLoad } from '@/shared/lib/use-load';
import { Button } from '@/components/Button/Button';
import { Chip } from '@/components/Chip/Chip';
import { FileChip } from '@/components/FileChip/FileChip';
import { CloseButton } from '@/components/CloseButton/CloseButton';
import { IconButton } from '@/components/IconButton/IconButton';
import { SendButton } from '@/components/SendButton/SendButton';
import { Tag } from '@/components/Tag/Tag';
import { Tooltip } from '@/components/Tooltip/Tooltip';
import { ValueField } from '@/components/ValueField/ValueField';
import { cn } from '@/shared/lib/utils';
import { WaitStatus } from '@/shared/lib/wait-status';

import './composer.css';
import { useShellView } from './shell-view';

/** One line of the text field; ten of them plus the box padding is the tallest the box may grow. */
const LINE_HEIGHT = 24;
const FIELD_PADDING = 20;
const MAX_TEXT_HEIGHT = LINE_HEIGHT * 10 + FIELD_PADDING;

/** The server's reasons a reference link fails; each has its own plain words. */
const LINK_FAILURES: ReadonlySet<string> = new Set([
  'download_blocked',
  'media_invalid_input',
  'download_too_large',
  'download_failed',
  'url_not_allowed',
  'link_disabled',
]);

function errorCode(error: unknown): string | null {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : null;
}
const TOUCH_TARGET = 44;
const SEND_VISUAL = 32;
const DURATION_VALUES = [30, 60, 120] as const;

const KIND_LABEL_KEYS: Record<Attachment['kind'], string> = {
  reference: 'concept.composer.kindReference',
  bgm: 'concept.composer.kindBgm',
  text: 'concept.composer.kindText',
  link: 'concept.composer.kindLink',
};



/** Reference links stay unavailable until the host identifies itself as local. */
export function useDeployment(ready = true): Deployment {
  const deployment = useLoad(loadConceptDeployment, ready);
  return deployment.data === 'local' ? 'local' : 'hosted';
}

type ComposerSubmit = (attachments: Attachment[]) => void | Promise<void>;

interface ComposerBoxProps {
  label: string;
  placeholder: string;
  sendLabel: string;
  /** The first screen rounds its box 24; the chat face rounds it 28. */
  face?: 'first' | 'chat';
  onCancel?: () => void;
  cancelActive?: boolean;
  value: string;
  disabled?: boolean;
  onChange?: (value: string) => void;
  onSubmit?: ComposerSubmit;
  card?: { label: string } | null;
  onClearCard?: () => void;
  targetChip?: { label: string; removeLabel: string; onRemove: () => void } | null;
  options?: ReactNode;
  language?: Language;
  duration?: number;
  onLanguageChange?: (language: Language) => void;
  onDurationChange?: (duration: number) => void;
  deployment?: Deployment;
  textOnly?: boolean;
  /** Read once on mount; the box always owns its attachment list afterwards. */
  initialAttachments?: Attachment[];
  onAttachmentsChange?: (attachments: Attachment[]) => void;
  referencePhase?: ConceptJob['referencePhase'];
  onEditBgm?: (file: File, isAudio: boolean) => void;
  editBgmBusy?: boolean;
  /** One more row for the `+` menu, for an action that belongs to the open step. */
  menuAction?: { label: string; onSelect: () => void };
  className?: string;
}

function AttachmentIcon({ kind }: { kind: Attachment['kind'] }) {
  if (kind === 'reference') {
    return <Film aria-hidden size={16} className="shrink-0" />;
  }
  if (kind === 'bgm') {
    return <Music aria-hidden size={16} className="shrink-0" />;
  }
  if (kind === 'link') {
    return <Link2 aria-hidden size={16} className="shrink-0" />;
  }
  return <FileText aria-hidden size={16} className="shrink-0" />;
}

function AttachmentChip({
  attachment,
  disabled,
  onRemove,
  onRetry,
  referenceWait,
}: {
  attachment: Attachment;
  disabled: boolean;
  onRemove: () => void;
  onRetry: () => void;
  referenceWait?: string;
}) {
  const { t } = useLocale();
  const showsDuration = attachment.kind === 'reference' || attachment.kind === 'bgm';
  const remove = (
    <CloseButton
      size="sm"
      label={t('concept.composer.attachmentRemove', { name: attachment.name })}
      disabled={disabled}
      onClick={onRemove}
    />
  );

  if (attachment.state === 'failed') {
    return (
      <span
        data-slot="composer-attachment"
        data-kind={attachment.kind}
        data-attachment-state="failed"
        className="inline-flex max-w-full"
      >
        <FileChip
          name={attachment.name}
          state="error"
          lead={<AttachmentIcon kind={attachment.kind} />}
          detail={t(attachment.failure ?? 'concept.composer.linkFailed')}
          remove={remove}
          retry={(
            <IconButton
              size="compact"
              label={t('concept.composer.attachmentRetry')}
              disabled={disabled}
              onClick={onRetry}
            >
              <RotateCw aria-hidden="true" />
            </IconButton>
          )}
        />
      </span>
    );
  }

  const detail = [
    t(KIND_LABEL_KEYS[attachment.kind]),
    showsDuration
      ? attachment.durationMs === undefined
        ? t('concept.composer.durationUnknown')
        : formatDurationMs(attachment.durationMs)
      : null,
    referenceWait ?? null,
  ].filter((part) => part !== null);

  return (
    <span
      data-slot="composer-attachment"
      data-kind={attachment.kind}
      data-attachment-state={attachment.state}
      className="inline-flex max-w-full"
      role={referenceWait === undefined ? undefined : 'status'}
    >
      <Chip
        state={referenceWait === undefined ? 'default' : 'loading'}
        lead={<AttachmentIcon kind={attachment.kind} />}
        remove={remove}
      >
        {[attachment.name, ...detail].join(' · ')}
      </Chip>
    </span>
  );
}

/** A failure sentence in the error red with the warning mark, read out when it appears. */
function FailureLine({ children, slot, className }: { children: ReactNode; slot?: string; className?: string }) {
  return (
    <p
      role="alert"
      data-slot={slot}
      className={cn('flex items-start gap-2 text-[15px] leading-[18px] text-[var(--destructive)]', className)}
    >
      <AlertTriangle aria-hidden size={18} className="shrink-0" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/**
 * A pick in the composer's button row: the value field the canon draws, the
 * field name and the chosen value in bold on the 36 grey capsule, its menu below.
 */
function ComposerField<Value extends string | number>({
  kind,
  name,
  label,
  value,
  items,
  disabled,
  onChange,
}: {
  kind: 'language' | 'duration';
  name: string;
  label: string;
  value: Value;
  items: { value: Value; label: string }[];
  disabled: boolean;
  onChange: (value: Value) => void;
}) {
  return (
    <span data-slot="composer-action" data-kind={kind} className="inline-flex min-w-0 shrink">
      <ValueField<Value>
        className="composer-field"
        label={label}
        name={name}
        items={items}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
      />
    </span>
  );
}

function MenuItem({
  label,
  onSelect,
  disabled = false,
  soon,
  reason,
}: {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  soon?: string;
  reason?: string;
}) {
  const button = (
    <button
      type="button"
      role="menuitem"
      aria-disabled={disabled ? true : undefined}
      data-disabled={disabled ? 'true' : undefined}
      onClick={() => {
        if (!disabled) {
          onSelect();
        }
      }}
      className={cn(
        'flex min-h-11 w-full items-center gap-2 rounded-[var(--radius-panel)] px-3 text-left text-[15px]',
        disabled
          ? 'cursor-not-allowed text-[var(--text-disabled)]'
          : 'text-[var(--text)] hover:bg-[var(--surface-muted)]',
      )}
    >
      <span className="min-w-0 flex-1">{label}</span>
      {soon === undefined ? null : (
        <Tag variant="neutral" icon={<Info aria-hidden size={16} />}>
          {soon}
        </Tag>
      )}
    </button>
  );

  if (!disabled || reason === undefined) {
    return button;
  }
  return (
    <Tooltip content={reason} side="top">
      {button}
    </Tooltip>
  );
}

function ComposerBox({
  label,
  placeholder,
  sendLabel,
  face = 'first',
  onCancel,
  cancelActive = false,
  value,
  disabled = false,
  onChange,
  onSubmit,
  card = null,
  onClearCard,
  targetChip = null,
  options,
  language,
  duration,
  onLanguageChange,
  onDurationChange,
  deployment,
  textOnly = false,
  initialAttachments,
  onAttachmentsChange,
  referencePhase,
  onEditBgm,
  editBgmBusy = false,
  menuAction,
  className,
}: ComposerBoxProps) {
  const { t } = useLocale();
  const [attachments, setAttachments] = useState<Attachment[]>(initialAttachments ?? []);
  const attachmentsRef = useRef<Attachment[]>(initialAttachments ?? []);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuUp, setMenuUp] = useState(true);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const [consent, setConsent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const tabbedLast = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const referenceInput = useRef<HTMLInputElement>(null);
  const bgmInput = useRef<HTMLInputElement>(null);
  const textInput = useRef<HTMLInputElement>(null);

  const busy = disabled || submitting;
  const canSend =
    !busy && onSubmit !== undefined &&
    (textOnly ? value.trim() !== '' && attachments.length === 0 : value.trim() !== '' || attachments.length > 0);
  const discoveredDeployment = useDeployment(deployment === undefined);
  const policy = linkPolicy(deployment ?? discoveredDeployment);
  const referenceWait = referenceWaitKey(referencePhase);
  const attachedLinks = submitting ? attachments.filter((attachment) => attachment.kind === 'link') : [];
  const waitingLinkId = attachedLinks.length === 1 ? attachedLinks[0].id : undefined;

  const updateAttachments = useCallback(
    (next: Attachment[]) => {
      attachmentsRef.current = next;
      setAttachments(next);
      onAttachmentsChange?.(next);
    },
    [onAttachmentsChange],
  );

  const measureText = useCallback(() => {
    const node = textareaRef.current;
    if (node === null) {
      return;
    }
    // Measuring from `auto` keeps the box from growing beyond its content.
    node.style.height = 'auto';
    const needed = node.scrollHeight;
    const next = Math.min(Math.max(needed, LINE_HEIGHT), MAX_TEXT_HEIGHT);
    node.style.height = `${next}px`;
    const nextOverflowing = needed > MAX_TEXT_HEIGHT;
    setOverflowing((previous) => (previous === nextOverflowing ? previous : nextOverflowing));
  }, []);

  useLayoutEffect(() => {
    measureText();
  }, [measureText, value, disabled]);

  useEffect(() => {
    const onResize = () => measureText();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [measureText]);

  // The focus ring on the box shows only when the last key before focus was Tab: a click or a
  // hand-off from a button keeps the plain border.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      tabbedLast.current = event.key === 'Tab';
    };
    const onPointer = () => {
      tabbedLast.current = false;
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen && !linkOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setLinkOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [linkOpen, menuOpen]);

  /**
   * A file picked through a menu row must be that row's kind; a dropped file
   * takes the kind its type names. A refusal names the file and the reason,
   * and the files left out over the text limit are named together.
   */
  const addFiles = async (
    files: File[],
    pickedKind?: 'reference' | 'bgm' | 'text',
  ): Promise<void> => {
    setError(null);
    const overLimit: string[] = [];
    const textCount = () => attachmentsRef.current.filter((attachment) => attachment.kind === 'text').length;
    for (const file of files) {
      const detected = attachmentKindOf(file);
      if (onEditBgm !== undefined && (pickedKind === 'bgm' || detected === 'bgm')) {
        onEditBgm(file, detected === 'bgm');
        continue;
      }
      if (pickedKind !== undefined && detected !== pickedKind) {
        setError(t('concept.composer.fileWrongKind', { name: file.name, kind: t(KIND_LABEL_KEYS[pickedKind]) }));
        continue;
      }
      if (detected === 'image' || detected === null) {
        setError(t('concept.composer.fileUnsupported', { name: file.name }));
        continue;
      }
      const kind = detected;
      if (kind === 'text' && textCount() >= MAX_TEXT_ATTACHMENTS) {
        overLimit.push(file.name);
        continue;
      }

      let text: string | undefined;
      if (kind === 'text') {
        try {
          text = await readTextFile(file);
        } catch {
          setError(t('concept.composer.fileReadFailed', { name: file.name }));
          continue;
        }
      }
      if (kind === 'text' && textCount() >= MAX_TEXT_ATTACHMENTS) {
        overLimit.push(file.name);
        continue;
      }

      const attachment: Attachment = {
        id: newAttachmentId(),
        kind,
        name: file.name,
        state: 'ready',
        ...(kind === 'text' ? { text } : { file }),
      };
      updateAttachments([...attachmentsRef.current, attachment]);
    }
    if (overLimit.length > 0) {
      setError(t('concept.composer.fileTooMany', { max: MAX_TEXT_ATTACHMENTS, names: overLimit.join(', ') }));
    }
  };

  const onFileInput = (
    kind: 'reference' | 'bgm' | 'text',
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) {
      void addFiles(files, kind);
    }
  };

  const openPicker = (input: HTMLInputElement | null) => {
    setMenuOpen(false);
    setError(null);
    input?.click();
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (textOnly) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) {
      void addFiles(files);
    }
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next === null || !event.currentTarget.contains(next)) {
      setDragging(false);
    }
  };

  const submitLink = () => {
    if (!policy.enabled) {
      setError(t('concept.composer.hostedLinkReason'));
      return;
    }
    if (policy.consentRequired && !consent) {
      return;
    }
    const checked = validateReferenceUrl(linkValue);
    if (!checked.ok) {
      setError(
        checked.reason === 'length'
          ? t('concept.composer.linkTooLong')
          : t('concept.composer.linkInvalid'),
      );
      return;
    }
    const host = new URL(checked.url).hostname.replace(/^www\./u, '');
    updateAttachments([
      ...attachmentsRef.current,
      {
        id: newAttachmentId(),
        kind: 'link',
        name: host,
        url: checked.url,
        state: 'ready',
      },
    ]);
    setLinkOpen(false);
    setLinkValue('');
    setConsent(false);
    setError(null);
  };

  const submit = async () => {
    if (!canSend || submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    setMenuOpen(false);
    setLinkOpen(false);
    const payload: Attachment[] = attachmentsRef.current.map((attachment) =>
      attachment.kind === 'link' ? { ...attachment, state: 'ready' } : { ...attachment },
    );
    const sent = new Set(payload.map((attachment) => attachment.id));
    try {
      await onSubmit?.(payload);
      // Files dropped or read while the send ran were not in the payload; keep them.
      updateAttachments(attachmentsRef.current.filter((attachment) => !sent.has(attachment.id)));
    } catch (failure) {
      const code = payload.some((attachment) => attachment.kind === 'link') ? errorCode(failure) : null;
      const known = code !== null && LINK_FAILURES.has(code);
      setError(t(known ? `concept.composer.link.${code}` : 'concept.composer.sendFailed'));
      const reasonKey = known ? `concept.composer.link.${code}` : 'concept.composer.linkFailed';
      updateAttachments(
        attachmentsRef.current.map((attachment) =>
          attachment.kind === 'link' && sent.has(attachment.id)
            ? { ...attachment, state: 'failed', failure: reasonKey }
            : attachment,
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  // A failed link goes out again with the same text and the other attachments.
  const retryAttachment = (id: string) => {
    updateAttachments(
      attachmentsRef.current.map((attachment) =>
        attachment.id === id ? { ...attachment, state: 'ready', failure: undefined } : attachment,
      ),
    );
    void submit();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    // Enter that settles a Korean or Japanese composition is not a send.
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  const languageName = (code: Language) =>
    code === 'ko' ? t('concept.composer.languageKo') : t('concept.composer.languageEn');
  const durationName = (seconds: number) => {
    if (seconds === 30) return t('concept.composer.duration30');
    if (seconds === 60) return t('concept.composer.duration60');
    if (seconds === 120) return t('concept.composer.duration120');
    return `${seconds}s`;
  };
  const maskStyle = overflowing
    ? {
        maskImage: 'linear-gradient(to bottom, transparent 0, black 20px)',
        WebkitMaskImage: 'linear-gradient(to bottom, transparent 0, black 20px)',
      }
    : undefined;
  // A chat box with no language or length to pick is one row: plus, the text, send.
  const inline = face === 'chat' && language === undefined && duration === undefined && options === undefined;

  const textField = (
    <textarea
      ref={textareaRef}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      disabled={busy}
      rows={1}
      data-slot="composer-input"
      onChange={(event) => onChange?.(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={() => setKeyboardFocus(false)}
      onFocus={(event) => {
        setKeyboardFocus(tabbedLast.current);
        // A browser that only shrinks the visual viewport still scrolls the
        // focused input into sight; the dock handles the rest of the inset.
        event.currentTarget.scrollIntoView?.({ block: 'nearest' });
      }}
      style={maskStyle}
      className={cn(
        'block max-h-[260px] resize-none overflow-y-auto bg-transparent text-[17px] leading-6 text-[var(--text-strong)] outline-none placeholder:text-[var(--sub)] disabled:cursor-not-allowed',
        face === 'first' ? 'px-0 pt-1.5 pb-3.5' : inline ? 'px-1 py-2.5' : 'px-0 py-2.5',
        inline ? 'min-w-0 flex-1' : 'w-full',
      )}
    />
  );

  // The scene target rides above the box as its own chip, so the box keeps one height.
  const targetSeat = targetChip === null ? null : (
    <span data-slot="composer-target" data-kind="scene" className="inline-flex max-w-full">
      <Chip
        className="chip--target"
        remove={
          <CloseButton
            size="sm"
            label={targetChip.removeLabel}
            disabled={submitting}
            onClick={targetChip.onRemove}
          />
        }
      >
        {targetChip.label}
      </Chip>
    </span>
  );

  const box = (
    <div
      ref={rootRef}
      data-slot="composer"
      data-state={onSubmit === undefined ? 'placeholder' : 'active'}
      data-dragging={dragging ? 'true' : undefined}
      data-reference-phase={referencePhase}
      data-target={targetChip === null ? undefined : 'scene'}
      data-keyboard-focus={keyboardFocus ? 'true' : undefined}
      onDragOver={(event) => {
        event.preventDefault();
        if (!textOnly) setDragging(true);
      }}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn(
        'relative flex w-full flex-col border border-[var(--border)] bg-[var(--surface)] transition-colors',
        face === 'first' ? 'rounded-[var(--radius-input)] p-1.5' : 'gap-1.5 rounded-[var(--radius-composer)] p-1.5',
        dragging && 'border-dashed border-[var(--text-muted)]',
        targetSeat === null && className,
      )}
    >
      {referenceWait !== undefined && waitingLinkId === undefined ? (
        <WaitStatus>{t(referenceWait)}</WaitStatus>
      ) : null}
      {card === null && attachments.length === 0 ? (
        // The first screen keeps the chip row's room, so a picked card never moves the box.
        face === 'first' ? <div aria-hidden data-slot="composer-attachments-room" className="mb-2 h-9" /> : null
      ) : (
        <div data-slot="composer-attachments" className="mb-2 flex min-w-0 flex-col items-start gap-1">
          {card === null ? null : (
            <span data-slot="composer-action" data-kind="card" className="inline-flex max-w-full">
              <Chip
                remove={
                  onClearCard === undefined ? undefined : (
                    <CloseButton
                      size="sm"
                      label={t('shell.first.cardChipRemove')}
                      disabled={busy}
                      onClick={onClearCard}
                    />
                  )
                }
              >
                {t('shell.first.cardChip', { label: card.label })}
              </Chip>
            </span>
          )}
          {attachments.map((attachment) => (
            <AttachmentChip
              key={attachment.id}
              attachment={attachment}
              referenceWait={referenceWait !== undefined && attachment.id === waitingLinkId ? t(referenceWait) : undefined}
              disabled={busy}
              onRemove={() =>
                updateAttachments(
                  attachmentsRef.current.filter((item) => item.id !== attachment.id),
                )
              }
              onRetry={() => retryAttachment(attachment.id)}
            />
          ))}
        </div>
      )}

      {inline ? null : textField}

      {linkOpen ? (
        <div data-slot="composer-link" className="my-2 flex flex-col gap-2 text-[15px]">
          <p className="text-[var(--text-muted)]">{t('concept.composer.linkWarning')}</p>
          <input
            aria-label={t('concept.composer.linkLabel')}
            placeholder={t('concept.composer.linkPlaceholder')}
            value={linkValue}
            disabled={busy}
            onChange={(event) => {
              setLinkValue(event.target.value);
              setError(null);
            }}
            className="h-11 w-full rounded-[var(--radius-panel)] bg-[var(--surface)] px-3 text-[15px] text-[var(--text-strong)] outline-none disabled:cursor-not-allowed"
          />
          {policy.consentRequired ? (
            <label className="flex min-h-11 items-center gap-2 text-[var(--text)]">
              <input
                type="checkbox"
                checked={consent}
                disabled={busy}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>{t('concept.composer.linkConsent')}</span>
            </label>
          ) : null}
          {policy.consentRequired && !consent ? (
            <p data-slot="composer-link-reason" className="text-[var(--text-muted)]">
              {t('concept.composer.linkConsentNeeded')}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setLinkOpen(false);
                setLinkValue('');
                setConsent(false);
                setError(null);
              }}
            >
              {t('concept.composer.cancel')}
            </Button>
            <Button
              disabled={
                busy ||
                linkValue.trim() === '' ||
                (policy.consentRequired && !consent)
              }
              onClick={submitLink}
            >
              {t('concept.composer.attachLink')}
            </Button>
          </div>
        </div>
      ) : null}

      {error === null ? null : (
        <FailureLine slot="composer-error" className="my-2">
          {error}
        </FailureLine>
      )}

      <div
        data-slot="composer-actions"
        // One row at every width: wrapping would drop the send button onto a
        // second line (WebKit sizes a select wider than Blink does) and make
        // the docked box taller than the room a phone keyboard leaves it.
        className={cn('flex min-w-0', inline ? 'items-end gap-1.5' : 'items-center gap-2')}
      >
        <div
          data-slot="composer-plus"
          data-hit={TOUCH_TARGET}
          // Mirrors the send mark: the 44 target reaches 6 past the round 32, so that circle sits on the box's inner edge.
          className="relative flex size-11 shrink-0 items-center justify-center -ml-1.5"
        >
          <IconButton
            size="compact"
            label={t('concept.composer.plus')}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            disabled={busy || textOnly}
            onClick={() => {
              if (!menuOpen) {
                setMenuUp((rootRef.current?.getBoundingClientRect().top ?? 0) >= 260);
              }
              setMenuOpen((open) => !open);
              setLinkOpen(false);
              setError(null);
            }}
          >
            <Plus aria-hidden size={20} />
          </IconButton>
          {menuOpen && !textOnly ? (
            <div
              role="menu"
              aria-label={t('concept.composer.menuLabel')}
              data-slot="composer-menu"
              className={cn(
                'absolute left-0 z-30 flex w-64 max-w-[calc(100vw-32px)] flex-col gap-1 rounded-[var(--radius-panel)] bg-[var(--surface)] p-1 shadow-lg',
                menuUp ? 'bottom-[calc(100%+8px)]' : 'top-[calc(100%+8px)]',
              )}
            >
              <MenuItem
                label={t('concept.composer.addReference')}
                onSelect={() => openPicker(referenceInput.current)}
              />
              <MenuItem
                label={t('concept.composer.addLink')}
                disabled={!policy.enabled}
                reason={t('concept.composer.hostedLinkReason')}
                onSelect={() => {
                  setMenuOpen(false);
                  setLinkOpen(true);
                  setError(null);
                }}
              />
              <MenuItem
                label={t(onEditBgm === undefined ? 'concept.composer.addBgm' : 'concept.composer.replaceBgm')}
                disabled={editBgmBusy}
                onSelect={() => openPicker(bgmInput.current)}
              />
              <MenuItem
                label={t('concept.composer.addImage')}
                disabled
                soon={t('concept.composer.soon')}
                reason={t('concept.composer.imageSoonReason')}
                onSelect={() => undefined}
              />
              <MenuItem
                label={t('concept.composer.addText')}
                onSelect={() => openPicker(textInput.current)}
              />
              {menuAction === undefined ? null : (
                <MenuItem
                  label={menuAction.label}
                  onSelect={() => {
                    setMenuOpen(false);
                    menuAction.onSelect();
                  }}
                />
              )}
            </div>
          ) : null}
        </div>

        {inline ? textField : null}

        {options}

        {language === undefined ? null : onLanguageChange === undefined ? (
          <span data-slot="composer-action" data-kind="language" className="inline-flex min-w-0">
            <Chip>{languageName(language)}</Chip>
          </span>
        ) : (
          <ComposerField
            kind="language"
            name={t('concept.composer.languageField')}
            value={language}
            label={t('concept.composer.languageLabel')}
            items={LANGUAGES.map((code) => ({ value: code, label: languageName(code) }))}
            disabled={busy}
            onChange={onLanguageChange}
          />
        )}

        {duration === undefined ? null : onDurationChange === undefined ? (
          <span data-slot="composer-action" data-kind="duration" className="inline-flex min-w-0">
            <Chip>{durationName(duration)}</Chip>
          </span>
        ) : (
          <ComposerField
            kind="duration"
            name={t('concept.composer.durationField')}
            value={duration}
            label={t('concept.composer.durationLabel')}
            items={DURATION_VALUES.map((seconds) => ({ value: seconds, label: durationName(seconds) }))}
            disabled={busy}
            onChange={onDurationChange}
          />
        )}

        <div
          data-slot="composer-send"
          data-hit={TOUCH_TARGET}
          // The 44 target reaches 6 past the round mark, so the mark ends on the box's inner edge.
          // On the first screen the mark also sits on the row's bottom edge.
          className={cn(
            'flex size-11 shrink-0 justify-center -mr-1.5',
            inline ? '-ml-1.5 items-center' : 'ml-auto',
            !inline && (face === 'first' ? 'items-end' : 'items-center'),
          )}
        >
          {onCancel !== undefined && (cancelActive || disabled) ? (
            <SendButton
              label={sendLabel}
              stopLabel={t('edit.composer.cancel')}
              loading
              onClick={onCancel}
              data-slot="composer-send-visual"
              data-size={SEND_VISUAL}
            />
          ) : (
            <SendButton
              label={sendLabel}
              stopLabel={t('edit.composer.cancel')}
              disabled={!canSend}
              onClick={() => void submit()}
              // With nothing to send the mark wears the muted face every unusable primary control wears.
              className="disabled:border-[var(--muted)]! disabled:bg-[var(--muted)]! disabled:text-[var(--disabled-foreground)]!"
              data-slot="composer-send-visual"
              data-size={SEND_VISUAL}
            />
          )}
        </div>
      </div>

      <input
        ref={referenceInput}
        data-slot="composer-file"
        data-kind="reference"
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={(event) => onFileInput('reference', event)}
      />
      <input
        ref={bgmInput}
        data-slot="composer-file"
        data-kind="bgm"
        type="file"
        accept="audio/*"
        multiple={onEditBgm === undefined}
        className="hidden"
        onChange={(event) => onFileInput('bgm', event)}
      />
      <input
        ref={textInput}
        data-slot="composer-file"
        data-kind="text"
        type="file"
        accept=".md,.txt,text/markdown,text/plain"
        multiple
        className="hidden"
        onChange={(event) => onFileInput('text', event)}
      />
    </div>
  );

  if (targetSeat === null) return box;
  return (
    <div className={cn('flex w-full flex-col items-start gap-3', className)}>
      {targetSeat}
      {box}
    </div>
  );
}

/** The first screen and the conversation rail use this one input. */
export function Composer({
  value,
  onChange,
  onSubmit,
  disabled = false,
  ...rest
}: Omit<ComposerBoxProps, 'disabled' | 'value' | 'onChange' | 'onSubmit'> & {
  value: string;
  onChange: (value: string) => void;
  onSubmit: ComposerSubmit;
  disabled?: boolean;
}) {
  return (
    <ComposerBox
      {...rest}
      value={value}
      onChange={onChange}
      onSubmit={onSubmit}
      disabled={disabled}
    />
  );
}

/**
 * The edit conversation. The scene chip is the request target; clearing it
 * sends the sentence to the whole video. A whole-video sentence that changes
 * the tone waits for the user's decision before the concept's tone changes.
 * The input stays active while a video job runs, because the job belongs to
 * the top bar, not the composer.
 */
function EditComposer({
  reason,
  rest,
}: {
  reason?: string;
  rest: Omit<ComposerBoxProps, 'value' | 'onChange' | 'onSubmit' | 'disabled'>;
}) {
  const { t } = useLocale();
  const edit = useEditOptional();
  const [value, setValue] = useState('');
  const concept = useConcept();
  const [toneRequest, setToneRequest] = useState<string | null>(null);
  const [toneFailed, setToneFailed] = useState(false);
  const decideTone = async (change: boolean) => {
    const text = toneRequest;
    setToneRequest(null);
    if (!change || text === null) return;
    setToneFailed(false);
    try {
      await sendConcept(text);
      if (getConceptSnapshot()?.pending?.status === 'proposed') await applyConceptPlan();
    } catch {
      setToneFailed(true);
    }
  };
  // An upload failure belongs to the step it happened in; moving on to the result clears it.
  const view = useShellView();
  const shownView = useRef(view);
  const dismissBgm = edit?.bgmWork.dismiss;
  useEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    dismissBgm?.();
  }, [view, dismissBgm]);
  if (edit === null || edit.video === null) {
    return (
      <Tooltip content={reason ?? t('concept.composer.noSession')} side="top">
        <div className="w-full">
          <ComposerBox
            face="chat"
            label={rest.label}
            placeholder={rest.placeholder}
            sendLabel={rest.sendLabel}
            value={value}
            onChange={setValue}
          />
        </div>
      </Tooltip>
    );
  }
  const number = edit.targetId === null ? 0 : sceneNumber(edit.video, edit.targetId);
  const bgm = edit.bgmWork;
  const result = edit.messages.at(-1);
  return (
    <div className="flex w-full flex-col gap-2">
      {result?.kind === 'unsupported' && result.detail ? (
        <p role="status" className="px-1 text-[15px]">{result.detail}</p>
      ) : null}
      {toneRequest === null ? null : (
        <div className="flex flex-col gap-2">
          <p>{t('edit.tone.preview')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" iconStart={<X aria-hidden size={16} />} onClick={() => void decideTone(false)}>{t('edit.tone.skip')}</Button>
            <Button iconStart={<Check aria-hidden size={16} />} onClick={() => void decideTone(true)}>{t('edit.tone.change')}</Button>
          </div>
        </div>
      )}
      {toneFailed ? <FailureLine>{t('edit.tone.failed')}</FailureLine> : null}
      {bgm.error?.kind === 'upload' ? (
        <FailureLine slot="bgm-upload-error">{t(bgm.error.key)}</FailureLine>
      ) : null}
      {bgm.running === 'upload' ? (
        <Button variant="ghost" disabled={bgm.stopping} onClick={bgm.stop}>
          {t(bgm.stopping ? 'audio.bgm.stopping' : 'audio.bgm.stopUpload')}
        </Button>
      ) : null}
      <Composer
        {...rest}
        face="chat"
        label={rest.label}
        placeholder={t('edit.composer.editPlaceholder')}
        sendLabel={rest.sendLabel}
        onCancel={edit.chatBusy ? edit.cancelChat : undefined}
        cancelActive={edit.chatBusy}
        onEditBgm={bgm.upload}
        editBgmBusy={bgm.running !== null || bgm.waitingToApply}
        value={value}
        onChange={setValue}
        onSubmit={() => {
          const text = value.trim();
          if (text === '') return;
          // A new request makes an old upload failure history, so it leaves the rail.
          if (bgm.error?.kind === 'upload') bgm.dismiss();
          const changesTone =
            number === 0 &&
            concept !== null &&
            chatProposal(concept.document.settings, text, null).ops.some((op) => op.path === '/format/register');
          if (changesTone) {
            setToneFailed(false);
            setToneRequest(text);
          } else {
            edit.sendMessage(text);
          }
          setValue('');
        }}
        targetChip={
          number > 0
            ? {
                label: t('edit.chat.target', { number }),
                removeLabel: t('edit.chat.targetRemove', { number }),
                onRemove: edit.clearTarget,
              }
            : null
        }
      />
    </div>
  );
}

/**
 * The script conversation. A scene chip aims a sentence at that scene; with no
 * chip the sentence is about the whole script: a tone goes to the tone
 * preview, a concept value that is already locked is answered plainly, and
 * anything else is asked of every scene in turn.
 */
function ScriptComposer({ rest }: {
  rest: Omit<ComposerBoxProps, 'value' | 'onChange' | 'onSubmit' | 'disabled'>;
}) {
  const { t } = useLocale();
  const script = useScript();
  const concept = useConcept();
  const [value, setValue] = useState('');
  const sceneId = script?.targetSceneId ?? null;
  const number = sceneId === null || script === null ? null : scriptSceneNumber(script.document, sceneId);
  const rewriting = script?.workingSceneId != null;
  // Aiming a scene from its menu hands the cursor to the box. The menu returns its own
  // focus when it closes, so the box takes it after that.
  const box = useRef<HTMLDivElement>(null);
  const targetToken = script?.targetToken ?? 0;
  const seenToken = useRef(targetToken);
  useEffect(() => {
    if (targetToken === seenToken.current) return undefined;
    seenToken.current = targetToken;
    const timer = window.setTimeout(() => {
      box.current?.querySelector<HTMLTextAreaElement>('[data-slot="composer-input"]')?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [targetToken]);
  // Concept chat reaches the server by direct apply or by a confirmed plan; either moves the concept revision.
  const conceptRevision = concept?.document.revision ?? null;
  const scriptIdle = script !== null && !script.busy && script.rewrites.length === 0 && script.tone === null && script.settings === null;
  useEffect(() => {
    if (conceptRevision !== null) void syncScriptSettings(conceptRevision);
  }, [conceptRevision, scriptIdle]);
  const send = (text: string) => {
    if (script === null) return;
    postScriptUserMessage(text, sceneId);
    if (sceneId !== null) {
      void rewriteScene(sceneId, text);
      return;
    }
    const register = requestedRegister(text);
    if (register !== null) {
      if (register === script.document.register) {
        postScriptAppMessage('script.chat.sameTone');
        return;
      }
      setRegister(register);
      if (getScriptSnapshot()?.tone == null) postScriptAppMessage('script.tone.none');
      return;
    }
    const locksConcept = concept !== null && concept.document.confirmed &&
      chatProposal(concept.document.settings, text, null).ops.some((op) => isConceptLockedPath(op.path));
    if (locksConcept) {
      postScriptAppMessage('script.chat.conceptLocked');
      return;
    }
    void rewriteScript(text);
  };
  return (
    <div ref={box} className="flex w-full flex-col gap-2">
      {script?.unsupported.map((text, index) => <p key={index} role="status">{text}</p>)}
      <Composer
        {...rest}
        face="chat"
        value={value}
        onChange={setValue}
        disabled={script === null || (!rewriting && !scriptIdle)}
        textOnly
        cancelActive={rewriting}
        onCancel={rewriting ? stopRewrite : undefined}
        onSubmit={() => {
          const text = value.trim();
          if (rewriting || text === '') return;
          setValue('');
          send(text);
        }}
        placeholder={number === null ? t('script.composer.placeholder') : t('script.composer.scenePlaceholder', { number, particle: sceneObjectParticle(number) })}
        targetChip={number === null ? null : {
          label: t('edit.chat.target', { number }),
          removeLabel: t('edit.chat.targetRemove', { number }),
          onRemove: clearScriptTarget,
        }}
      />
    </div>
  );
}

/**
 * The conversation rail. With a live concept it sends into that same concept
 * state; only when no video session is open does it stay a named placeholder.
 */
export function PlaceholderComposer({
  reason,
  ...rest
}: Omit<ComposerBoxProps, 'value' | 'onChange' | 'onSubmit' | 'disabled'> & {
  reason?: string;
}) {
  const { t } = useLocale();
  const view = useShellView();
  const snapshot = useConcept();
  const deployment = useDeployment();
  const conceptBox = useRef<HTMLDivElement>(null);
  const conceptTarget = snapshot?.target ?? null;
  // Pressing a group's 「직접 쓰기」 card puts the caret in the input; no window opens.
  useEffect(() => {
    if (conceptTarget === null) return;
    conceptBox.current?.querySelector<HTMLTextAreaElement>('[data-slot="composer-input"]')?.focus({ preventScroll: true });
  }, [conceptTarget]);

  if (view === 'edit' || view === 'export') {
    return <EditComposer reason={reason} rest={rest} />;
  }
  if (view === 'script') {
    return <ScriptComposer rest={rest} />;
  }

  if (snapshot === null) {
    return (
      <Tooltip content={reason ?? t('concept.composer.noSession')} side="top">
        <div className="w-full">
          <ComposerBox {...rest} face="chat" value="" disabled />
        </div>
      </Tooltip>
    );
  }

  const groupName = conceptTarget === null ? '' : t(`concept.${conceptTarget}`);
  return (
    <div ref={conceptBox} className="flex w-full flex-col gap-2">
      <ValueChatResult snapshot={snapshot} />
      <Composer
        {...rest}
        placeholder={conceptTarget === null ? rest.placeholder : t(`concept.free.description.${conceptTarget}`)}
        targetChip={conceptTarget === null ? null : {
          label: t('concept.free.chip', { group: groupName }),
          removeLabel: t('concept.free.remove', { group: groupName }),
          onRemove: () => setConceptTarget(null),
        }}
        face="chat"
        value={snapshot.draft}
        onChange={setConceptDraft}
        onSubmit={(attachments) => sendConcept(snapshot.draft, attachments)}
        disabled={snapshot.busy || snapshot.readState === 'queued' || snapshot.readState === 'waiting'}
        deployment={deployment}
        referencePhase={snapshot.job?.referencePhase}
        menuAction={snapshot.document.confirmed
          ? undefined
          : { label: t('concept.entry.style'), onSelect: requestConceptStyleEntry }}
      />
    </div>
  );
}

function ValueChatResult({ snapshot }: { snapshot: ConceptSnapshot }) {
  const { t } = useLocale();
  const settings = snapshot.document.settings;
  const jobLabel =
    snapshot.job === null || snapshot.job.referencePhase !== undefined ||
      (snapshot.job.kind === 'reference' && snapshot.job.state === 'running')
      ? null
      : t(
          {
            queued: 'concept.composer.jobQueued',
            running: 'concept.composer.jobRunning',
            succeeded: 'concept.composer.jobSucceeded',
            failed: 'concept.composer.jobFailed',
          }[snapshot.job.state],
        );

  if (jobLabel === null && snapshot.error === null && snapshot.notes.length === 0 &&
      snapshot.unsupported.length === 0 && snapshot.pending === null) return null;
  return (
    <div className="flex w-full flex-col gap-2">
      {jobLabel === null ? null : (
        <p
          data-slot="composer-status"
          role="status"
          className="px-1 text-[15px] text-[var(--text-muted)]"
        >
          {jobLabel}
        </p>
      )}
      {snapshot.error === null ? null : <FailureLine className="px-1">{t(snapshot.error)}</FailureLine>}
      {snapshot.notes.length === 0 && snapshot.unsupported.length === 0 && snapshot.pending === null ? null : (
        <details open={snapshot.unsupported.length > 0 || snapshot.pending?.status === 'proposed'} className="max-h-48 overflow-y-auto px-1 text-[15px]">
          <summary className="min-h-11 cursor-pointer">{t('concept.results')}</summary>
          {snapshot.notes.map((note, index) => <p key={`n${index}`}>{note}</p>)}
          {snapshot.unsupported.map((text, index) => <p key={`u${index}`}>{t('concept.unsupported')}: {text}</p>)}
          {snapshot.pending?.status === 'proposed' ? (
            <ChangeReview plan={snapshot.pending} settings={settings} busy={snapshot.busy} catalog={snapshot.catalog} />
          ) : null}
        </details>
      )}
    </div>
  );
}
