/**
 * MYK9-2886: the undo sheet says what the record was merged into, asks why, undoes, and then
 * lists the changes that stayed with the kept record.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { UndoMergeSheet } from './UndoMergeSheet';
import { leftInPlaceLine } from './undoMergeLines';
import type { UndoMergeResult } from './useUndoMerge';

const mutate = vi.hoisted(() => vi.fn());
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
});

describe('UndoMergeSheet', () => {
  it('undoes with the typed reason, then lists what stayed', async () => {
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
        },
      ],
      signInRestored: true,
    };
    mutate.mockImplementation((_input, options: { onSuccess: (r: UndoMergeResult) => void }) =>
      options.onSuccess(done)
    );
    render(<UndoMergeSheet open onOpenChange={vi.fn()} merge={merge} personName="Kim Merged" />);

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
    expect(
      await screen.findByText(/9 change\(s\) went back. Kim Merged can sign in again./)
    ).toBeInTheDocument();
    expect(
      screen.getByText('dogs (owner id): the row was changed since the merge')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo merge' })).not.toBeInTheDocument();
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
});
