import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useOwnAddressPrompt } from './useOwnAddressPrompt';

function setup(asking: boolean) {
  const onNext = vi.fn();
  const view = renderHook(props => useOwnAddressPrompt(props), {
    initialProps: { asking, onNext },
  });
  return { onNext, ...view };
}

describe('useOwnAddressPrompt', () => {
  it('goes straight on when the address is not needed', () => {
    const { result, onNext } = setup(false);
    act(() => result.current.next());
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(result.current.dialog.open).toBe(false);
  });

  it('asks first, then goes on once the saved address has arrived', () => {
    const { result, rerender, onNext } = setup(true);
    act(() => result.current.next());
    expect(result.current.dialog.open).toBe(true);

    act(() => result.current.dialog.onSaved());
    expect(onNext).not.toHaveBeenCalled();

    rerender({ asking: false, onNext });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(result.current.dialog.open).toBe(false);
  });

  it('stays on the step when the popup is closed', () => {
    const { result, rerender, onNext } = setup(true);
    act(() => result.current.next());
    act(() => result.current.dialog.onClose());
    rerender({ asking: false, onNext });
    expect(onNext).not.toHaveBeenCalled();
  });

  it('holds a jump ahead on the step bar until the address is in', () => {
    const { result } = setup(true);
    const jump = vi.fn();
    act(() => result.current.gate(jump));
    expect(jump).not.toHaveBeenCalled();
    expect(result.current.dialog.open).toBe(true);
  });

  it('does not move on when a slow save lands after the popup was closed', () => {
    const { result, rerender, onNext } = setup(true);
    act(() => result.current.next());
    const { onSaved } = result.current.dialog;
    act(() => result.current.dialog.onClose());
    act(() => onSaved());
    rerender({ asking: false, onNext });
    expect(onNext).not.toHaveBeenCalled();
  });
});
