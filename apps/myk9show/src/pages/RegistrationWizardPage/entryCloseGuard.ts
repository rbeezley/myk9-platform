import type { WorkflowMode } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import { getTrialTimezone } from '@/features/registries';
import { ENTRIES_CLOSED_MESSAGE } from '@/features/registration/entrySubmitErrorCopy';
import {
  entryWindowDay,
  entryWindowPhase,
  entryZoneAbbreviation,
  formatEntryMoment,
  instantInTimeZone,
  resolveEntryWindow,
  type EntryWindowPhase,
} from '@/features/_shared/entryWindowMoment';
import {
  getClosedShowEntryBlock,
  isShowClosedForEntries,
} from '@/features/show-map/closedShowEntryBlock';

export { getEntryWindowTimezone, type EntryWindowTrial } from '@/utils/entryWindowDate';

export interface EntryCloseSubmitGuardContext {
  startDate?: string | null | undefined;
  entryOpenDate?: string | null | undefined;
  entryCloseDate?: string | null | undefined;
  /** Stored `HH:MM` clock times; absent means the whole-day defaults (00:00 / 23:59). */
  entryOpenTime?: string | null | undefined;
  entryCloseTime?: string | null | undefined;
  /** The clock, as an instant. Defaults to the current time. */
  now?: Date | number | undefined;
  today?: string | undefined;
  entryWindowTimezone?: string | undefined;
  isLateEntryMode: boolean;
  workflowMode: WorkflowMode;
  /** The show's status (MYK9-2622): an organizer cannot add an entry to a closed show. */
  showStatus?: string | null | undefined;
}

export interface EntryCloseAvailability {
  canEnter: boolean;
  /** Which window boundary blocks entry, for boundary-specific UI copy. */
  /** 'draw_pending' (MYK9-3091): a draw show between its draw period end and its draw. */
  unavailableReason: 'not_yet_open' | 'closed' | 'show_closed' | 'draw_pending' | null;
  reason: string | null;
  recoveryHref: string;
}

/**
 * Where `now` falls in the show's entry window, compared as INSTANTS through the one shared
 * helper (MYK9-2687), so a 5:00 PM close refuses from 5:01 PM like the server. `today` is the
 * test-only day override: it stands for noon of that day in the entry-window zone.
 */
function currentPhase(context: EntryCloseSubmitGuardContext): EntryWindowPhase {
  const timeZone = context.entryWindowTimezone ?? getTrialTimezone(undefined);
  const window = resolveEntryWindow(
    {
      entryOpenDate: context.entryOpenDate,
      entryOpenTime: context.entryOpenTime,
      entryCloseDate: context.entryCloseDate,
      entryCloseTime: context.entryCloseTime,
    },
    timeZone
  );
  let now: Date | number;
  if (context.today !== undefined) {
    // An override that is not a calendar date means "no block", as before the window had times.
    const todayDay = entryWindowDay(context.today);
    if (!todayDay) return 'open';
    now = instantInTimeZone(todayDay, '12:00', timeZone);
  } else {
    now = context.now ?? Date.now();
  }
  return entryWindowPhase(window, now);
}

/**
 * Blocks the exhibitor self-service path after entries close.
 *
 * Organizer workflows pass through, mirroring `getEntryOpenSubmitBlocker`. That
 * symmetry was missing and it broke a core secretary task: recording a mail-in
 * entry after the close date -- a cheque that arrived before the deadline,
 * processed after it, or a day-of entry -- is ordinary secretary work. Entry
 * Management's "Add Entry" sends the secretary here with no URL
 * flag, so before this guard they were told "Entries are closed for this show.
 * Contact the trial secretary for late-entry help." The secretary IS the trial
 * secretary.
 *
 * `isLateEntryMode` is no longer honoured on its own. It is derived purely from
 * `?source=show-desk&entryMode=late`, which any exhibitor can append -- the same
 * reason `getEntryOpenSubmitBlocker` already refuses to trust it. Every
 * legitimate late-entry caller reaches this through an organizer workflow, which
 * the RBAC-derived check above already covers.
 */
export function getEntryCloseSubmitBlocker(context: EntryCloseSubmitGuardContext): string | null {
  if (context.workflowMode !== 'exhibitor') return null;
  if (currentPhase(context) !== 'closed') return null;
  return ENTRIES_CLOSED_MESSAGE;
}

