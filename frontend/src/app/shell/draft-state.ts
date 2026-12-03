import type { Job } from '@/shared/api/client';
import type { ScriptDraftState } from '@/features/script/types';

/**
 * Whether the script screen may read the saved video. The script comes from the
 * server video, not from the first draft job: only a draft still running holds
 * it back. One that failed, was stopped or applied nothing leaves the concept
 * the user confirmed, and the script loads from that.
 */
export function draftStateOf(readsServer: boolean, jobId: string | null, draftJob: Job | null): ScriptDraftState {
  if (!readsServer || jobId === null) return 'ready';
  return draftJob === null || draftJob.state === 'queued' || draftJob.state === 'running' || draftJob.state === 'cancelling'
    ? 'pending'
    : 'ready';
}
