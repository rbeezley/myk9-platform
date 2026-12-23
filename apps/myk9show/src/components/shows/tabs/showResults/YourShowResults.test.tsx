import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import type { EnrichedShowEntry } from '@/hooks/useShowEntriesForUser';
import { YourShowResults } from './YourShowResults';

const state = vi.hoisted(() => ({
  entries: [] as unknown[],
  isError: false,
  online: true,
  confirmed: true,
}));

vi.mock('@/hooks/useShowEntriesForUser', () => ({
  useShowEntriesForUser: () => ({
    scheduleEntries: state.entries,
    isLoading: false,
    isError: state.isError,
  }),
}));
vi.mock('@/features/at-show/useMyShowResults', () => ({
  useMyShowResultsRead: () => ({ isLoading: false, isConfirmed: state.confirmed }),
}));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: () => state.online }));
vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: () => ({ dogs: [] }) }));

function entry(over: Partial<EnrichedShowEntry>): EnrichedShowEntry {
  return {
    entryId: 'e1',
    dogId: 'd1',
    dogName: 'Willow',
    classTitle: 'Interior Advanced',
    trialDate: '2026-02-06',
    dayLabel: 'Friday, February 6',
    trialName: 'Trial 1',
    startTime: '',
    entryStatus: 'confirmed',
    queue: null,
    hasResult: !!over.result,
    ...over,
  } as EnrichedShowEntry;
}

const renderResults = (showStatus?: string) =>
  render(<YourShowResults showId="show-1" showStatus={showStatus} canonicalEntries={[]} />);

describe('YourShowResults', () => {
  beforeEach(() => {
    Object.assign(state, { entries: [], isError: false, online: true, confirmed: true });
  });

  it('shows a released run with its time and placement', () => {
    state.entries = [
      entry({ result: { isReleased: true, qualified: true, time: '0:21.40', placement: 1 } }),
    ];
    renderResults();
    expect(screen.getByText(/0:21\.40/)).toBeInTheDocument();
    expect(screen.getByText('1st place')).toBeInTheDocument();
    expect(screen.queryByText(/preliminary/)).not.toBeInTheDocument();
  });

  it('marks an unsigned result preliminary and gives an NQ no placement', () => {
    state.entries = [
      entry({ result: { isReleased: true, qualified: false, placement: 2, isPreliminary: true } }),
    ];
    renderResults();
    expect(screen.getByText(/NQ · preliminary/)).toBeInTheDocument();
    expect(screen.queryByText('2nd place')).not.toBeInTheDocument();
  });

  it('lists no run without a posted result, even one that arrived early', () => {
    state.entries = [
      entry({ queue: { kind: 'done' } }),
      entry({
        entryId: 'e2',
        result: { isReleased: false, qualified: true, time: '0:21.40', placement: 1 },
      }),
    ];
    renderResults();
    expect(screen.getByText(/once the show releases their results/)).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.queryByText(/0:21\.40|1st place|posted/)).not.toBeInTheDocument();
  });

  it('does not list or count a recorded absence or a pulled dog', () => {
    const result = { isReleased: true, qualified: false };
    state.entries = [
      entry({ didNotCompete: true, result }),
      entry({ entryId: 'e2', checkInStatus: 'pulled', result }),
    ];
    renderResults();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
    expect(screen.queryByText(/NQ|posted/)).not.toBeInTheDocument();
  });

  it('filters by dog', async () => {
    state.entries = [
      entry({ result: { isReleased: true, qualified: true } }),
      entry({
        entryId: 'e2',
        dogId: 'd2',
        dogName: 'Maple',
        result: { isReleased: true, qualified: false },
      }),
    ];
    renderResults();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Maple' }));
    expect(screen.queryByRole('heading', { name: 'Willow' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Maple' })).toBeInTheDocument();
  });

  it('says it is offline instead of claiming nothing was released', () => {
    state.online = false;
    state.entries = [entry({})];
    renderResults();
    expect(screen.getByRole('status')).toHaveTextContent(/offline/i);
    expect(screen.queryByText(/once the show releases/)).not.toBeInTheDocument();
  });

  it('says so when the server did not answer the results read', () => {
    state.confirmed = false;
    state.entries = [entry({})];
    renderResults();
    expect(screen.getByRole('status')).toHaveTextContent(/couldn't be checked/i);
    expect(screen.queryByText(/once the show releases/)).not.toBeInTheDocument();
  });

  it('adds nothing when no entry of theirs can run', () => {
    renderResults();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('says so when the entries could not be loaded', () => {
    state.isError = true;
    renderResults();
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be loaded/i);
  });

  it("keeps a cancelled show's released runs but promises no more", () => {
    state.entries = [entry({ result: { isReleased: true, qualified: true, time: '0:21.40' } })];
    renderResults('cancelled');
    expect(screen.getByText(/0:21\.40/)).toBeInTheDocument();
    expect(screen.queryByText(/once the show releases/)).not.toBeInTheDocument();
  });

  it('adds nothing on a cancelled show with no released run', () => {
    state.entries = [entry({})];
    renderResults('cancelled');
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByText(/once the show releases/)).not.toBeInTheDocument();
  });
});