/**
 * "December 5 at 8:00 AM CST" when the show stores an opening TIME, so an exhibitor turned away
 * on the opening day itself knows when to return; null for the whole-day default (MYK9-2687).
 */
function storedOpeningMoment(context: EntryCloseSubmitGuardContext): string | null {
  const day = entryWindowDay(context.entryOpenDate);
  if (!day || !context.entryOpenTime) return null;
  const timeZone = context.entryWindowTimezone ?? getTrialTimezone(undefined);
  try {
    const { opensAt } = resolveEntryWindow(
      { entryOpenDate: day, entryOpenTime: context.entryOpenTime },
      timeZone
    );
    const moment = formatEntryMoment(day, context.entryOpenTime, 'monthDayLong');
    if (!opensAt || !moment) return null;
    const zone = entryZoneAbbreviation(opensAt, timeZone);
    return zone ? `${moment} ${zone}` : moment;
  } catch {
    return null;
  }
}

/**
 * Blocks the exhibitor self-service path before entries open. Organizer
 * workflows (secretary/club_admin/site_admin) and explicit late-entry overrides
 * legitimately set up entries before the public open date, so they pass through.
 * The opening moment is inclusive (open day + open time, 00:00 by default).
 */
export function getEntryOpenSubmitBlocker(context: EntryCloseSubmitGuardContext): string | null {
  // Only RBAC-derived organizer workflows are exempt. `isLateEntryMode` is
  // deliberately NOT honored here: it is set purely from URL params
  // (?source=show-desk&entryMode=late) that any exhibitor can append, and
  // "late entry" is a post-close concept with no pre-open meaning.
  if (context.workflowMode !== 'exhibitor') return null;
  if (currentPhase(context) !== 'not_yet_open') return null;
  const opensAt = storedOpeningMoment(context);
  return opensAt
    ? `Entries open ${opensAt}. Check back then.`
    : 'Entries have not opened yet for this show. Check back on the entry open date.';
}

/**
 * A show CLOSED out through Results refuses a staff entry until it is reopened (MYK9-2622): a
 * new confirmed entry would re-expect a dog in a finished class. The exhibitor path has its own
 * entry window, so only the organizer workflows are held here.
 */
export function getClosedShowSubmitBlocker({
  showStatus,
  workflowMode,
}: EntryCloseSubmitGuardContext): string | null {
  if (workflowMode === 'exhibitor') return null;
  return getClosedShowEntryBlock(isShowClosedForEntries(showStatus), 'add');
}

/**
 * A cancelled show (MYK9-3356) or one moved back to draft (MYK9-3434) takes no self-service entry,
 * whatever its window says.
 */
export function getCancelledShowSubmitBlocker({
  showStatus,
  workflowMode,
}: EntryCloseSubmitGuardContext): string | null {
  if (workflowMode !== 'exhibitor') return null;
  if (showStatus === 'draft') return 'This show is not published right now.';
  return showStatus === 'cancelled' ? 'This show was cancelled.' : null;
}

/**
 * Full submission gate: the show is not cancelled, entries must have opened AND not yet closed,
 * and a closed-out show takes no staff entry. Returns the first blocking reason or null when submission is allowed.
 */
export function getEntrySubmitBlocker(context: EntryCloseSubmitGuardContext): string | null {
  return (
    getCancelledShowSubmitBlocker(context) ??
    getEntryOpenSubmitBlocker(context) ??
    getEntryCloseSubmitBlocker(context) ??
    getClosedShowSubmitBlocker(context)
  );
}

export function getEntryCloseAvailability(
  context: EntryCloseSubmitGuardContext & { showId: string }
): EntryCloseAvailability {
  // A cancelled show reads like a closed one: the notice says why and links back to the show.
  const cancelledReason = getCancelledShowSubmitBlocker(context);
  const openReason = cancelledReason ? null : getEntryOpenSubmitBlocker(context);
  const closeReason = cancelledReason ? null : getEntryCloseSubmitBlocker(context);
  const closedShowReason = cancelledReason ?? getClosedShowSubmitBlocker(context);
  const reason = openReason ?? closeReason ?? closedShowReason;

  return {
    canEnter: reason === null,
    unavailableReason:
      reason === null ? null : openReason ? 'not_yet_open' : closeReason ? 'closed' : 'show_closed',
    reason,
    recoveryHref: `/messages/${context.showId}`,
  };
}
