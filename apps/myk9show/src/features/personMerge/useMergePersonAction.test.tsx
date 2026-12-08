/**
 * MYK9-2884/2886: "Merge with another person…" is offered to site admins only (owner decision
 * D1), on a live record, and is unavailable on the admin's own record. On a record retired by
 * a merge that is not undone, site admins get "Undo merge…" instead, and no ordinary Restore.
 */
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render as renderUi, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { createTestQueryClient } from '@/test/utils/testUtils';
import { useMergePersonAction } from './useMergePersonAction';

const liveMerge = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('./useUndoMerge', () => ({
  useLiveMergeOf: (_id: string, enabled: boolean) => ({ data: enabled ? liveMerge.value : null }),
  useUndoMerge: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
}));

const undoSheetProps = vi.hoisted(() => ({
  value: null as null | {
    open: boolean;
    merge: { id: string };
    onOpenChange: (open: boolean) => void;
    onUndone?: () => void;
  },
}));
vi.mock('./UndoMergeSheet', () => ({
  UndoMergeSheet: (props: NonNullable<typeof undoSheetProps.value>) => {
    undoSheetProps.value = props;
    return null;
  },
}));

/** Read through a call, so TypeScript does not narrow the mock's last props to null. */
const lastUndoSheet = () => undoSheetProps.value;

const input = {
  personId: 'p1',
  personName: 'Kim Merged',
  isSiteAdmin: true,
  isRemoved: false,
  isCurrentUser: false,
};

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

function render(change: Partial<typeof input> = {}) {
  return renderHook(() => useMergePersonAction({ ...input, ...change }), { wrapper });
}

beforeEach(() => {
  liveMerge.value = null;
  undoSheetProps.value = null;
});

const merge = {
  id: 'm1',
  keptPersonId: 'k1',
  keptName: 'Kim Kept',
  mergedAt: '2026-12-08T12:00:00Z',
  reason: 'Ticket 12',
};

describe('useMergePersonAction', () => {
  it('offers the action and its sheet to a site admin on a live record', () => {
    const { result } = render();
    expect(result.current.actions.map(a => [a.id, a.label, a.icon, a.disabledReason])).toEqual([
      ['merge', 'Merge with another person…', 'merge', undefined],
    ]);
    expect(result.current.sheet).not.toBeNull();
    expect(result.current.isMergedAway).toBe(false);
  });

  it('offers nothing to anyone else, or on a removed record that was not merged', () => {
    for (const change of [{ isSiteAdmin: false }, { isRemoved: true }]) {
      const { result } = render(change);
      expect(result.current.actions).toEqual([]);
      expect(result.current.sheet).toBeNull();
    }
  });

  it("is unavailable on the admin's own record, with the reason", () => {
    const { result } = render({ isCurrentUser: true });
    expect(result.current.actions[0].disabledReason).toBe(
      'Another site admin must merge your own record'
    );
  });

  it('offers Undo merge on a record a merge retired, and marks it merged away', () => {
    liveMerge.value = merge;
    const { result } = render({ isRemoved: true });
    expect(result.current.actions.map(a => [a.id, a.label])).toEqual([
      ['undo-merge', 'Undo merge…'],
    ]);
    expect(result.current.sheet).not.toBeNull();
    expect(result.current.isMergedAway).toBe(true);

    const { result: other } = render({ isRemoved: true, isSiteAdmin: false });
    expect(other.current.actions).toEqual([]);
  });

  it('keeps the undo result up after the record comes back, until the admin closes it', () => {
    liveMerge.value = merge;
    let props = { ...input, isRemoved: true };
    function Page() {
      const { actions, sheet } = useMergePersonAction(props);
      return (
        <>
          {actions.map(a => (
            <button key={a.id} onClick={a.run}>
              {a.label}
            </button>
          ))}
          {sheet}
        </>
      );
    }
    const view = renderUi(<Page />, { wrapper });
    act(() => view.getByText('Undo merge…').click());
    expect(undoSheetProps.value?.open).toBe(true);

    // The undo runs: the merge is no longer live and the record is live again.
    act(() => undoSheetProps.value?.onUndone?.());
    liveMerge.value = null;
    props = { ...input, isRemoved: false };
    undoSheetProps.value = null;
    view.rerender(<Page />);
    expect(undoSheetProps.value).toMatchObject({ open: true, merge: { id: 'm1' } });

    const shown = lastUndoSheet();
    act(() => shown?.onOpenChange(false));
    undoSheetProps.value = null;
    view.rerender(<Page />);
    expect(undoSheetProps.value).toBeNull();
  });
});
