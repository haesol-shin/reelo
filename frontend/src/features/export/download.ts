import { API_BASE } from '@/shared/api/client';
import { mockMediaUrl } from '@/shared/api/mock/media';

/** What the export notice can say: a file went to the downloads folder, or the next-video setting is kept. */
export type NoticeKind = 'mp4' | 'srt' | 'preset';

/** The last thing announced; the token tells two of the same kind apart. */
let notice: { kind: NoticeKind; token: number } | null = null;
const listeners = new Set<() => void>();

export function subscribeNotice(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readNotice(): { kind: NoticeKind; token: number } | null {
  return notice;
}

/** Shows one notice; a new one replaces the one on screen. */
export function announce(kind: NoticeKind): void {
  notice = { kind, token: (notice?.token ?? 0) + 1 };
  for (const listener of listeners) listener();
}

/** Starts a file download without leaving the page, and announces which file went. */
export function startDownload(href: string): void {
  const match = /\/download\/(mp4|srt)$/u.exec(href)?.[1];
  const kind = match === 'mp4' || match === 'srt' ? match : undefined;
  const mockKind =
    import.meta.env.VITE_API_MODE === 'mock' && href.startsWith(`${API_BASE}/videos/`) ? kind : undefined;

  const link = document.createElement('a');
  link.href = mockKind === undefined ? href : mockMediaUrl(mockKind);
  link.download = mockKind === undefined ? '' : `example.${mockKind}`;
  link.rel = 'noopener';
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();

  if (kind !== undefined) announce(kind);
}
