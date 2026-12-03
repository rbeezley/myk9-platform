import { describe, expect, it } from 'vitest';

import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import { computeShowDeskPendingSignals } from '@/features/show-map/showDeskPendingSignals';
import type { ShowMapTree } from '@/features/show-map/showMapTypes';
import { buildCloseoutReadiness } from '@/features/show-workbench/showCloseOutShow';
import { summarizeCloseoutStatus } from '@/features/show-workbench/showCloseoutStatus';
import { countRawEntryManagementPendingBucket } from '@/utils/entryCountSelectors';
import { fromAny } from '@total-typescript/shoehorn';
import { buildFinishList } from '../finishList';
import { calculateResultsRowsLeft } from '../fromResultsRows';

// MYK9-2752 (findings 69 and 71): entries wait for review. Show Desk says "Review N entries"; the
// Finish list and the close step say the same N, from the same rule, and link to the same queue.
function classRow(overrides: Partial<ResultsClassRow> = {}): ResultsClassRow {
  return fromAny<ResultsClassRow, unknown>({
    id: 'c1',
    trialId: 't1',
    phase: 'in-ring',
    expectedCount: 4,
    scoredCount: 1,
    statusCompleted: false,
    ...overrides,
  });
}

function pendingEntries(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `e${index}`,
    entry_status: 'submitted',
    class_id: 'c1',
  }));
}

function finishItems(
  rows: ResultsClassRow[],
  entries: readonly { entry_status?: string | null }[] = []
) {
  const left = calculateResultsRowsLeft(rows, [{ id: 't1', registry_id: 'AKC' }], {
    submissions: null,
    entries,
  });
  return buildFinishList('show-1', left);
}

function pendingLine(items: ReturnType<typeof finishItems>) {
  return items.find(item => item.key === 'pending-review');
}

describe('Finish the show: entries waiting for review', () => {
  it('lists the entries, in entries, linked to the queue Show Desk opens', () => {
    expect(pendingLine(finishItems([classRow()], pendingEntries(2)))).toMatchObject({
      state: 'open',
      label: '2 entries waiting for review',
      href: getEntryManagementHref({ showId: 'show-1', attention: 'pending', mode: 'review' }),
      opensClassList: false,
    });
  });

  it('says "1 entry" for one, and is not listed when nothing waits', () => {
    expect(pendingLine(finishItems([classRow()], pendingEntries(1)))?.label).toBe(
      '1 entry waiting for review'
    );
    expect(pendingLine(finishItems([classRow()], [{ entry_status: 'confirmed' }]))).toBeUndefined();
  });

  it('says unknown, not absent, when the entries could not be read', () => {
    const left = calculateResultsRowsLeft([classRow()], [{ id: 't1', registry_id: 'AKC' }], {
      submissions: null,
      entries: [],
      entriesReadable: false,
    });
    expect(pendingLine(buildFinishList('show-1', left))).toMatchObject({
      state: 'unknown',
      href: null,
      label: 'Entries waiting for review: the entries could not be refreshed',
    });
  });

  it('matches the close step concern for the same entries', () => {
    const readiness = buildCloseoutReadiness({
      classes: [{ id: 'c1', trialId: 't1', status: 'in_progress', entryCount: 4, scoredCount: 1 }],
      entries: pendingEntries(2),
      incidents: { reportableCount: 0, urgentCount: 0 },
      submissions: [{ status: 'submitted' }],
    });
    expect(readiness.concerns).toContain('2 entries are waiting for review.');
  });
});

describe('one rule for entries waiting for review', () => {
  // A paid entry in a completed class, one in a cancelled class, one with no class, one in a
  // deleted class, and an accepted one that never counts. Show Desk counts every pending-bucket
  // entry, whatever its class, so every surface must.
  const entries = [
    { id: 'a', entry_status: 'submitted', class_id: 'open' },
    { id: 'b', entry_status: 'paid', class_id: 'completed' },
    { id: 'c', entry_status: 'paid', class_id: 'cancelled' },
    { id: 'd', entry_status: 'promotion-expired', class_id: null },
    { id: 'e', entry_status: 'submitted', class_id: 'deleted' },
    { id: 'f', entry_status: 'confirmed', class_id: 'open' },
  ];
  const tree: ShowMapTree = { nodesById: {}, rootIds: [] } as unknown as ShowMapTree;

  it('gives Show Desk, its chip, the Finish line and the close step one number', () => {
    const deskCount = countRawEntryManagementPendingBucket(entries);
    expect(deskCount).toBe(5);

    const chip = computeShowDeskPendingSignals({ showId: 'show-1', tree, entries }).find(
      signal => signal.id === 'entries-waiting-review'
    );
    expect(chip?.count).toBe(deskCount);
    expect(chip?.label).toBe('Review 5 entries');

    const rows = [
      classRow({ id: 'open' }),
      classRow({ id: 'completed', statusCompleted: true }),
      classRow({ id: 'cancelled', phase: 'cancelled' }),
    ];
    expect(pendingLine(finishItems(rows, entries))).toMatchObject({
      label: `${deskCount} entries waiting for review`,
      href: chip?.href,
    });

    const readiness = buildCloseoutReadiness({
      classes: [
        { id: 'open', trialId: 't1', status: 'in_progress', entryCount: 4, scoredCount: 4 },
        { id: 'completed', trialId: 't1', status: 'completed', entryCount: 4, scoredCount: 4 },
        { id: 'cancelled', trialId: 't1', status: 'cancelled', entryCount: 0, scoredCount: 0 },
      ],
      entries,
      incidents: { reportableCount: 0, urgentCount: 0 },
      submissions: [{ status: 'submitted' }],
    });
    expect(readiness.concerns).toContain(`${deskCount} entries are waiting for review.`);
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
