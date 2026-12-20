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
import {
  getEntryManagementHref,
  getShowPaymentDueHref,
} from '@/features/entry-operations/entryAttentionRoutes';
import { refundFinishItem } from './refundFinishItem';
import { SENT_FILE_TEXT } from './submissionTimes';
import type { WhatIsLeft, WhatIsLeftLine } from './whatIsLeft';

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
  judgeDayKeys: ReadonlyMap<string, string> | undefined
): FinishListItem | null {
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
      if (line.open === null) return null;
      // MYK9-2961: myK9 keeps no print record, so it never claims "printed". With nothing posted
      // and waiting it says only what is known, as information rather than a tick.
      if (!line.open) {
        return {
          ...base,
          state: 'info',
          opensClassList: false,
          href: null,
          // MYK9-3249: routine print information is the secondary line under "Printing". An
          // unreadable release is not an empty print queue: say so rather than "none waiting".
          label: 'Printing',
          note: line.releaseUnknown
            ? 'Print status not known yet'
            : 'No posted results waiting to print. myK9 cannot tell whether results were printed.',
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
      if (line.open === false && !releasedAndInitialed) {
        // MYK9-2693: with judge-day rows nested in it the step stays, so "Print results so far" is
        // reachable while a judge is still judging. Nothing is due yet, so it is never `open`.
        if (!judgeDayKeys) return null;
        return {
          ...base,
          state: 'info',
          isJudgeSignOff: true,
          opensClassList: false,
          href: null,
          label: wording.checklistEndOfDayDetail,
        };
      }
      // MYK9-2693: initials are recorded once per judge per day, on the judge-day rows.
      return {
        ...base,
        isJudgeSignOff: true,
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
      // Not yet known is not a tick: while the history loads the line says so.
      if (line.open === false && line.sentFileCheck === 'checking') {
        return {
          key: line.key,
          state: 'unknown',
          opensClassList: false,
          isSubmission: true,
          href: null,
          label: line.label,
          note: SENT_FILE_TEXT.checking,
        };
      }
      const deadlineText =
        line.open === true && line.registryId
          ? describeResultsDeadline(line.registryId, line.deadline)
          : null;
      return {
        key: line.key,
        state,
        opensClassList: false,
        isSubmission: true,
        ...(deadlineText ? { deadlineText } : {}),
        href: line.open === false ? null : getResultsStepHref(showId, 'submit'),
        label: line.open === false ? line.label : `Submit to ${line.registryId ?? 'the registry'}`,
        ...(line.open === false && line.sentFileCheck === 'unknown'
          ? { note: SENT_FILE_TEXT.unknown }
          : {}),
      };
    }
    default:
      return null;
  }
}

/**
 * The list a secretary works down after the last class: the lines this screen can answer from its
 * classes (and, from its entries, unconfirmed pull flags), then the close step. Lines the screen
 * cannot read (incidents) are not shown here, and a line of `unknown` never claims a tick.
 */
export function buildFinishList(
  showId: string,
  left: WhatIsLeft,
  /** Each class's judge-day key; present = the show has judge-day rows (MYK9-2693). */
  options: { judgeDayKeys?: ReadonlyMap<string, string> | undefined } = {}
): FinishListItem[] {
  const items = left.lines
    .map(line => itemFor(showId, line, left.releasedAndInitialed, options.judgeDayKeys))
    .filter((item): item is FinishListItem => item !== null);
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
