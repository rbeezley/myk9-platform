import { describe, expect, it } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import { OFFLINE_RELEASE_REASON } from '@/features/results-tab/releaseClassRow';
import {
  focusedClassResultsBar,
  POST_QUESTION,
  type FocusedClassResultsGates,
} from './focusedClassResultsBar';

const GATES: FocusedClassResultsGates = {
  online: true,
  releasing: false,
  verifying: false,
  hiding: false,
  releaseBlockedReason: null,
  verifyBlockedReason: null,
  classRowSending: false,
  canPrintResults: true,
};

const row = (patch: Partial<ResultsClassRow>) =>
  fromPartial<ResultsClassRow>({
    id: 'c1',
    phase: 'ready-to-release',
    releasedAt: null,
    statusCompleted: true,
    resultsCanonical: 'canon',
    scoredCount: 4,
    expectedCount: 4,
    ...patch,
  });

describe('focusedClassResultsBar (MYK9-2693)', () => {
  it('asks the one question and posts and prints from a class ready to post', () => {
    expect(focusedClassResultsBar(row({}), GATES)).toEqual({
      question: POST_QUESTION,
      action: 'post-and-print',
      label: 'Post and print results',
      disabled: false,
      note: null,
    });
  });

  it('posts and prints from an unchecked, unposted class too: the post saves the check', () => {
    const bar = focusedClassResultsBar(row({ phase: 'needs-checking' }), GATES);
    expect(bar).toMatchObject({ action: 'post-and-print', question: POST_QUESTION });
    expect(bar.disabled).toBe(false);
  });

  it('holds the post back offline and says why', () => {
    const bar = focusedClassResultsBar(row({ phase: 'needs-checking' }), {
      ...GATES,
      online: false,
    });
    expect(bar).toMatchObject({ action: 'post-and-print', disabled: true });
    expect(bar.note).toBe(OFFLINE_RELEASE_REASON);
  });

  it('holds the post back while the release gate is closed, naming the reason', () => {
    const bar = focusedClassResultsBar(row({}), {
      ...GATES,
      releaseBlockedReason: 'Scores are still sending',
    });
    expect(bar).toMatchObject({ disabled: true, note: 'Scores are still sending' });
  });

  it('shows Posting… and stays disabled while a post is in flight', () => {
    expect(focusedClassResultsBar(row({}), { ...GATES, releasing: true })).toMatchObject({
      label: 'Posting…',
      disabled: true,
    });
  });

  it('asks to confirm, not post and print, when posted scores changed since the check', () => {
    const bar = focusedClassResultsBar(
      row({ phase: 'needs-checking', releasedAt: '2026-07-20T15:00:00Z' }),
      GATES
    );
    expect(bar).toMatchObject({ action: 'confirm', label: 'Confirm scores', question: null });
  });

  it('waits quietly while the class row is still saving a posted class', () => {
    const bar = focusedClassResultsBar(
      row({ phase: 'needs-checking', releasedAt: '2026-07-20T15:00:00Z' }),
      { ...GATES, classRowSending: true }
    );
    expect(bar.action).toBeNull();
    expect(bar.note).toMatch(/updates when the save finishes/);
  });

  it('offers no button until the class is marked complete', () => {
    const bar = focusedClassResultsBar(
      row({ phase: 'needs-checking', statusCompleted: false }),
      GATES
    );
    expect(bar.action).toBeNull();
  });

  it('records the coin flip first when there is a tie', () => {
    expect(focusedClassResultsBar(row({ phase: 'needs-coin-flip' }), GATES)).toMatchObject({
      action: 'coin-flip',
      label: 'Record coin flip',
      disabled: false,
    });
  });

  it.each(['released', 'needs-initials', 'done'] as const)(
    'only prints a posted class (%s): reprinting posts nothing',
    phase => {
      expect(
        focusedClassResultsBar(row({ phase, releasedAt: '2026-07-20T15:00:00Z' }), GATES)
      ).toMatchObject({ action: 'print', label: 'Print results', question: null });
    }
  );

  it('offers no print button when the results sheet cannot be opened', () => {
    const bar = focusedClassResultsBar(row({ phase: 'released' }), {
      ...GATES,
      canPrintResults: false,
    });
    expect(bar.action).toBeNull();
  });

  it.each(['release-unknown', 'not-started', 'in-ring', 'cancelled', 'no-dogs'] as const)(
    'offers no button for %s',
    phase => {
      const bar = focusedClassResultsBar(row({ phase, scoredCount: 2 }), GATES);
      expect(bar.action).toBeNull();
      expect(bar.note).toBeTruthy();
    }
  );
});
