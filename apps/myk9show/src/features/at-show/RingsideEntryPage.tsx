/**
 * RingsideEntryPage — the bare `/at-show` route. Gives the permanent "Ringside"
 * sidebar item a sane destination for every user (see
 * docs/plan-ringside-navigation.md):
 *
 *  - Not signed in → code entry first, with a link to account sign-in (MYK9-3704).
 *  - Signed in, exactly one live show and nothing upcoming → auto-jump into
 *    `/at-show/:showId`.
 *  - Signed in, anything else to choose (several live, or live plus upcoming,
 *    or nothing) → RingsideHome (chooser, today's show first / empty state).
 *  - The person lookup failed or there is no person record → RingsideHome says so.
 *  - "Enter a show passcode" from the home → SmartSignInPage, for at-venue staff whose
 *    show isn't tied to their account.
 *
 * Chromeless/full-screen like the rest of the ringside surface.
 */

import React, { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuthContext } from '@/hooks/useAuthContext';
import { LoadingEmptyState } from '@/components/common/EmptyState';
import SmartSignInPage from '@/pages/SmartSignInPage';
import { readHandedOffPasscode } from '@/pages/passcodeHandoff';
import { RingsideHome } from './RingsideHome';
import { useRingsideEntryShows } from './useRingsideEntryShows';
import { hasRingsideStaffRole } from './ringsideAccountAccess';
import { deriveRingsideShowIdFromClaim } from '@/store/ringsideGrantStore';
import { useShowStore } from '@/store/showStore';
import { ringsideShowRef } from './ringsideShowRef';

function FullScreen({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center p-6">{children}</div>;
}

const RingsideEntryPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { user, loading: authLoading, hasRole } = useAuthContext();
  const entry = useRingsideEntryShows();
  const shows = useShowStore(s => s.shows);
  // A scanned QR code (MYK9-3705) or a code carried across sign-out opens code entry too.
  const [showPasscode, setShowPasscode] = useState(
    () => searchParams.get('passcode') === '1' || readHandedOffPasscode() !== null
  );

  // INTENT: joining mints an anonymous session before the code is checked, so a
  // helper who arrived signed out stays on code entry until it navigates away.
  // Swapping screens mid-submit lost the typed code and the refusal message.
  const [helperAtDoor, setHelperAtDoor] = useState(false);
  if (!authLoading && !user && !helperAtDoor) setHelperAtDoor(true);
  const stillAtDoor = helperAtDoor && (!user || user.is_anonymous === true);

  // Explicit passcode path, or a signed-out visitor → code entry.
  if (showPasscode || stillAtDoor) return <SmartSignInPage passcodeOnly />;
  if (authLoading) {
    return (
      <FullScreen>
        <LoadingEmptyState message="Loading ringside…" />
      </FullScreen>
    );
  }
  if (!user) return <SmartSignInPage passcodeOnly />;

  // A passcode session is anonymous and has no person record by design.
  const identity = user.is_anonymous ? { ...entry.identity, problem: null } : entry.identity;

  // MYK9-3853: a passcode session's show is in none of the account lists, so it never waits
  // on them (offline they can stay loading for good). Offered as a card, not auto-jumped:
  // the show's own "Ringside" Up button lands here.
  const passcodeShowId = deriveRingsideShowIdFromClaim(user);
  if (passcodeShowId) {
    return (
      <RingsideHome
        liveShows={[]}
        upcomingShows={[]}
        identity={identity}
        passcodeSession
        passcodeShow={ringsideShowRef(
          { showId: passcodeShowId, showName: null, phase: 'upcoming' },
          shows.find(show => show.id === passcodeShowId)
        )}
        onEnterPasscode={() => setShowPasscode(true)}
      />
    );
  }

  if (entry.isLoading) {
    return (
      <FullScreen>
        <LoadingEmptyState message="Finding your show…" />
      </FullScreen>
    );
  }

  // Exactly one live show on show day, and nothing else to choose → straight into
  // the ring, no extra tap. With another show coming up the chooser shows instead
  // (today's show listed first): auto-jumping left no way to reach the other
  // show, and "Back to Ringside" looped back into the live one (owner, MYK9-1086).
  // A failed person lookup leaves the lists partial, so it never jumps either.
  const listsComplete = identity.problem !== 'failed';
  if (listsComplete && entry.liveShows.length === 1 && entry.upcomingShows.length === 0) {
    return <Navigate to={`/at-show/${entry.liveShows[0].showId}`} replace />;
  }

  // Staff use ringside before show day to verify classes, assignments, and
  // show-day setup. Their signed-in account is sufficient; passcodes remain
  // the pre-show override for exhibitors and devices without an account link.
  if (
    listsComplete &&
    entry.liveShows.length === 0 &&
    entry.upcomingShows.length === 1 &&
    hasRingsideStaffRole(hasRole)
  ) {
    return <Navigate to={`/at-show/${entry.upcomingShows[0].showId}`} replace />;
  }

  return (
    <RingsideHome
      liveShows={entry.liveShows}
      upcomingShows={entry.upcomingShows}
      identity={identity}
      passcodeSession={user.is_anonymous === true}
      onEnterPasscode={() => setShowPasscode(true)}
    />
  );
};

export default RingsideEntryPage;
