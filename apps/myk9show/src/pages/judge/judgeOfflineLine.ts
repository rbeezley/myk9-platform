import type { OfflineReadiness } from '@/features/offline-readiness/computeOfflineReadiness';

export interface JudgeOfflineLineText {
  tone: 'ready' | 'warning' | 'unknown';
  text: string;
}

/**
 * Wording for the judge home's offline line (MYK9-2881). It only phrases the verdict the shared
 * `useOfflineReadiness` already reached; it never decides readiness itself. Counts come from the
 * judge's own classes for the show today, so a saved device says what it holds.
 */
export function judgeOfflineLineText({
  readiness,
  primeFailed,
  classCount,
  dogCount,
  showName,
}: {
  readiness: OfflineReadiness | null;
  primeFailed: boolean;
  classCount: number;
  dogCount: number;
  showName?: string | undefined;
}): JudgeOfflineLineText | null {
  if (readiness === null) return null;
  const prefix = showName ? `${showName}: ` : '';
  if (readiness.ready) {
    const classes = `${classCount} ${classCount === 1 ? 'class' : 'classes'}`;
    const dogs = `${dogCount} ${dogCount === 1 ? 'dog' : 'dogs'}`;
    return { tone: 'ready', text: `${prefix}Ready for offline: ${classes}, ${dogs} saved` };
  }
  return {
    tone: 'warning',
    text: primeFailed
      ? `${prefix}Couldn't save today's classes to this device yet. Try again with a connection.`
      : `${prefix}Today's classes are not saved on this device yet. Save them before you lose signal.`,
  };
}
