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
      const reminder = page.remindedAt
        ? `. Reminder sent ${formatCheckedAgo(page.remindedAt, now)}`
        : '';
      return {
        text: `Phone alert accepted by ${of} ${formatCheckedAgo(page.pagedAt, now)}${reminder}`,
        tone: 'ok',
      };
    }
    case 'no_device':
      return { text: 'Phone alert: no device set up', tone: 'warn' };
    case 'failed':
      return page.attempts >= MAX_PAGE_ATTEMPTS
        ? {
            text: `Phone alert could not be sent after ${page.attempts} tries`,
            tone: 'fail',
          }
        : {
            text: `Phone alert failed on ${devices(page.failed)}, trying again (try ${page.attempts} of ${MAX_PAGE_ATTEMPTS})`,
            tone: 'warn',
          };
    default:
      return { text: 'Phone alert: sending', tone: 'warn' };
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
