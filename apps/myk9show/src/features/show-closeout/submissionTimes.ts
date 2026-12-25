import { getTrialRegistry } from '@/features/registries';
import { normalizeCloseoutStatus } from './closeoutStatus';
import {
  coveredUntil,
  isWithdrawnSubmission,
  newestSubmissionAt,
} from '../../../../../supabase/functions/_shared/showCloseout/submissionCoverage';
import type { WhatIsLeftInput } from './whatIsLeft';

export { coveredUntil, isWithdrawnSubmission, newestSubmissionAt };

/** "Tue, Nov 24": when something went or happened, on this device's clock. */
export function formatShortDay(date: Date): string {
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

type Submissions = NonNullable<WhatIsLeftInput['submissions']>;

/**
 * The oldest of each registry's newest `sent` time: nothing before it can matter to any sent
 * file, so it bounds the score-history read. One definition of "sent" (`newestSubmissionAt`).
 */
export function oldestNewestSentAt(submissions: Submissions | null | undefined): string | null {
  const orgs = new Set<string>();
  for (const row of submissions ?? []) {
    if (!isWithdrawnSubmission(row) && normalizeCloseoutStatus(row.status) === 'sent')
      orgs.add((row.organization ?? '').trim());
  }
  const times = [...orgs]
    .map(org => newestSubmissionAt(submissions, org, 'sent'))
    .filter((at): at is number => at !== null);
  return times.length > 0 ? new Date(Math.min(...times)).toISOString() : null;
}

/**
 * When the results for one trial went in, for the Show Desk's show-map stamp: the trial's own
 * record, else one for the whole show sent to the trial's registry (a record naming no registry, an
 * older row, covers every registry, as on the Finish list). Both an emailed file (`sent`) and a
 * filing recorded by hand (`submitted`) count; an undone record (MYK9-2432) does not.
 */
export function trialResultsInAt(
  submissions: readonly {
    status?: string | null;
    trial_id?: string | null;
    organization?: string | null;
    submitted_at?: string | null;
    withdrawn_at?: string | null;
  }[],
  trial: NonNullable<Parameters<typeof getTrialRegistry>[0]> & { id: string }
): string | undefined {
  const registryId = getTrialRegistry(trial).id;
  const inRows = submissions.filter(
    row => !isWithdrawnSubmission(row) && (row.status === 'sent' || row.status === 'submitted')
  );
  const showWide = inRows.find(
    row => !row.trial_id && (!row.organization || row.organization.toUpperCase() === registryId)
  )?.submitted_at;
  return inRows.find(row => row.trial_id === trial.id)?.submitted_at ?? showWide ?? undefined;
}

/** The one sentence per state of the app-sent results file, for the list, the close step and the send step. */
export const SENT_FILE_TEXT = {
  changed: 'Scores changed since the results file was sent.',
  unknown: 'Could not check whether scores changed since the results file was sent.',
  checking: 'Checking whether scores changed since the results file was sent.',
} as const;
