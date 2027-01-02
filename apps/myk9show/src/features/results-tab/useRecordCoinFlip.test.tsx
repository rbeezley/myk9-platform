import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const saveCoinFlips = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock('@/features/placements/saveCoinFlips', () => ({ saveCoinFlips }));
vi.mock('sonner', () => ({ toast: { error: toastError, success: toastSuccess } }));

import { createTestQueryClient } from '@/test/utils/testUtils';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRecordCoinFlip } from './useRecordCoinFlip';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>
);
const flips = [{ order: ['a', 'b'], expected: [] }];
const input = { classId: 'class-1', trialId: 'trial-1', flips };

beforeEach(() => {
  saveCoinFlips.mockReset();
  toastError.mockReset();
  toastSuccess.mockReset();
});

describe('useRecordCoinFlip', () => {
  it('saves the flips for the class and says so', async () => {
    saveCoinFlips.mockResolvedValue('saved');
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(() => result.current.save(input));

    expect(saveCoinFlips).toHaveBeenCalledWith({ showId: 'show-1', classId: 'class-1', flips });
    expect(toastSuccess).toHaveBeenCalledWith('Coin flip saved');
  });

  it('says a queued flip is on this device and sends later (MYK9-3163)', async () => {
    saveCoinFlips.mockResolvedValue('queued');
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(() => result.current.save(input));

    expect(toastSuccess).toHaveBeenCalledWith(
      'Coin flip saved on this device. It sends when you reconnect.'
    );
  });

  it.each([
    ['MK016', 'These dogs are no longer tied. Close this and look at the class again.', true],
    ['55P03', 'Someone is scoring this class right now. Try again in a moment.', false],
  ])('shows the plain-words message for %s', async (code, message, hasHelp) => {
    saveCoinFlips.mockRejectedValue({ code });
    const { result } = renderHook(() => useRecordCoinFlip('show-1'), { wrapper });

    await act(async () => {
      await result.current.save(input).catch(() => undefined);
    });

    expect(toastError).toHaveBeenCalledWith(message, {
      action: hasHelp
        ? { label: 'What does this mean?', onClick: expect.any(Function) }
        : undefined,
    });
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});
