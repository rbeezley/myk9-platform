/**
 * Phone pages on the /admin/health board (MYK9-2402). Pure: what an urgent alert's page
 * did, and what the test button reports. Plain words; a page that will not be retried
 * any more "could not be sent", one still retrying says so.
 */
import { formatCheckedAgo } from './systemHealthSelectors';
import type { OperatorAlertPage, OperatorAlertRow, OperatorPageState } from './operatorAlertsTypes';

/** page-operator's retry ceiling (MAX_PAGE_ATTEMPTS in the edge function). */
export const MAX_PAGE_ATTEMPTS = 5;

const PAGE_STATES: readonly OperatorPageState[] = ['pending', 'paged', 'no_device', 'failed'];

function count(detail: unknown, key: string): number {
  const value = (detail as Record<string, unknown> | null)?.[key];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function readReminder(
  detail: unknown,
  claims: number | null | undefined,
  remindedAt: string | null | undefined
): OperatorAlertPage['reminder'] {
  const reminder = (detail as { reminder?: unknown } | null)?.reminder;
  if (!reminder || typeof reminder !== 'object' || Array.isArray(reminder)) {
    // No recorded result, but claims were spent (a worker deployed before this column, or a
    // failed result write): the attempts still happened, and none was confirmed.
    return typeof claims === 'number' && claims > 0 && !remindedAt
      ? { at: null, accepted: 0, attempts: claims }
      : null;
  }
  const at = (reminder as { at?: unknown }).at;
  return {
    at: typeof at === 'string' ? at : null,
    accepted: count(reminder, 'accepted'),
    // The row's claim count is what the database caps; the stored result only says what happened.
    attempts: typeof claims === 'number' && claims >= 0 ? claims : count(reminder, 'attempts'),
  };
}

/** page-operator's reminder retry ceiling (reminder_attempts < 5 in the due rule). */
export const MAX_REMINDER_ATTEMPTS = 5;

/** How long a claimed reminder may go without a recorded result before it counts as lost. */
export const REMINDER_RESULT_GRACE_MS = 2 * 60_000;

/** The reminder clause, from the recorded result only: reminded_at is just the claim. */
function reminderClause(page: OperatorAlertPage, now: number): { text: string; ok: boolean } {
  if (page.reminder) {
    if (page.reminder.accepted > 0) {
      return { text: `. Reminder sent ${formatCheckedAgo(page.reminder.at, now)}`, ok: true };
    }
    // Tried and no device took it: still retrying every 10 minutes until the cap.
    return page.reminder.attempts > 0 && page.reminder.attempts < MAX_REMINDER_ATTEMPTS
      ? {
          text: `. Reminder not delivered, trying again (try ${page.reminder.attempts} of ${MAX_REMINDER_ATTEMPTS})`,
          ok: false,
        }
      : { text: '. Reminder could not be sent', ok: false };
  }
  if (!page.remindedAt) return { text: '', ok: true };
  // Claimed, no result: still going out, or the send never finished. The reminder is
  // never sent twice, so one that did not finish is over.
  const claimedAt = Date.parse(page.remindedAt);
  return Number.isFinite(claimedAt) && now - claimedAt < REMINDER_RESULT_GRACE_MS
    ? { text: '. Sending the reminder', ok: true }
    : { text: '. Reminder could not be sent', ok: false };
}

/** The page of an urgent row, or null for an ordinary alert. */
export function parseOperatorAlertPage(row: OperatorAlertRow): OperatorAlertPage | null {
  if (row.urgent !== true) return null;
  const state = (PAGE_STATES as readonly string[]).includes(row.page_state ?? '')
    ? (row.page_state as OperatorPageState)
    : 'pending';
  const detail =
    row.page_detail && typeof row.page_detail === 'object' && !Array.isArray(row.page_detail)
      ? row.page_detail
      : null;
  return {
    state,
    attempts: row.page_attempts ?? 0,
    pagedAt: row.paged_at ?? null,
    remindedAt: row.reminded_at ?? null,
    reminder: readReminder(detail, row.reminder_attempts, row.reminded_at),
    accepted: count(detail, 'accepted'),
    failed: count(detail, 'failed'),
    devices: count(detail, 'devices'),
  };
}

function devices(n: number): string {
  return `${n} device${n === 1 ? '' : 's'}`;
}

export type PageTone = 'ok' | 'warn' | 'fail';

/** One line for the alert row, and how loud it should be. */
export function pageStatusLine(
  page: OperatorAlertPage,
  now: number
): { text: string; tone: PageTone } {
  switch (page.state) {
    case 'paged': {
      const of =
        page.failed > 0 ? `${page.accepted} of ${devices(page.devices)}` : devices(page.accepted);
      const reminder = reminderClause(page, now);
      return {
        text: `Phone alert accepted by ${of} ${formatCheckedAgo(page.pagedAt, now)}${reminder.text}`,
        tone: reminder.ok ? 'ok' : 'warn',
      };
    }
    case 'no_device':
      return { text: 'Phone alert: no device set up', tone: 'warn' };
    case 'failed':
    case 'pending':
      // Out of tries is over, whatever the state says: a pending row at the cap is one
      // whose last attempt broke before it could record anything.
      if (page.attempts >= MAX_PAGE_ATTEMPTS) {
        return {
          text: `Phone alert could not be sent after ${page.attempts} tries`,
          tone: 'fail',
        };
      }
      if (page.state === 'pending') return { text: 'Phone alert: sending', tone: 'warn' };
      return {
        text:
          page.failed > 0
            ? `Phone alert failed on ${devices(page.failed)}, trying again (try ${page.attempts} of ${MAX_PAGE_ATTEMPTS})`
            : `Phone alert not sent yet, trying again (try ${page.attempts} of ${MAX_PAGE_ATTEMPTS})`,
        tone: 'warn',
      };
  }
}

/** page-operator's answer to the test button. */
export interface TestPageResult {
  outcome: 'sent' | 'no_device' | 'failed';
  sent: number;
  devices: number;
}

/** The three outcomes the plan names, in its words. */
export function testPageMessage(result: TestPageResult): string {
  if (result.outcome === 'sent') return `Sent to ${devices(result.sent)}`;
  if (result.outcome === 'no_device') return 'No device set up: turn on alerts in Account';
  return 'Sending failed';
}
