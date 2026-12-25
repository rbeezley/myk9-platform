import type { ResultsClassPhase } from '@/features/results-tab/resultsNextAction';

/**
 * Which phases still have work, and so must show on the Finish list before it may say every check
 * is done (MYK9-3591). `unfinished` = work some other line may not name: a posted score that was
 * corrected and not checked again, or a class marked complete with dogs still to score.
 * A new phase has to be placed here to compile.
 */
export const PHASE_WORK: Record<ResultsClassPhase, 'unfinished' | 'own-line' | 'none'> = {
  'not-started': 'unfinished',
  'in-ring': 'unfinished',
  'needs-coin-flip': 'unfinished',
  'needs-checking': 'unfinished',
  'ready-to-release': 'unfinished',
  'release-unknown': 'unfinished',
  // The to-print and judge sign-off lines name these.
  released: 'own-line',
  'needs-initials': 'own-line',
  done: 'none',
  cancelled: 'none',
  'no-dogs': 'none',
};

/** The unfinished classes no other line already names. */
export function unfinishedClassIds(
  classes: readonly { id: string; phase?: ResultsClassPhase | undefined }[],
  named: readonly { id: string }[]
): string[] {
  const namedIds = new Set(named.map(cls => cls.id));
  return classes
    .filter(cls => cls.phase && PHASE_WORK[cls.phase] === 'unfinished' && !namedIds.has(cls.id))
    .map(cls => cls.id);
}
