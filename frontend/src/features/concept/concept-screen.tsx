import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties, type DragEvent, type ReactNode, type RefObject } from 'react';
import { ChevronLeft, ChevronRight, Film, Image, Plus, Video } from 'lucide-react';

import { Button } from '@/components/Button/Button';
import { Chip } from '@/components/Chip/Chip';
import { CloseButton } from '@/components/CloseButton/CloseButton';
import { FileDropZone } from '@/components/FileDropZone/FileDropZone';
import { ScrollPane } from '@/components/ScrollPane/ScrollPane';
import { Skeleton } from '@/components/Skeleton/Skeleton';
import { TextField } from '@/components/TextField/TextField';
import { ValueField } from '@/components/ValueField/ValueField';
import { referenceFrameUrl } from '@/shared/api/client';
import { useLocale } from '@/shared/lib/i18n/locale';
import { useLoad } from '@/shared/lib/use-load';
import { cn } from '@/shared/lib/utils';
import { WaitStatus } from '@/shared/lib/wait-status';

import { attachmentKindOf, linkPolicy, newAttachmentId, validateReferenceUrl } from './attachments';
import { CARD_GAP, CARD_WIDTH, clampCardText, cardColumns, STORY_CARD_ORDER } from './cards';
import { catalogStyleName, referenceFailureText, referenceWaitKey, storyBeatLabel, valueLabel } from './labels';
import { cardIdForSettings, SHORT_OPTIONS } from './model';
import { storyPicture, storyPictureSrcSet, stylePicture, stylePictureSrcSet } from './pictures';
import {
  acknowledgeConceptChanged, analyzeConceptReference, applyConceptPlan, chooseCard, chooseConcept,
  conceptPathTouches, confirmConcept, conceptApiIsMock, createConceptStyle, ensureConcept, getConceptSnapshot,
  loadConceptDeployment, rejectConceptPlan, RETRYABLE_PLAN_ERRORS, reloadConcept, reloadConceptCatalog, setConceptTarget, undoConcept, useConcept, useConceptStyleEntry,
} from './store';
import { STORY_BEATS } from './types';
import type { Attachment, ConceptCatalog, ConceptChange, ConceptGroup, Plan, Slot } from './types';
import './concept.css';

const STORIES = STORY_CARD_ORDER;
// A character card is its body; the other parts are the 「캐릭터 꾸미기」 value row.
const PARTS: Slot[] = ['face', 'hair', 'hat', 'outfit', 'prop'];
/** One animation of the canon's one-time changed mark. */
const CHANGED_HIGHLIGHT_MS = 700;
const NO_CHANGED_PATHS: ConceptChange[] = [];

export interface EntryComposerProps {
  label: string;
  placeholder: string;
  sendLabel: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (attachments: Attachment[]) => Promise<void>;
  disabled: boolean;
}

/** The concept windows share their dialog surface, scrolling and close behavior. */
function DialogWindow({ title, children, initialFocus, locked = false, testId, onClose }: {
  title: string; children: ReactNode; initialFocus: RefObject<HTMLButtonElement | null>;
  locked?: boolean; testId?: string; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { t } = useLocale();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = dialog.current;
    node?.showModal?.();
    initialFocus.current?.focus();
    return () => {
      node?.close?.();
      previous?.focus();
    };
  }, [initialFocus]);
  return (
    <dialog ref={dialog} aria-label={title} className="concept-dialog" data-testid={testId} onCancel={(event) => {
      event.preventDefault();
      if (!locked) onClose();
    }} onClick={(event) => {
      if (locked || event.target !== event.currentTarget) return;
      const { left, top, right, bottom } = event.currentTarget.getBoundingClientRect();
      if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) onClose();
    }}>
      <ScrollPane label={title} jumpLabel={t('shell.scroll.jump')} className="concept-dialog__pane scroll-pane--focus-room">
        {children}
      </ScrollPane>
    </dialog>
  );
}

