/**
 * The close step's sentences, in its order (MYK9-1945), split from `whatIsLeft.ts`. Each carries
 * the kind it came from, so the close step can link the one it has a place for.
 */
import { judgeSignOffWording } from '@/features/show-map/judgeSignOff';
import { SENT_FILE_TEXT } from './submissionTimes';
import {
  FLAGGED_PULLS_FAILED_TEXT,
  FLAGGED_PULLS_LOADING_TEXT,
  OFF_DESK_HINT,
} from './flaggedPulls';
import type { WhatIsLeftInput, WhatIsLeftLine, WhatIsLeftLineKey } from './whatIsLeft';

export type CloseConcernKind =
  WhatIsLeftLineKey | 'no-submission' | 'sent-file' | 'release-unknown';

/** MYK9-2810: classes still owing the judge's sign-off, in the registry's own words. */
export function judgeSignOffConcern(registryId: string | null | undefined, count: number): string {
  return `${judgeSignOffWording(registryId).pendingSignalLabel(count)}.`;
}

/** MYK9-2810: the posted, printed and initials facts are being read, or could not be. */
export const RELEASE_LOADING_TEXT =
  'Checking which classes are posted, printed and initialed. Wait a moment before closing.';
export const RELEASE_FAILED_TEXT =
  'Which classes are posted, printed and initialed could not be checked, so what is left to post, print or initial is unknown.';

export interface CloseConcern {
  kind: CloseConcernKind;
  text: string;
}

/**
 * MYK9-2145: the one wording of check-in "pulled" flags the Check-in desk has not confirmed, for
 * the close step's summary card and its concerns alike. A flag is not a removal (docs/INTENT.md,
 * Withdraw vs Pull), so it is said apart from the pulls and refunds.
 */
export function flaggedPullText(count: number): string {
  return `${count} ${count === 1 ? 'dog' : 'dogs'} flagged as pulled at the show, not confirmed.`;
}

/**
 * The flagged-pulls line (MYK9-2145) from the caller's shared flag read (MYK9-2180). A flag is not
 * a removal and not a refund to decide (docs/INTENT.md, Withdraw vs Pull), but the close step
 * names it. A read that did not succeed is "couldn't check", with no count and `open: null`.
 * `null` when the caller does not look.
 */
export function flaggedPullsLine(flags: WhatIsLeftInput['flaggedPulls']): WhatIsLeftLine | null {
  if (!flags) return null;
  const count = flags.status === 'read' ? (flags.dogCount ?? 0) : null;
  const deskLink = count !== null && flags.deskResolvable !== false;
  const text =
    count === null
      ? flags.status === 'loading'
        ? FLAGGED_PULLS_LOADING_TEXT
        : FLAGGED_PULLS_FAILED_TEXT
      : deskLink
        ? flaggedPullText(count)
        : `${flaggedPullText(count)} ${OFF_DESK_HINT}`;
  return {
    key: 'flagged-pulls',
    kind: 'flagged-pulls',
    label: text,
    count,
    classIds: [],
    open: count === null ? null : count > 0,
    closeConcern: text,
    deskLink,
  };
}

/**
 * The entries-waiting-for-review line (MYK9-2752). `count` is Show Desk's own
 * (`countRawEntryManagementPendingBucket` over the show's entries), so the Finish list, the close
 * step and Show Desk say one number; the line links to the Entries queue that counts the same.
 */
export function pendingReviewLine(count: number | null): WhatIsLeftLine {
  // A null count is an entries read that failed or is stale: unknown, never "nothing waits".
  if (count === null) {
    return {
      key: 'pending-review',
      kind: 'pending-review',
      label: 'Entries waiting for review: the entries could not be refreshed',
      count: null,
      classIds: [],
      open: null,
      closeConcern:
        'The entries could not be refreshed, so the entries waiting for review are unknown.',
    };
  }
  const noun = count === 1 ? 'entry' : 'entries';
  return {
    key: 'pending-review',
    kind: 'pending-review',
    label: `${count} ${noun} waiting for review`,
    count,
    classIds: [],
    open: count > 0,
    closeConcern: `${count} ${count === 1 ? 'entry is' : 'entries are'} waiting for review.`,
  };
}

export function buildCloseConcerns(input: {
  lines: readonly WhatIsLeftLine[];
  /** Result submissions could not be read. */
  submissionsUnread: boolean;
  hasSubmittedResults: boolean;
}): CloseConcern[] {
  const { lines } = input;
  // One sentence for the submissions, from the same lines the Finish list shows (MYK9-3471): a
  // send to one registry is not a send to another, so the sentence names those still unsent. Unread
  // is its own concern: it may not claim "nothing submitted".
  const resultLines = lines.filter(line => line.kind === 'results-submission');
  const unsent = resultLines.filter(line => line.open === true).map(line => line.registryId);
  const allSent = resultLines.length > 0 ? unsent.length === 0 : input.hasSubmittedResults;
  const named = unsent.length > 0 ? `${unsent.join(' or ')} ` : '';
  const submissionConcern = input.submissionsUnread
    ? 'Result submissions could not be checked, so whether results were sent is unknown.'
    : allSent
      ? null
      : `No ${named}result submission has been recorded for this show.`;
  // A file the app sent that the scores have moved past, or that could not be checked: close warns.
  const sentFileChecks = lines.flatMap(line =>
    line.kind === 'results-submission' && line.sentFileCheck ? [line.sentFileCheck] : []
  );
  const sentFileConcern = sentFileChecks.includes('changed')
    ? `${SENT_FILE_TEXT.changed} Send it again before closing.`
    : sentFileChecks.includes('unknown')
      ? SENT_FILE_TEXT.unknown
      : sentFileChecks.includes('checking')
        ? SENT_FILE_TEXT.checking
        : null;
  const concernOf = (kind: WhatIsLeftLineKey): CloseConcern[] => {
    const line = lines.find(candidate => candidate.kind === kind);
    return line?.closeConcern && line.open !== false ? [{ kind, text: line.closeConcern }] : [];
  };
  // One sentence per wording (initials, signature), however many registries share it (MYK9-2810),
  // so no two sentences read alike and each registry owes its own word.
  const signOffOwed = new Map<
    ReturnType<typeof judgeSignOffWording>,
    { registryId: string | undefined; count: number }
  >();
  for (const line of lines) {
    if (line.kind !== 'judge-sign-off' || line.open !== true) continue;
    const wording = judgeSignOffWording(line.registryId);
    const owed = signOffOwed.get(wording) ?? { registryId: line.registryId, count: 0 };
    signOffOwed.set(wording, { ...owed, count: owed.count + (line.count ?? 0) });
  }
  const signOffConcerns = [...signOffOwed.values()].flatMap(({ registryId, count }) =>
    count > 0
      ? [{ kind: 'judge-sign-off' as const, text: judgeSignOffConcern(registryId, count) }]
      : []
  );
  return [
    ...concernOf('unknown-counts'),
    ...concernOf('unscored'),
    ...concernOf('pending-review'),
    ...concernOf('unreleased'),
    ...concernOf('to-print'),
    ...signOffConcerns,
    ...(submissionConcern ? [{ kind: 'no-submission' as const, text: submissionConcern }] : []),
    ...(sentFileConcern ? [{ kind: 'sent-file' as const, text: sentFileConcern }] : []),
    ...concernOf('refund-review'),
    ...concernOf('payment-due'),
    ...concernOf('desk-payments'),
    ...concernOf('flagged-pulls'),
    ...concernOf('incidents'),
  ];
}
