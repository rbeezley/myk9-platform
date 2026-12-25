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

const hang = () =>
  retry.mockImplementation(
    (_id, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })
  );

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
    hang();
    render(<ScoresNotSentRowCard row={ROW} />);
    vi.useFakeTimers();

    await tryAgain();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trying...' })).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(TRY_AGAIN_TIMEOUT_MS));

    expect(screen.getByRole('alert')).toHaveTextContent(OFFLINE);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });

  it('says myK9Show cannot be reached when the lookup hangs with no uplink', async () => {
    hang();
    render(<ScoresNotSentRowCard row={ROW} />);
    vi.useFakeTimers();

    await tryAgain();
    await act(() => vi.advanceTimersByTimeAsync(TRY_AGAIN_TIMEOUT_MS));

    expect(screen.getByRole('alert')).toHaveTextContent(
      "Can't reach myK9Show right now, so this score could not be tried again. It is still saved on this phone."
    );
  });

  it('drops the message when signal returns', async () => {
    goOffline();
    retry.mockRejectedValue(new Error('no user'));
    render(<ScoresNotSentRowCard row={ROW} />);
    await tryAgain();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('drops the message when the row moves on, and does not bring it back', async () => {
    retry.mockRejectedValue(new Error('no user'));
    const { rerender } = render(<ScoresNotSentRowCard row={ROW} />);
    await tryAgain();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    rerender(<ScoresNotSentRowCard row={{ ...ROW, state: 'waiting' }} />);
    rerender(<ScoresNotSentRowCard row={ROW} />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks to check the sign-in when the retry is refused online', async () => {
    retry.mockRejectedValue(new Error('no user'));
    render(<ScoresNotSentRowCard row={ROW} />);

    await tryAgain();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This score could not be tried again. It is still saved on this phone. Check your sign-in or passcode, then try again.'
    );
  });

  it('clears the message when a later Try again works', async () => {
    retry.mockRejectedValueOnce(new Error('no user')).mockResolvedValue(undefined);
    render(<ScoresNotSentRowCard row={ROW} />);

    await tryAgain();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await tryAgain();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
