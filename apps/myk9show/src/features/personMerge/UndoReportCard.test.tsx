/**
 * MYK9-2886: after an undo, the person page lists what stayed with the kept record, read from
 * the merge's stored report, so a refresh or a later visit still shows it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { UndoReportCard } from './UndoReportCard';
import type { UndoReport } from './useUndoMerge';

const report = vi.hoisted(() => ({ value: null as UndoReport | null }));
vi.mock('./useUndoMerge', () => ({
  useUndoReportOf: () => ({ data: report.value }),
}));

beforeEach(() => {
  report.value = null;
});

describe('UndoReportCard', () => {
  it('shows nothing when no recent undo left anything to check', () => {
    render(<UndoReportCard personId="m1" personName="Kim Merged" />);
    expect(screen.queryByTestId('undo-report')).not.toBeInTheDocument();
  });

  it('lists what was changed and what was added after the merge, each named', () => {
    report.value = {
      mergeId: 'merge-1',
      keptName: 'Kim Kept',
      undoneAt: '2026-12-09T15:00:00Z',
      leftInPlace: [
        {
          table: 'dogs',
          column: 'owner_id',
          action: 'move',
          note: 'the row was changed since the merge',
          rowId: { id: 'd1' },
          label: 'Bolty',
        },
      ],
      addedSince: [
        {
          table: 'user_roles',
          column: 'user_id',
          rowId: { id: 'r1' },
          label: 'judge',
          createdAt: '2026-12-09T14:00:00Z',
        },
        {
          table: 'dogs',
          column: 'owner_id',
          rowId: { id: 'abcdef12-0000-0000-0000-000000000000' },
          label: null,
          createdAt: '2026-12-09T13:00:00Z',
        },
      ],
    };
    render(<UndoReportCard personId="m1" personName="Kim Merged" />);

    expect(screen.getByText(/The merge into Kim Kept was undone on/)).toBeInTheDocument();
    expect(
      screen.getByText('dogs "Bolty" (owner id): the row was changed since the merge')
    ).toBeInTheDocument();
    expect(screen.getByText('Added to Kim Kept after the merge')).toBeInTheDocument();
    expect(screen.getByText(/^user roles "judge" \(user id\), added /)).toBeInTheDocument();
    expect(screen.getByText(/^dogs #abcdef12 \(owner id\), added /)).toBeInTheDocument();
  });
});
