import type { ReactNode } from 'react';

/** A short live status with the same sign in a conversation and its work panel. */
export function WaitStatus({ children }: { children: ReactNode }) {
  return (
    <span role="status" className="flex items-start gap-2 text-[var(--progress)] text-[length:var(--font-size-small)] leading-[var(--line-height-small)] break-keep">
      <span className="spinner shrink-0 text-[var(--emphasis)]" aria-hidden="true" />
      {children}
    </span>
  );
}
