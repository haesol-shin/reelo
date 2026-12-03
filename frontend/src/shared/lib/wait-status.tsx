import { useEffect, useState, type ReactNode } from 'react';

import { useLocale } from '@/shared/lib/i18n/locale';

/** A wait shorter than this shows no count; a longer one shows the seconds it has taken. */
export const ELAPSED_FROM_SECONDS = 3;

/** The whole seconds to show for a wait that has run `elapsedMs`, or null while it is still short. */
export function elapsedSeconds(elapsedMs: number): number | null {
  const seconds = Math.floor(Math.max(0, elapsedMs) / 1000);
  return seconds >= ELAPSED_FROM_SECONDS ? seconds : null;
}

/** Whole seconds since mount, ticking once a second. */
export function useElapsedSince(): number {
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setElapsedMs(Date.now() - started), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return elapsedMs;
}

/**
 * A short live status with the same sign in a conversation and its work panel.
 * Its seconds count from mount, so a wait that is gone and shown again starts over.
 */
export function WaitStatus({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const seconds = elapsedSeconds(useElapsedSince());
  return (
    <span role="status" className="flex items-start gap-2 text-[var(--progress)] text-[length:var(--font-size-small)] leading-[var(--line-height-small)] break-keep">
      <span className="spinner shrink-0 text-[var(--emphasis)]" aria-hidden="true" />
      {children}
      {seconds === null ? null : (
        <span data-slot="wait-elapsed"> {t('shell.wait.elapsed', { count: seconds })}</span>
      )}
    </span>
  );
}