function Modal({ title, children, actions, closeLabel, onClose }: {
  title: string; children: ReactNode; actions?: ReactNode; closeLabel?: string; onClose: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const { t } = useLocale();
  return (
    <DialogWindow title={title} initialFocus={cancel} onClose={onClose}>
      <div className="concept-dialog__body">
        <h2 className="concept-dialog__title">{title}</h2>
        {children}
        <div className="concept-dialog__actions">
          <Button ref={cancel} variant="secondary" onClick={onClose}>{closeLabel ?? t('concept.cancel')}</Button>
          {actions}
        </div>
      </div>
    </DialogWindow>
  );
}

/** The value menu's own geometry: the gap between rows, its padding on both sides and its offset from the field. */
const MENU_ROW_GAP = 8;
const MENU_PADDING = 16;
const MENU_OFFSET = 4;

type RailScroll = 'none' | 'start' | 'mid' | 'end';

/** The cut edge fades over this width on the side that has more cards. */
const RAIL_FADE = 64;

/**
 * One card group is one row that scrolls sideways. The edge with more cards is
 * cut and faded, and an arrow button on that side moves a whole page of cards.
 */
function CardRail({ children, showInitialSelection = true }: { children: ReactNode; showInitialSelection?: boolean }) {
  const rail = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState<RailScroll>('none');
  useLayoutEffect(() => {
    const node = rail.current;
    if (node === null) return undefined;
    const measure = () => {
      const max = node.scrollWidth - node.clientWidth;
      const left = node.scrollLeft;
      setScroll(max <= 1 ? 'none' : left <= 1 ? 'start' : left >= max - 1 ? 'end' : 'mid');
    };
    measure();
    node.addEventListener('scroll', measure, { passive: true });
    if (typeof ResizeObserver === 'undefined') return () => node.removeEventListener('scroll', measure);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    for (const child of Array.from(node.children)) observer.observe(child);
    return () => {
      node.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [children]);
  const move = (direction: 1 | -1) => {
    const node = rail.current;
    if (node === null) return;
    const page = cardColumns(node.clientWidth) * (CARD_WIDTH + CARD_GAP);
    node.scrollBy?.({ left: direction * page, behavior: 'smooth' });
  };
  // The story rail opens at its leading free card. Later picks, including a
  // reference apply, still reveal the newly pressed card.
  const pressed = useRef<Element | null | undefined>(undefined);
  useLayoutEffect(() => {
    const node = rail.current;
    const card = node?.querySelector('.concept-card[aria-pressed="true"]') ?? null;
    if (node === null || card === pressed.current) return;
    const firstSelection = pressed.current === undefined;
    pressed.current = card;
    if (card === null || (firstSelection && !showInitialSelection)) return;
    const bounds = card.getBoundingClientRect();
    const { left, right } = node.getBoundingClientRect();
    const start = left + RAIL_FADE;
    const end = right - RAIL_FADE;
    const delta = bounds.left < start ? bounds.left - start : Math.max(0, bounds.right - end);
    if (delta !== 0) node.scrollBy?.({ left: delta, behavior: 'instant' });
  });
  const more = (side: 'back' | 'next') => scroll === 'mid' || scroll === (side === 'back' ? 'end' : 'start');
  const revealCard = (target: EventTarget) => {
    const node = rail.current;
    if (node === null || !(target instanceof HTMLElement) || !target.matches('.concept-card:focus-visible')) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== target) return;
      const bounds = target.getBoundingClientRect();
      const { left, right } = node.getBoundingClientRect();
      const start = left + RAIL_FADE;
      const end = right - RAIL_FADE;
      const delta = bounds.left < start ? bounds.left - start : Math.max(0, bounds.right - end);
      if (delta !== 0) node.scrollBy({ left: delta, behavior: 'instant' });
    });
  };
  return (
    <div className="concept-rail" data-scroll={scroll}>
      <div ref={rail} className="concept-rail__cards" onFocus={(event) => revealCard(event.target)} style={{
        '--rail-fade': `${RAIL_FADE}px`,
        '--rail-fade-start': more('back') ? 'var(--rail-fade)' : '0px',
        '--rail-fade-end': more('next') ? 'var(--rail-fade)' : '0px',
      } as CSSProperties}>{children}</div>
      {(['back', 'next'] as const).map((side) => (
        <button key={side} type="button" className="concept-rail__arrow" data-direction={side} tabIndex={-1}
          aria-hidden="true" onClick={() => move(side === 'next' ? 1 : -1)}>
          {side === 'next' ? <ChevronRight aria-hidden size={20} /> : <ChevronLeft aria-hidden size={20} />}
        </button>
      ))}
    </div>
  );
}

/** A group's title; while its 「직접 쓰기」 card is pressed the title says where the chat input goes. */
function GroupTitle({ id, name, targeted }: { id: string; name: string; targeted: boolean }) {
  const { t } = useLocale();
  return (
    <h2 className="concept-group__title">
      {/* The group is named by its own title, not by the hint that follows it. */}
      <span id={id}>{name}</span>
      {targeted ? <>
        <span className="concept-group__target">{t('concept.free.target')}</span>
        <span className="concept-group__direction">{t('concept.free.direction')}</span>
      </> : null}
    </h2>
  );
}

type CardPicture = { src: string | null; srcSet: string | null };

/**
 * One 216 x 222 card: a 200 x 150 picture, the name and up to two lines of text.
 * A picture that does not exist yet shows the quiet image mark; the 「직접 쓰기」
 * card shows a plus. While the first draft is written the picture is a skeleton.
 * A card that starts work (`action`) has no chosen state, so it is not a toggle;
 * it brings its own picture as `art`.
 */
function PictureCard({ id, title, description, selected = false, disabled, onClick, changed, picture = null, free = false, waiting = false, action = false, art = null }: {
  id?: string; title: string; description?: string; selected?: boolean; disabled: boolean; onClick: () => void;
  changed?: number; picture?: CardPicture | null; free?: boolean; waiting?: boolean; action?: boolean; art?: ReactNode;
}) {
  return (
    <button type="button" className={cn('concept-card', free && 'concept-card--free')} aria-label={title} title={title}
      data-card={id} aria-pressed={action ? undefined : selected} data-changed={changed === undefined ? undefined : String(changed % 2)}
      disabled={disabled} onClick={onClick}>
      <span className="concept-card__picture">
        {waiting ? <Skeleton shape="media" width={200} height={150} />
          : free ? <Plus aria-hidden size={32} strokeWidth={1.75} />
            : art !== null ? art
              : picture?.src ? <img alt="" src={picture.src} srcSet={picture.srcSet ?? undefined} draggable={false} />
              : <Image aria-hidden size={32} />}
      </span>
      <span className="concept-card__title">{clampCardText(title)}</span>
      <span className="concept-card__description">{(description ?? '').trim()}</span>
    </button>
  );
}

/**
 * The first kept frame of the applied reference; when it cannot be read the
 * kept palette shows as bands, and with no palette the quiet image mark stays.
 */
function ReferenceArt({ source, palette }: { source: string; palette: readonly string[] }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed !== source) {
    return <img alt="" src={source} draggable={false} onError={() => setFailed(source)} />;
  }
  return palette.length === 0 ? <Image aria-hidden size={32} /> : (
    <span className="concept-card__palette" data-slot="concept-reference-palette" aria-hidden="true">
      {palette.map((color, index) => <span key={index} style={{ backgroundColor: color }} />)}
    </span>
  );
}

/** The style's own one line when the locale has it, otherwise where the style came from. */
function styleDescription(id: string, builtin: boolean, t: (key: string) => string): string {
  const key = `concept.style.description.${id}`;
  const own = t(key);
  return own === key ? t(builtin ? 'concept.style.builtin' : 'concept.style.mine') : own;
}

/**
 * Whether a field's menu, opened below, would reach the next group's title.
 * The menu height is the rows, the 8 px between them and the menu's own padding.
 */
