/**
 * MYK9-2693 PR 2: a finished class posts and prints on Show Desk. The post goes through the
 * Results tab's own control (pinned in useClassResultsControl.test.tsx); these pin what the one
 * button does with its outcome: only a post that went through opens the results sheet, and
 * printing a posted class never posts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { render, screen } from '@/test/utils/testUtils';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import type { ReleaseOutcome } from '@/features/results-tab/releaseClassRow';
import { FocusedClassResults } from './FocusedClassResults';

const state = vi.hoisted(() => ({
  readState: 'ready' as 'ready' | 'loading' | 'error',
  refreshFailed: false,
  row: null as unknown,
  outcome: { kind: 'released' } as unknown,
}));
const post = vi.hoisted(() => vi.fn());
const retry = vi.hoisted(() => vi.fn());
const setCoinFlipOpen = vi.hoisted(() => vi.fn());

vi.mock('./useFocusedClassResults', () => ({
  useFocusedClassResults: () => ({
    row: state.row,
    readState: state.readState,
    refreshFailed: state.refreshFailed,
    retry,
    isNationals: false,
    rankingKeyState: 'ready',
    trials: [],
    control: {
      isOnline: true,
      releasing: false,
      verifying: false,
      hiding: false,
      releaseBlockedReason: null,
      verifyBlockedReason: null,
      classRowSending: false,
      coinFlipOpen: false,
      setCoinFlipOpen,
    },
    post,
    hide: vi.fn(),
    undoCheck: vi.fn(),
  }),
}));
vi.mock('@/features/results-tab/ClassResultsTable', () => ({
  ClassResultsTable: () => <table data-testid="class-results-table" />,
}));
vi.mock('@/features/results-tab/CoinFlipPanel', () => ({ CoinFlipPanel: () => null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ status: 'resolved', canOperate: true }),
}));

const makeRow = (patch: Partial<ResultsClassRow> = {}) =>
  fromPartial<ResultsClassRow>({
    id: 'c1',
    phase: 'ready-to-release',
    releasedAt: null,
    verifiedAt: null,
    statusCompleted: true,
    resultsCanonical: 'canon',
    scoredCount: 4,
    expectedCount: 4,
    entries: [],
    tieEntries: [],
    ...patch,
  });

beforeEach(() => {
  state.readState = 'ready';
  state.refreshFailed = false;
  state.row = makeRow();
  post.mockReset();
  post.mockImplementation(async () => state.outcome as ReleaseOutcome);
  state.outcome = { kind: 'released' };
  retry.mockReset();
  setCoinFlipOpen.mockReset();
});

function renderResults(canPrintResults = true) {
  const onPrint = vi.fn();
  const view = render(
    <FocusedClassResults
      showId="show-1"
      classId="c1"
      className="Container Novice A"
      timeZone="America/Chicago"
      canPrintResults={canPrintResults}
      onPrint={onPrint}
    />
  );
  return { ...view, onPrint };
}

describe('FocusedClassResults (MYK9-2693)', () => {
  it('shows the scores, the one question and Post and print results', () => {
    renderResults();
    expect(screen.getByTestId('class-results-table')).toBeInTheDocument();
    expect(screen.getByText("Do the scores match the judge's sheets?")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Post and print results' })).toBeEnabled();
  });

  it('names the bar and describes its button by the question, for screen readers', () => {
    renderResults();
    const bar = screen.getByRole('region', { name: 'Post Container Novice A results' });
    expect(bar).toBe(screen.getByTestId('focused-class-results-bar'));
    expect(
      screen.getByRole('button', { name: 'Post and print results' })
    ).toHaveAccessibleDescription("Do the scores match the judge's sheets?");
  });

  it('opens the results sheet in the print panel once the post goes through', async () => {
    const { user, onPrint } = renderResults();
    await user.click(screen.getByRole('button', { name: 'Post and print results' }));
    expect(post).toHaveBeenCalledTimes(1);
    expect(onPrint).toHaveBeenCalledWith(['results-sheet']);
  });

  it.each([{ kind: 'skipped', reason: 'Scores are still sending' }, { kind: 'failed' }])(
    'prints nothing when the post does not go through (%o)',
    async outcome => {
      state.outcome = outcome;
      const { user, onPrint } = renderResults();
      await user.click(screen.getByRole('button', { name: 'Post and print results' }));
      expect(post).toHaveBeenCalledTimes(1);
      expect(onPrint).not.toHaveBeenCalled();
    }
  );

  it('reprints a posted class without posting it again', async () => {
    state.row = makeRow({ phase: 'released', releasedAt: '2026-07-20T15:00:00Z' });
    const { user, onPrint } = renderResults();
    await user.click(screen.getByRole('button', { name: 'Print results' }));
    expect(onPrint).toHaveBeenCalledWith(['results-sheet']);
    expect(post).not.toHaveBeenCalled();
    // A posted class can be taken down from the same bar.
    expect(screen.getByRole('button', { name: /Hide/ })).toBeInTheDocument();
  });

  it('opens the coin flip instead of posting when there is a tie', async () => {
    state.row = makeRow({ phase: 'needs-coin-flip' });
    const { user, onPrint } = renderResults();
    await user.click(screen.getByRole('button', { name: 'Record coin flip' }));
    expect(setCoinFlipOpen).toHaveBeenCalledWith(true);
    expect(post).not.toHaveBeenCalled();
    expect(onPrint).not.toHaveBeenCalled();
  });

  it('warns that the scores may be out of date when a refresh failed, and retries', async () => {
    state.refreshFailed = true;
    const { user } = renderResults();
    expect(screen.getByText("Couldn't refresh the scores")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('says it is reading the scores while they load', () => {
    state.readState = 'loading';
    state.row = null;
    renderResults();
    expect(screen.getByRole('status')).toHaveTextContent('Reading the scores');
    expect(screen.queryByTestId('focused-class-results-bar')).toBeNull();
  });

  it('offers Try again when the scores cannot be read', async () => {
    state.readState = 'error';
    state.row = null;
    const { user } = renderResults();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /Post/ })).toBeNull();
  });
});
