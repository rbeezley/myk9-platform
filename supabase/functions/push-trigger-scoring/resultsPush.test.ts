// @vitest-environment node
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  audienceRowsFromRpc,
  buildResultsPushPayload,
  groupResultsRecipients,
  parseLease,
  parseResultsPushPayload,
  runResultsPush,
  type ResultsPushDeps,
  type ResultsPushLease,
  type ScoredEntryAudienceRow,
} from './resultsPush';
import { sendResultsPushes, type PushSendOutcome } from './resultsPushSend.ts';
import { PUSH_SEND_DEADLINE_MS } from '../_shared/pushFanout.ts';

// MYK9-737: the push is class-level, and the pending row is marked sent only
// after the sends succeeded (the Codex P1: a sent claim written before
// delivery lost the push forever when the send failed).

const TARGET = { classId: 'class-1', className: 'Novice Interior' };

const TWO_EXHIBITORS: ScoredEntryAudienceRow[] = [
  { dog: { call_name: 'Rex', owner: { auth_user_id: 'u1' } }, handler: null },
  { dog: { call_name: 'Fido', owner: { auth_user_id: 'u2' } }, handler: null },
];

type Call =
  | ['begin', string]
  | ['send', string]
  | ['finish', string, string, 'sent' | 'error' | 'held', string[], string | null];

const DELIVERED: PushSendOutcome = { kind: 'delivered' };
const NO_SUBSCRIPTIONS: PushSendOutcome = { kind: 'no_subscriptions' };
const ALL_EXPIRED: PushSendOutcome = { kind: 'gone' };
const ALL_FAILED_TRANSIENT: PushSendOutcome = { kind: 'failed' };

/** A fake of the four IO edges that records every call, in order. */
function fakeDeps(opts: {
  lease?: ResultsPushLease;
  entries?: ScoredEntryAudienceRow[] | Error;
  responses?: Record<string, PushSendOutcome>;
  failFor?: string[];
  sendError?: Error;
}) {
  const calls: Call[] = [];
  const deps: ResultsPushDeps = {
    async begin(classId) {
      calls.push(['begin', classId]);
      return opts.lease ?? { outcome: 'leased', claimToken: 'tok-1', deliveredTo: [] };
    },
    async readScoredEntries() {
      if (opts.entries instanceof Error) throw opts.entries;
      return opts.entries ?? TWO_EXHIBITORS;
    },
    async sendPushes(messages) {
      for (const userId of messages.keys()) calls.push(['send', userId]);
      if (opts.sendError) throw opts.sendError;
      return new Map(
        [...messages.keys()].map(userId => [
          userId,
          opts.responses?.[userId] ??
            (opts.failFor?.includes(userId) ? ALL_FAILED_TRANSIENT : DELIVERED),
        ])
      );
    },
    async finish(classId, token, outcome, delivered, error) {
      calls.push(['finish', classId, token, outcome, delivered, error]);
    },
  };
  return { deps, calls };
}