function menuCoversNextTitle(slot: HTMLElement | null, rows: number): boolean {
  const next = slot?.closest('.concept-group')?.nextElementSibling?.querySelector('.concept-group__title');
  if (slot === null || next === null || next === undefined) return false;
  const row = parseFloat(getComputedStyle(slot).getPropertyValue('--part-menu-row')) || 44;
  const menu = rows * row + Math.max(0, rows - 1) * MENU_ROW_GAP + MENU_PADDING + MENU_OFFSET;
  return slot.getBoundingClientRect().bottom + menu > next.getBoundingClientRect().top;
}

/** A value row under a card group: a title and cells on the card column grid. */
function ValueRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="concept-values">
      <p className="concept-values__title">{title}</p>
      <div className="concept-values__grid">{children}</div>
    </div>
  );
}

/** A value pick in the value field the canon draws: name, bold value and chevron, its menu below or above. */
function TuneField({ name, label, path, options, value, disabled, changed, className, cell = false }: {
  name: string; label?: string; path: string; options: { value: unknown; label: string }[]; value: unknown;
  disabled: boolean; changed?: number; className?: string; cell?: boolean;
}) {
  const { t } = useLocale();
  const slot = useRef<HTMLSpanElement>(null);
  const [side, setSide] = useState<'top' | 'bottom'>('bottom');
  const index = options.findIndex((option) => JSON.stringify(option.value) === JSON.stringify(value));
  return (
    <span ref={slot} className={cn('concept-tune-slot', cell && 'concept-tune-slot--cell')}
      data-changed={changed === undefined ? undefined : String(changed % 2)}>
      <ValueField<number> className={className} label={name} name={label ?? name}
        placeholder={valueLabel(value, t)} disabled={disabled} side={side}
        onOpenChange={(open) => {
          if (open) setSide(cell && menuCoversNextTitle(slot.current, options.length) ? 'top' : 'bottom');
        }}
        items={options.map((option, i) => ({ value: i, label: option.label }))}
        value={index} onValueChange={(i) => {
          const option = options[i];
          if (option !== undefined) chooseConcept(path, option.value);
        }} />
    </span>
  );
}

/** The window a plan came from, kept while that plan is open; null when a chat or a card made it. */
type PlanOrigin = 'reference' | 'style' | null;

const STORY_PATHS = ['/format/story_structure', '/format/card_id', STORY_BEATS];

interface PlanRow {
  /** The row's field: one row per displayed field, not per op. */
  field: string;
  name: string;
  value: string;
}

/** A character's preset or part names, never the raw slot keys. */
function characterLabel(value: unknown, t: (key: string) => string): string {
  if (typeof value !== 'object' || value === null || !('slots' in value)) return valueLabel(value, t);
  const { preset_id: preset, slots } = value as { preset_id?: unknown; slots: Record<string, unknown> };
  if (typeof preset === 'string') return valueLabel(preset, t);
  const parts = Object.values(slots).filter((part) => part !== null && part !== undefined);
  return parts.length === 0 ? t('concept.value.none') : parts.map((part) => valueLabel(part, t)).join(', ');
}

/** The new values of a plan, one row per field the user sees. */
function planRows(
  plan: Plan, t: (key: string) => string, language: 'ko' | 'en', catalog: ConceptCatalog | null,
): PlanRow[] {
  const show = (value: unknown) => catalogStyleName(catalog, value, language) ?? valueLabel(value, t);
  const paths = plan.ops.flatMap((op) => op.op === 'set' ? [op.path.replace(/^\/settings/u, '')] : []);
  const hasStory = paths.some((path) => STORY_PATHS.includes(path));
  const rows = new Map<string, PlanRow>();
  const story: Partial<Record<'beats' | 'card' | 'structure', string>> = {};
  plan.ops.forEach((op, index) => {
    if (op.op !== 'set') {
      rows.set(`op:${index}`, { field: op.op, name: t('concept.plan.other'), value: t(`concept.operation.${op.op}`) });
      return;
    }
    const path = op.path.replace(/^\/settings/u, '');
    if (STORY_PATHS.includes(path) || (hasStory && path === '/format/scene_count')) {
      if (path === STORY_BEATS) story.beats = valueLabel(op.value, t);
      if (path === '/format/card_id') {
        const key = `concept.card.${String(op.value)}`;
        story.card = t(key) === key ? valueLabel(op.value, t) : t(key);
      }
      if (path === '/format/story_structure') story.structure = valueLabel(op.value, t);
      if (!rows.has('story')) rows.set('story', { field: 'story', name: t('concept.story'), value: '' });
      return;
    }
    if (path === '/visual/character') {
      rows.set(path, { field: path, name: t('concept.field.visual.character'), value: characterLabel(op.value, t) });
      return;
    }
    const slot = /^\/visual\/character\/slots\/(\w+)$/u.exec(path);
    if (slot !== null) {
      rows.set(path, { field: path, name: t(`concept.slot.${slot[1]}`), value: valueLabel(op.value, t) });
      return;
    }
    const key = `concept.field.${path.split('/').filter(Boolean).join('.')}`;
    rows.set(path, { field: path, name: t(key) === key ? path : t(key), value: show(op.value) });
  });
  const storyRow = rows.get('story');
  if (storyRow !== undefined) storyRow.value = story.beats ?? story.card ?? story.structure ?? t('concept.value.none');
  return [...rows.values()];
}

