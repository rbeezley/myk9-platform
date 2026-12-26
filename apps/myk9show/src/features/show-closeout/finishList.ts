/**
 * The lines of the Finish tab's "Finish the show" list (MYK9-1945, phase 2).
 *
 * Every line is read from {@link WhatIsLeft}: this file words and links them, and counts nothing.
 * A line that counts classes links to Show Desk filtered to exactly those classes (MYK9-2693).
 */
import { describeResultsDeadline } from '@/features/registries';
import { judgeSignOffWording } from '@/features/show-map/judgeSignOff';
import { getJudgeDaysHref, getResultsStepHref } from '@/features/results-tab/resultsTabRoutes';
import { getShowDeskClassSetHref } from '@/features/show-map/cockpit/cockpitRoutes';
import { serializeListParam } from '@/components/list-toolkit';
import { writeCockpitScope } from '@/components/entries/management/entryManagementCockpitParams';
import { getCheckInDeskHref } from '@/components/entries/management/checkInDesk/checkInDeskRoutes';
import { getShowToolHref } from '@/features/show-map/showToolHref';
import {
  getEntryManagementHref,
  getShowPaymentDueHref,
} from '@/features/entry-operations/entryAttentionRoutes';
import { refundFinishItem } from './refundFinishItem';
import { formatShortDay, coveredUntil, SENT_FILE_TEXT } from './submissionTimes';
import type { WhatIsLeft, WhatIsLeftInput, WhatIsLeftLine } from './whatIsLeft';

export interface FinishListItem {
  key: string;
  /**
   * `open` = something left, `done` = a tick, `unknown` = this screen cannot say, `info` = worth a
   * look but never left to do (MYK9-2733).
   */
  state: 'open' | 'done' | 'unknown' | 'info';
  label: string;
  /** `null` for a done line: a tick is plain text, not a link to a place with nothing left to do. */
  href: string | null;
  /** A plain sentence under the line, when the screen could not check something about it. */
  note?: string;
  /** An open registry submission only: "Due at AKC by Tue, Nov 24". Absent = no verified date. */
  deadlineText?: string;
  /** The line opens Show Desk on exactly the classes it counted (`class=`, MYK9-2693). */
  opensClassList: boolean;
  /** The judges' initials step: the judge-day rows are nested under it (MYK9-2693 D10). */
  isJudgeSignOff?: true;
  /** A registry submission line: Finish lists it under Wrap up with Close (MYK9-3249). */
  isSubmission?: true;
  /** Listed, but nothing to do about it yet, so never the next step (MYK9-3591). */
  notYet?: true;
  /** Open, and part of what it covers could not be checked. */
  partlyUnknown?: true;
}

export interface FinishListOptions {
  /** Each class's judge-day key; present = the show has judge-day rows (MYK9-2693). */
  judgeDayKeys?: ReadonlyMap<string, string> | undefined;
  /** Classes whose judge initials can be recorded now; absent = not known to this caller. */
  recordableClassIds?: ReadonlySet<string> | undefined;
  /** The print records could not be read. */
  printUnread?: boolean | undefined;
  /** Before the last show day a dog without a result is expected, not a gap (MYK9-3591). */
  judgingAhead?: boolean | undefined;
  /** How the incident log was read; absent = this caller does not look, so no line. */
  incidentsRead?: 'read' | 'loading' | 'unavailable' | undefined;
  /** The send records, to date a finished submission line. */
  submissions?: WhatIsLeftInput['submissions'] | undefined;
}

/** "Sent Tue, Nov 24" for a finished submission line, when a record says when it went. */
function sentNote(line: WhatIsLeftLine, submissions: FinishListOptions['submissions']) {
  if (!line.registryId) return null;
  // The later of the app's send and a filing recorded by hand.
  const at = coveredUntil(submissions, line.registryId);
  if (at === null) return null;
  return `Sent ${formatShortDay(new Date(at))}`;
}

/** A send that is owed, one that was made, or records that could not be read. */
function submissionLabel(line: WhatIsLeftLine): string {
  if (line.open === false) return line.label;
  const registry = line.registryId ?? 'the registry';
  return line.open === null
    ? `Results to ${registry}: submission records not checked`
    : `Send results to ${registry}`;
}

