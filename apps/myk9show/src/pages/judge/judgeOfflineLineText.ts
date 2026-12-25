import {
  onlyFormsMissing,
  type OfflineReadiness,
} from '@/features/offline-readiness/computeOfflineReadiness';

export interface JudgeOfflineLineText {
  tone: 'ready' | 'warning';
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
  isOnline = true,
  classCount,
  dogCount,
  showName,
}: {
  readiness: OfflineReadiness | null;
  primeFailed: boolean;
  /** Offline, a save cannot work, so the warning says so instead of offering it. */
  isOnline?: boolean;
  classCount: number;
  dogCount: number | null;
  showName?: string | undefined;
}): JudgeOfflineLineText | null {
  if (readiness === null) return null;
  const prefix = showName ? `${showName} · ` : '';
  // Blank registry forms are a manager's paperwork: scoring does not need them (MYK9-3534).
  if (readiness.ready || onlyFormsMissing(readiness)) {
    const classes = `${classCount} ${classCount === 1 ? 'class' : 'classes'}`;
    // Dog totals are the judge's class counts, left out (never shown as 0) when unavailable.
    const text =
      dogCount === null
        ? `${classes} saved`
        : `${classes}, ${dogCount} ${dogCount === 1 ? 'dog' : 'dogs'} saved`;
    return { tone: 'ready', text: `${prefix}Ready for offline: ${text}` };
  }
  return {
    tone: 'warning',
    text: !isOnline
      ? `${prefix}Today's classes are not saved on this device, and you are offline. Connect to the internet to save them.`
      : primeFailed
        ? `${prefix}Couldn't save today's classes to this device yet. You may be offline, or something is still missing. Try again.`
        : `${prefix}Today's classes are not saved on this device yet. Save them before you lose signal.`,
  };
}