describe('runResultsPush', () => {
  it('marks the class sent after every recipient was sent', async () => {
    const { deps, calls } = fakeDeps({});

    await expect(runResultsPush(deps, TARGET)).resolves.toEqual({
      status: 'push_sent',
      recipients: 2,
    });

    expect(calls).toEqual([
      ['begin', 'class-1'],
      ['send', 'u1'],
      ['send', 'u2'],
      ['finish', 'class-1', 'tok-1', 'sent', ['u1', 'u2'], null],
    ]);
  });

  it('leaves the class pending with last_error when the provider call fails, never marking it sent', async () => {
    const { deps, calls } = fakeDeps({ failFor: ['u2'] });

    await expect(runResultsPush(deps, TARGET)).resolves.toEqual({
      status: 'push_failed',
      failed: 1,
      recipients: 2,
      error: '1/2 recipients failed',
    });

    const finishes = calls.filter(call => call[0] === 'finish');
    expect(finishes).toEqual([
      ['finish', 'class-1', 'tok-1', 'error', ['u1'], '1/2 recipients failed'],
    ]);
  });

  it('records an error with nobody delivered when the batch itself throws', async () => {
    const { deps, calls } = fakeDeps({ sendError: new Error('subscription read failed') });

    const result = await runResultsPush(deps, TARGET);

    expect(result.status).toBe('push_failed');
    expect(calls.filter(call => call[0] === 'finish')).toEqual([
      ['finish', 'class-1', 'tok-1', 'error', [], 'send failed: subscription read failed'],
    ]);
  });

  it('records an audience-query failure as an error without sending', async () => {
    const { deps, calls } = fakeDeps({ entries: new Error('timeout') });

    const result = await runResultsPush(deps, TARGET);

    expect(result.status).toBe('push_failed');
    expect(calls).toEqual([
      ['begin', 'class-1'],
      ['finish', 'class-1', 'tok-1', 'error', [], 'audience resolution failed: timeout'],
    ]);
  });

  it('sends nothing when the class is already sent, failed, or leased by another post', async () => {
    const { deps, calls } = fakeDeps({ lease: { outcome: 'none' } });

    await expect(runResultsPush(deps, TARGET)).resolves.toEqual({ status: 'not_pending' });
    expect(calls).toEqual([['begin', 'class-1']]);
  });

  it('sends nothing when the class is held again (begin deleted the row)', async () => {
    const { deps, calls } = fakeDeps({ lease: { outcome: 'held' } });

    await expect(runResultsPush(deps, TARGET)).resolves.toEqual({ status: 'results_held' });
    expect(calls).toEqual([['begin', 'class-1']]);
  });

  it('marks the class sent when it has results but no one with an account to tell', async () => {
    const { deps, calls } = fakeDeps({
      entries: [{ dog: { call_name: 'Rex', owner: { auth_user_id: null } }, handler: null }],
    });

    await expect(runResultsPush(deps, TARGET)).resolves.toEqual({ status: 'no_users_to_notify' });
    expect(calls).toEqual([
      ['begin', 'class-1'],
      ['finish', 'class-1', 'tok-1', 'sent', [], null],
    ]);
  });

  // Codex round 2: a class released before any dog was scored must not spend
  // its one push on nothing. SQL keeps such a class from being due; if the
  // results vanish, or (Codex round 4) the class is un-released or its
  // visibility tightened, between the lease and the audience read, the
  // audience RPC returns no rows and the row is held (deleted) so the sweep
  // re-queues it, never marked sent.
  it('holds, never sends, when there is no announceable result at read time', async () => {
    const { deps, calls } = fakeDeps({ entries: [] });

    await expect(runResultsPush(deps, TARGET)).resolves.toEqual({ status: 'results_held' });
    expect(calls).toEqual([
      ['begin', 'class-1'],
      ['finish', 'class-1', 'tok-1', 'held', [], null],
    ]);
  });

  it('on a retry, skips recipients already reached and sends only to the rest', async () => {
    const { deps, calls } = fakeDeps({
      lease: { outcome: 'leased', claimToken: 'tok-2', deliveredTo: ['u1'] },
    });

    await expect(runResultsPush(deps, TARGET)).resolves.toEqual({
      status: 'push_sent',
      recipients: 1,
    });
    expect(calls).toEqual([
      ['begin', 'class-1'],
      ['send', 'u2'],
      ['finish', 'class-1', 'tok-2', 'sent', ['u2'], null],
    ]);
  });

  it('marks sent without sending when a retry finds everyone already reached', async () => {
    const { deps, calls } = fakeDeps({
      lease: { outcome: 'leased', claimToken: 'tok-3', deliveredTo: ['u1', 'u2'] },
    });

    await expect(runResultsPush(deps, TARGET)).resolves.toEqual({
      status: 'push_sent',
      recipients: 0,
    });
    expect(calls).toEqual([
      ['begin', 'class-1'],
      ['finish', 'class-1', 'tok-3', 'sent', [], null],
    ]);
  });
});

describe('runResultsPush per-person outcomes (Codex P1, round 1)', () => {
  it('does not count a person whose every subscription failed transiently as delivered', async () => {
    const { deps, calls } = fakeDeps({ responses: { u2: ALL_FAILED_TRANSIENT } });

    const result = await runResultsPush(deps, TARGET);

    expect(result.status).toBe('push_failed');
    expect(calls.filter(call => call[0] === 'finish')).toEqual([
      ['finish', 'class-1', 'tok-1', 'error', ['u1'], '1/2 recipients failed'],
    ]);
  });

  it('treats a user whose every subscription expired as done, noting it, so the class is sent', async () => {
    const { deps, calls } = fakeDeps({ responses: { u2: ALL_EXPIRED } });

    await expect(runResultsPush(deps, TARGET)).resolves.toEqual({
      status: 'push_sent',
      recipients: 2,
    });
    expect(calls.filter(call => call[0] === 'finish')).toEqual([
      [
        'finish',
        'class-1',
        'tok-1',
        'sent',
        ['u1', 'u2'],
        '1 recipient has only expired subscriptions',
      ],
    ]);
  });

  it('keeps the expired note alongside a transient failure', async () => {
    const { deps, calls } = fakeDeps({
      responses: { u1: ALL_EXPIRED, u2: ALL_FAILED_TRANSIENT },
    });

    await runResultsPush(deps, TARGET);

    expect(calls.filter(call => call[0] === 'finish')).toEqual([
      [
        'finish',
        'class-1',
        'tok-1',
        'error',
        ['u1'],
        '1/2 recipients failed; 1 recipient has only expired subscriptions',
      ],
    ]);
  });

  it('treats a user with no subscriptions as done', async () => {
    const { deps, calls } = fakeDeps({ responses: { u1: NO_SUBSCRIPTIONS } });

    await runResultsPush(deps, TARGET);

    expect(calls.filter(call => call[0] === 'finish')).toEqual([
      ['finish', 'class-1', 'tok-1', 'sent', ['u1', 'u2'], null],
    ]);
  });
});

