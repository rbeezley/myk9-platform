import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScoreConfirmationDialog } from './ScoreConfirmationDialog';

const SAVE = { clientX: 200, clientY: 600 };

type Spot = { clientX: number; clientY: number };

const press = (target: Window | Element, spot: Spot) =>
  fireEvent(target, new MouseEvent('pointerdown', { bubbles: true, ...spot }));

/** A real tap: the press reaches the guard's window listener before the click. */
const tap = (target: Element, spot: Spot) => {
  press(target, spot);
  fireEvent.click(target, spot);
};

/** Tap the spot Save sits on, then open the dialog as the sheet does. */
function openAfterSaveTap() {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  press(window, SAVE);
  render(
    <ScoreConfirmationDialog
      subtitle="Novice Containers"
      armband={12}
      dogName="Biscuit"
      handlerName="Sam"
      result="Q"
      rows={[]}
      isSubmitting={false}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
  return {
    onConfirm,
    onCancel,
    confirm: screen.getByTestId('confirm-submit-btn'),
    cancel: screen.getByRole('button', { name: 'Cancel' }),
  };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('ScoreConfirmationDialog double tap on Save (MYK9-3617)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ignores a second tap on the spot Save was tapped', () => {
    const { onConfirm, confirm } = openAfterSaveTap();
    wait(200);
    tap(confirm, { clientX: 215, clientY: 590 });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('takes a tap on that spot once the judge has had time to read', () => {
    const { onConfirm, confirm } = openAfterSaveTap();
    wait(700);
    tap(confirm, SAVE);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('takes an immediate tap somewhere else', () => {
    const { onConfirm, confirm } = openAfterSaveTap();
    tap(confirm, { clientX: 300, clientY: 420 });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('takes a keyboard press, which carries no position', () => {
    const { onConfirm, confirm } = openAfterSaveTap();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  // MYK9-3612: stacked on a narrow phone, Cancel can sit where Save was.
  it('keeps the read-back open when the second tap lands on Cancel', () => {
    const { onCancel, cancel } = openAfterSaveTap();
    wait(200);
    tap(cancel, SAVE);
    expect(onCancel).not.toHaveBeenCalled();
    wait(700);
    tap(cancel, SAVE);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
