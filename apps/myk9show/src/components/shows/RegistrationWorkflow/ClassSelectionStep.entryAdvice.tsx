import { useState } from 'react';
import { Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { ElementGroup } from './ClassSelectionStep.types';

export type EntryAdviceKind = 'novice-offered' | 'no-novice' | 'unresolved';

/** Novice, Novice A, Novice B and 'Novice (NHD)' all name the starting level. */
function isNoviceLevel(level: string): boolean {
  return /\bnovice\b/i.test(level);
}

/**
 * Which class-choice tip is true for the classes this show actually lists.
 * It states only whether a Novice class is listed, a fact read straight off the
 * list; it never classifies the other levels or the sport (MYK9-2984).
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
  // MYK9-3296: advice on demand, so the classes start higher on a phone.
  const [open, setOpen] = useState(false);
  if (kind === 'unresolved') return null;
  const toggle = (
    <Button
      type="button"
      variant="link"
      className="h-auto min-h-11 justify-start whitespace-normal px-0 text-left text-sm"
      aria-expanded={open}
      onClick={() => setOpen(value => !value)}
    >
      Which level should I pick?
    </Button>
  );
  if (!open) return <div>{toggle}</div>;
  return (
    <div>
      {toggle}
      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription>
          {kind === 'novice-offered' ? (
            <>
              New to this sport? Start with Novice or the entry-level class named by the show. Move
              to higher levels only after earning the required qualifications.
            </>
          ) : (
            <>
              This show does not list a Novice class. Check the{' '}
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
    </div>
  );
}
