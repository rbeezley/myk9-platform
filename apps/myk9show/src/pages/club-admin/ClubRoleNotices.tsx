/**
 * The notices above the Club Members list (MYK9-2364): a role source that failed to load says so
 * (with a retry) instead of showing its badges as absent, and the show secretary warnings the old
 * Show secretaries tab carried.
 */
import React from 'react';

const NOTICE_CLASS =
  'rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning';

const RetryButton: React.FC<{ onRetry: () => void }> = ({ onRetry }) => (
  <>
    {' '}
    <button type="button" onClick={onRetry} className="underline underline-offset-2">
      Try again
    </button>
  </>
);

interface ClubRoleNoticesProps {
  showAccessUnavailable: boolean;
  onRetryShowAccess: () => void;
  officersUnavailable: boolean;
  onRetryOfficers: () => void;
  adminsUnavailable: boolean;
  adminsOffline: boolean;
  onRetryAdmins: () => void;
  /** Number of people appointed show secretary (distinct people, not grants). */
  secretaryCount: number;
  upcomingShowCount: number;
}

export const ClubRoleNotices: React.FC<ClubRoleNoticesProps> = ({
  showAccessUnavailable,
  onRetryShowAccess,
  officersUnavailable,
  onRetryOfficers,
  adminsUnavailable,
  adminsOffline,
  onRetryAdmins,
  secretaryCount,
  upcomingShowCount,
}) => {
  const shows = `${upcomingShowCount} upcoming ${upcomingShowCount === 1 ? 'show' : 'shows'}`;
  return (
    <>
      {showAccessUnavailable && (
        <p role="status" className={NOTICE_CLASS}>
          We couldn&apos;t load show secretaries just now, so who holds that role is unknown here.
          Everything else on this list is current.
          <RetryButton onRetry={onRetryShowAccess} />
        </p>
      )}
      {officersUnavailable && (
        <p role="status" className={NOTICE_CLASS}>
          We couldn&apos;t load officer titles just now, so who holds them is unknown here.
          <RetryButton onRetry={onRetryOfficers} />
        </p>
      )}
      {adminsUnavailable && (
        <p role="status" className={NOTICE_CLASS}>
          {adminsOffline
            ? 'You are offline, so who is an admin is unknown here. Reconnect to see it.'
            : "We couldn't load the admins list, so who is an admin is unknown here."}
          {!adminsOffline && <RetryButton onRetry={onRetryAdmins} />}
        </p>
      )}
      {/* Only when the secretary list is known: an unknown list is not "nobody appointed". */}
      {!showAccessUnavailable && secretaryCount === 0 && upcomingShowCount > 0 && (
        <p role="status" className={NOTICE_CLASS}>
          {`This club has ${shows} and nobody appointed to run ${upcomingShowCount === 1 ? 'it' : 'them'}. Club admins can still manage shows, but no secretary can.`}
        </p>
      )}
      {!showAccessUnavailable && secretaryCount === 1 && upcomingShowCount > 0 && (
        <p className="text-sm text-muted-foreground">
          This is the club&apos;s only appointed secretary, with {shows}. Appoint someone else
          before revoking them.
        </p>
      )}
    </>
  );
};
