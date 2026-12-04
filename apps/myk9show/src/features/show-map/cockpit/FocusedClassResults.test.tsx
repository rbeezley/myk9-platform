/**
 * MYK9-2693 PR 2: a finished class posts and prints on Show Desk. The post goes through the
 * Results tab's own control (pinned in useClassResultsControl.test.tsx); these pin what the one
 * button does with its outcome: only a post that went through opens the results sheet, and
 * printing a posted class never posts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { render, screen, within } from '@/test/utils/testUtils';
import { selectReservedBottom, useActionBarStore } from '@/store/actionBarStore';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import type { ReleaseOutcome } from '@/features/results-tab/releaseClassRow';
import { FocusedClassResults } from './FocusedClassResults';

const state = vi.hoisted(() => ({
  readState: 'ready' as 'ready' | 'loading' | 'error',
  refreshFailed: false,
  row: null as unknown,
  outcome: { kind: 'released' } as unknown,
  canOperate: true,
  control: {} as Record<string, unknown>,
}));
const post = vi.hoisted(() => vi.fn());
const retry = vi.hoisted(() => vi.fn());
const setCoinFlipOpen = vi.hoisted(() => vi.fn());
const hide = vi.hoisted(() => vi.fn());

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
      ...state.control,
    },
    post,
    hide,
    undoCheck: vi.fn(),
  }),
}));
vi.mock('@/features/results-tab/ClassResultsTable', () => ({
  ClassResultsTable: () => <table data-testid="class-results-table" />,
}));
vi.mock('@/features/results-tab/CoinFlipPanel', () => ({ CoinFlipPanel: () => null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ status: 'resolved', canOperate: state.canOperate }),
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
  hide.mockReset();
  state.canOperate = true;
  state.control = {};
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

/** MYK9-1318: a posted class is hidden again from the same bar, through the same control. */
describe('FocusedClassResults Hide results', () => {
  const POSTED = { phase: 'released', releasedAt: '2026-10-10T16:00:00Z' } as const;
  const hideButton = () => screen.queryByRole('button', { name: 'Hide results' });

  it('asks first, and hides only on the confirm', async () => {
    state.row = makeRow(POSTED);
    const { user } = renderResults();

    await user.click(hideButton()!);
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Hide results for Container Novice A?')).toBeInTheDocument();
    expect(hide).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Hide results' }));
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('cancelling the confirm hides nothing', async () => {
    state.row = makeRow(POSTED);
    const { user } = renderResults();
    await user.click(hideButton()!);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(hide).not.toHaveBeenCalled();
  });

  it('offers Hide on a posted class and no Post', () => {
    state.row = makeRow(POSTED);
    renderResults();
    expect(hideButton()).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Post/ })).toBeNull();
    expect(screen.queryByText(/Wait for the current action/)).toBeNull();
  });

  it('offers no Hide on a class that is not posted', () => {
    state.row = makeRow({ phase: 'ready-to-release', releasedAt: null });
    renderResults();
    expect(hideButton()).toBeNull();
    expect(screen.getByRole('button', { name: 'Post and print results' })).toBeInTheDocument();
  });

  it('offers neither Post nor Hide when the posting state is unknown', () => {
    state.row = makeRow({ phase: 'release-unknown', releasedAt: undefined });
    renderResults();
    expect(hideButton()).toBeNull();
    expect(screen.queryByRole('button', { name: /Post/ })).toBeNull();
  });

  it('offers no Hide to a viewer who cannot operate this show', () => {
    state.canOperate = false;
    state.row = makeRow(POSTED);
    renderResults();
    expect(hideButton()).toBeNull();
    // Reprinting is not a hide: it stays.
    expect(screen.getByRole('button', { name: 'Print results' })).toBeInTheDocument();
  });

  it('offline: Hide is disabled with the connection line', () => {
    state.control = { isOnline: false };
    state.row = makeRow(POSTED);
    renderResults();
    expect(hideButton()).toBeDisabled();
    expect(screen.getByText('Needs a connection to hide results.')).toBeInTheDocument();
  });

  it.each([
    ['posting', { releasing: true }],
    ['saving the check', { verifying: true }],
  ])('while %s, Hide is disabled and says to wait', (_label, control) => {
    state.control = control;
    state.row = makeRow(POSTED);
    renderResults();
    expect(hideButton()).toBeDisabled();
    expect(screen.getByText('Wait for the current action to finish.')).toBeInTheDocument();
  });

  it('while hiding, Hide and Post are both disabled', () => {
    state.control = { hiding: true };
    state.row = makeRow(POSTED);
    const first = renderResults();
    expect(hideButton()).toBeDisabled();
    first.unmount();

    state.row = makeRow({ phase: 'ready-to-release', releasedAt: null });
    renderResults();
    expect(screen.getByRole('button', { name: 'Post and print results' })).toBeDisabled();
  });
});

/** MYK9-1217: the bar sits at the foot of the screen, so toasts rise above it. */
describe('FocusedClassResults toast clearance', () => {
  const reserved = () => selectReservedBottom(useActionBarStore.getState());
  const originalRect = HTMLElement.prototype.getBoundingClientRect;

  beforeEach(() => {
    useActionBarStore.setState({ heights: {} });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720 });
    // Every element reports a top 200px above the viewport bottom: inside the toast zone.
    HTMLElement.prototype.getBoundingClientRect = () =>
      ({ top: 520, height: 100, width: 100, left: 0, right: 0, bottom: 0, x: 0, y: 0 }) as DOMRect;
  });

  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = originalRect;
    useActionBarStore.setState({ heights: {} });
  });

  it('reserves clearance for the bar while the class is shown, and gives it back on leaving', () => {
    const view = renderResults();
    expect(reserved()).toBe(200);
    view.unmount();
    expect(reserved()).toBe(0);
  });

  it('reserves nothing while there is no bar (the scores did not load)', () => {
    state.readState = 'error';
    state.row = null;
    renderResults();
    expect(reserved()).toBe(0);
  });
});