/** The classes the line counted and the exact dogs in them (MYK9-2704). */
function writeHandlerClashScope(line: WhatIsLeftLine): URLSearchParams {
  const params = writeCockpitScope(new URLSearchParams(), [], line.classIds);
  if (line.entryIds && line.entryIds.length > 0) {
    params.set('dogs', serializeListParam(line.entryIds) ?? '');
  }
  return params;
}

/** MYK9-2693 D10: with judge-day rows the step counts judge-days (one initial each), else classes. */
function judgeDayLabel(
  wording: ReturnType<typeof judgeSignOffWording>,
  classCount: number,
  dueDays: number
): string {
  if (dueDays === 0) return wording.pendingSignalLabel(classCount);
  const what = wording === judgeSignOffWording('AKC') ? 'initials' : 'signature';
  return `${dueDays} judge ${dueDays === 1 ? 'day needs' : 'days need'} ${what}`;
}

function itemFor(
  showId: string,
  line: WhatIsLeftLine,
  releasedAndInitialed: boolean,
  options: FinishListOptions
): FinishListItem | null {
  const { judgeDayKeys } = options;
  const count = line.count ?? 0;
  const state: FinishListItem['state'] =
    line.open === null ? 'unknown' : line.open ? 'open' : 'done';
  // MYK9-2693: a line that counts classes opens Show Desk on exactly those classes.
  const classListHref = getShowDeskClassSetHref({
    showId,
    classes: line.classIds.map(id => ({ id })),
  });
  const base = { key: line.key, state, opensClassList: true as const };
  switch (line.kind) {
    case 'unknown-counts':
      // MYK9-3591: the close step warns about these, so Finish names them too, as not checked.
      if (!line.open) return null;
      return {
        ...base,
        state: 'unknown',
        href: classListHref,
        label: `Entries could not be read for ${count} ${count === 1 ? 'class' : 'classes'}`,
      };
    case 'unscored':
      if (!line.open) return null;
      return {
        ...base,
        href: classListHref,
        label: options.judgingAhead
          ? `${count} ${count === 1 ? 'class' : 'classes'} still to be scored`
          : `${count} ${count === 1 ? 'class has' : 'classes have'} dogs without a result`,
      };
    case 'incidents':
      if (line.open === false || options.incidentsRead === undefined) return null;
      if (line.open === null) {
        return {
          key: line.key,
          state: 'unknown',
          opensClassList: false,
          href: null,
          label:
            options.incidentsRead === 'loading'
              ? 'Checking the incident log'
              : 'Incident log not checked',
        };
      }
      return {
        key: line.key,
        state: 'open',
        opensClassList: false,
        href: getShowToolHref(showId, 'incident-log'),
        label: line.label,
      };
    case 'handler-clash':
      // MYK9-2733: information, not work. One handler may really run two dogs, so the line never
      // holds the list open; it links to exactly those dogs (MYK9-2031, MYK9-2704).
      if ((line.count ?? 0) === 0) return null;
      return {
        key: line.key,
        state: 'info',
        opensClassList: false,
        href: `/shows/${encodeURIComponent(showId)}/entries?${writeHandlerClashScope(line).toString()}`,
        label: line.label,
      };
    case 'flagged-pulls':
      // MYK9-2145: listed while a flag waits; the secretary confirms or clears it at the Check-in
      // desk. Not a removal and not a refund to decide until confirmed. MYK9-2180: a read that did
      // not succeed says so (never a stale count), and no flags at all is not listed.
      if (line.open === false) return null;
      if (line.open === null) {
        return {
          key: line.key,
          state: 'unknown',
          opensClassList: false,
          href: null,
          label: line.label,
        };
      }
      return {
        key: line.key,
        state: 'open',
        opensClassList: false,
        // MYK9-2180: the desk only when it can resolve one; else the list under the line does.
        href: line.deskLink === false ? null : getCheckInDeskHref({ showId }),
        label: line.label,
      };
    case 'refund-review':
      // MYK9-2427: the refunds still to decide, before the club's payout.
      return refundFinishItem(showId, line);
    case 'payment-due':
      // MYK9-2552: listed while a form owes money, linked to the Entries list's Payment due queue,
      // which counts the same forms. A read that did not succeed says so; none owed is not listed.
      if (line.open === false) return null;
      return {
        key: line.key,
        state: line.open === null ? 'unknown' : 'open',
        opensClassList: false,
        href: line.open === null ? null : getShowPaymentDueHref(showId),
        label: line.label,
      };
    case 'desk-payments':
      // MYK9-2480: listed on the close step itself, where each payment has its actions.
      if (line.open === false) return null;
      return {
        key: line.key,
        state: line.open === null ? 'unknown' : 'open',
        opensClassList: false,
        href: getResultsStepHref(showId, 'close'),
        label: line.label,
      };
    case 'pending-review':
      // MYK9-2752: listed while an entry waits, linked to the Entries review queue Show Desk's
      // "Review N entries" opens, so the three surfaces count and open the same entries.
      // A read that did not succeed says so (like refund-review); none waiting is not listed.
      if (line.open === false) return null;
      if (line.open === null) {
        return {
          key: line.key,
          state: 'unknown',
          opensClassList: false,
          href: null,
          label: line.label,
        };
      }
      return {
        key: line.key,
        state: 'open',
        opensClassList: false,
        href: getEntryManagementHref({ showId, attention: 'pending', mode: 'review' }),
        label: line.label,
      };
    case 'unreleased':
      // MYK9-2817: no class named and open unknown = this caller does not track release. Classes
      // named with open unknown = their posting could not be checked: listed as unknown, never ticked.
      if (line.open === null && line.classIds.length === 0) return null;
      return {
        ...base,
        // Some posted state is unread beside the known work.
        ...(line.open === true && line.classIds.length > (line.count ?? 0)
          ? { partlyUnknown: true as const }
          : {}),
        // MYK9-2877: open on the first class still to post (`classIds` lists those before the
        // unknown ones), so the line lands on a class that has a Post button.
        href:
          line.open === true
            ? getShowDeskClassSetHref({
                showId,
                classes: line.classIds.map(id => ({ id })),
                ...(line.classIds[0] ? { focusedClassId: line.classIds[0] } : {}),
              })
            : line.open !== false
              ? classListHref
              : null,
        label: line.open === false ? 'Every class is posted' : line.label,
      };
    case 'to-print':
      // Unread print records are not "still to print", nor an empty queue (the close step warns).
      if (line.open === null && !options.printUnread) return null;
      // MYK9-2961: myK9 keeps no print record, so it never claims "printed". With nothing posted
      // and waiting there is no line; an unreadable release is not an empty print queue.
      if (options.printUnread || !line.open) {
        if (!options.printUnread && !line.releaseUnknown) return null;
        return {
          key: line.key,
          state: 'unknown',
          opensClassList: false,
          href: null,
          label: 'Print status not known yet',
        };
      }
      return {
        ...base,
        href: classListHref,
        label: line.label,
      };
    case 'judge-sign-off': {
      // "Collected" is only true once every class that ran is through, not while some are unreleased.
      if (line.open === null) return null;
      const wording = judgeSignOffWording(line.registryId);
      // Distinct judge-days among the classes that open the step: a judge still judging adds none.
      const dueDays =
        judgeDayKeys === undefined
          ? 0
          : new Set(line.classIds.map(id => judgeDayKeys?.get(id) ?? `class:${id}`)).size;
      // Initials that cannot be recorded yet (a class not marked complete) are not a next step.
      const blocked =
        options.recordableClassIds !== undefined &&
        !line.classIds.some(id => options.recordableClassIds?.has(id));
      // Nothing due yet: the judge-day rows show each judge's day as it stands.
      if (line.open === false && !releasedAndInitialed) return null;
      // MYK9-2693: initials are recorded once per judge per day, on the judge-day rows.
      return {
        ...base,
        isJudgeSignOff: true,
        ...(line.open && blocked ? { notYet: true as const } : {}),
        opensClassList: false,
        href: line.open ? getJudgeDaysHref(showId) : null,
        label: line.open ? judgeDayLabel(wording, count, dueDays) : line.label,
      };
    }
    case 'results-submission': {
      // The app's own send is the only line that can go stale: a score changed after it (MYK9-2078).
      // Its action is the existing send, so the first record stays and a second is made.
      if (line.open === false && line.sentFileCheck === 'changed') {
        // A resend is still owed by the same date, so the line keeps it.
        const resendDeadline = line.registryId
          ? describeResultsDeadline(line.registryId, line.deadline)
          : null;
        return {
          key: line.key,
          state: 'open',
          opensClassList: false,
          isSubmission: true,
          ...(resendDeadline ? { deadlineText: resendDeadline } : {}),
          href: getResultsStepHref(showId, 'submit'),
          label: SENT_FILE_TEXT.changed,
        };
      }
      // Not known is not a tick: while the history loads, or when it cannot be read, the line
      // says so (the close step warns about both).
      if (
        line.open === false &&
        (line.sentFileCheck === 'checking' || line.sentFileCheck === 'unknown')
      ) {
        return {
          key: line.key,
          state: 'unknown',
          opensClassList: false,
          isSubmission: true,
          href: null,
          label: line.label,
          note: SENT_FILE_TEXT[line.sentFileCheck],
        };
      }
      const deadlineText =
        line.open === true && line.registryId
          ? describeResultsDeadline(line.registryId, line.deadline)
          : null;
      const note = line.open !== false ? null : sentNote(line, options.submissions);
      return {
        key: line.key,
        state,
        opensClassList: false,
        isSubmission: true,
        ...(deadlineText ? { deadlineText } : {}),
        href: line.open === false ? null : getResultsStepHref(showId, 'submit'),
        label: submissionLabel(line),
        ...(note ? { note } : {}),
      };
    }
    default:
      return null;
  }
}