/** The muted lines under the rows: what could not be done, what is rebuilt, what is touched, and why it is asked. */
function planExtras(plan: Plan, unsupported: readonly string[], t: (key: string) => string): string[] {
  const rebuild = [
    plan.effects.script ? t('concept.review.script') : '',
    plan.effects.scene_ids_text.length ? t('concept.review.text') : '',
    plan.effects.scene_ids_tts.length ? t('concept.review.tts') : '',
    plan.effects.scene_ids_render.length ? t('concept.review.render') : '',
    plan.effects.mix ? t('concept.review.mix') : '',
    plan.effects.assemble ? t('concept.review.assemble') : '',
  ].filter(Boolean);
  const name = (path: string) => {
    const key = `concept.field.${path.replace(/^\/settings/u, '').split('/').filter(Boolean).join('.')}`;
    return t(key) === key ? path : t(key);
  };
  return [
    ...unsupported.map((text) => `${t('concept.unsupported')}: ${text}`),
    ...(rebuild.length === 0 ? [] : [`${t('concept.review.rebuild')}: ${rebuild.join(', ')}`]),
    ...(plan.effects.locked_keys.length === 0 ? []
      : [`${t('concept.review.locks')}: ${plan.effects.locked_keys.map((key) => t(`concept.field.${key}`)).join(', ')}`]),
    ...(plan.effects.overwrites_user_values.length === 0 ? []
      : [`${t('concept.review.overwrites')}: ${plan.effects.overwrites_user_values.map(name).join(', ')}`]),
    ...plan.confirmation_reasons.map((reason) => t(`concept.reason.${reason}`)),
    ...plan.warnings.map((warning) => t(`concept.warning.${warning.code}`)),
  ];
}

/**
 * The one place a proposed plan shows: a center window with the new values.
 * It closes only by its buttons; a plan that cannot be applied any more
 * offers 「닫기」 alone, which drops the plan so it never blocks the step.
 */
function PlanWindow({ plan, catalog, busy, error, origin, unsupported }: {
  plan: Plan; catalog: ConceptCatalog | null; busy: boolean;
  error: string | null; origin: PlanOrigin; unsupported: readonly string[];
}) {
  const { t, language } = useLocale();
  const apply = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const dead = plan.status === 'stale' || (error !== null && !RETRYABLE_PLAN_ERRORS.includes(error));
  const failure = error ?? (plan.status === 'stale' ? 'concept.error.stale' : null);
  // Focus goes to the first enabled button each time the window opens, the plan
  // changes, or an apply attempt ends in a new state.
  useEffect(() => {
    if (busy) return;
    (dead ? close.current : apply.current)?.focus();
  }, [plan.id, dead, error, busy]);
  const title = origin === 'reference' ? t('concept.reference')
    : origin === 'style' ? t('concept.entry.startStyle') : t('concept.plan.title');
  const rows = planRows(plan, t, language, catalog);
  const extras = planExtras(plan, unsupported, t);
  return (
    <DialogWindow title={title} initialFocus={dead ? close : apply} locked testId="plan-window" onClose={rejectConceptPlan}>
      <div className="concept-reference-form concept-plan">
        <header className="concept-reference-form__head">
          <h2>{title}</h2>
          <p>{origin === 'reference' ? t('concept.plan.help.reference') : t('concept.plan.help')}</p>
        </header>
        {dead ? null : (
          <dl className="concept-plan__rows">
            {rows.map((row) => (
              <div key={row.field} data-testid="plan-row" data-field={row.field}>
                <dt>{row.name}</dt>
                <dd><span data-testid="plan-value" className="concept-plan__value">{row.value}</span></dd>
              </div>
            ))}
          </dl>
        )}
        {dead || extras.length === 0 ? null : (
          <div className="concept-plan__extras">
            {extras.map((line, index) => <p key={index} data-testid="plan-extra" className="concept-reference-form__note">{line}</p>)}
          </div>
        )}
        {failure === null ? null : <p role="alert">{failure.startsWith('concept.') ? t(failure) : failure}</p>}
        <footer data-testid="plan-actions" className="concept-reference-form__actions">
          {dead ? <Button ref={close} disabled={busy} onClick={rejectConceptPlan}>{t('concept.plan.close')}</Button> : (
            <>
              <Button variant="secondary" disabled={busy} onClick={rejectConceptPlan}>{t('concept.cancel')}</Button>
              <Button ref={apply} disabled={busy} onClick={() => void applyConceptPlan().catch(() => undefined)}>{t('concept.apply')}</Button>
            </>
          )}
        </footer>
      </div>
    </DialogWindow>
  );
}

