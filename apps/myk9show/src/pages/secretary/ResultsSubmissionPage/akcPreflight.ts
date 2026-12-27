import {
  AKCScentWorkFormatter,
  collectUnmappableAKCClasses,
  countMissingArmbandAKCEntries,
  countUnscoredAKCEntries,
  selectSubmittableAKCEntries,
  type AKCSubmissionData,
} from '@myk9/secretary';
import { formatTrialLabel } from '@myk9/core';
import { formatReportDate } from '@/lib/reports/reportUtils';

/**
 * What stands between this read and a file AKC can take. The page's checklist and the Send button's
 * own fresh read (MYK9-3559) both ask here, so they cannot disagree.
 */
export function checkAKCSubmission(data: AKCSubmissionData | undefined | null) {
  /**
   * The entries that actually go to AKC. `useAKCSubmissionData` reads every row for the show with no
   * lifecycle filter, so drafts, unpaid entries and rows moved to another class arrive here too. They
   * compete in no class, the formatter drops them from the file, and every count must agree.
   */
  const entries = data ? selectSubmittableAKCEntries(data.entries) : [];
  /**
   * AKC files each trial's results under its event number, which may still be blank (MYK9-3658).
   * A trial with no number and nothing to send is left out of the file.
   */
  const hasResults = (trialId: string) => entries.some(e => e.trialId === trialId);
  const trials = data?.trials.filter(t => t.eventNumber?.trim() || hasResults(t.id)) ?? [];
  const trialsMissingEventNumber = trials
    .filter(t => !t.eventNumber?.trim())
    // By name: a trial with no stored number is read as 1 (MYK9-704 label rules).
    .map(t => `${formatTrialLabel({ name: t.name })} on ${formatReportDate(t.date ?? '')}`);
  const missingRegistrationCount = entries.filter(e => !e.registrationNumber).length;
  /**
   * No result recorded (MYK9-323). AKC's schema has no "unscored" code, so these can only leave as
   * NQ, a permanent record against a real dog.
   */
  const unscoredCount = countUnscoredAKCEntries(entries);
  /** AKC's catalog number is the armband; an entry without one cannot be sent. */
  const missingArmbandCount = countMissingArmbandAKCEntries(entries);
  /**
   * Classes AKC has no code for (MYK9-547). The formatter refuses to build a file for one rather
   * than reporting it as Novice A, so this blocks the draft download too.
   */
  const unmappableClasses = collectUnmappableAKCClasses(entries);
  /** An empty XML is still valid XML, so nothing to send is its own gate. */
  const hasNoEntries = Boolean(data) && entries.length === 0;

  // Names the blocker that fired, not the registration number for all of them (MYK9-323).
  const blockedMessage =
    unmappableClasses.length > 0
      ? 'One or more classes are not set up as AKC classes, so no file can be prepared. See the checklist below.'
      : unscoredCount > 0
        ? 'Record a result for every entry before sending results.'
        : missingArmbandCount > 0
          ? 'Assign an armband to every entry before sending results.'
          : missingRegistrationCount > 0
            ? 'Add AKC registration numbers before sending results.'
            : trialsMissingEventNumber.length > 0
              ? `Add the AKC event number for ${trialsMissingEventNumber.join(', ')} before sending results.`
              : hasNoEntries
                ? 'There are no entries to send.'
                : null;

  // Guarded, not try/caught: `formatXml` throws on an unmappable class, and this runs during render.
  const xml =
    data && unmappableClasses.length === 0
      ? AKCScentWorkFormatter.formatXml({ ...data, trials })
      : '';

  return {
    entries,
    missingRegistrationCount,
    unscoredCount,
    missingArmbandCount,
    unmappableClasses,
    trialsMissingEventNumber,
    blockedMessage,
    xml,
  };
}
