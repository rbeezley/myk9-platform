import { Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ListEmptyState } from '@/components/list-toolkit';
import { ADD_YOUR_CLUB, CREATE_ACCOUNT } from '@/components/landing/lifecycle/landingCtas';
import { useAuthContext } from '@/hooks/useAuthContext';

const SHOW_NOUN = ['show', 'shows'] as const;

// Signed in.
const SHOWS_EMPTY_SIGNED_IN = 'No shows are open yet. Check back soon.';
// Managing and My Assignments list only the person's own shows, so say nothing about entries.
const SHOWS_EMPTY_OWN_TAB = 'No shows here yet.';
// Nothing upcoming, but past shows exist (MYK9-1283).
const PAST_TITLE = 'No upcoming shows';
// Signed out: the homepage's "Find a show" lands here, so it must offer a next step.
const SHOWS_EMPTY_GUEST =
  'Clubs post upcoming shows here. Sign in or create a free account to get ready to enter.';

/**
 * The empty Browse Shows list (MYK9-1152). A filtered list keeps the shared "No shows match"
 * state. A signed-out visitor, who arrives from the homepage's "Find a show", is most likely an
 * exhibitor (MYK9-3876): create an account or sign in, with "Add your club" as a quiet line below.
 * Labels come from the landing CTA constants so both pages say the same thing.
 */
export function ShowsEmptyState({
  filtered,
  onShowAll,
  past,
  onShowPast,
  ownTab = false,
}: {
  filtered: boolean;
  onShowAll: () => void;
  /** Nothing is upcoming but past shows exist (MYK9-1283): say so instead of "No shows yet". */
  past?: { count: number; monthLabel: string } | undefined;
  onShowPast?: (() => void) | undefined;
  /** The Managing or My Assignments tab. */
  ownTab?: boolean;
}) {
  const { user } = useAuthContext();
  const pastDescription =
    past && !filtered ? (
      <>
        {past.count} past {past.count === 1 ? 'show' : 'shows'}, the most recent in{' '}
        {past.monthLabel}.{' '}
        <Button
          variant="link"
          className="inline-flex min-h-11 items-center px-1 align-middle text-[length:inherit] underline hover:translate-y-0"
          onClick={onShowPast}
        >
          See {past.monthLabel}
        </Button>
      </>
    ) : null;
  if (user || filtered) {
    return (
      <ListEmptyState
        icon={Search}
        noun={SHOW_NOUN}
        filtered={filtered}
        onShowAll={onShowAll}
        description={pastDescription ?? (ownTab ? SHOWS_EMPTY_OWN_TAB : SHOWS_EMPTY_SIGNED_IN)}
        {...(pastDescription ? { title: PAST_TITLE } : {})}
        action={null}
      />
    );
  }
  return (
    <>
      <ListEmptyState
        icon={Search}
        noun={SHOW_NOUN}
        filtered={false}
        onShowAll={onShowAll}
        description={pastDescription ?? SHOWS_EMPTY_GUEST}
        {...(pastDescription ? { title: PAST_TITLE } : {})}
        action={{ label: CREATE_ACCOUNT.label, href: CREATE_ACCOUNT.to }}
        secondaryAction={{ label: 'Sign in', href: '/sign-in' }}
      />
      <p className="-mt-6 pb-4 text-center text-sm text-muted-foreground">
        Run a club?{' '}
        <Link
          to={`/${ADD_YOUR_CLUB.href}`}
          className="inline-flex min-h-11 items-center font-medium text-foreground underline"
        >
          {ADD_YOUR_CLUB.label}
        </Link>
      </p>
    </>
  );
}
