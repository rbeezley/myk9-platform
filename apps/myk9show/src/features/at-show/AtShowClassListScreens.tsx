/**
 * The picker's non-list states (load error, no judge assignments, no classes),
 * split out of AtShowClassListPage so the page stays under the file-size ceiling.
 */
import type { ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ClassListUpAndMenu } from './ClassListUpAndMenu';
import { UnreadMessagesStrip } from './menu/UnreadMessagesStrip';

interface ScreenProps {
  showId: string | undefined;
  clubId: string | undefined;
  /** The readiness action; rendered in every branch (MYK9-203). */
  readySlot: ReactNode;
}

export function AtShowClassListErrorScreen({
  showId,
  clubId,
  readySlot,
  onRetry,
}: ScreenProps & { onRetry: () => void }) {
  return (
    <main className="ringside-root flex min-h-96 flex-col px-4 pt-1">
      {/* MYK9-1770: menu and Up stay top-left, above the centered recovery content. */}
      <ClassListUpAndMenu showId={showId} clubId={clubId} />
      <UnreadMessagesStrip className="mt-1 rounded-md border" />
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <AlertCircle className="h-12 w-12 text-destructive" aria-hidden />
        <h1 className="text-lg font-medium text-destructive">Failed to load classes</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          The class list could not be read on this device. Try again, and if it keeps failing ask
          the secretary to check this show.
        </p>
        {readySlot}
        <div className="flex w-full max-w-xs flex-col gap-2 sm:max-w-none sm:flex-row sm:justify-center">
          <Button variant="outline" className="min-h-11 px-6" onClick={onRetry}>
            Try again
          </Button>
        </div>
      </div>
    </main>
  );
}

/** The judge screens replace the class list, so they keep its way back to the judge's own dogs. */
function MyDogsButton({ onMyDogs }: { onMyDogs: (() => void) | undefined }) {
  if (!onMyDogs) return null;
  return (
    <Button variant="outline" className="min-h-11" onClick={onMyDogs}>
      Your dogs today
    </Button>
  );
}

export function AtShowClassListNoAssignmentsScreen({
  readySlot,
  onBack,
  onMyDogs,
}: Pick<ScreenProps, 'readySlot'> & {
  onBack: (() => void) | undefined;
  onMyDogs?: (() => void) | undefined;
}) {
  return (
    <main className="ringside-root flex min-h-96 flex-col items-center justify-center gap-3 px-4 text-center">
      <AlertCircle className="h-12 w-12 text-muted-foreground" aria-hidden />
      <h1 className="text-lg font-medium">No classes assigned yet</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Your secretary has not assigned you to a class for this show yet. Ask them to add your judge
        assignment.
      </p>
      {readySlot}
      <div className="flex flex-col gap-2 sm:flex-row">
        <MyDogsButton onMyDogs={onMyDogs} />
        {onBack && (
          <Button className="min-h-11" onClick={onBack}>
            Back to Judge Dashboard
          </Button>
        )}
      </div>
    </main>
  );
}

/**
 * A judge-only account whose assigned classes cannot be read yet (the person pairing or the
 * assignments are not on this device). Listing the whole show would put other judges' classes
 * in front of them, so say what is missing and how to get it (MYK9-2014).
 */
export function AtShowClassListScopeUnknownScreen({
  readySlot,
  isOnline,
  onRetry,
  onSeeEveryClass,
  onBack,
  onMyDogs,
}: Pick<ScreenProps, 'readySlot'> & {
  isOnline: boolean;
  onRetry: () => void;
  onSeeEveryClass: () => void;
  onBack: (() => void) | undefined;
  onMyDogs?: (() => void) | undefined;
}) {
  return (
    <main className="ringside-root flex min-h-96 flex-col items-center justify-center gap-3 px-4 text-center">
      <AlertCircle className="h-12 w-12 text-muted-foreground" aria-hidden />
      <h1 className="text-lg font-medium">Your classes are not on this device yet</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        {isOnline
          ? 'We could not tell which classes are yours. Try again.'
          : 'We cannot tell which classes are yours without a signal. Reconnect once and they will be saved on this device.'}
      </p>
      {readySlot}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button variant="outline" className="min-h-11" onClick={onRetry}>
          Try again
        </Button>
        <MyDogsButton onMyDogs={onMyDogs} />
        {onBack && (
          <Button className="min-h-11" onClick={onBack}>
            Back to Judge Dashboard
          </Button>
        )}
      </div>
      <Button variant="link" className="min-h-11" onClick={onSeeEveryClass}>
        Show every class in this show
      </Button>
    </main>
  );
}

export function AtShowClassListEmptyScreen({
  showId,
  clubId,
  readySlot,
  neverReachedDevice,
  syncFailed,
  onRetry,
}: ScreenProps & { neverReachedDevice: boolean; syncFailed: boolean; onRetry: () => void }) {
  return (
    <main className="ringside-root flex min-h-96 flex-col px-4 pt-1">
      {/* MYK9-1770: menu and Up stay top-left, above the centered recovery content. */}
      <ClassListUpAndMenu showId={showId} clubId={clubId} />
      <UnreadMessagesStrip className="mt-1 rounded-md border" />
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <h1 className="text-lg font-medium">
          {neverReachedDevice ? 'Classes not on this device yet' : 'No classes'}
        </h1>
        <p className="max-w-md text-sm text-muted-foreground">
          {!neverReachedDevice
            ? 'This show has no classes yet.'
            : syncFailed
              ? "This show's classes could not be loaded onto this device. Try again, and if it keeps failing move somewhere with a better signal."
              : "This device hasn't downloaded this show's classes, and there's no connection to fetch them now. Reconnect once and they'll be here for the rest of the day."}
        </p>
        {/* The branch a cold replica lands in is exactly the branch where
          priming helps most, so the readiness action belongs here too. */}
        {readySlot}
        <div className="flex w-full max-w-xs flex-col gap-2 sm:max-w-none sm:flex-row sm:justify-center">
          {neverReachedDevice && (
            <Button variant="outline" className="min-h-11 px-6" onClick={onRetry}>
              Try again
            </Button>
          )}
        </div>
      </div>
    </main>
  );
}
