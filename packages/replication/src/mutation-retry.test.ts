import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PendingMutation } from './types';
import { classifyMutationFailure } from './mutation-retry';
import { MAX_BACKOFF_MS, TimeoutError, withHttpStatus } from './mutation-utils';

function mutation(overrides: Partial<PendingMutation> = {}): PendingMutation {
  return {
    id: overrides.id ?? 'mut-1',
    tableName: overrides.tableName ?? 'entries',
    operation: overrides.operation ?? 'UPDATE',
    rowId: overrides.rowId ?? 'entry-1',
    data: overrides.data ?? { id: overrides.rowId ?? 'entry-1' },
    timestamp: overrides.timestamp ?? 1,
    retries: overrides.retries ?? 0,
    status: overrides.status ?? 'pending',
    error: overrides.error,
    failedAt: overrides.failedAt,
    nextRetryAt: overrides.nextRetryAt,
    ...(overrides.rpc && { rpc: overrides.rpc }),
  };
}

describe('classifyMutationFailure', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('increments retries and schedules nextRetryAt for retryable errors', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);

    const result = classifyMutationFailure({
      mutation: mutation({ retries: 0 }),
      error: { message: 'internal error', code: 'XX000' },
      maxRetries: 3,
      retryBackoffBase: 10,
      now: 1_000,
    });

    expect(result.message).toBe('internal error');
    expect(result.canRetry).toBe(true);
    expect(result.permanentlyFailed).toBe(false);
    expect(result.mutation).toMatchObject({
      retries: 1,
      status: 'pending',
      error: 'internal error',
      nextRetryAt: 1_010,
    });
    expect(result.mutation.failedAt).toBeUndefined();
  });

  it('marks retryable errors as failed when max retries are reached', () => {
    const result = classifyMutationFailure({
      mutation: mutation({ retries: 2 }),
      error: { message: 'internal error', code: 'XX000' },
      maxRetries: 3,
      retryBackoffBase: 10,
      now: 2_000,
    });

    expect(result.canRetry).toBe(true);
    expect(result.permanentlyFailed).toBe(true);
    expect(result.mutation).toMatchObject({
      retries: 3,
      status: 'failed',
      error: 'Max retries exceeded: internal error',
      failedAt: 2_000,
    });
    expect(result.mutation.nextRetryAt).toBeUndefined();
  });

  it('marks affirmatively-permanent errors as failed immediately', () => {
    const result = classifyMutationFailure({
      mutation: mutation({ retries: 0 }),
      // RLS / permission denials never succeed on retry → dead-letter at once.
      error: new Error('permission denied for table entries'),
      maxRetries: 3,
      retryBackoffBase: 10,
      now: 3_000,
    });

    expect(result.canRetry).toBe(false);
    expect(result.permanentlyFailed).toBe(true);
    expect(result.mutation).toMatchObject({
      retries: 1,
      status: 'failed',
      error: 'Non-retryable error: permission denied for table entries',
      failedAt: 3_000,
    });
    expect(result.mutation.nextRetryAt).toBeUndefined();
  });

  it('classifies a 42501 dead-letter as an authorization failure', () => {
    const result = classifyMutationFailure({
      mutation: mutation({ retries: 0 }),
      error: {
        code: '42501',
        message: 'not authorized to score this class',
      },
      maxRetries: 3,
      retryBackoffBase: 10,
      now: 3_500,
    });

    expect(result.mutation).toMatchObject({
      status: 'failed',
      failureKind: 'authorization',
    });
  });

  it('FAIL-OPEN: an ambiguous non-Error value is retried, not dead-lettered', () => {
    const result = classifyMutationFailure({
      mutation: mutation(),
      error: 'plain failure',
      maxRetries: 3,
      retryBackoffBase: 10,
      now: 4_000,
    });

    // Message is still stringified safely...
    expect(result.message).toBe('plain failure');
    // ...but an unrecognized error keeps its retry budget so no score is lost.
    expect(result.canRetry).toBe(true);
    expect(result.permanentlyFailed).toBe(false);
    expect(result.mutation.status).toBe('pending');
    expect(result.mutation.error).toBe('plain failure');
    expect(result.mutation.nextRetryAt).toBeGreaterThanOrEqual(4_000);
  });

  it.each([
    ['40001', 'could not serialize access due to concurrent update'],
    ['40P01', 'deadlock detected'],
  ])('retries transient PostgreSQL class-40 error %s', (code, message) => {
    const result = classifyMutationFailure({
      mutation: mutation(),
      error: { code, message },
      maxRetries: 3,
      retryBackoffBase: 10,
      now: 5_000,
    });

    expect(result.canRetry).toBe(true);
    expect(result.permanentlyFailed).toBe(false);
    expect(result.mutation.status).toBe('pending');
  });

  it.each([
    ['a plain error object', { message: 'boom', code: 'XX000' }, 'boom'],
    ['a TypeError from an aborted fetch', new TypeError('Failed to fetch'), 'Failed to fetch'],
    ['a bare string', 'plain text', 'plain text'],
    [
      'an object with no message',
      { code: 'XX000', details: 'deadlock detected' },
      'deadlock detected',
    ],
    ['an object with nothing readable', {}, 'Unknown error'],
  ])('records a readable message for %s, never [object Object]', (_label, error, expected) => {
    const result = classifyMutationFailure({
      mutation: mutation(),
      error,
      maxRetries: 1,
      retryBackoffBase: 10,
      now: 1_000,
    });

    expect(result.message).toBe(expected);
    expect(result.mutation.error).toContain(expected);
    expect(result.mutation.error).not.toContain('[object Object]');
  });

  describe('RPC-scoped permanent codes (MYK9-1327)', () => {
    const classify = (rpcName: string, code: string) =>
      classifyMutationFailure({
        mutation: mutation({ rpc: { name: rpcName, args: {} } }),
        error: { message: 'raised', code },
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 1_000,
      });

    it.each(['P0002', '22023'])('parks a set_class_judge on %s', code => {
      const result = classify('set_class_judge', code);
      expect(result.permanentlyFailed).toBe(true);
      expect(result.mutation).toMatchObject({ status: 'failed', failureKind: 'permanent' });
    });

    it('backs a ringside_update_entry off on P0002 instead of dead-lettering the score', () => {
      const result = classify('ringside_update_entry', 'P0002');
      expect(result.permanentlyFailed).toBe(false);
      expect(result.mutation.status).toBe('pending');
      expect(result.mutation.nextRetryAt).toBeGreaterThan(1_000);
    });

    it('backs a plain UPDATE off on 22023', () => {
      const result = classifyMutationFailure({
        mutation: mutation(),
        error: { message: 'bad', code: '22023' },
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 1_000,
      });
      expect(result.permanentlyFailed).toBe(false);
    });
  });

  describe('gateway 502/503/504 does not spend the retry budget (MYK9-1488)', () => {
    const OVERLOAD_MS = 60_000;
    const gateway = (httpStatus: number) => ({
      message: 'upstream unavailable',
      code: '',
      details: '',
      hint: '',
      httpStatus,
    });

    // Replays every retry across a 60 s overload with the probe saying "up" (uplinkDown false).
    function runOverload(m: PendingMutation, error: unknown): PendingMutation {
      let current = m;
      let now = 0;
      let attempts = 0;
      while (now < OVERLOAD_MS) {
        const result = classifyMutationFailure({
          mutation: current,
          error,
          maxRetries: 3,
          retryBackoffBase: 1_000,
          uplinkDown: false,
          now,
        });
        expect(result.permanentlyFailed).toBe(false);
        current = result.mutation;
        now = current.nextRetryAt!;
        attempts += 1;
      }
      expect(attempts).toBeGreaterThan(3);
      return current;
    }

    it.each([502, 503, 504])('stays pending through a 60 s overload of %i', status => {
      const survivor = runOverload(mutation(), gateway(status));
      expect(survivor.retries).toBe(0);
      expect(survivor.transportRetries).toBeGreaterThan(3);
    });

    // Codex round 2 on #3397: gateway bodies of any shape, including wording that reads like a
    // refusal, stay a retryable outage and spend no budget.
    it.each([
      ['a JSON string', 'upstream unavailable'],
      ['a JSON number', 503],
      ['a JSON boolean', true],
      ['"Forbidden" with an empty code', { message: 'Forbidden', code: '' }],
      ['"Unauthorized" as a string', 'Unauthorized'],
    ])('a 503 whose body is %s stays pending without spending the budget', (_n, body) => {
      const result = classifyMutationFailure({
        mutation: mutation({ retries: 2 }),
        error: withHttpStatus(body, 503),
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 0,
      });
      expect(result.permanentlyFailed).toBe(false);
      expect(result.mutation).toMatchObject({ retries: 2, status: 'pending' });
    });

    it('applies to a ringside_update_entry rpc and caps the backoff at MAX_BACKOFF_MS', () => {
      const result = classifyMutationFailure({
        mutation: mutation({
          rpc: { name: 'ringside_update_entry', args: {} },
          transportRetries: 500,
        }),
        error: gateway(503),
        maxRetries: 3,
        retryBackoffBase: 1_000,
        now: 0,
      });
      expect(result.mutation).toMatchObject({ retries: 0, status: 'pending' });
      expect(result.mutation.nextRetryAt).toBeLessThanOrEqual(MAX_BACKOFF_MS);
    });

    it.each([
      ['a coded 500', { message: 'internal', code: 'XX000', httpStatus: 500 }],
      ['429', { message: 'slow down', code: '429', httpStatus: 429 }],
      ['a status-less ambiguous error', { message: 'internal error', code: 'XX000' }],
    ])('still spends the budget on %s', (_n, error) => {
      const result = classifyMutationFailure({
        mutation: mutation(),
        error,
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 0,
      });
      expect(result.mutation).toMatchObject({ retries: 1, status: 'pending' });
      expect(result.mutation.transportRetries).toBeUndefined();
    });

    it.each([
      ['42501', { message: 'not authorized to score this class', code: '42501' }],
      ['23505', { message: 'duplicate key', code: '23505' }],
      ['23503', { message: 'fk violation', code: '23503' }],
      ['MK014', { message: 'entry under deleted class', code: 'MK014' }],
    ])('parks refusal %s at once even if the gateway status is 503', (_code, base) => {
      const result = classifyMutationFailure({
        mutation: mutation(),
        error: { ...base, httpStatus: 503 },
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 0,
      });
      expect(result.permanentlyFailed).toBe(true);
      expect(result.mutation.status).toBe('failed');
    });

    it.each([
      ['P0002', 'set_class_judge'],
      ['22023', 'set_class_judge'],
    ])('parks %s on %s at once', (code, rpcName) => {
      const result = classifyMutationFailure({
        mutation: mutation({ rpc: { name: rpcName, args: {} } }),
        error: { message: 'refused', code, httpStatus: 503 },
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 0,
      });
      expect(result.permanentlyFailed).toBe(true);
    });

    // Probe down, write path up: the probe only vouches for transport candidates. A write that
    // fails with any other error is classified by that error, never by the probe.
    it.each([
      ['a coded 500', { message: 'internal', code: 'XX000', httpStatus: 500 }],
      ['an ambiguous XX000', { message: 'internal error', code: 'XX000' }],
    ])('with the probe down, %s still spends the budget', (_n, error) => {
      const result = classifyMutationFailure({
        mutation: mutation({ retries: 2 }),
        error,
        maxRetries: 3,
        retryBackoffBase: 10,
        uplinkDown: true,
        now: 0,
      });
      expect(result.permanentlyFailed).toBe(true);
      expect(result.mutation).toMatchObject({ status: 'failed', failureKind: 'max-retries' });
    });

    it('with the probe down, a refusal still parks at once', () => {
      const result = classifyMutationFailure({
        mutation: mutation(),
        error: { message: 'not authorized', code: '42501' },
        maxRetries: 3,
        retryBackoffBase: 10,
        uplinkDown: true,
        now: 0,
      });
      expect(result.mutation).toMatchObject({ status: 'failed', failureKind: 'authorization' });
    });
  });

  describe('transport loss confirmed by the probe does not spend the retry budget (MYK9-1474)', () => {
    const OUTAGE_MS = 60_000;
    const transportErrors: Array<[string, () => unknown]> = [
      ['a fetch TypeError', () => new TypeError('Failed to fetch')],
      ['a TimeoutError', () => new TimeoutError('timed out', 15_000)],
      ['an AbortError', () => Object.assign(new Error('aborted'), { name: 'AbortError' })],
      [
        'the postgrest-js fetch failure object',
        () => ({ message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' }),
      ],
    ];
    const targets: Array<[string, Partial<PendingMutation>]> = [
      ['a score update', { tableName: 'entries', operation: 'UPDATE' }],
      [
        'a ringside_update_entry rpc',
        { rpc: { name: 'ringside_update_entry', args: {} }, operation: 'UPDATE' },
      ],
      [
        'a set_class_judge rpc',
        { rpc: { name: 'set_class_judge', args: {} }, operation: 'UPDATE' },
      ],
    ];

    // Replays every retry the queue would make across a 60 s outage, then the uplink returns.
    function runOutage(m: PendingMutation, makeError: () => unknown): PendingMutation {
      let current = m;
      let now = 0;
      let attempts = 0;
      while (now < OUTAGE_MS) {
        const result = classifyMutationFailure({
          mutation: current,
          error: makeError(),
          maxRetries: 3,
          retryBackoffBase: 1_000,
          uplinkDown: true,
          now,
        });
        expect(result.permanentlyFailed).toBe(false);
        expect(result.mutation.status).toBe('pending');
        current = result.mutation;
        now = current.nextRetryAt!;
        attempts += 1;
      }
      expect(attempts).toBeGreaterThan(3);
      return current;
    }

    describe.each(targets)('%s', (_label, overrides) => {
      it.each(transportErrors)('stays pending through a 60 s outage of %s', (_n, makeError) => {
        const survivor = runOutage(mutation(overrides), makeError);
        expect(survivor.retries).toBe(0);
        expect(survivor.transportRetries).toBeGreaterThan(3);
      });
    });

    it('parks a postgrest-shaped error that carries a real code at once', () => {
      const result = classifyMutationFailure({
        mutation: mutation(),
        error: { message: 'TypeError: x', details: '', hint: '', code: '42501' },
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 0,
      });
      expect(result.permanentlyFailed).toBe(true);
      expect(result.mutation).toMatchObject({ status: 'failed', failureKind: 'authorization' });
    });

    it('caps the transport backoff at MAX_BACKOFF_MS', () => {
      let current = mutation({ transportRetries: 500 });
      const result = classifyMutationFailure({
        mutation: current,
        error: new TypeError('Failed to fetch'),
        maxRetries: 3,
        retryBackoffBase: 1_000,
        uplinkDown: true,
        now: 0,
      });
      current = result.mutation;
      expect(current.nextRetryAt).toBeLessThanOrEqual(MAX_BACKOFF_MS);
    });

    it('treats a legacy row without transportRetries as zero', () => {
      const result = classifyMutationFailure({
        mutation: mutation({ retries: 1 }),
        error: new TypeError('Failed to fetch'),
        maxRetries: 3,
        retryBackoffBase: 10,
        uplinkDown: true,
        now: 0,
      });
      expect(result.mutation).toMatchObject({ retries: 1, transportRetries: 1, status: 'pending' });
    });

    it.each([
      ['42501', 'permission denied'],
      ['23505', 'duplicate key value'],
      ['MK014', 'entry under a deleted class'],
    ])('parks %s on the first failure', (code, message) => {
      const result = classifyMutationFailure({
        mutation: mutation(),
        error: { code, message },
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 0,
      });
      expect(result.permanentlyFailed).toBe(true);
      expect(result.mutation.status).toBe('failed');
    });

    it('still parks an ambiguous non-transport error (XX000) after maxRetries', () => {
      let current = mutation();
      for (let i = 0; i < 3; i += 1) {
        const result = classifyMutationFailure({
          mutation: current,
          error: { code: 'XX000', message: 'internal error' },
          maxRetries: 3,
          retryBackoffBase: 10,
          now: i,
        });
        current = result.mutation;
        expect(result.permanentlyFailed).toBe(i === 2);
      }
      expect(current).toMatchObject({ status: 'failed', failureKind: 'max-retries', retries: 3 });
    });

    const candidates: Array<[string, unknown]> = [
      ['a timeout', new TimeoutError('timed out', 15_000)],
      [
        'a postgrest-wrapped client bug',
        {
          message: 'TypeError: Cannot read properties of undefined',
          details: '',
          hint: '',
          code: '',
        },
      ],
      ['x.fetch is not a function', new TypeError('x.fetch is not a function')],
    ];

    it.each(candidates)('parks %s after maxRetries when the uplink is reachable', (_n, error) => {
      let current = mutation({ transportRetries: 4 });
      for (let i = 0; i < 3; i += 1) {
        const result = classifyMutationFailure({
          mutation: current,
          error,
          maxRetries: 3,
          retryBackoffBase: 10,
          uplinkDown: false,
          now: i,
        });
        expect(result.permanentlyFailed).toBe(i === 2);
        current = result.mutation;
      }
      expect(current).toMatchObject({ status: 'failed', failureKind: 'max-retries', retries: 3 });
      expect(current.transportRetries).toBeUndefined();
    });

    it('drops transportRetries once a failure spends the budget', () => {
      const result = classifyMutationFailure({
        mutation: mutation({ transportRetries: 7 }),
        error: { message: 'internal error', code: 'XX000' },
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 0,
      });
      expect(result.mutation.status).toBe('pending');
      expect(result.mutation.transportRetries).toBeUndefined();
    });

    it('spends the budget when no connectivity evidence is given', () => {
      const result = classifyMutationFailure({
        mutation: mutation(),
        error: new TypeError('Failed to fetch'),
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 0,
      });
      expect(result.mutation).toMatchObject({ retries: 1 });
      expect(result.mutation.transportRetries).toBeUndefined();
    });
  });

  describe('a temporary server answer keeps retrying and never parks (MYK9-2011)', () => {
    it.each([
      ['a statement timeout (57014)', { message: 'statement timeout', code: '57014' }],
      ['a deadlock (40P01)', { message: 'deadlock detected', code: '40P01' }],
      ['a plain 500', { message: 'internal', code: '', httpStatus: 500 }],
    ])('%s at the last retry stays pending and spends no budget', (_n, error) => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      const result = classifyMutationFailure({
        mutation: {
          ...mutation({
            retries: 2,
            rpc: { name: 'ringside_update_entry', fields: { is_scored: true } },
          }),
          transportRetries: 1,
        },
        error,
        maxRetries: 3,
        retryBackoffBase: 1_000,
        now: 10_000,
      });

      expect(result.permanentlyFailed).toBe(false);
      expect(result.mutation).toMatchObject({ status: 'pending', retries: 2, transportRetries: 2 });
      expect(result.mutation.failureKind).toBeUndefined();
      expect(result.mutation.nextRetryAt).toBe(12_000);
    });

    it('caps the backoff for a timeout that keeps coming back', () => {
      const result = classifyMutationFailure({
        mutation: { ...mutation(), transportRetries: 40 },
        error: { message: 'statement timeout', code: '57014' },
        maxRetries: 3,
        retryBackoffBase: 1_000,
        now: 0,
      });
      expect(result.mutation.status).toBe('pending');
      expect(result.mutation.nextRetryAt).toBeLessThanOrEqual(MAX_BACKOFF_MS);
    });

    // P0002 is never waited on forever: a score for an entry the server does not have refuses
    // after the normal budget and is listed with Try again.
    it.each([
      [
        'ringside_update_entry (a score)',
        { name: 'ringside_update_entry', fields: { is_scored: true } },
      ],
      ['ringside_update_class', { name: 'ringside_update_class', fields: { status: 'completed' } }],
      ['a plain table write', undefined],
    ])('P0002 on %s spends the normal budget and refuses', (_n, rpc) => {
      let current = mutation(rpc ? { rpc } : {});
      for (let i = 0; i < 3; i += 1) {
        const result = classifyMutationFailure({
          mutation: current,
          error: { message: 'Entry 123 not found', code: 'P0002' },
          maxRetries: 3,
          retryBackoffBase: 10,
          now: i,
        });
        expect(result.permanentlyFailed).toBe(i === 2);
        current = result.mutation;
      }
      expect(current).toMatchObject({ status: 'failed', failureKind: 'max-retries', retries: 3 });
    });

    it('still parks P0002 on set_class_judge at once', () => {
      const result = classifyMutationFailure({
        mutation: mutation({ rpc: { name: 'set_class_judge', args: {} } }),
        error: { message: 'class not found', code: 'P0002' },
        maxRetries: 3,
        retryBackoffBase: 10,
        now: 0,
      });
      expect(result.permanentlyFailed).toBe(true);
    });
  });

  describe('a score write that times out on the device keeps retrying (MYK9-3262)', () => {
    const score = { name: 'ringside_update_entry', fields: { is_scored: true } };

    it('never parks through ten 15 s timeouts with the uplink reachable', () => {
      let current = mutation({ rpc: score });
      for (let i = 0; i < 10; i += 1) {
        const result = classifyMutationFailure({
          mutation: current,
          error: new TimeoutError('timed out', 15_000),
          maxRetries: 3,
          retryBackoffBase: 10,
          uplinkDown: false,
          now: i,
        });
        expect(result.permanentlyFailed).toBe(false);
        current = result.mutation;
      }
      expect(current).toMatchObject({ status: 'pending', retries: 0, transportRetries: 10 });
      expect(current.failureKind).toBeUndefined();
    });

    it('caps the backoff at MAX_BACKOFF_MS', () => {
      const result = classifyMutationFailure({
        mutation: { ...mutation({ rpc: score }), transportRetries: 40 },
        error: new TimeoutError('timed out', 15_000),
        maxRetries: 3,
        retryBackoffBase: 1_000,
        uplinkDown: false,
        now: 0,
      });
      expect(result.mutation.nextRetryAt).toBeLessThanOrEqual(MAX_BACKOFF_MS);
    });

    it.each([
      ['ringside_update_class', { name: 'ringside_update_class', fields: { status: 'completed' } }],
      ['set_class_judge', { name: 'set_class_judge', args: {} }],
    ])('a timeout on %s still parks after maxRetries', (_n, rpc) => {
      let current = mutation({ rpc });
      for (let i = 0; i < 3; i += 1) {
        const result = classifyMutationFailure({
          mutation: current,
          error: new TimeoutError('timed out', 15_000),
          maxRetries: 3,
          retryBackoffBase: 10,
          uplinkDown: false,
          now: i,
        });
        expect(result.permanentlyFailed).toBe(i === 2);
        current = result.mutation;
      }
      expect(current).toMatchObject({ status: 'failed', failureKind: 'max-retries' });
    });

    it('a score write still parks on a non-timeout error after maxRetries', () => {
      let current = mutation({ rpc: score });
      for (let i = 0; i < 3; i += 1) {
        const result = classifyMutationFailure({
          mutation: current,
          error: new TypeError('x.fetch is not a function'),
          maxRetries: 3,
          retryBackoffBase: 10,
          uplinkDown: false,
          now: i,
        });
        expect(result.permanentlyFailed).toBe(i === 2);
        current = result.mutation;
      }
      expect(current).toMatchObject({ status: 'failed', failureKind: 'max-retries' });
    });
  });
});
