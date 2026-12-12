import { Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Alert, AlertDescription } from '@/components/ui/alert';
import type { ElementGroup } from './ClassSelectionStep.types';

export type EntryAdviceKind = 'novice-offered' | 'no-novice' | 'unresolved';

/** A scent-work beginner level: Novice, Novice A and Novice B all start with it. */
function isNoviceLevel(level: string): boolean {
  return level.trim().toLowerCase().startsWith('novice');
}

/**
 * Which class-choice tip is true for the classes this show actually lists.
 * Decided from the listed classes only, never from a guess about the dog.
 * 'unresolved' means no class list has loaded, so there is nothing to advise on.
 */
export function getEntryAdviceKind(groupsByTrial: Iterable<ElementGroup[]>): EntryAdviceKind {
  let sawClass = false;
  for (const groups of groupsByTrial) {
    for (const group of groups) {
      for (const level of group.levels) {
        sawClass = true;
        if (isNoviceLevel(level.level)) return 'novice-offered';
      }
    }
  }
  return sawClass ? 'no-novice' : 'unresolved';
}

/** The exhibitor's class-choice tip, tailored to the classes the show lists (MYK9-2984). */
export function EntryLevelAdvice({
  kind,
  showId,
}: {
  kind: EntryAdviceKind;
  showId: string;
}): React.ReactElement | null {
  if (kind === 'unresolved') return null;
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
            <Link to={`/shows/${showId}`} className="underline">
              show details
            </Link>{' '}
            to see who may enter, or use{' '}
            <Link to="/shows" className="underline">
              Find Shows
            </Link>{' '}
            to look for a show with Novice classes.
          </>
        )}
      </AlertDescription>
    </Alert>
  );
}
