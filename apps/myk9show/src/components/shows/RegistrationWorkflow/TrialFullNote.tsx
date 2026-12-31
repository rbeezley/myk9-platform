import type { ClassAvailability } from '@/hooks/useClassAvailability';
import type { ElementGroup } from './ClassSelectionStep.types';

interface TrialFullNoteProps {
  trial: { id: string; name?: string | undefined; maxTotalEntries?: number | null | undefined };
  /** The trial's classes as this dog sees them. */
  groups: readonly ElementGroup[];
  classes: readonly ClassAvailability[];
  forStaff: boolean;
  secretaryContact?: string | null | undefined;
}

function exhibitorAdvice(openWaitlists: number, classCount: number, contact: string | undefined) {
  if (openWaitlists === classCount) return 'You can join the waitlist.';
  if (openWaitlists > 0) return 'Some of its classes have a waitlist you can join.';
  return contact ? `Contact the show secretary at ${contact}.` : 'Contact the show secretary.';
}

/**
 * MYK9-3672: one line at the top of a trial that is at its own entry limit, in place of the same
 * sentence under every class. Nothing while the trial has room or has no limit.
 */
export function TrialFullNote({
  trial,
  groups,
  classes,
  forStaff,
  secretaryContact,
}: TrialFullNoteProps) {
  // Only classes this dog could still act on: the note must not promise a waitlist whose class has
  // started, was cancelled, or already has the dog. An exhibitor already on a class's wait list
  // has nothing to join there either (MYK9-3889).
  const levels = groups
    .flatMap(group => group.levels)
    .filter(
      level =>
        level.isTrialFull &&
        !level.isClassClosed &&
        !level.isCancelled &&
        !level.isAlreadyEntered &&
        (forStaff || !level.waitlistPlace)
    );
  if (levels.length === 0) return null;
  const onDevice = levels.some(level => level.isCountedOnDevice);
  const openWaitlists = levels.filter(level => level.allowsWaitlist).length;
  const taken = classes
    .filter(cls => cls.trialId === trial.id)
    .reduce((sum, cls) => sum + cls.currentEntries, 0);
  const count =
    forStaff && !onDevice && trial.maxTotalEntries
      ? ` (${taken} of ${trial.maxTotalEntries} entries)`
      : '';
  const advice = forStaff
    ? openWaitlists > 0
      ? 'Select a class to join the waitlist or enter this dog anyway.'
      : 'Selecting a class enters this dog over the limit.'
    : exhibitorAdvice(openWaitlists, levels.length, secretaryContact?.trim() || undefined);

  return (
    <p
      className="my-2 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm"
      data-testid="trial-full-note"
    >
      <strong className="font-semibold">
        {trial.name || 'This trial'} {onDevice ? 'looks full on this device' : 'is full'}
      </strong>
      {count}. {advice}
    </p>
  );
}
