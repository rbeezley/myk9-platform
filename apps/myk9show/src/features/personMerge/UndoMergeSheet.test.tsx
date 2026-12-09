/**
 * MYK9-2886: the undo sheet says what the record was merged into, asks why, undoes, says how
 * many items stayed with the kept record and closes; the page's report card lists them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { UndoMergeSheet } from './UndoMergeSheet';
import { addedSinceLine, leftInPlaceLine } from './undoMergeLines';
import type { UndoMergeResult } from './useUndoMerge';

const mutate = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('./useUndoMerge', () => ({
  useUndoMerge: () => ({ mutate, reset: vi.fn(), isPending: false, isError: false, error: null }),
}));

const merge = {
  id: 'merge-1',
  keptPersonId: 'k1',
  keptName: 'Kim Kept',
  mergedAt: '2026-12-08T12:00:00Z',
  reason: 'Support ticket 12',
};

beforeEach(() => {
  mutate.mockReset();
  toast.success.mockReset();
  toast.warning.mockReset();
});

describe('UndoMergeSheet', () => {
  it('undoes with the typed reason, says how many stayed, and closes', async () => {
    const done: UndoMergeResult = {
      mergeId: 'merge-1',
      mergedPersonId: 'm1',
      restored: 9,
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
          table: 'dogs',
          column: 'owner_id',
          rowId: { id: 'abcdef12-0000-0000-0000-000000000000' },
          label: null,
          createdAt: '2026-12-09T15:00:00Z',
        },
      ],
      signInRestored: true,
    };
    mutate.mockImplementation((_input, options: { onSuccess: (r: UndoMergeResult) => void }) =>
      options.onSuccess(done)
    );
    const onOpenChange = vi.fn();
    render(
      <UndoMergeSheet open onOpenChange={onOpenChange} merge={merge} personName="Kim Merged" />
    );

    expect(screen.getByText(/Kim Merged was merged into Kim Kept/)).toBeInTheDocument();
    expect(screen.getByText('Support ticket 12')).toBeInTheDocument();
    const undo = screen.getByRole('button', { name: 'Undo merge' });
    expect(undo).toBeDisabled();

    await userEvent.type(screen.getByLabelText(/why are you undoing/i), '  Two people ');
    await userEvent.click(undo);

    expect(mutate).toHaveBeenCalledWith(
      { mergeId: 'merge-1', reason: 'Two people' },
      expect.anything()
    );
    expect(toast.warning).toHaveBeenCalledWith(
      'Kim Merged is a separate record again. 2 item(s) stayed with Kim Kept; they are listed on this page.'
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('names a sign-in plainly in the left-in-place list', () => {
    expect(
      leftInPlaceLine({
        table: 'auth.users',
        column: 'banned_until',
        action: 'sign_in',
        note: null,
      })
    ).toBe('sign-in (banned until): changed since the merge');
  });

  it('tells two unnamed rows apart by their short id', () => {
    const line = (id: string) =>
      addedSinceLine({
        table: 'entries',
        column: 'handler_id',
        rowId: { id },
        label: null,
        createdAt: '2026-12-09T15:00:00Z',
      });
    expect(line('11111111-aaaa')).toMatch(/^entries #11111111 \(handler id\), added /);
    expect(line('11111111-aaaa')).not.toBe(line('22222222-bbbb'));
  });
});
