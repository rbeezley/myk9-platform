// Lock-screen text for an operator page (MYK9-2402).
//
// Rendered from the row's allowlisted page_kind and, when the writer verified one, the
// show's name. Never from the alert's title or detail: money alerts carry payment HTML,
// amounts and people's names, none of which belongs on a lock screen.

export const PAGE_KINDS = [
  'dispute',
  'payout_failed',
  'money_mismatch',
  'ringside_conflicts',
  'score_stuck',
  'short_download',
  'support_ticket',
  'payout_waiting',
  'test',
] as const;

export type PageKind = (typeof PAGE_KINDS)[number];

export type PageMode = 'page' | 'reminder' | 'test';

const KIND_TEXT: Record<PageKind, string> = {
  dispute: 'A payment dispute needs a look',
  payout_failed: 'A club payout failed',
  money_mismatch: 'Money records do not match',
  ringside_conflicts: 'Scoring conflicts are high',
  score_stuck: 'A score is not saving',
  short_download: 'A device is missing show data',
  support_ticket: 'A show-day help request is waiting',
  payout_waiting: 'A payout is waiting for your approval',
  test: 'Test alert',
};

/** Longest show name the lock screen carries before it is shortened. */
const SHOW_NAME_MAX = 60;

export function isPageKind(value: unknown): value is PageKind {
  return typeof value === 'string' && (PAGE_KINDS as readonly string[]).includes(value);
}

export interface PagePushPayload {
  title: string;
  body: string;
  data: {
    type: 'operator_page';
    /** The service worker's notification tag: one per alert, one more for its reminder. */
    messageId: string;
    actionUrl: string;
  };
}

function shortShowName(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > SHOW_NAME_MAX ? `${trimmed.slice(0, SHOW_NAME_MAX - 3)}...` : trimmed;
}

/** The push for one alert (or one test). `kind` falls back to a generic line when unknown.
 * `day` (YYYY-MM-DD of the attempt) keeps each day's payout reminder its own notification. */
export function buildPagePayload(input: {
  mode: PageMode;
  id: string;
  kind: string | null;
  showName?: string | null;
  day?: string;
}): PagePushPayload {
  if (input.mode === 'test') {
    return {
      title: 'myK9Show test alert',
      body: 'Test alert. Open myK9Show to confirm this device gets alerts.',
      data: {
        type: 'operator_page',
        messageId: `operator-page-test-${input.id}`,
        actionUrl: `/admin/health?confirmTest=${encodeURIComponent(input.id)}`,
      },
    };
  }

  const what = isPageKind(input.kind) ? KIND_TEXT[input.kind] : 'Something needs a look';
  const show = input.showName?.trim() ? ` for ${shortShowName(input.showName)}` : '';
  const at = input.showName?.trim() ? ` at ${shortShowName(input.showName)}` : '';
  if (input.kind === 'payout_waiting') {
    // MYK9-1960: a daily reminder, not an emergency, so it reads as one. A new tag each
    // day: the same tag would replace yesterday's notification without a sound.
    return {
      title: 'myK9Show reminder',
      body: `${what}${show}. Open myK9Show.`,
      data: {
        type: 'operator_page',
        messageId: `operator-page-${input.id}-${input.day ?? 'today'}`,
        actionUrl: '/admin/payouts',
      },
    };
  }
  const reminder = input.mode === 'reminder';
  return {
    title: reminder ? 'myK9Show alert, still open' : 'myK9Show alert',
    body: `${what}${at}. Open myK9Show.`,
    data: {
      type: 'operator_page',
      messageId: reminder ? `operator-page-${input.id}-reminder` : `operator-page-${input.id}`,
      actionUrl: '/admin/health',
    },
  };
}
