import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useAgreementTick } from './useAgreementTick';

describe('useAgreementTick (MYK9-3832)', () => {
  const tick = () =>
    renderHook(({ wording }) => useAgreementTick('show-1', wording, ['dog-1']), {
      initialProps: { wording: 'Wording one.' },
    });

  it('empties the box when the wording changes, so the new one must be read', () => {
    const { result, rerender } = tick();
    act(() => result.current.setAgreed(true));
    expect(result.current.acceptance).toMatchObject({ agreementText: 'Wording one.' });

    rerender({ wording: 'Wording two.' });
    expect(result.current.agreed).toBe(false);
    expect(result.current.acceptance).toBeUndefined();
  });

  it('keeps one id while ticked and takes a new one when ticked again', () => {
    const { result, rerender } = tick();
    act(() => result.current.setAgreed(true));
    const first = result.current.acceptance?.acceptanceId;
    rerender({ wording: 'Wording one.' });
    expect(result.current.acceptance?.acceptanceId).toBe(first);

    act(() => result.current.setAgreed(false));
    act(() => result.current.setAgreed(true));
    expect(result.current.acceptance?.acceptanceId).not.toBe(first);
  });

  it('empties the box when a dog is added after the tick, and keeps it when one is removed', () => {
    const { result, rerender } = renderHook(
      ({ dogs }) => useAgreementTick('show-1', 'Wording one.', dogs),
      { initialProps: { dogs: ['dog-1', 'dog-2'] } }
    );
    act(() => result.current.setAgreed(true));

    rerender({ dogs: ['dog-1'] });
    expect(result.current.agreed).toBe(true);
    rerender({ dogs: ['dog-1', 'dog-3'] });
    expect(result.current.agreed).toBe(false);
  });
});
