import type { components } from '@/shared/api/generated/openapi';

export type Settings = components['schemas']['Settings'];
export type Plan = components['schemas']['ChangePlan'];
export type StyleManifest = components['schemas']['StyleManifest'];
export type PinnedRef = components['schemas']['PinnedRef'];
export type Origin = components['schemas']['Origin'];
export type LockKey = components['schemas']['LockKey'];
export type Character = components['schemas']['CharacterSpec'];
export type Slot = keyof Character['slots'];
export type SetOp = components['schemas']['SetOp'];

export type Target = components['schemas']['Target'];
export type UserBeat = components['schemas']['UserBeat'];

export const STORY_BEATS = '/format/story_beats';
export const STORY_BEATS_TARGET: Target = { scene_id: null, pointer: `/settings${STORY_BEATS}` };

/** A card group of the concept screen. */
export type ConceptGroup = 'story' | 'style' | 'character';

export interface Attachment {
  id: string;
  kind: 'text' | 'reference' | 'bgm' | 'link';
  name: string;
  file?: File;
  text?: string;
  url?: string;
  durationMs?: number;
  state: 'ready' | 'failed';
  /** The locale key of why a failed attachment did not go through. */
  failure?: string;
}

export interface ConceptCatalog {
  styles: { ref: PinnedRef; manifest: StyleManifest }[];
  layouts: { ref: PinnedRef; dialogBox: boolean }[];
  /** Pinned font manifests for the caption selector. */
  fonts?: PinnedRef[];
}

/** The kept reference's identity, frame count and palette, never the frames. */
export interface ConceptReference {
  id: string;
  palette: string[];
  frames: number;
}

export interface ConceptDocument {
  id: string;
  projectId: string;
  revision: number;
  topic: string;
  confirmed: boolean;
  settings: Settings;
  attachments: Attachment[];
  /** The kept look of the applied reference video, or null while none is kept. */
  reference: ConceptReference | null;
}

export interface ConceptResult {
  plan: Plan | null;
  notes: string[];
  unsupported: string[];
  /** The newest revision the server holds once the job has ended. */
  revision?: number;
  /** The materials the server holds once the job has ended. */
  attachments?: Attachment[];
  /** The kept reference look once the job has ended: the server's own, so a new analysis shows at once. */
  reference?: ConceptReference | null;
}

export interface ConceptJob {
  id: string;
  kind: 'style' | 'reference' | 'bgm_upload' | 'chat';
  state: 'queued' | 'running' | 'succeeded' | 'failed';
  /** The current phase of an active reference job, reported by the server. */
  referencePhase?: 'receiving' | 'analyzing';
  result?: ConceptResult;
  /** Why a failed job failed, as the server reported it. */
  failure?: { code: string; reason?: string; limit?: number };
}

/** One settings path the draft or a chat changed, with the mark's change count. */
export interface ConceptChange {
  path: string;
  version: number;
}

/** Paths the screen has just cleared, so its local marks can follow. */
export interface ConceptForget {
  paths: string[];
  version: number;
}

export type ConceptReadState = 'idle' | 'queued' | 'waiting' | 'ready' | 'failed';

export interface ConceptSentMessage {
  id: string;
  text: string;
}

export interface ConceptSnapshot {
  document: ConceptDocument;
  catalog: ConceptCatalog | null;
  loading: boolean;
  busy: boolean;
  error: string | null;
  pending: Plan | null;
  notes: string[];
  unsupported: string[];
  job: ConceptJob | null;
  draft: string;
  /** The words the user sent in the chat, oldest first. */
  sent: readonly ConceptSentMessage[];
  /** Whether a chat request waits for its answer. */
  requesting: boolean;
  canUndo: boolean;
  /** The group whose 「직접 쓰기」 card is pressed: its chip rides the conversation box. */
  target: ConceptGroup | null;
  /** The values the first concept reply names, frozen before the user edits. */
  opening: Settings;
  /** Whether this video's draft was applied and the concept document was read. */
  readState: ConceptReadState;
  /** The concept read's own error, cleared only by a successful read. */
  readError: string | null;
  readNotice: string | null;
  /** Settings paths the draft or a chat set, for the one-time changed highlight. */
  changedPaths: ConceptChange[];
  /** The latest invalidation, so the screen drops marks the store dropped. */
  forgotten: ConceptForget | null;
}
