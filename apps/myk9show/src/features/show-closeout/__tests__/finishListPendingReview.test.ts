import { fromAny } from '@total-typescript/shoehorn';
import { describe, expect, it } from 'vitest';

import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import { buildCloseoutReadiness } from '@/features/show-workbench/showCloseOutShow';
import { summarizeCloseoutStatus } from '@/features/show-workbench/showCloseoutStatus';
import { buildFinishList } from '../finishList';
import { calculateResultsRowsLeft } from '../fromResultsRows';

// MYK9-2752 (findings 69 and 71): two online entries wait for review. Show Desk says "Review 2
// entries"; the Finish list and the close step must say the same, and link to the same entries.
function classRow(overrides: Partial<ResultsClassRow> = {}): ResultsClassRow {
  return fromAny<ResultsClassRow, unknown>({
    id: 'c1',
    trialId: 't1',
    phase: 'in-ring',
    expectedCount: 4,
    scoredCount: 1,
    statusCompleted: false,
    pendingEntryCount: 2,
    ...overrides,
  });
}

function finishItems(rows: ResultsClassRow[]) {
  const left = calculateResultsRowsLeft(rows, [{ id: 't1', registry_id: 'AKC' }], {
    submissions: null,
  });
  return buildFinishList('show-1', left);
}

describe('Finish the show: entries waiting for review', () => {
  it('lists the entries, in entries, linked to the queue Show Desk opens', () => {
    const item = finishItems([classRow()]).find(candidate => candidate.key === 'pending-review');
    expect(item).toMatchObject({
      state: 'open',
      label: '2 entries waiting for review',
      href: getEntryManagementHref({ showId: 'show-1', attention: 'pending', mode: 'review' }),
      opensClassList: false,
    });
  });

  it('counts the entries across classes, and says "1 entry" for one', () => {
    const items = finishItems([
      classRow({ pendingEntryCount: 1 }),
      classRow({ id: 'c2', pendingEntryCount: 3 }),
    ]);
    expect(items.find(item => item.key === 'pending-review')?.label).toBe(
      '4 entries waiting for review'
    );
    expect(
      finishItems([classRow({ pendingEntryCount: 1 })]).find(item => item.key === 'pending-review')
        ?.label
    ).toBe('1 entry waiting for review');
  });

  it('is not listed when nothing waits, or the class is finished or cancelled', () => {
    for (const row of [
      classRow({ pendingEntryCount: 0 }),
      classRow({ statusCompleted: true }),
      classRow({ phase: 'cancelled' }),
    ]) {
      expect(finishItems([row]).some(item => item.key === 'pending-review')).toBe(false);
    }
  });

  it('matches the close step concern for the same classes', () => {
    const readiness = buildCloseoutReadiness({
      classes: [
        {
          id: 'c1',
          trialId: 't1',
          status: 'in_progress',
          entryCount: 4,
          scoredCount: 1,
          pendingCount: 2,
        },
      ],
      entries: [],
      incidents: { reportableCount: 0, urgentCount: 0 },
      submissions: [{ status: 'submitted' }],
    });
    expect(readiness.concerns).toContain('2 entries are waiting for review.');
  });
});

describe('the close step summary chip', () => {
  const base = {
    reconNeedsReview: true,
    removals: { pulled: 1, withdrawn: 0, removed: 2, absent: 0 },
    refundReviewCount: 0,
    hasEntries: true,
    incidents: { state: 'ready', reportableCount: 0 },
  } as const;

  it('says the entries waiting for review, and never calls a refund count "review"', () => {
    const { label } = summarizeCloseoutStatus({ ...base, waitingReviewCount: 2 });
    expect(label).toBe(
      '2 waiting for review · 1 pulled, 2 removed by the secretary · 0 refund review'
    );
  });
});
