// Test-only in-memory PageOperatorDeps for the page-operator tests (MYK9-2402). The fake
// lease mirrors claim_operator_page / finish_operator_page, and isDue mirrors
// private.operator_page_is_due; the SQL test checks the real ones.

import type {
  ClaimedAlert,
  PageMode,
  PageOperatorDeps,
  PageResultWrite,
  Subscription,
} from './pageOperator.ts';
import type { AlertFallbackEmail } from './fallbackEmail.ts';
import type { SendOptions } from './sendPool.ts';
import type { PageState } from './pageOutcomes.ts';
import { timingSafeEqual } from '../_shared/timingSafeEqual.ts';

export const SECRET = 'push-webhook-secret';
export const SERVER_AUTH = `Bearer ${SECRET}`;
export const NOW = new Date('2026-11-29T12:00:00.000Z');
export const LEASE_MS = 60_000;
export const REMINDER_AFTER_MS = 30 * 60_000;
export const MAX_PAGE_ATTEMPTS = 5;
export const MAX_REMINDER_ATTEMPTS = 5;
export const REMINDER_RETRY_MS = 10 * 60_000;
export const MAX_EMAIL_ATTEMPTS = 5;
export const EMAIL_DELAY_MS = 3 * 60_000;
export const EMAIL_RETRY_MS = 10 * 60_000;

/** An allowlisted push endpoint (FCM), unique per user and device. */
export function endpoint(user: string, device: string): string {
  return `https://fcm.googleapis.com/fcm/send/${user}/${device}`;
}

export function sub(user: string, device: string, url = endpoint(user, device)): Subscription {
  return { user_id: user, endpoint: url, p256dh: 'p', auth: 'a' };
}

export interface StoredAlert {
  id: string;
  urgent: boolean;
  page_kind: string | null;
  page_show_id: string | null;
  page_state: PageState;
  page_attempts: number;
  page_detail: unknown;
  paged_at: string | null;
  reminded_at: string | null;
  reminder_attempts: number;
  /** Fake-clock ms of the last reminder claim. */
  last_reminder_attempt_at: number | null;
  emailed_at: string | null;
  email_attempts: number;
  /** Fake-clock ms of the last fallback email claim. */
  last_email_attempt_at: number | null;
  /** Fake-clock ms. */
  created_at: number;
  resolved_at: string | null;
  lease_token: string | null;
  lease_until: number | null;
}

export function urgentAlert(overrides: Partial<StoredAlert> = {}): StoredAlert {
  return {
    id: 'alert-1',
    urgent: true,
    page_kind: 'payout_failed',
    page_show_id: null,
    page_state: 'pending',
    page_attempts: 0,
    page_detail: null,
    paged_at: null,
    reminded_at: null,
    reminder_attempts: 0,
    last_reminder_attempt_at: null,
    emailed_at: null,
    email_attempts: 0,
    last_email_attempt_at: null,
    created_at: NOW.getTime() - 60 * 60_000,
    resolved_at: null,
    lease_token: null,
    lease_until: null,
    ...overrides,
  };
}

/** Mirror of private.operator_page_is_due. */
export function isDue(
  alert: StoredAlert,
  mode: PageMode,
  now: number,
  /** A site admin has a device set up (the SQL rule's push_subscriptions join). */
  deviceSetUp = false
): boolean {
  if (!alert.urgent || alert.resolved_at) return false;
  if (mode === 'email') {
    return (
      alert.emailed_at === null &&
      alert.email_attempts < MAX_EMAIL_ATTEMPTS &&
      alert.created_at <= now - EMAIL_DELAY_MS &&
      (alert.page_state === 'no_device' ||
        ((alert.page_state === 'pending' || alert.page_state === 'failed') &&
          alert.page_attempts >= MAX_PAGE_ATTEMPTS)) &&
      (alert.last_email_attempt_at === null || alert.last_email_attempt_at <= now - EMAIL_RETRY_MS)
    );
  }
  if (mode === 'page') {
    const endpoints = (alert.page_detail as { endpoints?: Record<string, { status?: string }> })
      ?.endpoints;
    const owed = Object.values(endpoints ?? {}).some(o => o?.status === 'retryable');
    return (
      alert.page_attempts < MAX_PAGE_ATTEMPTS &&
      (alert.page_state === 'pending' ||
        alert.page_state === 'failed' ||
        (alert.page_state === 'no_device' && deviceSetUp) ||
        (alert.page_state === 'paged' && owed))
    );
  }
  return (
    // MYK9-2847: the daily payout reminder is its own reminder, never "still open".
    alert.page_kind !== 'payout_waiting' &&
    alert.page_state === 'paged' &&
    !!alert.paged_at &&
    Date.parse(alert.paged_at) <= now - REMINDER_AFTER_MS &&
    !alert.reminded_at &&
    alert.reminder_attempts < MAX_REMINDER_ATTEMPTS &&
    (alert.last_reminder_attempt_at === null ||
      alert.last_reminder_attempt_at <= now - REMINDER_RETRY_MS)
  );
}

