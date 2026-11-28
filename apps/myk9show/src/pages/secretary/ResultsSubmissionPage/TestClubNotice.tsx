import { TEST_CLUB_NOT_SENT_MESSAGE } from './testClubRefusal';

/** Stands in for the Send button on a test club's show. */
export function TestClubNotice() {
  return (
    <p className="max-w-md text-sm text-muted-foreground" data-testid="test-club-notice">
      {TEST_CLUB_NOT_SENT_MESSAGE}
    </p>
  );
}
