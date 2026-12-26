import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useLedgerDialogSave } from '../useLedgerDialogSave';

describe('useLedgerDialogSave (MYK9-2479)', () => {
  it('closes the dialog when the payment is kept on the device', async () => {
    const { result } = renderHook(() => useLedgerDialogSave());
    const onSaved = vi.fn();
    await act(() => result.current.save(async () => 'kept', onSaved));
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('idle');
  });

  it('ignores a write that finishes after the dialog was opened again', async () => {
    const { result } = renderHook(() => useLedgerDialogSave());
    let finish: (outcome: 'failed') => void = () => undefined;
    const onSaved = vi.fn();
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.save(() => new Promise(resolve => (finish = resolve)), onSaved);
    });
    act(() => result.current.reset());
    await act(async () => {
      finish('failed');
      await pending;
    });
    expect(result.current.status).toBe('idle');
    expect(onSaved).not.toHaveBeenCalled();
  });
});
