import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { ToastAnchor } from '@/components/Toast/Toast';
import { useEditOptional } from '@/features/edit/edit-context';
import { PrepareNotice } from '@/features/runtime/prepare-notice';
import { usePrepare, type PrepareStatus } from '@/features/runtime/use-prepare';

const EditPrepareContext = createContext<PrepareStatus | null>(null);

/**
 * One reading of the voice models for the edit step. The top bar's make-video
 * button shows its percent and the notice over the work surface says why it cannot
 * move, so both read the same status without polling twice.
 */
export function EditPrepareProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const edit = useEditOptional();
  const prepare = usePrepare(active ? edit?.video?.settings.language ?? null : null);
  return <EditPrepareContext.Provider value={prepare}>{children}</EditPrepareContext.Provider>;
}

export function useEditPrepare(): PrepareStatus {
  const prepare = useContext(EditPrepareContext);
  if (prepare === null) throw new Error('useEditPrepare needs EditPrepareProvider');
  return prepare;
}

/**
 * The sentence for a download that cannot move. It floats over the bottom of
 * the work surface, so it never pushes the layout down or covers the top bar
 * and the panel heads.
 */
export function EditPrepareNotice() {
  const surface = useContext(ToastAnchor);
  const status = useEditPrepare();
  if (surface === null) return null;
  return createPortal(
    <div
      data-slot="prepare-notice-slot"
      className="pointer-events-none absolute inset-x-0 bottom-[var(--space-24)] z-[var(--z-panel)] flex justify-end px-[var(--space-24)]"
    >
      <PrepareNotice status={status} className="pointer-events-auto" />
    </div>,
    surface,
  );
}