export interface FakeWorld {
  alert: StoredAlert | null;
  recipients: string[];
  subscriptions: Subscription[];
  /** endpoint -> the statusCode web-push rejects with; 'network' rejects with no status. */
  failures: Record<string, number | 'network'>;
  shows: Record<string, string>;
  sessions: Record<string, string>;
  /** The fake clock, in ms; each send advances it by sendMs. */
  clock: number;
  sendMs: number;
  leases: number;
  /** What the fallback email send does. */
  emailSend: 'ok' | 'no_key' | 'refused';
}

export interface FakeRecord {
  sends: Array<{ endpoint: string; payload: Record<string, unknown>; options: SendOptions }>;
  writes: PageResultWrite[];
  lostWrites: number;
  deleted: string[][];
  tests: Array<{ id: string; userId: string; accepted?: number; failed?: number }>;
  emails: AlertFallbackEmail[];
}

function claimed(alert: StoredAlert): ClaimedAlert {
  return {
    lease_token: alert.lease_token!,
    id: alert.id,
    page_kind: alert.page_kind,
    page_show_id: alert.page_show_id,
    page_state: alert.page_state,
    page_attempts: alert.page_attempts,
    page_detail: alert.page_detail,
    paged_at: alert.paged_at,
    reminded_at: alert.reminded_at,
  };
}

export function fakeDeps(world: FakeWorld): { deps: PageOperatorDeps; record: FakeRecord } {
  const record: FakeRecord = {
    sends: [],
    writes: [],
    lostWrites: 0,
    deleted: [],
    tests: [],
    emails: [],
  };
  const deps: PageOperatorDeps = {
    webhookSecret: SECRET,
    verifyUser: async token => world.sessions[token] ?? null,
    claimPage: async (id, mode) => {
      const alert = world.alert;
      if (!alert || alert.id !== id) return null;
      if (alert.lease_until !== null && alert.lease_until >= world.clock) return null;
      const deviceSetUp = world.subscriptions.some(s => world.recipients.includes(s.user_id));
      if (!isDue(alert, mode, world.clock, deviceSetUp)) return null;
      world.leases += 1;
      alert.lease_token = `lease-${world.leases}`;
      alert.lease_until = world.clock + LEASE_MS;
      if (mode === 'page') alert.page_attempts += 1;
      else if (mode === 'email') {
        alert.email_attempts += 1;
        alert.last_email_attempt_at = world.clock;
      } else {
        alert.reminder_attempts += 1;
        alert.last_reminder_attempt_at = world.clock;
      }
      return claimed(alert);
    },
    finishPage: async (id, token, write) => {
      const alert = world.alert;
      if (
        !alert ||
        alert.id !== id ||
        !alert.lease_token ||
        !timingSafeEqual(alert.lease_token, token)
      ) {
        record.lostWrites += 1;
        return false;
      }
      record.writes.push(write);
      alert.page_state = write.page_state ?? alert.page_state;
      alert.paged_at = alert.paged_at ?? write.paged_at ?? null;
      alert.reminded_at = alert.reminded_at ?? write.reminded_at ?? null;
      alert.page_detail = write.page_detail ?? alert.page_detail;
      alert.emailed_at = alert.emailed_at ?? write.emailed_at ?? null;
      alert.lease_token = null;
      alert.lease_until = null;
      return true;
    },
    listRecipients: async () => [...world.recipients],
    listSubscriptions: async userIds =>
      world.subscriptions.filter(s => userIds.includes(s.user_id)),
    deleteSubscriptions: async endpoints => {
      record.deleted.push(endpoints);
      world.subscriptions = world.subscriptions.filter(s => !endpoints.includes(s.endpoint));
    },
    showName: async id => world.shows[id] ?? null,
    insertTest: async userId => {
      const id = `test-${record.tests.length + 1}`;
      record.tests.push({ id, userId });
      return id;
    },
    saveTest: async (id, counts) => {
      const test = record.tests.find(t => t.id === id);
      if (test) Object.assign(test, counts);
    },
    send: async (subscription, payload, options) => {
      record.sends.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload), options });
      world.clock += world.sendMs;
      const failure = world.failures[subscription.endpoint];
      if (failure === 'network') throw new Error('socket hang up');
      if (typeof failure === 'number') {
        throw Object.assign(new Error(`push ${failure}`), { statusCode: failure });
      }
    },
    hashEndpoint: async url => `h:${url}`,
    siteUrl: 'https://myk9show.com',
    sendEmail: async email => {
      if (world.emailSend === 'no_key') return false;
      if (world.emailSend === 'refused') throw new Error('Alert fallback email failed (500)');
      record.emails.push(email);
      return true;
    },
    now: () => new Date(world.clock),
  };
  return { deps, record };
}

export function world(overrides: Partial<FakeWorld> = {}): FakeWorld {
  return {
    alert: urgentAlert(),
    recipients: ['admin-a'],
    subscriptions: [sub('admin-a', 'phone')],
    failures: {},
    shows: {},
    sessions: {},
    clock: NOW.getTime(),
    sendMs: 0,
    leases: 0,
    emailSend: 'ok',
    ...overrides,
  };
}
