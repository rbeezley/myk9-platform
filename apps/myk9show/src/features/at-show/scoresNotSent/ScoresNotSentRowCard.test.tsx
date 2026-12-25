/**
 * MYK9-3576: a Try again that cannot run says why and that the score is still saved.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@/test/utils/testUtils';
import { TRY_AGAIN_TIMEOUT_MS } from '@/providers/failedWriteActions';
import { ScoresNotSentRowCard } from './ScoresNotSentRowCard';
import type { ScoresNotSentRow } from './useScoresNotSent';

const retry = vi.hoisted(() => vi.fn<(id: string, signal?: AbortSignal) => Promise<void>>());
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: { retryFailedMutation: retry, discardFailedMutation: vi.fn() },
}));

const ROW: ScoresNotSentRow = {
  entryId: 'e1',
  dogLabel: '101 Willow',
  className: 'Container Novice A',
  state: 'refused',
  scoreRows: [{ label: 'Result', value: 'Qualified' }],
  scoreText: 'Qualified',
  scoreReason: null,
  why: 'This class was cancelled.',
  retryIds: ['f1'],
  removeIds: ['f1'],
  hasOtherRefusedChange: false,
  canAct: true,
};

function goOffline() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
}

const tryAgain = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  });

const OFFLINE =
  "You're offline, so this score could not be tried again. It is still saved on this phone. Try again when you're back online.";

beforeEach(() => {
  retry.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ScoresNotSentRowCard Try again', () => {
  it('says why and that the score is kept when offline past sign-in expiry', async () => {
    goOffline();
    retry.mockRejectedValue(new Error('Auth session missing'));
    render(<ScoresNotSentRowCard row={ROW} />);

    await tryAgain();

    expect(retry).toHaveBeenCalledWith('f1', expect.any(AbortSignal));
    expect(screen.getByRole('alert')).toHaveTextContent(OFFLINE);
  });

  it('stops waiting on a hung sign-in lookup and says so', async () => {
    goOffline();
    retry.mockImplementation(
      (_id, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })
    );
    render(<ScoresNotSentRowCard row={ROW} />);
    vi.useFakeTimers();

    await tryAgain();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(TRY_AGAIN_TIMEOUT_MS));

    expect(screen.getByRole('alert')).toHaveTextContent(OFFLINE);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('asks to check the sign-in when the retry is refused online', async () => {
    retry.mockRejectedValue(new Error('no user'));
    render(<ScoresNotSentRowCard row={ROW} />);

    await tryAgain();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This score could not be tried again. It is still saved on this phone. Check that you are signed in, then try again.'
    );
  });

  it('clears the message when a later Try again works', async () => {
    retry.mockRejectedValueOnce(new Error('no user')).mockResolvedValue(undefined);
    render(<ScoresNotSentRowCard row={ROW} />);

    await tryAgain();
    await tryAgain();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
