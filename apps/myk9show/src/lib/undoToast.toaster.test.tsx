/**
 * MYK9-2773, against the REAL <Toaster/>: Undo stays while she points at it.
 *
 * At the December 4 rehearsal Undo closed under a resting pointer. Sonner's own hold is React
 * state it resets whenever its toast list changes with one toast left, and any
 * `toast.dismiss(id)` changes that list, even for a toast that is not showing. The replication
 * sync dismisses its failure notice after every good download, so the next sync ended the hold.
 */
import { Toaster, toast } from 'sonner';
import { act, fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATUS_UNDO_WINDOW_MS, showUndoToast } from './undoToast';

const MESSAGE = 'Juni marked absent';

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/**
 * Lets a closed toast leave the DOM: sonner applies a dismissal on the next animation frame and
 * unmounts 200ms after the effect that sees it (2.0.8). Each step lets React commit in between.
 */
async function settle() {
  for (let step = 0; step < 5; step += 1) await advance(100);
}

async function showOne(onUndo = vi.fn()) {
  render(<Toaster />);
  act(() => {
    showUndoToast({ message: MESSAGE, onUndo });
  });
  // Sonner adds a toast on its next timer tick.
  await advance(50);
  expect(screen.getByText(MESSAGE)).toBeInTheDocument();
  return document.querySelector<HTMLElement>('[data-sonner-toaster]')!;
}

/** Undo is on screen and offered: not a toast sonner is still animating out. */
async function expectUndoOffered() {
  await settle();
  const undo = screen.getByRole('button', { name: 'Undo' });
  expect(undo.closest('[data-sonner-toast]')).toHaveAttribute('data-removed', 'false');
}

/** What the replication sync does after every good download: dismiss a notice that is not up. */
async function syncCompletes() {
  act(() => {
    toast.dismiss('download-sync-failure');
  });
  await advance(50);
}

describe('Undo toast hold (MYK9-2773)', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'Date',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'performance',
      ],
    });
  });

  afterEach(() => {
    act(() => {
      toast.dismiss();
    });
    vi.useRealTimers();
  });

  it('closes after the shared window when nobody points at it', async () => {
    await showOne();
    await advance(STATUS_UNDO_WINDOW_MS);
    await settle();
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
  });

  it('stays while the pointer rests on it, through a sync finishing', async () => {
    const stack = await showOne();
    fireEvent.mouseEnter(stack);
    await advance(2000);
    await syncCompletes();
    await advance(STATUS_UNDO_WINDOW_MS * 4);
    await expectUndoOffered();
  });

  it('counts only the time she was away from it', async () => {
    const stack = await showOne();
    await advance(5000);
    fireEvent.mouseEnter(stack);
    await advance(60_000);
    fireEvent.mouseLeave(stack);
    await advance(STATUS_UNDO_WINDOW_MS - 5000 - 1000);
    await expectUndoOffered();
    await advance(500);
    await settle();
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
  });

  it('stays while keyboard focus is on Undo', async () => {
    await showOne();
    act(() => {
      screen.getByRole('button', { name: 'Undo' }).focus();
    });
    await syncCompletes();
    await advance(STATUS_UNDO_WINDOW_MS * 4);
    await expectUndoOffered();
  });

  it('runs Undo once when pressed after a long hold', async () => {
    const onUndo = vi.fn();
    const stack = await showOne(onUndo);
    fireEvent.mouseEnter(stack);
    await advance(STATUS_UNDO_WINDOW_MS * 4);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await advance(STATUS_UNDO_WINDOW_MS);
    await settle();
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument();
  });
});
