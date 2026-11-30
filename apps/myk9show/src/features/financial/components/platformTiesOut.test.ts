import { describe, expect, it } from 'vitest';
import type { OperatorAlert } from '@/features/admin-system-health/operatorAlertsTypes';
import type { RefundRequest } from '@/features/admin-system-health/refundRequestsPresentation';
import type { RefundQueueState } from '@/features/admin-system-health/refundRequestNames';
import {
  alertsReadState,
  countMoneyAlerts,
  deriveTiesOut,
  uncheckedSentence,
  type TiesOutSource,
  type TiesOutSources,
} from './platformTiesOut';

function alert(overrides: Partial<OperatorAlert> = {}): OperatorAlert {
  return {
    id: 'a1',
    createdAt: '2026-11-27T10:00:00Z',
    source: 'stripe-webhook',
    severity: 'error',
    title: 'Refund could not be issued',
    detail: null,
    dedupeKey: null,
    resolvedAt: null,
    resolvedBy: null,
    ...overrides,
  };
}

const emptyQueue: RefundQueueState = { kind: 'ready', requests: [], stale: null };

function sources(overrides: Partial<TiesOutSources> = {}): TiesOutSources {
  return {
    reconciliation: { attentionCount: 0, missingFeeOrderCount: 0 },
    refundQueue: emptyQueue,
    alerts: [],
    ...overrides,
  };
}

describe('deriveTiesOut', () => {
  it('is all clear only when all four sources were read and are empty', () => {
    expect(deriveTiesOut(sources())).toEqual({ kind: 'all-clear' });
  });

  it('names each open source in its own line and withholds the all-clear', () => {
    const verdict = deriveTiesOut(
      sources({
        reconciliation: { attentionCount: 2, missingFeeOrderCount: 3 },
        refundQueue: {
          kind: 'ready',
          requests: [{ id: 'r1' } as RefundRequest],
          stale: null,
        },
        alerts: [alert()],
      })
    );
    expect(verdict).toEqual({
      kind: 'not-clear',
      open: [
        { source: 'reconciliation', text: '2 reconciliation items need attention.' },
        { source: 'fees', text: '3 orders are still missing a Stripe processing fee.' },
        { source: 'refunds', text: '1 refund is waiting in the refund queue.' },
        { source: 'alerts', text: '1 money alert is still open.' },
      ],
      unchecked: [],
    });
  });

  it.each([
    ['reconciliation', { reconciliation: { attentionCount: 1, missingFeeOrderCount: 0 } }],
    ['fees', { reconciliation: { attentionCount: 0, missingFeeOrderCount: 1 } }],
    [
      'refunds',
      {
        refundQueue: {
          kind: 'ready',
          requests: [{ id: 'r1' } as RefundRequest],
          stale: null,
        } as RefundQueueState,
      },
    ],
    ['alerts', { alerts: [alert()] }],
  ] as Array<[TiesOutSource, Partial<TiesOutSources>]>)(
    'one open %s source alone withholds the all-clear',
    (source, override) => {
      const verdict = deriveTiesOut(sources(override));
      expect(verdict.kind).toBe('not-clear');
      if (verdict.kind !== 'not-clear') return;
      expect(verdict.open.map(line => line.source)).toEqual([source]);
    }
  );

  it.each([
    ['the reconciliation figures', { reconciliation: null }],
    ['the refund queue', { refundQueue: { kind: 'loading' } as RefundQueueState }],
    ['the refund queue', { refundQueue: { kind: 'error' } as RefundQueueState }],
    ['the refund queue', { refundQueue: { kind: 'offline' } as RefundQueueState }],
    [
      'the refund queue',
      { refundQueue: { kind: 'ready', requests: [], stale: 'offline' } as RefundQueueState },
    ],
    [
      'the refund queue',
      { refundQueue: { kind: 'ready', requests: [], stale: 'error' } as RefundQueueState },
    ],
    ['money alerts', { alerts: null }],
  ] as Array<[string, Partial<TiesOutSources>]>)(
    'an unread source (%s) withholds the all-clear and is named',
    (name, override) => {
      const verdict = deriveTiesOut(sources(override));
      expect(verdict).toEqual({ kind: 'not-clear', open: [], unchecked: [name] });
    }
  );

  it('counts only unresolved alerts the dashboard files under money', () => {
    expect(
      countMoneyAlerts([
        alert({ id: 'm1' }),
        alert({ id: 'm2', resolvedAt: '2026-11-28T00:00:00Z' }),
        alert({ id: 's1', source: 'cron-health', title: 'Nightly snapshot late' }),
      ])
    ).toBe(1);
    expect(
      deriveTiesOut(sources({ alerts: [alert({ source: 'cron-health', title: 'Snapshot late' })] }))
    ).toEqual({ kind: 'all-clear' });
  });
});

describe('alertsReadState', () => {
  it('trusts only a finished, successful, online read', () => {
    expect(alertsReadState({ data: [], error: null, fetchStatus: 'idle' }, true)).toEqual([]);
    expect(alertsReadState({ data: undefined, error: null, fetchStatus: 'fetching' }, true)).toBe(
      null
    );
    expect(alertsReadState({ data: [], error: new Error('x'), fetchStatus: 'idle' }, true)).toBe(
      null
    );
    expect(alertsReadState({ data: [], error: null, fetchStatus: 'paused' }, true)).toBe(null);
    expect(alertsReadState({ data: [], error: null, fetchStatus: 'idle' }, false)).toBe(null);
  });
});

describe('uncheckedSentence', () => {
  it('lists every unchecked source in plain words', () => {
    expect(uncheckedSentence([])).toBeNull();
    expect(uncheckedSentence(['the refund queue', 'money alerts'])).toBe(
      'Could not check the refund queue and money alerts, so this is not an all-clear.'
    );
  });
});
