import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Film, Maximize } from 'lucide-react';

import { Button } from '@/components/Button/Button';
import { CloseButton } from '@/components/CloseButton/CloseButton';
import { Dialog, DialogClose } from '@/components/Dialog/Dialog';
import { PlaybackControls } from '@/components/PlaybackControls/PlaybackControls';
import { IconButton } from '@/components/IconButton/IconButton';
import { VideoPreview } from '@/components/VideoPreview/VideoPreview';
import { useLocale } from '@/shared/lib/i18n/locale';
import { WaitStatus } from '@/shared/lib/wait-status';

import { artifactUrl } from './api';
import type { EditValue } from './edit-context';
import { estimatedSeconds, sceneNumber, stillPicture, stillState, type Line, type Span } from './model';

function formatClock(seconds: number): string {
  return `0:${String(seconds).padStart(2, '0')}`;
}

function HighlightedLine({ text, spans }: { text: string; spans: readonly Span[] }) {
  const points = Array.from(text);
  const sorted = [...spans].sort((left, right) => left.start - right.start);
  const nodes: Array<string | { text: string; start: number }> = [];
  let cursor = 0;
  for (const span of sorted) {
    if (span.start > cursor) nodes.push(points.slice(cursor, span.start).join(''));
    nodes.push({ text: points.slice(span.start, span.end).join(''), start: span.start });
    cursor = span.end;
  }
  if (cursor < points.length) nodes.push(points.slice(cursor).join(''));

  return (
    <>
      {nodes.map((node, index) =>
        typeof node === 'string' ? (
          <span key={`${index}-${node}`}>{node}</span>
        ) : (
          <span
            key={`${node.start}-${node.text}`}
            className="font-bold text-[var(--emphasis)]"
          >
            {node.text}
          </span>
        ),
      )}
    </>
  );
}

function StillFrame({
  edit,
  className,
  caption,
}: {
  edit: EditValue;
  className?: string;
  caption?: ReactNode;
}) {
  const { t } = useLocale();
  const scene = edit.selectedScene;
  const state = scene === null ? 'missing' : stillState(edit.build, scene.id);
  const picture = scene === null ? null : stillPicture(edit.build, scene.id);
  const ready = picture !== null;
  // The last picture stays while the new one is made; only a scene with no picture at all shows the empty state.
  const stale = ready && state !== 'fresh';
  const building = state === 'building' || ((edit.entryPreview || edit.redrawing) && (state === 'missing' || state === 'stale'));
  const wait = building
    ? t(edit.redrawing ? 'edit.preview.redrawing' : 'edit.preview.building')
    : null;
  const number = sceneNumber(edit.video, edit.selectedId);

  return (
    <VideoPreview
      state={ready ? 'ready' : building ? 'loading' : 'empty'}
      className={className}
    >
      {scene === null ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-[var(--text-muted)]">
          <Film aria-hidden size={32} />
          <p className="text-[15px]" role="status">{t('edit.preview.noScene')}</p>
        </div>
      ) : ready ? (
        <div
          data-state={stale ? 'stale' : 'fresh'}
          role="img"
          aria-label={t('edit.preview.still', { number, label: scene.beat_label })}
          className="relative h-full w-full bg-[var(--surface-sunken)]"
        >
          <img
            data-slot="preview-still"
            src={artifactUrl(picture.id)}
            alt=""
            className="h-full w-full object-cover"
          />
        </div>
      ) : building ? null : (
        <div
          data-state={state}
          className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-[var(--text-muted)]"
        >
          <Film aria-hidden size={32} />
          <p className="text-[15px]" role="status">
            {state === 'stale'
              ? t('edit.preview.stale')
              : state === 'failed'
                ? t('edit.preview.failed')
                : t('edit.preview.missing')}
          </p>
        </div>
      )}
      {ready && wait === null && (stale || edit.redrawn) ? (
        <p
          data-slot={stale ? 'preview-stale' : 'preview-redrawn'}
          role="status"
          className="pointer-events-none absolute top-3 left-3 rounded-[var(--radius-media)] bg-[var(--overlay-caption)] px-[10px] py-1 text-[13px] leading-[18px] text-[var(--text-strong)]"
        >
          {t(stale ? 'edit.preview.changed' : 'edit.preview.redrawn')}
        </p>
      ) : null}
      {wait === null ? null : (
        <div data-slot="preview-wait" className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
          <div className="rounded-[var(--radius-media)] bg-[var(--overlay-caption)] px-3 py-2">
            <WaitStatus>{wait}</WaitStatus>
          </div>
        </div>
      )}
      {ready ? caption : null}
    </VideoPreview>
  );
}

