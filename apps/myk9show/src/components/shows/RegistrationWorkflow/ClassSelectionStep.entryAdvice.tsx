import { Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Alert, AlertDescription } from '@/components/ui/alert';
import type { ElementGroup } from './ClassSelectionStep.types';

export type EntryAdviceKind = 'novice-offered' | 'no-novice' | 'unresolved' | 'other-levels';

/** A scent-work beginner level: Novice, Novice A, Novice B and 'Novice (NHD)' all name it. */
function isNoviceLevel(level: string): boolean {
  return /\bnovice\b/i.test(level);
}

/** The scent-work progression levels above Novice; only these make a show "advanced-only". */
function isAdvancedProgressionLevel(level: string): boolean {
  return /\b(open|intermediate|advanced|superior|excellent|masters?|elite)\b/i.test(level);
}

/**
 * Which class-choice tip is true for the classes this show actually lists.
 * Decided from the listed classes only, never from a guess about the dog.
 * 'unresolved' means no class list has loaded, so there is nothing to advise on.
 * 'other-levels' means some class is not a recognised progression level (puppy,
 * Detective, another sport), so nothing here can claim the show is advanced-only.
 */
export function getEntryAdviceKind(groupsByTrial: Iterable<ElementGroup[]>): EntryAdviceKind {
  let sawClass = false;
  let allAdvanced = true;
  for (const groups of groupsByTrial) {
    for (const group of groups) {
      for (const level of group.levels) {
        sawClass = true;
        if (isNoviceLevel(level.level)) return 'novice-offered';
        if (!isAdvancedProgressionLevel(level.level)) allAdvanced = false;
      }
    }
  }
  if (!sawClass) return 'unresolved';
  return allAdvanced ? 'no-novice' : 'other-levels';
}

/** The exhibitor's class-choice tip, tailored to the classes the show lists (MYK9-2984). */
export function EntryLevelAdvice({
  kind,
  showId,
}: {
  kind: EntryAdviceKind;
  showId: string;
}): React.ReactElement | null {
  if (kind === 'unresolved' || kind === 'other-levels') return null;
  return (
    <Alert>
      <Info className="h-4 w-4" />
      <AlertDescription>
        {kind === 'novice-offered' ? (
          <>
            New to this sport? Start with Novice or the entry-level class named by the show. Move to
            higher levels only after earning the required qualifications.
          </>
        ) : (
          <>
            This show does not list a Novice class, so every class here is above the beginner level.
            Check the{' '}
            <Link
              to={`/shows/${showId}`}
              className="underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              show details
            </Link>{' '}
            to see which classes it offers, or use{' '}
            <Link to="/shows" className="underline" target="_blank" rel="noopener noreferrer">
              Find Shows
            </Link>{' '}
            to look for a show with Novice classes.
          </>
        )}
      </AlertDescription>
    </Alert>
  );
}