describe('audienceRowsFromRpc (class_results_push_audience rows)', () => {
  it('maps the flat RPC row to the grouping input, keeping rows with no account', () => {
    const rows = audienceRowsFromRpc([
      {
        dog_call_name: 'Rex',
        owner_auth_user_id: 'u1',
        co_owner_auth_user_id: null,
        handler_auth_user_id: 'u2',
      },
      {
        dog_call_name: null,
        owner_auth_user_id: null,
        co_owner_auth_user_id: null,
        handler_auth_user_id: null,
      },
      null,
    ]);

    expect(rows).toHaveLength(2);
    expect(Object.fromEntries(groupResultsRecipients(rows))).toEqual({
      u1: ['Rex'],
      u2: ['Rex'],
    });
  });

  it.each([[null], [{}], ['x']])('is empty for a non-array: %j', rows => {
    expect(audienceRowsFromRpc(rows)).toEqual([]);
  });
});

/** 'slow' is accepted, but only after the batch's send deadline has passed. */
type Sends = Record<string, 'ok' | 'slow' | 'gone' | 'error'>;

/** Real batch path over a fake push_subscriptions table and push service. */
async function outcomesFor(devices: Record<string, Sends>, readError?: string) {
  const rows = Object.entries(devices).flatMap(([userId, sends]) =>
    Object.keys(sends).map(device => ({
      user_id: userId,
      endpoint: `https://fcm.googleapis.com/fcm/send/${userId}/${device}`,
      p256dh: 'p256dh',
      auth: 'auth',
    }))
  );
  const reads: string[][] = [];
  const deletes: string[][] = [];
  const sentBodies: string[] = [];
  let clock = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const supabase = {
    from: () => ({
      select: () => ({
        in: (_column: string, ids: string[]) => {
          reads.push(ids);
          return Promise.resolve(
            readError
              ? { data: null, error: { message: readError } }
              : { data: rows.filter(row => ids.includes(row.user_id)), error: null }
          );
        },
      }),
      delete: () => ({
        in: (_column: string, endpoints: string[]) => {
          deletes.push(endpoints);
          return Promise.resolve({ error: null });
        },
      }),
    }),
  } as unknown as SupabaseClient;
  const webpush = {
    async sendNotification({ endpoint }: { endpoint: string }, body: string) {
      const [userId, device] = endpoint.split('/').slice(-2) as [string, string];
      const behaviour = devices[userId]?.[device];
      if (behaviour === 'gone') throw Object.assign(new Error('gone'), { statusCode: 410 });
      if (behaviour === 'error') throw new Error('socket hang up');
      if (behaviour === 'slow') clock += PUSH_SEND_DEADLINE_MS;
      sentBodies.push(body);
    },
  };
  const messages = new Map(
    Object.keys(devices).map(userId => [userId, buildResultsPushPayload([userId], 'Interior')])
  );
  const outcomes = await sendResultsPushes(webpush, supabase, messages);
  return { outcomes: Object.fromEntries(outcomes), reads, deletes, sentBodies };
}