function ReferenceEntry({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useLocale();
  const snapshot = useConcept();
  const deployment = useLoad(loadConceptDeployment);
  const policy = linkPolicy(deployment.data ?? 'hosted');
  const input = useRef<HTMLInputElement>(null);
  const pickButton = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string>();
  const [link, setLink] = useState('');
  const [showLinkError, setShowLinkError] = useState(false);
  const [consent, setConsent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [analysisError, setAnalysisError] = useState<{ key: string; vars?: Record<string, number> }>();
  const checked = validateReferenceUrl(link);
  const ready = file !== null || (policy.enabled && checked.ok && (!policy.consentRequired || consent));
  // The disabled start button says what is missing, in the order the user fills the window.
  const startReasonKey = policy.enabled && checked.ok && policy.consentRequired && !consent
    ? 'concept.reference.startNeedsConsent'
    : 'concept.reference.startNeedsSource';
  const title = t('concept.reference');
  const linkError = showLinkError && !checked.ok && checked.reason !== 'empty'
    ? t(checked.reason === 'length' ? 'concept.composer.linkTooLong' : 'concept.composer.linkInvalid')
    : undefined;
  const phase = snapshot?.job?.kind === 'reference' ? snapshot.job.referencePhase : undefined;

  useEffect(() => {
    if (consent) start.current?.focus();
  }, [consent]);

  function chooseFile(files: FileList | null) {
    if (busy || files === null || files.length === 0) return;
    setAnalysisError(undefined);
    if (files.length !== 1) {
      setFileError(t('concept.entry.oneReference'));
      return;
    }
    const selected = files[0];
    if (attachmentKindOf(selected) !== 'reference') {
      setFileError(t('concept.composer.fileUnsupported', { name: selected.name }));
      return;
    }
    setFile(selected);
    setFileError(undefined);
    setLink('');
    setShowLinkError(false);
    setConsent(false);
  }

  function dragOver(event: DragEvent<HTMLDivElement>) {
    if (busy || !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    setDragging(true);
  }

  async function analyze() {
    if (!ready || busy) return;
    const id = newAttachmentId();
    const attachment: Attachment | null = file !== null
      ? { id, kind: 'reference', name: file.name, file, state: 'ready' }
      : checked.ok
        ? { id, kind: 'link', name: new URL(checked.url).hostname.replace(/^www\./u, ''), url: checked.url, state: 'ready' }
        : null;
    if (attachment === null) return;
    setBusy(true);
    setAnalysisError(undefined);
    try {
      await analyzeConceptReference(attachment);
      onDone();
    } catch (error) {
      setAnalysisError(referenceFailureText(error, attachment.kind));
    } finally {
      setBusy(false);
    }
  }

  return (
    <DialogWindow title={title} initialFocus={cancel} locked={busy} onClose={onClose}>
      <form className="concept-reference-form" onSubmit={(event) => {
        event.preventDefault();
        void analyze();
      }} onDrop={(event) => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault();
      }}>
        <header className="concept-reference-form__head">
          <h2>{title}</h2>
          <p>{t('concept.reference.help')}</p>
        </header>
        <section className="concept-reference-form__file" aria-label={t('concept.reference.file')}>
          <div className="concept-reference-form__picker" onDragEnter={dragOver} onDragOver={dragOver}
            onDragLeave={(event) => {
              if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
            }} onDrop={(event) => {
              if (!event.dataTransfer.types.includes('Files')) return;
              event.preventDefault();
              setDragging(false);
              chooseFile(event.dataTransfer.files);
            }}>
            <Button ref={pickButton} type="button" variant="secondary" iconStart={<Film />} disabled={busy}
              onClick={() => input.current?.click()}>{t('concept.reference.pickFile')}</Button>
            <FileDropZone scope="container" open={dragging && !busy} label={t('concept.reference.dropFile')}
              accept={t('concept.reference.file')} icon={<Film />} />
          </div>
          <input ref={input} hidden type="file" accept="video/*" disabled={busy} onChange={(event) => {
            chooseFile(event.currentTarget.files);
            event.currentTarget.value = '';
          }} />
          {file === null ? null : (
            <Chip lead={<Film />} remove={<CloseButton size="sm" disabled={busy}
              label={t('concept.composer.attachmentRemove', { name: file.name })} onClick={() => {
                setFile(null);
                setFileError(undefined);
                setAnalysisError(undefined);
                pickButton.current?.focus();
              }} />}>
              {`${file.name} · ${t('concept.composer.kindReference')}`}
            </Chip>
          )}
          {fileError === undefined ? null : <p role="alert">{fileError}</p>}
        </section>
        <div className="concept-reference-form__divider">{t('concept.reference.orLink')}</div>
        <div className="concept-reference-form__link">
          <TextField label={t('concept.composer.linkLabel')} placeholder={t('concept.composer.linkPlaceholder')}
            inputMode="url" autoComplete="off" spellCheck={false} value={link}
            error={linkError} disabled={busy || !policy.enabled} onBlur={() => setShowLinkError(true)}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setLink(next);
              setConsent(false);
              setAnalysisError(undefined);
              if (next.trim()) {
                setFile(null);
                setFileError(undefined);
              }
            }} />
          {deployment.pending || policy.enabled ? null : <p>{t('concept.composer.hostedLinkReason')}</p>}
          {policy.consentRequired && checked.ok && !consent ? (
            <div className="concept-reference-form__consent">
              <p>{t('concept.composer.linkWarning')}</p>
              <label>
                <input type="checkbox" onChange={(event) => setConsent(event.currentTarget.checked)} />
                <span>{t('concept.composer.linkConsent')}</span>
              </label>
            </div>
          ) : null}
        </div>
        {conceptApiIsMock() ? <p className="concept-reference-form__note">{t('concept.mockNotice')}</p> : null}
        {analysisError === undefined ? null : <p role="alert">{t(analysisError.key, analysisError.vars)}</p>}
        <footer className="concept-reference-form__actions">
          {busy || ready ? null : <p className="concept-reference-form__note" data-testid="reference-start-reason">{t(startReasonKey)}</p>}
          {busy ? <p className="concept-reference-form__note" data-testid="reference-cancel-reason">{t('concept.reference.waitCancel')}</p> : null}
          <Button ref={cancel} type="button" variant="secondary" disabled={busy} onClick={onClose}>{t('concept.cancel')}</Button>
          {busy ? <div className="concept-reference-form__progress">
            <WaitStatus>{t(referenceWaitKey(phase) ?? 'concept.composer.referenceAnalyzing')}</WaitStatus>
          </div> : <Button ref={start} type="submit" disabled={!ready}>{t('concept.entry.startReference')}</Button>}
        </footer>
      </form>
    </DialogWindow>
  );
}

