import type { ConceptCatalog, ConceptJob } from './types';

export function referenceWaitKey(phase: ConceptJob['referencePhase']): string | undefined {
  if (phase === 'receiving') return 'concept.composer.linkReceiving';
  if (phase === 'analyzing') return 'concept.composer.referenceAnalyzing';
  return undefined;
}

/** The locale's name for a settings value, falling back to the raw value. */
export function valueLabel(value: unknown, t: (key: string) => string): string {
  if (value === null || value === undefined) return t('concept.value.none');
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
