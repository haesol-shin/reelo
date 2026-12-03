import type { Attachment, ConceptCatalog, ConceptJob, UserBeat } from './types';

export function storyBeatLabel(beats: readonly UserBeat[]): string {
  return beats.map((beat) => beat.label).join(' → ');
}

export function referenceWaitKey(phase: ConceptJob['referencePhase']): string | undefined {
  if (phase === 'receiving') return 'concept.composer.linkReceiving';
  if (phase === 'analyzing') return 'concept.composer.referenceAnalyzing';
  return undefined;
}

/** The server's link download failures each have their own user-facing copy. */
const LINK_FAILURES: Record<string, true> = {
  download_blocked: true,
  media_invalid_input: true,
  download_too_large: true,
  download_failed: true,
  url_not_allowed: true,
  link_disabled: true,
};

export function referenceLinkFailureKey(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const { code } = error;
  if (code === 'media_invalid_input' && 'reason' in error && error.reason === 'undecodable') {
    return 'concept.reference.error.unreadable';
  }
  return typeof code === 'string' && Object.hasOwn(LINK_FAILURES, code) ? `concept.composer.link.${code}` : undefined;
}

/**
 * What the reference window says when the analysis fails: the file was over the
 * upload limit, the video ran past the length limit, or it could not be read.
 * The limits come from the server's answer; a link keeps its own download copy.
 */
export function referenceFailureText(
  error: unknown,
  kind: Attachment['kind'],
): { key: string; vars?: Record<string, number> } {
  const generic = { key: 'concept.error.jobFailed' };
  if (typeof error !== 'object' || error === null || !('code' in error)) return generic;
  const { code, reason, limit } = error as { code: unknown; reason?: string; limit?: number };
  if (code === 'payload_too_large' || (code === 'upload_invalid' && reason === 'too_large')) {
    if (limit === undefined) return generic;
    if (limit % 1048576 === 0) return { key: 'concept.reference.error.tooLarge', vars: { max: limit / 1048576 } };
    if (limit % 1024 === 0) return { key: 'concept.reference.error.tooLarge.kib', vars: { max: limit / 1024 } };
    return { key: 'concept.reference.error.tooLarge.bytes', vars: { max: limit } };
  }
  if (reason === 'too_long' && limit !== undefined) {
    if (limit % 60000 === 0) return { key: 'concept.reference.error.tooLong', vars: { max: limit / 60000 } };
    if (limit % 1000 === 0) return { key: 'concept.reference.error.tooLong.seconds', vars: { max: limit / 1000 } };
    return { key: 'concept.reference.error.tooLong.ms', vars: { max: limit } };
  }
  if (kind === 'link') return { key: referenceLinkFailureKey(error) ?? generic.key };
  if (code === 'upload_invalid') return { key: 'concept.reference.error.unreadable' };
  return generic;
}

/** The locale's name for a settings value, falling back to the raw value. */
export function valueLabel(value: unknown, t: (key: string) => string): string {
  if (value === null || value === undefined) return t('concept.value.none');
  if (Array.isArray(value) && value.every(
    (item: unknown): item is UserBeat =>
      typeof item === 'object' && item !== null && 'beat_id' in item &&
      typeof item.beat_id === 'string' && 'label' in item && typeof item.label === 'string',
  )) return storyBeatLabel(value);
  if (typeof value === 'object') {
    if ('id' in value) return valueLabel(value.id, t);
    return Object.entries(value).map(([key, part]) => `${key}: ${valueLabel(part, t)}`).join(', ');
  }
  const key = `concept.value.${String(value)}`;
  const label = t(key);
  return label === key ? String(value) : label;
}

/**
 * The name a style card shows, in the screen's language, for a style reference
 * or id the catalog lists; null for any other value.
 */
export function catalogStyleName(
  catalog: ConceptCatalog | null | undefined,
  value: unknown,
  language: 'ko' | 'en',
): string | null {
  const id = typeof value === 'object' && value !== null && 'id' in value ? value.id : value;
  if (typeof id !== 'string') return null;
  return catalog?.styles.find((item) => item.ref.id === id)?.manifest.label[language] ?? null;
}