function StyleEntry({ onClose, onDone, ComposerComponent }: {
  onClose: () => void; onDone: () => void;
  ComposerComponent: ComponentType<EntryComposerProps>;
}) {
  const { t } = useLocale();
  const [prompt, setPrompt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const title = t('concept.entry.style');
  const submit = async (attachments: Attachment[]) => {
    const references = attachments.filter((attachment) => attachment.kind === 'reference' || attachment.kind === 'link');
    if (references.length > 1 || attachments.some((attachment) => attachment.kind === 'text' || attachment.kind === 'bgm')) {
      setError('concept.entry.oneReference'); throw new Error(t('concept.entry.oneReference'));
    }
    if (prompt.trim() === '') {
      setError('concept.entry.required'); throw new Error(t('concept.entry.required'));
    }
    setSubmitting(true);
    try {
      await createConceptStyle(prompt.trim(), references[0]);
      onDone();
    } finally { setSubmitting(false); }
  };
  return (
    <Modal title={title} onClose={onClose}>
      {conceptApiIsMock() ? <p>{t('concept.mockNotice')}</p> : null}
      <p>{t('concept.entry.help')}</p>
      {error === null ? null : <p role="alert">{t(error)}</p>}
      <ComposerComponent label={title} placeholder={t('concept.entry.placeholder')}
        sendLabel={t('concept.entry.startStyle')} value={prompt} onChange={setPrompt}
        onSubmit={submit} disabled={submitting} />
    </Modal>
  );
}

/**
 * The concept step. Confirming the concept hands the video to the script
 * step through `onConfirmed`, so the confirm button keeps its word.
 */
export function ConceptScreen({ ComposerComponent, onConfirmed }: {
  ComposerComponent: ComponentType<EntryComposerProps>; onConfirmed?: (scriptRebuilt: boolean) => void;
}) {
  const { t, language } = useLocale();
  const snapshot = useConcept();
  const [entry, setEntry] = useState<'reference' | 'style' | null>(null);
  // The window that made the open plan names it; a plan from a chat or a card has none.
  const [planOrigin, setPlanOrigin] = useState<PlanOrigin>(null);
  const planOpen = snapshot?.pending != null;
  useEffect(() => {
    if (!planOpen) setPlanOrigin(null);
  }, [planOpen]);
  // An entry that left a plan closes first; the plan window then opens in its place.
  const finishEntry = (from: 'reference' | 'style') => {
    setPlanOrigin(getConceptSnapshot()?.pending != null ? from : null);
    setEntry(null);
  };
  const [confirming, setConfirming] = useState<{
    pending: boolean;
    error: string | null;
  } | null>(null);
  const styleEntry = useConceptStyleEntry();
  // A stale count from an earlier visit must not open the window; only a new ask does.
  const seenStyleEntry = useRef(styleEntry);
  useEffect(() => { ensureConcept(); }, []);
  // The `+` menu asks for a style made from words; this screen owns its window.
  useEffect(() => {
    if (styleEntry > seenStyleEntry.current) {
      seenStyleEntry.current = styleEntry;
      setEntry('style');
    }
  }, [styleEntry]);
  const pendingChanged = snapshot?.changedPaths ?? NO_CHANGED_PATHS;
  const [changed, setChanged] = useState<ReadonlyMap<string, number>>(
    () => new Map(pendingChanged.map((entry) => [entry.path, entry.version])),
  );
  // The store holds each mark until the screen shows it, so a remount never replays.
  useEffect(() => {
    if (pendingChanged.length === 0) return;
    setChanged((previous) => {
      const next = new Map(previous);
      for (const entry of pendingChanged) next.set(entry.path, entry.version);
      return next;
    });
    acknowledgeConceptChanged();
  }, [pendingChanged]);
  // The canon marks a value once; the attribute goes so the next change animates again.
  useEffect(() => {
    if (changed.size === 0) return undefined;
    const timer = window.setTimeout(() => setChanged(new Map()), CHANGED_HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [changed]);
  // The store is the one place that invalidates a mark; the screen follows it.
  const forgotten = snapshot?.forgotten ?? null;
  useEffect(() => {
    if (forgotten === null) return;
    setChanged((previous) => {
      const next = new Map(previous);
      for (const mark of previous.keys()) {
        if (forgotten.paths.some((path) => conceptPathTouches(mark, path))) {
          next.delete(mark);
        }
      }
      return next.size === previous.size ? previous : next;
    });
  }, [forgotten]);
  if (snapshot === null) return <p role="status">{t('concept.loading')}</p>;
  const { document: doc, catalog } = snapshot;
  const settings = doc.settings;
  const style = catalog?.styles.find((item) => item.ref.id === settings.visual.art_style.id)?.manifest;
  const frozen = doc.confirmed || snapshot.busy || catalog === null;
  const readingDraft = snapshot.readState === 'queued' || snapshot.readState === 'waiting';
  // The cards wait with the draft: their pictures are skeletons. A pick made meanwhile still counts.
  const cardsWaiting = readingDraft;
  const target = snapshot.target;
  const choices = (values: readonly unknown[]) => values.map((value) => ({ value, label: valueLabel(value, t) }));
  const activeCardId = cardIdForSettings(settings) ?? '';
  const storyBeats = settings.format.story_beats;
  const story = storyBeats != null ? storyBeatLabel(storyBeats)
    : activeCardId === '' ? valueLabel(settings.format.story_structure, t) : t(`concept.card.${activeCardId}`);
  const character = settings.visual.character;
  const activeCharacterId = character === null ? '' : `character-${character.slots.body}`;
  const characterFrozen = frozen || character === null;
  const versionOf = (...paths: string[]): number | undefined => paths.reduce<number | undefined>(
    (latest, path) => {
      const version = changed.get(path);
      if (version === undefined) return latest;
      return latest === undefined ? version : Math.max(latest, version);
    },
    undefined,
  );
  const pickCard = (id: string) => {
    if (frozen) return;
    if (target === 'story') setConceptTarget(null);
    chooseCard(id);
  };
  const pickStyle = (ref: unknown, id: string) => {
    if (frozen) return;
    if (target === 'style') setConceptTarget(null);
    if (id !== settings.visual.art_style.id) chooseConcept('/visual/art_style', ref);
  };
  const pickCharacter = (body: string) => {
    if (characterFrozen) return;
    if (target === 'character') setConceptTarget(null);
    if (`character-${body}` !== activeCharacterId) chooseConcept('/visual/character/slots/body', body);
  };
  const layoutOptions = (catalog?.layouts ?? []).map((item) => ({ value: item.ref, label: valueLabel(item.ref, t) }));
  const registerOptions = choices(SHORT_OPTIONS.register);
  const humorOptions = choices(SHORT_OPTIONS.humor);
  const artStyleId = settings.visual.art_style.id;
  // A style job, whether the reference card or 「직접 쓰기」 started it, is waited for in the group's head.
  const styleRunning = snapshot.job?.kind === 'style' && (snapshot.job.state === 'queued' || snapshot.job.state === 'running');
  const reference = doc.reference;
  // The server keeps the look before it proposes values, so a plan still waiting for a reply hides the card.
  const referenceCard = reference !== null && reference.frames >= 1 && snapshot.pending === null;
  // The free card is chosen while its chip is attached or a custom story is saved.
  const freeCard = (group: ConceptGroup, disabled: boolean) => (
    <PictureCard free title={t('concept.free.title')} description={t(`concept.free.description.${group}`)}
      selected={target === group || (group === 'story' && storyBeats != null)}
      changed={group === 'story' && storyBeats != null ? changed.get(STORY_BEATS) : undefined}
      disabled={disabled} onClick={() => setConceptTarget(group)} />
  );
  const confirmBlocked = snapshot.pending !== null
    ? 'concept.confirmBlocked.pending'
    : readingDraft ? 'concept.confirmBlocked.drafting' : null;
  return (
    <section data-slot="concept-screen" className="concept-screen" aria-label={t('concept.title')}>
      <ScrollPane label={t('concept.document')} jumpLabel={t('shell.scroll.jump')} className="concept-content"
        header={(
        <header className="concept-head">
          {/* The video's name rides the top bar, so the head carries only the step. */}
          <div className="concept-head__names"><h1>{t('concept.title')}</h1>
            {doc.confirmed ? <p className="concept-head__scope">{t('concept.confirmed')}</p> : null}</div>
          <div className="concept-head__fields">
            <TuneField name={t('concept.field.target_duration_s')} label={t('concept.head.duration')}
              path="/target_duration_s" options={choices([30, 60, 120])} value={settings.target_duration_s}
              disabled={frozen} changed={changed.get('/target_duration_s')} />
            <TuneField name={t('concept.field.format.scene_count')} label={t('concept.head.sceneCount')}
              path="/format/scene_count" options={[5, 8, 11].map((count) => ({ value: count, label: t('concept.head.sceneCountValue', { count }) }))}
              value={settings.format.scene_count} disabled={frozen} changed={changed.get('/format/scene_count')} />
          </div>
        </header>
        )}>
        {snapshot.readError === null ? null : <div role="alert" className="concept-review">
          <p>{snapshot.readError.startsWith('concept.') ? t(snapshot.readError) : snapshot.readError}</p>
          <Button variant="ghost" disabled={snapshot.busy || readingDraft}
            onClick={() => void reloadConcept(doc.id)}>
            {t('shell.prepare.retry')}
          </Button>
        </div>}
        {snapshot.readNotice === null ? null : <p role="status">{t(snapshot.readNotice)}</p>}
        {snapshot.error === null || snapshot.pending !== null || confirming?.error === snapshot.error ? null : <div role="alert" className="concept-review">
          <p>{snapshot.error.startsWith('concept.') ? t(snapshot.error) : snapshot.error}</p>
          {snapshot.error === 'concept.error.catalog' ? (
            <Button variant="ghost" disabled={snapshot.loading} onClick={() => void reloadConceptCatalog()}>
              {t('concept.retryCatalog')}
            </Button>
          ) : null}
        </div>}
        {snapshot.loading ? <p role="status">{t('concept.loading')}</p> : null}
        <button type="button" className="concept-reference-band" aria-label={t('concept.reference')}
          disabled={frozen} onClick={() => setEntry('reference')}>
          <span className="concept-reference-band__mark"><Video aria-hidden size={20} /></span>
          <span className="concept-reference-band__text">
            <strong>{t('concept.reference')}</strong><span>{t('concept.reference.help')}</span>
          </span>
          <ChevronRight aria-hidden size={20} className="concept-reference-band__icon" />
        </button>
        <section aria-labelledby="concept-story-title" className="concept-group" data-group="story">
          <div className="concept-group__head">
            <GroupTitle id="concept-story-title" name={t('concept.story')} targeted={target === 'story'} />
            {cardsWaiting ? <span data-slot="concept-draft-wait"><WaitStatus>{t('shell.conversation.conceptWaiting')}</WaitStatus></span> : null}
          </div>
          <CardRail showInitialSelection={false}>
            {/* The 「직접 쓰기」 card leads this rail so a custom flow is seen first. */}
            {freeCard('story', frozen)}
            {STORIES.map((id) => (
              <PictureCard key={id} id={id} title={t(`concept.card.${id}`)}
                description={id === 'just_three'
                  ? t('shell.first.cardExample', { topic: t('shell.cardTopic.just_three') })
                  : t(`concept.example.${id}`)}
                picture={{ src: storyPicture(id, artStyleId), srcSet: storyPictureSrcSet(id, artStyleId) }}
                selected={target !== 'story' && activeCardId === id} disabled={frozen} waiting={cardsWaiting}
                changed={activeCardId === id
                  ? versionOf('/format/story_structure', '/format/card_id')
                  : undefined}
                onClick={() => pickCard(id)} />
            ))}
          </CardRail>
          <ValueRow title={t('concept.values.story')}>
            <TuneField cell className="concept-tune-field" name={t('concept.field.format.layout')} path="/format/layout"
              options={layoutOptions} value={settings.format.layout} disabled={frozen}
              changed={changed.get('/format/layout')} />
            <TuneField cell className="concept-tune-field" name={t('concept.field.format.register')} path="/format/register"
              options={registerOptions} value={settings.format.register} disabled={frozen}
              changed={changed.get('/format/register')} />
            <TuneField cell className="concept-tune-field" name={t('concept.field.format.humor')} path="/format/humor"
              options={humorOptions} value={settings.format.humor} disabled={frozen}
              changed={changed.get('/format/humor')} />
          </ValueRow>
        </section>
        <section aria-labelledby="concept-style-title" className="concept-group" data-group="style">
          {/* A style made from words opens from the conversation box's `+` menu; a new
              saved style sits before the 「직접 쓰기」 card. */}
          <div className="concept-group__head">
            <GroupTitle id="concept-style-title" name={t('concept.style')} targeted={target === 'style'} />
            {styleRunning ? <span data-slot="concept-style-wait"><WaitStatus>{t('concept.job.style')}</WaitStatus></span> : null}
          </div>
          <CardRail>
            {(catalog?.styles ?? []).map((item) => (
              <PictureCard key={item.ref.id} title={item.manifest.label[language]}
                description={styleDescription(item.ref.id, item.manifest.origin === 'builtin', t)}
                picture={{ src: stylePicture(item.ref.id), srcSet: stylePictureSrcSet(item.ref.id) }}
                selected={target !== 'style' && artStyleId === item.ref.id} disabled={frozen} waiting={cardsWaiting}
                changed={artStyleId === item.ref.id ? changed.get('/visual/art_style') : undefined}
                onClick={() => pickStyle(item.ref, item.ref.id)} />
            ))}
            {referenceCard ? (
              <PictureCard action id="reference-style" title={t('concept.style.reference.title')}
                description={t('concept.style.reference.description')} disabled={frozen} waiting={styleRunning}
                art={<ReferenceArt source={referenceFrameUrl(doc.id, 0, reference.id)} palette={reference.palette} />}
                onClick={() => void createConceptStyle(t('concept.style.reference.instruction'), undefined, { useReference: true }).catch(() => undefined)} />
            ) : null}
            {freeCard('style', frozen)}
          </CardRail>
        </section>
        <section aria-labelledby="concept-character-title" className="concept-group" data-group="character">
          <GroupTitle id="concept-character-title" name={t('concept.character')} targeted={target === 'character'} />
          <CardRail>
            {(style?.rig.slots.body ?? []).map((body) => {
              const id = `character-${body}`;
              return (
                <PictureCard key={id} id={id} title={valueLabel(body, t)}
                  selected={target !== 'character' && activeCharacterId === id} disabled={characterFrozen}
                  waiting={cardsWaiting}
                  changed={activeCharacterId === id ? changed.get('/visual/character/slots/body') : undefined}
                  onClick={() => pickCharacter(body)} />
              );
            })}
            {freeCard('character', frozen)}
          </CardRail>
          <ValueRow title={t('concept.values.character')}>
            {PARTS.map((slot) => (
              <TuneField key={slot} cell className="concept-tune-field" name={t(`concept.slot.${slot}`)}
                path={`/visual/character/slots/${slot}`} value={character?.slots[slot] ?? null} disabled={characterFrozen}
                changed={changed.get(`/visual/character/slots/${slot}`)}
                options={choices([...(slot === 'face' ? [] : [null]), ...(style?.rig.slots[slot] ?? [])])} />
            ))}
          </ValueRow>
        </section>
        {/* The mock notice stays readable at the end of the document, below the picks. */}
        {conceptApiIsMock() ? <p className="text-[15px]">{t('concept.mockNotice')}</p> : null}
        {settings.format.register === 'neutral' && settings.format.humor === 'light'
          ? <p role="status">{t('concept.weakCombination')}</p> : null}
        {settings.extra_instructions.length ? <div className="concept-instructions"><h3 className="font-bold">{t('concept.extra')}</h3>
          {settings.extra_instructions.map((instruction, index) => <Chip key={index}>{instruction}</Chip>)}</div> : null}
      </ScrollPane>
      {doc.confirmed ? null : <footer className="concept-footer">
        {confirmBlocked === null ? null : <p id="concept-confirm-note" role="status" className="concept-footer-note">{t(confirmBlocked)}</p>}
        {snapshot.canUndo ? <Button variant="ghost" disabled={snapshot.busy} onClick={undoConcept}>{t('concept.undo')}</Button> : null}
        <Button disabled={frozen || readingDraft || snapshot.pending !== null}
          aria-describedby={confirmBlocked === null ? undefined : 'concept-confirm-note'}
          onClick={() => setConfirming({ pending: false, error: null })}>{t('concept.confirm')}</Button>
      </footer>}
      {entry === 'reference' ? <ReferenceEntry onClose={() => setEntry(null)} onDone={() => finishEntry('reference')} /> : null}
      {entry === 'style' ? <StyleEntry onClose={() => setEntry(null)} onDone={() => finishEntry('style')} ComposerComponent={ComposerComponent} /> : null}
      {entry === null && !confirming && snapshot.pending !== null
        ? <PlanWindow plan={snapshot.pending} catalog={catalog} busy={snapshot.busy}
          error={snapshot.error === 'concept.error.catalog' ? null : snapshot.error} origin={planOrigin}
          unsupported={[...new Set([...snapshot.pending.unsupported, ...snapshot.unsupported])]} /> : null}
      {confirming !== null ? <Modal title={t('concept.confirm.title')}
        closeLabel={confirming.pending ? t('concept.confirm.close') : undefined}
        onClose={() => setConfirming(null)}
        actions={<Button disabled={confirming.pending || frozen || readingDraft || snapshot.pending !== null} onClick={() => {
          const attempt = { pending: true, error: null };
          setConfirming(attempt);
          void confirmConcept().then((scriptRebuilt) => {
            setConfirming(null);
            onConfirmed?.(scriptRebuilt);
          }, (failure: unknown) => {
            const error = failure instanceof Error && failure.message.startsWith('concept.')
              ? failure.message : 'concept.error.saveFailed';
            setConfirming((previous) => previous === attempt
              ? { pending: false, error }
              : previous);
          });
        }}>{t('concept.confirm')}</Button>}>
        <p className="concept-dialog__help">{t('concept.confirm.help')}</p>
        <dl className="concept-dialog__values">
          <div><dt>{t('concept.story')}</dt><dd>{storyBeats != null && settings.origins[STORY_BEATS] === 'reference' ? `${story} · ${t('concept.confirm.fromReference')}` : story}</dd></div>
          <div><dt>{t('concept.style')}</dt><dd>{catalogStyleName(catalog, settings.visual.art_style, language) ?? valueLabel(settings.visual.art_style, t)}</dd></div>
          <div><dt>{t('concept.character')}</dt><dd>{valueLabel(settings.visual.character?.slots.body, t)}</dd></div>
        </dl>
        {confirming.pending ? <div data-slot="concept-confirm-wait">
          <WaitStatus>{t('concept.confirm.waiting')}</WaitStatus>
          <p className="concept-dialog__help">{t('concept.confirm.waitingNote')}</p>
        </div> : null}
        {confirming.error === null ? null
          : <p role="alert">{t(confirming.error)}</p>}
      </Modal> : null}
    </section>
  );
}
