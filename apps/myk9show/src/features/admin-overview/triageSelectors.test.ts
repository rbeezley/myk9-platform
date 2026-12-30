import { describe, it, expect } from 'vitest';
import {
  categorize,
  deriveTriage,
  filterTriage,
  summarizeAlertDetail,
  summarizeTriage,
} from './triageSelectors';
import { formatAlertDetail } from '@/features/admin-system-health/operatorAlertsSelectors';
import type { HealthCheck } from '@/features/admin-system-health/systemHealthTypes';
import type { OperatorAlert } from '@/features/admin-system-health/operatorAlertsTypes';
import type { SupportTicket } from '@/features/support/supportTickets';
import type { RoleRequest } from '@/services/database/role-requests';

const NOW = Date.parse('2026-08-01T12:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3600_000).toISOString();

const check = (over: Partial<HealthCheck> = {}): HealthCheck => ({
  key: 'background_jobs',
  label: 'Background jobs',
  status: 'fail',
  detail: '1 of 8 failing',
  checkedAt: hoursAgo(1),
  verification: 'proven',
  ...over,
});

const alert = (over: Partial<OperatorAlert> = {}): OperatorAlert => ({
  id: 'a1',
  createdAt: hoursAgo(2),
  source: 'resend-webhook',
  severity: 'error',
  title: 'Password reset email bounced',
  detail: null,
  dedupeKey: null,
  resolvedAt: null,
  resolvedBy: null,
  ...over,
});

describe('categorize', () => {
  it('groups by why you would act, not by emitting system', () => {
    expect(categorize('payout_cron nightly payout job')).toBe('money');
    expect(categorize('entry close deadline passing')).toBe('deadline');
    expect(categorize('ringside conflicts')).toBe('service');
  });

  it('defaults to service rather than guessing money', () => {
    expect(categorize('something entirely unfamiliar')).toBe('service');
  });
});

describe('deriveTriage', () => {
  it('excludes passing checks and keeps everything else', () => {
    const items = deriveTriage(
      [check({ key: 'a', status: 'ok' }), check({ key: 'b', status: 'fail' })],
      [],
      NOW
    );
    expect(items.map(i => i.id)).toEqual(['check:b']);
  });

  it('a failing money check is Critical; a failing service check is High', () => {
    const [money] = deriveTriage(
      [check({ key: 'payout_ledger', label: 'Payout ledger' })],
      [],
      NOW
    );
    const [service] = deriveTriage([check({ key: 'ringside_conflicts' })], [], NOW);
    expect(money.severity).toBe('Critical');
    expect(money.category).toBe('money');
    expect(service.severity).toBe('High');
  });

  it('an unprovable amber check is Low — a coverage gap, not an incident', () => {
    const [item] = deriveTriage([check({ status: 'warn', verification: 'unprovable' })], [], NOW);
    expect(item.severity).toBe('Low');
  });

  it('a proven amber check outranks an unprovable one', () => {
    const items = deriveTriage(
      [
        check({ key: 'unprovable', status: 'warn', verification: 'unprovable' }),
        check({ key: 'degraded', status: 'warn', verification: 'proven' }),
      ],
      [],
      NOW
    );
    expect(items.map(i => i.id)).toEqual(['check:degraded', 'check:unprovable']);
  });

  it('sorts by severity, then oldest first — never alphabetically', () => {
    const items = deriveTriage(
      [
        check({ key: 'zebra', status: 'fail', checkedAt: hoursAgo(1) }),
        check({ key: 'apple', status: 'fail', checkedAt: hoursAgo(9) }),
        check({ key: 'middle', status: 'warn', verification: 'proven' }),
      ],
      [],
      NOW
    );
    // Both High, so the 9-hour-old one leads; the Medium sinks below both.
    expect(items.map(i => i.id)).toEqual(['check:apple', 'check:zebra', 'check:middle']);
  });

  it('maps alert severity and never includes a resolved alert', () => {
    const items = deriveTriage(
      [],
      [alert({ id: 'open' }), alert({ id: 'done', resolvedAt: hoursAgo(1) })],
      NOW
    );
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('alert:open');
    expect(items[0].severity).toBe('High');
  });

  it('carries a real destination for every row', () => {
    const items = deriveTriage([check({ key: 'payout_cron' })], [alert()], NOW);
    for (const item of items) {
      expect(item.action.target.href).toMatch(/^\/admin\//);
      expect(item.action.label.length).toBeGreaterThan(0);
    }
  });

  it('does not invent an owner', () => {
    const [item] = deriveTriage([check()], [], NOW);
    expect(item).not.toHaveProperty('owner');
  });

  it('is empty, not broken, when nothing is wrong', () => {
    expect(deriveTriage([check({ status: 'ok' })], [], NOW)).toEqual([]);
  });
});

// Codex review of PR #1566: the queue iterated `latest?.checks`, so a missing,
// stale or unreadable health run produced an EMPTY queue — "nothing is waiting
// on you" at the moment the platform cannot say whether anything is wrong.
describe('deriveTriage — an unknown source is not an all-clear', () => {
  const passing = [check({ status: 'ok' })];

  it('an unreadable health query is Critical, not silence', () => {
    const items = deriveTriage(passing, [], NOW, { healthUnavailable: true });
    expect(items).toHaveLength(1);
    expect(items[0].severity).toBe('Critical');
    expect(items[0].detail).toMatch(/not an all-clear/i);
  });

  it('a health run that never happened is Critical', () => {
    const items = deriveTriage([], [], NOW, { healthMissing: true });
    expect(items[0].id).toBe('source:health-missing');
    expect(items[0].severity).toBe('Critical');
  });

  it('a stale run is High and carries the run time as its age', () => {
    const items = deriveTriage(passing, [], NOW, {
      healthStale: true,
      lastRunAt: hoursAgo(30),
    });
    expect(items[0].id).toBe('source:health-stale');
    expect(items[0].severity).toBe('High');
    expect(items[0].openedAt).toBe(hoursAgo(30));
  });

  it('an unreadable alerts query is its own row', () => {
    const items = deriveTriage(passing, [], NOW, { alertsUnavailable: true });
    expect(items.map(i => i.id)).toContain('source:alerts-unavailable');
  });

  it('reports the query failure rather than also claiming the run is missing', () => {
    const items = deriveTriage([], [], NOW, { healthUnavailable: true, healthMissing: true });
    expect(items.map(i => i.id)).toEqual(['source:health-unavailable']);
  });

  it('adds nothing when every source is healthy', () => {
    expect(
      deriveTriage(passing, [], NOW, {
        healthUnavailable: false,
        healthMissing: false,
        healthStale: false,
        alertsUnavailable: false,
      })
    ).toEqual([]);
  });
});

describe('summarizeTriage', () => {
  it('the total equals the rows, so one counter serves every badge', () => {
    const items = deriveTriage(
      [check({ key: 'payout_ledger' }), check({ key: 'ringside_conflicts' })],
      [alert()],
      NOW
    );
    const summary = summarizeTriage(items);
    expect(summary.total).toBe(items.length);
    expect(summary.money + summary.service + summary.deadline).toBe(summary.total);
  });

  it('each filter returns exactly what its count promised', () => {
    const items = deriveTriage([check({ key: 'payout_ledger' }), check()], [alert()], NOW);
    const summary = summarizeTriage(items);
    expect(filterTriage(items, 'money')).toHaveLength(summary.money);
    expect(filterTriage(items, 'service')).toHaveLength(summary.service);
    expect(filterTriage(items, 'all')).toHaveLength(summary.total);
  });
});

describe('summarizeAlertDetail', () => {
  it('reads the live refund alert in plain words, with no field names', () => {
    const text = summarizeAlertDetail({
      amount_cents: 3500,
      checkout_session_id: 'cs_1',
      html: '<p>$35.00 USD is owed on <code>pi_1</code></p>',
      kind: 'entry_payment_link',
      payment_intent_id: 'pi_1',
      refund_request_id: 'rr-1',
    });
    expect(text).toBe('Payment-link entries that could not be honored · Amount: $35.00');
    for (const raw of ['kind:', 'amount_cents', 'entry_payment_link', 'full_make_whole', 'pi_1']) {
      expect(text).not.toContain(raw);
    }
  });

  it('words an unknown key instead of printing its raw name', () => {
    expect(summarizeAlertDetail({ show: 'Heartland', meta: { a: 1 }, brand_new: 'x' })).toBe(
      'Show: Heartland · Meta: a 1 · Brand new: x'
    );
  });

  it('says so plainly when there is nothing to show', () => {
    expect(summarizeAlertDetail(null)).toBe('No further detail recorded.');
    expect(summarizeAlertDetail({ blank: '' })).toBe('No further detail recorded.');
    expect(summarizeAlertDetail({ payment_intent_id: 'pi_1' })).toBe('No further detail recorded.');
  });

  // Production operator_alerts store rendered markup under an `html` key; the
  // queue must show the sentence, never the serialization.
  it('shows markup-valued keys as their text when nothing else says anything', () => {
    expect(
      summarizeAlertDetail({
        html: '<p>Cart <code>04dae7f1</code> was PAID but has no entries.</p>',
      })
    ).toBe('Cart 04dae7f1 was PAID but has no entries.');
  });

  it('falls back when a markup value strips to nothing', () => {
    expect(summarizeAlertDetail({ html: '<br/>' })).toBe('No further detail recorded.');
  });

  it('leaves comparison prose alone; only tag-shaped text is stripped', () => {
    expect(summarizeAlertDetail({ message: 'cpu < 80 and mem > 90' })).toBe(
      'cpu < 80 and mem > 90'
    );
  });

  it('is the same text System health shows for the same alert', () => {
    const detail = {
      kind: 'cart_overflow',
      amount_cents: 1250,
      reason: 'no_cart',
      html: '<p>x</p>',
    };
    expect(summarizeAlertDetail(detail)).toBe(formatAlertDetail(detail));
  });
});

const ticket = (over: Partial<SupportTicket> = {}): SupportTicket => ({
  id: 't1',
  ownerId: 'u1',
  ownerName: 'Pat Exhibitor',
  subject: 'Cannot see my entries',
  status: 'open',
  isShowDayPriority: false,
  diagnostics: {} as SupportTicket['diagnostics'],
  showId: null,
  createdAt: hoursAgo(3),
  updatedAt: hoursAgo(3),
  ...over,
});

const roleRequest = (over: Partial<RoleRequest> = {}): RoleRequest => ({
  id: 'r1',
  authUserId: 'u2',
  personId: 'p2',
  requestedRole: 'secretary',
  requestedScope: 'club',
  clubId: null,
  clubName: 'Lone Star Club',
  showId: null,
  status: 'pending',
  requesterNote: null,
  reviewerNote: null,
  reviewedBy: null,
  reviewerName: null,
  reviewerEmail: null,
  reviewedAt: null,
  createdAt: hoursAgo(4),
  updatedAt: hoursAgo(4),
  requesterName: 'Sam Secretary',
  requesterEmail: 'sam@example.com',
  ...over,
});

// MYK9-2557, owner decision 3 (2026-11-28): "In Needs a look".
describe('deriveTriage - tickets and role requests', () => {
  it('an open ticket is one item that opens the support inbox on that ticket', () => {
    const items = deriveTriage([], [], NOW, { tickets: [ticket({ id: 'abc 1' })] });
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('ticket:abc 1');
    expect(items[0].action.target.href).toBe('/admin/support?ticketId=abc%201');
  });

  it('a waiting or resolved ticket leaves the list', () => {
    const items = deriveTriage([], [], NOW, {
      tickets: [
        ticket({ id: 'open' }),
        ticket({ id: 'waiting', status: 'waiting' }),
        ticket({ id: 'done', status: 'resolved' }),
      ],
    });
    expect(items.map(i => i.id)).toEqual(['ticket:open']);
  });

  it('a show-day ticket is labelled and sorts above every other ticket', () => {
    const items = deriveTriage([], [], NOW, {
      tickets: [
        ticket({ id: 'old', createdAt: hoursAgo(48) }),
        ticket({ id: 'showday', isShowDayPriority: true, createdAt: hoursAgo(1) }),
      ],
    });
    expect(items.map(i => i.id)).toEqual(['ticket:showday', 'ticket:old']);
    expect(items[0].title).toMatch(/^Show day: /);
    expect(items[1].title).not.toMatch(/show day/i);
  });

  it('a pending role request is one item that opens role requests on that request', () => {
    const items = deriveTriage([], [], NOW, { roleRequests: [roleRequest()] });
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('role-request:r1');
    expect(items[0].action.target.href).toBe('/admin/role-requests?request=r1');
  });

  it('an answered role request leaves the list', () => {
    const items = deriveTriage([], [], NOW, {
      roleRequests: [
        roleRequest({ id: 'a', status: 'approved' }),
        roleRequest({ id: 'd', status: 'denied' }),
      ],
    });
    expect(items).toEqual([]);
  });

  it('owns no owner and no stored severity', () => {
    const [item] = deriveTriage([], [], NOW, { tickets: [ticket()] });
    expect(item).not.toHaveProperty('owner');
    expect(['High', 'Medium']).toContain(item.severity);
  });

  it('an unreadable tickets or role requests query is a row, not silence', () => {
    const items = deriveTriage([], [], NOW, {
      ticketsUnavailable: true,
      roleRequestsUnavailable: true,
    });
    expect(items.map(i => i.id).sort()).toEqual([
      'source:role-requests-unavailable',
      'source:tickets-unavailable',
    ]);
  });

  it('counts agree: the requests view, filter and total include these items', () => {
    const items = deriveTriage([check()], [alert()], NOW, {
      tickets: [ticket(), ticket({ id: 't2', status: 'waiting' })],
      roleRequests: [roleRequest()],
    });
    const summary = summarizeTriage(items);
    expect(summary.requests).toBe(2);
    expect(summary.total).toBe(4);
    expect(filterTriage(items, 'requests')).toHaveLength(summary.requests);
    expect(summary.money + summary.service + summary.deadline + summary.requests).toBe(
      summary.total
    );
  });
});

// MYK9-2538 PR 2a: an alert opens the thing it is about.
describe('deriveTriage alert targets', () => {
  const refundAlert = (over: Partial<OperatorAlert> = {}) =>
    alert({
      id: 'refund-alert',
      source: 'stripe-webhook',
      title: 'Refund awaiting approval',
      detail: { refund_request_id: 'rr-1' },
      dedupeKey: 'refund-request-rr-1',
      ...over,
    });
  const targetOf = (items: ReturnType<typeof deriveTriage>, id: string) =>
    items.find(i => i.id === id)?.action.target.href;

  it('opens the Waiting for you block for a refund alert, listed once', () => {
    const items = deriveTriage([], [refundAlert()], NOW, {
      openRefundIds: { ids: new Set(['rr-1']), readAt: NOW },
    });
    expect(items.filter(i => i.id === 'alert:refund-alert')).toHaveLength(1);
    expect(targetOf(items, 'alert:refund-alert')).toBe('/admin/payouts#waiting-for-you');
  });

  it('opens the block for a refund alert while the queue is unread', () => {
    const items = deriveTriage([], [refundAlert()], NOW);
    expect(targetOf(items, 'alert:refund-alert')).toBe('/admin/payouts#waiting-for-you');
  });

  it('keeps the System health target for a refund alert whose request is gone', () => {
    const items = deriveTriage([], [refundAlert()], NOW, {
      openRefundIds: { ids: new Set<string>(), readAt: NOW },
    });
    expect(targetOf(items, 'alert:refund-alert')).toBe('/admin/health?alert=refund-alert');
  });

  it('opens the block for a payout approval reminder', () => {
    const items = deriveTriage(
      [],
      [
        alert({
          id: 'reminder',
          source: 'cron-process-payouts',
          title: 'Payout waiting for your approval: Spring Show',
          dedupeKey: 'payout-awaiting-approval-p1',
        }),
      ],
      NOW
    );
    expect(targetOf(items, 'alert:reminder')).toBe('/admin/payouts?payout=p1#waiting-for-you');
  });

  // MYK9-3745: two reminders with one show name, one of them for a removed payout.
  it('sends each reminder to its own payout and explains the one with no record', () => {
    const reminder = (payoutId: string) =>
      alert({
        id: payoutId,
        source: 'cron-process-payouts',
        title: 'Payout waiting for your approval: Spring Show',
        dedupeKey: `payout-awaiting-approval-${payoutId}`,
        createdAt: new Date(NOW - 60_000).toISOString(),
      });
    const items = deriveTriage([], [reminder('live'), reminder('gone')], NOW, {
      reminderPayouts: {
        asked: new Set(['live', 'gone']),
        statuses: new Map([['live', 'awaiting_approval']]),
        readAt: NOW,
      },
    });

    expect(targetOf(items, 'alert:live')).toBe('/admin/payouts?payout=live#waiting-for-you');
    expect(targetOf(items, 'alert:gone')).toBe('/admin/health?alert=gone');
    expect(items.find(i => i.id === 'alert:gone')?.detail).toBe(
      'This payout record no longer exists, so there is nothing to approve for it. Resolve it on System health.'
    );
  });

  it("opens the club's Payments tab for a payouts-off alert, from detail or from the key", () => {
    const items = deriveTriage(
      [],
      [
        alert({
          id: 'off-new',
          source: 'stripe-webhook',
          title: 'Stripe turned off payouts for Club A',
          dedupeKey: 'payouts-turned-off-club-1-evt_1',
          detail: { lifecycle: 'live', live_subject: { kind: 'club_payments', club_id: 'club-1' } },
        }),
        alert({
          id: 'off-old',
          source: 'stripe-webhook',
          title: 'Stripe turned off payouts for Club B',
          dedupeKey: 'payouts-turned-off-2f9a-44-evt_9',
          detail: { stripe_account_id: 'acct_1' },
        }),
      ],
      NOW
    );
    expect(targetOf(items, 'alert:off-new')).toBe('/clubs/club-1?tab=payments');
    expect(targetOf(items, 'alert:off-old')).toBe('/clubs/2f9a-44?tab=payments');
  });

  it('leaves every other alert on System health', () => {
    const items = deriveTriage([], [alert()], NOW, {
      openRefundIds: { ids: new Set(['rr-1']), readAt: NOW },
    });
    expect(targetOf(items, 'alert:a1')).toBe('/admin/health?alert=a1');
  });
});
