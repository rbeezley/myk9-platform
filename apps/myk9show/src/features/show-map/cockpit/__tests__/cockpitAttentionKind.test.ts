import { describe, expect, it } from 'vitest';
import { signalAttentionKind } from '../buildSecretaryCockpitSnapshot';
import type {
  ShowDeskPendingSignal,
  ShowDeskPendingSignalId,
  ShowDeskPendingSignalPriority,
} from '../../showDeskPendingSignals';

function signal(
  id: ShowDeskPendingSignalId,
  priority: ShowDeskPendingSignalPriority
): ShowDeskPendingSignal {
  return { id, priority, count: 1, label: id, href: null, scope: { kind: 'show', showId: 's' } };
}

// MYK9-2968: routine desk work is grey; anything urgent that is not routine stays red.
describe('signalAttentionKind', () => {
  it.each([
    ['entries-waiting-review', 'highest'],
    ['entries-waiting-checkin', 'high'],
    ['entries-payment-due', 'high'],
  ] as const)('keeps routine %s grey', (id, priority) => {
    expect(signalAttentionKind(signal(id, priority))).toBe('preparation');
  });

  it.each([
    ['classes-needing-signature', 'high'],
    ['class-changes-waiting', 'high'],
  ] as const)('keeps urgent %s a blocker', (id, priority) => {
    expect(signalAttentionKind(signal(id, priority))).toBe('blocker');
  });

  it('keeps a medium signal administrative', () => {
    expect(signalAttentionKind(signal('class-changes-waiting', 'medium'))).toBe('administrative');
  });
});
