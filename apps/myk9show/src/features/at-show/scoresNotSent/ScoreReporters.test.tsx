import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EMPTY_UNSENT_WORK } from '@/services/replication/unsentWork';
import { ScoreReporters } from './ScoreReporters';

const readDeviceUnsentWork = vi.fn<() => Promise<typeof EMPTY_UNSENT_WORK>>();
let online = true;
let reachable = true;
let user: { id: string } | null = { id: 'u1' };

vi.mock('@/services/replication/unsentWork', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/replication/unsentWork')>()),
  readDeviceUnsentWork: () => readDeviceUnsentWork(),
}));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user }) }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => online }));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: { getFailedMutations: vi.fn().mockResolvedValue([]) },
}));
vi.mock('@/lib/serverReachability', () => ({ useServerReachable: () => reachable }));

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

describe('ScoreReporters share one unsent-work read (MYK9-2947)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    readDeviceUnsentWork.mockReset();
    readDeviceUnsentWork.mockResolvedValue(EMPTY_UNSENT_WORK);
    online = true;
    reachable = true;
    user = { id: 'u1' };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads the device queue once on mount, not once per reporter', async () => {
    render(<ScoreReporters />);
    await flush();
    expect(readDeviceUnsentWork).toHaveBeenCalledTimes(1);
  });

  it('reads once per save event and once per 15-second poll tick', async () => {
    render(<ScoreReporters />);
    await flush();
    readDeviceUnsentWork.mockClear();

    await act(async () => {
      window.dispatchEvent(new CustomEvent('replication:mutation-queued'));
    });
    await flush();
    expect(readDeviceUnsentWork).toHaveBeenCalledTimes(1);

    readDeviceUnsentWork.mockClear();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(readDeviceUnsentWork).toHaveBeenCalledTimes(1);
  });

  it('reads nothing offline, unreachable or signed out, and stops polling when the link drops', async () => {
    const view = render(<ScoreReporters />);
    await flush();
    readDeviceUnsentWork.mockClear();

    online = false;
    view.rerender(<ScoreReporters />);
    await act(async () => {
      window.dispatchEvent(new CustomEvent('replication:mutation-queued'));
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(readDeviceUnsentWork).not.toHaveBeenCalled();

    online = true;
    reachable = false;
    view.rerender(<ScoreReporters />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(readDeviceUnsentWork).not.toHaveBeenCalled();

    reachable = true;
    user = null;
    view.rerender(<ScoreReporters />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(readDeviceUnsentWork).not.toHaveBeenCalled();
  });
});
