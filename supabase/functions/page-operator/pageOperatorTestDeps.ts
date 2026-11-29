// Test-only in-memory PageOperatorDeps for pageOperator.test.ts (MYK9-2402).

import type { AlertPatch, PageOperatorDeps, Subscription, UrgentAlert } from './pageOperator.ts';

export const SECRET = 'push-webhook-secret';
export const SERVER_AUTH = `Bearer ${SECRET}`;
export const NOW = new Date('2026-11-29T12:00:00.000Z');

export function sub(user: string, device: string): Subscription {
  return {
    user_id: user,
    endpoint: `https://push.example/${user}/${device}`,
    p256dh: 'p',
    auth: 'a',
  };
}

export function urgentAlert(overrides: Partial<UrgentAlert> = {}): UrgentAlert {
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
    resolved_at: null,
    ...overrides,
  };
}

export interface FakeWorld {
  alert: UrgentAlert | null;
  recipients: string[];
  subscriptions: Subscription[];
  /** endpoint -> the statusCode web-push rejects with; 'network' rejects with no status. */
  failures: Record<string, number | 'network'>;
  shows: Record<string, string>;
  sessions: Record<string, string>;
  claimFails?: boolean;
}

export interface FakeRecord {
  sends: Array<{ endpoint: string; payload: Record<string, unknown> }>;
  patches: AlertPatch[];
  deleted: string[][];
  tests: Array<{ id: string; userId: string; accepted?: number; failed?: number }>;
  claims: number;
}

export function fakeDeps(world: FakeWorld): { deps: PageOperatorDeps; record: FakeRecord } {
  const record: FakeRecord = { sends: [], patches: [], deleted: [], tests: [], claims: 0 };
  const deps: PageOperatorDeps = {
    webhookSecret: SECRET,
    verifyUser: async token => world.sessions[token] ?? null,
    loadAlert: async id => (world.alert && world.alert.id === id ? { ...world.alert } : null),
    claimAttempt: async (_id, expected) => {
      record.claims += 1;
      if (world.claimFails || !world.alert || world.alert.page_attempts !== expected) return false;
      world.alert.page_attempts = expected + 1;
      return true;
    },
    claimReminder: async (_id, at) => {
      record.claims += 1;
      if (!world.alert || world.alert.reminded_at || world.alert.resolved_at) return false;
      world.alert.reminded_at = at;
      return true;
    },
    saveAlert: async (_id, patch) => {
      record.patches.push(patch);
      if (world.alert) {
        world.alert = {
          ...world.alert,
          ...(patch.page_state ? { page_state: patch.page_state } : {}),
          ...(patch.paged_at ? { paged_at: patch.paged_at } : {}),
          page_detail: patch.page_detail,
        };
      }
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
    send: async (subscription, payload) => {
      record.sends.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) });
      const failure = world.failures[subscription.endpoint];
      if (failure === 'network') throw new Error('socket hang up');
      if (typeof failure === 'number') {
        throw Object.assign(new Error(`push ${failure}`), { statusCode: failure });
      }
    },
    hashEndpoint: async endpoint => `h:${endpoint}`,
    now: () => NOW,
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
    ...overrides,
  };
}