/**
 * The list a secretary works down after the last class: every line the close step would warn
 * about, then the close step. A line of `unknown` never claims a tick.
 */
export function buildFinishList(
  showId: string,
  left: WhatIsLeft,
  options: FinishListOptions = {}
): FinishListItem[] {
  const items = left.lines
    .map(line => itemFor(showId, line, left.releasedAndInitialed, options))
    .filter((item): item is FinishListItem => item !== null)
    // "To post" counts every unposted class; only one Show Desk will post is a next step.
    .map(item =>
      item.key === 'unreleased' &&
      !left.lines.some(line => line.key === 'unreleased' && line.postable)
        ? { ...item, notYet: true as const }
        : item
    );
  const unfinished = left.unfinishedClassIds;
  if (unfinished.length > 0) {
    // Ahead of the submission: a score to check comes before sending it anywhere.
    const submission = items.findIndex(item => item.isSubmission);
    items.splice(submission === -1 ? items.length : submission, 0, {
      key: 'unfinished',
      state: 'open',
      opensClassList: true,
      href: getShowDeskClassSetHref({ showId, classes: unfinished.map(id => ({ id })) }),
      label: `${unfinished.length} ${unfinished.length === 1 ? 'class needs' : 'classes need'} scores checked or finished`,
    });
  }
  items.push({
    key: 'close',
    state: 'open',
    label: 'Close the show',
    href: getResultsStepHref(showId, 'close'),
    opensClassList: false,
  });
  return items;
}

/**
 * The classes an older `?left=<key>` Finish link names, for `finishRedirect`: the line's label and
 * the classes it counted. Only an open line has a set; a done or unknown line, or a key that names
 * no line, returns `null`.
 */
export function openClassListLine(
  showId: string,
  left: WhatIsLeft,
  key: string
): { label: string; classIds: readonly string[] } | null {
  const item = buildFinishList(showId, left).find(candidate => candidate.key === key);
  if (!item?.opensClassList || item.state !== 'open') return null;
  const line = left.lines.find(candidate => candidate.key === key);
  return line ? { label: item.label, classIds: line.classIds } : null;
}