export function ScenePreview({ edit, collapsed }: { edit: EditValue; collapsed: boolean }) {
  const { t } = useLocale();
  const [playing, setPlaying] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [muted, setMuted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const elapsedRef = useRef(0);
  const scene = edit.selectedScene;
  const lines: Line[] = scene?.lines ?? [];
  const seconds = estimatedSeconds(scene);
  const totalMs = Math.max(1000, seconds * 1000);
  const weights = lines.map((line) => Math.max(1, Array.from(line.display_text).length));
  const weightTotal = weights.reduce((total, weight) => total + weight, 0) || 1;
  let cumulative = 0;
  let lineIndex = 0;
  for (let index = 0; index < lines.length; index += 1) {
    cumulative += (weights[index] ?? 1) / weightTotal;
    if (elapsedMs / totalMs < cumulative) {
      lineIndex = index;
      break;
    }
    lineIndex = index;
  }
  const line = lines[lineIndex];
  const position = Math.min(100, (elapsedMs / totalMs) * 100);
  const caption =
    line === undefined ? undefined : (
      <p
        data-slot="preview-caption"
        className="pointer-events-none absolute right-4 bottom-[26px] left-4 rounded-[var(--radius-media)] bg-[var(--overlay-caption)] px-[10px] py-2 text-center text-[15px] leading-[18px] text-[var(--text-strong)]"
      >
        <HighlightedLine text={line.display_text} spans={line.highlight} />
      </p>
    );

  useEffect(() => {
    setPlaying(false);
    setElapsedMs(0);
    elapsedRef.current = 0;
  }, [scene?.id]);

  useEffect(() => {
    if (!playing) return undefined;
    const started = Date.now() - elapsedRef.current;
    const timer = window.setInterval(() => {
      const next = Date.now() - started;
      elapsedRef.current = next;
      if (next >= totalMs) {
        setElapsedMs(totalMs);
        setPlaying(false);
      } else {
        setElapsedMs(next);
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [playing, totalMs]);

  const seek = (percent: number) => {
    const next = Math.max(0, Math.min(100, percent));
    const value = (next / 100) * totalMs;
    elapsedRef.current = value;
    setElapsedMs(value);
  };

  return (
    <div className="edit-preview-area edit-preview-column flex w-full min-w-0 flex-col gap-[14px]">
      <div className="edit-preview-head relative">
        <h2 className="edit-column-title"><span>{t('edit.preview.title')}</span></h2>
        <Dialog
          open={expanded}
          onOpenChange={setExpanded}
          title={t('edit.preview.title')}
          description={scene === null ? t('edit.preview.noScene') : scene.beat_label}
          label={t('edit.preview.title')}
          actions={<DialogClose render={<Button variant="secondary">{t('edit.preview.close')}</Button>} />}
          trigger={
            <IconButton label={t('edit.preview.expand')} className="edit-preview-expand absolute right-0">
              <Maximize aria-hidden size={20} />
            </IconButton>
          }
        >
          <DialogClose
            render={
              <CloseButton
                label={t('edit.preview.close')}
                data-slot="preview-close"
                className="absolute -top-3 -right-3"
              />
            }
          />
          <div className="flex justify-center">
            <StillFrame edit={edit} className="edit-preview-frame--large" caption={caption} />
          </div>
        </Dialog>
      </div>
      <StillFrame
        edit={edit}
        className={collapsed ? 'edit-preview-frame--thumb' : 'edit-preview-frame--standard'}
        caption={caption}
      />
      <div className="edit-preview-controls mt-0.5 w-full min-w-0">
        <PlaybackControls
          label={t('edit.preview.play')}
          labels={{
            play: t('export.player.play'),
            pause: t('export.player.pause'),
            seek: t('export.player.seek'),
            mute: t('export.player.mute'),
            unmute: t('export.player.unmute'),
          }}
          playing={playing}
          onToggle={() => {
            if (lines.length === 0) return;
            if (!playing && elapsedMs >= totalMs) seek(0);
            setPlaying((current) => !current);
          }}
          position={position}
          onSeek={(next) => {
            if (lines.length === 0) return;
            setPlaying(false);
            seek(next);
          }}
          current={formatClock(Math.floor(elapsedMs / 1000))}
          duration={t('edit.preview.approx', { clock: formatClock(seconds) })}
          muted={muted}
          onToggleMute={() => setMuted((current) => !current)}
          disabled={lines.length === 0}
        />
      </div>
    </div>
  );
}
