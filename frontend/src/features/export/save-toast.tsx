import { useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';

import { Toast, ToastAnchor } from '@/components/Toast/Toast';
import { useLocale } from '@/shared/lib/i18n/locale';

import { readNotice, subscribeNotice } from './download';
import './export.css';

/** How long the notice stays on screen. */
const SHOWN_MS = 3000;

/**
 * The one notice of the export step: a file went to the downloads folder, or
 * the next-video setting is kept. A newer notice replaces the one on screen,
 * and one from before this mount was announced already. It sits just under
 * `anchor` (the result window, or the top bar that holds the save buttons).
 * Without an anchor it rides at the bottom of the work surface.
 */
export function ExportNotice({ anchor = null }: { anchor?: HTMLElement | null }) {
  const { t } = useLocale();
  const inherited = useContext(ToastAnchor);
  const notice = useSyncExternalStore(subscribeNotice, readNotice, readNotice);
  const [shown, setShown] = useState<number | null>(null);
  const [mountedAt] = useState(() => readNotice()?.token ?? 0);

  useEffect(() => {
    if (notice === null || notice.token <= mountedAt) return undefined;
    setShown(notice.token);
    const timer = window.setTimeout(() => setShown(null), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [notice, mountedAt]);

  return (
    <ToastAnchor.Provider value={anchor ?? inherited}>
      <Toast
        open={notice !== null && shown === notice.token}
        placement={anchor === null ? 'bottom' : 'under'}
        className="export-save-toast"
      >
        {notice === null ? null : t(`export.save.saved.${notice.kind}`)}
      </Toast>
    </ToastAnchor.Provider>
  );
}

/** The notice hung under the nearest ancestor of the marker that matches `selector`. */
function NoticeUnder({ selector }: { selector: string }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const mark = useCallback((marker: HTMLSpanElement | null) => {
    if (marker !== null) setHost(marker.closest<HTMLElement>(selector));
  }, [selector]);
  return (
    <>
      <span hidden ref={mark} />
      <ExportNotice anchor={host} />
    </>
  );
}

/** The notice for the save buttons of the top bar: it hangs under the bar they sit in. */
export function BarNotice() {
  return <NoticeUnder selector='[data-slot="top-bar"]' />;
}

/** The notice of the open result window: it hangs under the window, or sits inside its bottom edge when there is no room. */
export function WindowNotice() {
  return <NoticeUnder selector=".export-result-dialog" />;
}
