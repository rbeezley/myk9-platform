import { describe, expect, it } from 'vitest';
import { ACTION_ATTENTION_KIND, signalAttentionKind } from '../attentionKinds';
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

  it.each([['class-changes-waiting', 'high']] as const)(
    'keeps urgent %s a blocker',
    (id, priority) => {
      expect(signalAttentionKind(signal(id, priority))).toBe('blocker');
    }
  );

  // Owner, 2026-12-19: judge initials are show day work, never "Blocking the show".
  it('keeps judge initials out of the blockers', () => {
    expect(signalAttentionKind(signal('classes-needing-signature', 'high'))).toBe('closeout');
  });

  it('keeps a medium signal administrative', () => {
    expect(signalAttentionKind(signal('class-changes-waiting', 'medium'))).toBe('administrative');
  });
});

describe('ACTION_ATTENTION_KIND', () => {
  it("gives a class's judge-initials item the kind of the show-level signal it stands in for, never a blocker", () => {
    expect(ACTION_ATTENTION_KIND['collect-judge-signature']).toBe(
      signalAttentionKind(signal('classes-needing-signature', 'high'))
    );
    expect(ACTION_ATTENTION_KIND['collect-judge-signature']).not.toBe('blocker');
  });
});