describe('sendResultsPushes (MYK9-3461)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads every recipient in one query and sends each their own payload', async () => {
    const { reads, sentBodies } = await outcomesFor({ u1: { a: 'ok' }, u2: { a: 'ok' } });

    expect(reads).toEqual([['u1', 'u2']]);
    expect(sentBodies.map(body => JSON.parse(body).body).sort()).toEqual([
      'u1 — Interior',
      'u2 — Interior',
    ]);
  });

  // Owner decision (Richard, 2026-09-25, Codex round 6): delivery is per
  // person, so one accepted device is enough; per-device retry is MYK9-777.
  it.each<[string, Sends, PushSendOutcome['kind']]>([
    ['one subscription accepted', { a: 'ok' }, 'delivered'],
    ['one accepted, one transient (MYK9-777)', { a: 'ok', b: 'error' }, 'delivered'],
    ['one accepted, one expired', { a: 'ok', b: 'gone' }, 'delivered'],
    ['no subscriptions', {}, 'no_subscriptions'],
    ['every subscription expired', { a: 'gone', b: 'gone' }, 'gone'],
    ['one expired, one transient', { a: 'gone', b: 'error' }, 'failed'],
    ['all transient', { a: 'error' }, 'failed'],
  ])('%s', async (_label, sends, kind) => {
    const { outcomes } = await outcomesFor({ u1: sends });

    expect(outcomes).toEqual({ u1: { kind } });
  });

  it('keeps a person the deadline cut off retryable, and one already reached done', async () => {
    const { outcomes, sentBodies } = await outcomesFor({
      u1: { a: 'slow', b: 'ok' },
      u2: { a: 'ok' },
    });

    expect(sentBodies).toHaveLength(1);
    expect(outcomes).toEqual({ u1: { kind: 'delivered' }, u2: { kind: 'failed' } });
  });

  it('deletes the expired subscriptions', async () => {
    const { deletes } = await outcomesFor({ u1: { a: 'gone', b: 'ok' } });

    expect(deletes).toEqual([['https://fcm.googleapis.com/fcm/send/u1/a']]);
  });

  it('throws when the subscription read fails, so nobody is marked reached', async () => {
    await expect(outcomesFor({ u1: { a: 'ok' } }, 'timeout')).rejects.toThrow();
  });
});

describe('parseLease (begin_class_results_push rows)', () => {
  it('reads a lease', () => {
    expect(parseLease([{ outcome: 'leased', claim_token: 'tok', delivered_to: ['u1'] }])).toEqual({
      outcome: 'leased',
      claimToken: 'tok',
      deliveredTo: ['u1'],
    });
  });

  it('reads held', () => {
    expect(parseLease([{ outcome: 'held', claim_token: null, delivered_to: null }])).toEqual({
      outcome: 'held',
    });
  });

  it.each([[null], [[]], [{}], [[{ outcome: 'leased' }]], [[{ outcome: 'x', claim_token: 't' }]]])(
    'sends nothing on an unexpected RPC shape: %j',
    rows => {
      expect(parseLease(rows)).toEqual({ outcome: 'none' });
    }
  );
});

describe('parseResultsPushPayload', () => {
  it('reads the class id and name the classes trigger sends', () => {
    expect(
      parseResultsPushPayload({
        type: 'UPDATE',
        table: 'classes',
        record: { id: 'class-1', name: 'Novice Interior' },
      })
    ).toEqual({ classId: 'class-1', className: 'Novice Interior' });
  });

  it.each([
    [{ type: 'UPDATE', table: 'entries', record: { id: 'entry-1' } }],
    [{ type: 'UPDATE', table: 'classes', record: {} }],
    [{}],
    [null],
  ])('rejects anything that is not a class payload: %j', payload => {
    expect(parseResultsPushPayload(payload)).toBeNull();
  });
});

describe('groupResultsRecipients', () => {
  it('notifies each exhibitor once per class, naming all of their scored dogs', () => {
    const recipients = groupResultsRecipients([
      {
        dog: {
          call_name: 'Rex',
          owner: { auth_user_id: 'owner-1' },
          co_owner: { auth_user_id: 'co-1' },
        },
        handler: { auth_user_id: 'owner-1' },
      },
      {
        dog: { call_name: 'Fido', owner: { auth_user_id: 'owner-1' }, co_owner: null },
        handler: { auth_user_id: 'handler-2' },
      },
      { dog: { call_name: 'Ghost', owner: { auth_user_id: null }, co_owner: null }, handler: null },
    ]);

    expect(Object.fromEntries(recipients)).toEqual({
      'owner-1': ['Rex', 'Fido'],
      'co-1': ['Rex'],
      'handler-2': ['Fido'],
    });
  });

  it('falls back to "Your dog" and never lists a dog twice for one person', () => {
    const recipients = groupResultsRecipients([
      { dog: { call_name: null, owner: { auth_user_id: 'u1' } }, handler: { auth_user_id: 'u1' } },
    ]);

    expect(recipients.get('u1')).toEqual(['Your dog']);
  });
});

describe('buildResultsPushPayload', () => {
  it('names the dogs and the class', () => {
    expect(buildResultsPushPayload(['Rex', 'Fido'], 'Novice Interior')).toEqual({
      type: 'results_posted',
      title: 'Results Posted',
      body: 'Rex, Fido — Novice Interior',
      priority: 'normal',
    });
  });

  it('falls back to "a class" when the class has no name', () => {
    expect(buildResultsPushPayload(['Rex'], null).body).toBe('Rex — a class');
  });
});
