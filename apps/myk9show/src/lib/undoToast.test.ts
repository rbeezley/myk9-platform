import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(() => 'toast-1'), dismiss: vi.fn() },
}));

import { toast } from 'sonner';
import { survivesPageChange } from '@/components/layout/toastScope';
import { STATUS_UNDO_WINDOW_MS, showUndoToast } from './undoToast';

describe('showUndoToast', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders an Undo action that invokes onUndo', () => {
    const onUndo = vi.fn();
    showUndoToast({ message: 'Entry marked pulled', onUndo });

    const [message, options] = vi.mocked(toast.success).mock.calls[0] as [
      string,
      { action: { label: string; onClick: () => void } },
    ];
    expect(message).toBe('Entry marked pulled');
    expect(options.action.label).toBe('Undo');
    options.action.onClick();
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('is 8 seconds, the one window every day-of Undo shares', () => {
    expect(STATUS_UNDO_WINDOW_MS).toBe(8000);
  });

  // The window runs on the helper's own clock (MYK9-2773), so sonner is told never to close it.
  it('keeps sonner from closing it on its own timer', () => {
    showUndoToast({ message: 'x', onUndo: vi.fn() });
    const options = vi.mocked(toast.success).mock.calls[0]?.[1] as { duration?: number };
    expect(options.duration).toBe(Infinity);
  });

  // A no-timer toast escapes AppToaster's page-change sweep unless its id is page-scoped. An
  // Undo belongs to the page that raised it, so it must still be swept (MYK9-2773 review).
  it('is still cleared by a page change', () => {
    showUndoToast({ message: 'x', onUndo: vi.fn() });
    const options = vi.mocked(toast.success).mock.calls[0]?.[1] as {
      id?: string;
      duration?: number;
    };
    expect(options.id).toMatch(/^page:undo-/);
    expect(survivesPageChange({ id: options.id ?? '', duration: options.duration })).toBe(false);
  });

  it('closes after the shared window by default, never sonner default', () => {
    showUndoToast({ message: 'x', onUndo: vi.fn() });
    vi.advanceTimersByTime(STATUS_UNDO_WINDOW_MS - 500);
    expect(toast.dismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(toast.dismiss).toHaveBeenCalledWith('toast-1');
  });

  it('closes after an explicit duration (time-boxed window) when provided', () => {
    showUndoToast({ message: 'x', onUndo: vi.fn(), duration: 15_000 });
    vi.advanceTimersByTime(STATUS_UNDO_WINDOW_MS);
    expect(toast.dismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(15_000 - STATUS_UNDO_WINDOW_MS);
    expect(toast.dismiss).toHaveBeenCalledWith('toast-1');
  });

  it('does not close a toast that was undone', () => {
    showUndoToast({ message: 'x', onUndo: vi.fn() });
    const options = vi.mocked(toast.success).mock.calls[0]?.[1] as unknown as {
      action: { onClick: () => void };
    };
    options.action.onClick();
    vi.advanceTimersByTime(STATUS_UNDO_WINDOW_MS * 2);
    expect(toast.dismiss).not.toHaveBeenCalled();
  });

  it('supports a custom undo label', () => {
    showUndoToast({ message: 'x', onUndo: vi.fn(), undoLabel: 'Revert' });
    const options = vi.mocked(toast.success).mock.calls[0]?.[1] as {
      action: { label: string };
    };
    expect(options.action.label).toBe('Revert');
  });

  describe('onStood: the change was not undone (MYK9-1800)', () => {
    type Options = {
      action: { onClick: () => void };
      onDismiss?: () => void;
    };
    const shown = () => vi.mocked(toast.success).mock.calls[0]?.[1] as unknown as Options;

    it('fires when the toast times out', () => {
      const onStood = vi.fn();
      showUndoToast({ message: 'x', onUndo: vi.fn(), onStood });
      vi.advanceTimersByTime(STATUS_UNDO_WINDOW_MS);
      expect(onStood).toHaveBeenCalledTimes(1);
    });

    it('fires when she closes the toast herself', () => {
      const onStood = vi.fn();
      showUndoToast({ message: 'x', onUndo: vi.fn(), onStood });
      shown().onDismiss?.();
      expect(onStood).toHaveBeenCalledTimes(1);
    });

    it('fires once when the window ends and sonner then reports the dismiss', () => {
      const onStood = vi.fn();
      showUndoToast({ message: 'x', onUndo: vi.fn(), onStood });
      vi.advanceTimersByTime(STATUS_UNDO_WINDOW_MS);
      shown().onDismiss?.();
      expect(onStood).toHaveBeenCalledTimes(1);
    });

    it('never fires after Undo, even when the toast then closes', () => {
      const onStood = vi.fn();
      const onUndo = vi.fn();
      showUndoToast({ message: 'x', onUndo, onStood });
      shown().action.onClick();
      shown().onDismiss?.();
      vi.advanceTimersByTime(STATUS_UNDO_WINDOW_MS);
      expect(onUndo).toHaveBeenCalledTimes(1);
      expect(onStood).not.toHaveBeenCalled();
    });

    it('adds no close handler when nobody is waiting on the outcome', () => {
      showUndoToast({ message: 'x', onUndo: vi.fn() });
      expect('onAutoClose' in shown()).toBe(false);
      expect('onDismiss' in shown()).toBe(false);
    });
  });
});
