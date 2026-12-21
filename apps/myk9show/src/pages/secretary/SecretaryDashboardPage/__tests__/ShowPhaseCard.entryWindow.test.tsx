import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShowPhaseCard } from '../ShowPhaseCard';
import { render, screen } from '@/test/utils/testUtils';
import { showFactory } from '@/test/utils/factories';
import { useTrialStore } from '@/store/trialStore';
import { ReplicationSyncTestProvider } from '@/test/utils/ReplicationSyncTestProvider';
import type { SyncableTrial } from '@/store/trial-store-types';
import type { Show } from '@/types/show-types';

// MYK9-3315: opens Dec 23 08:00, closes Dec 27 17:00 America/Chicago (CST, UTC-6).
const WINDOW = {
  entryOpenDate: '2026-12-23',
  entryOpenTime: '08:00',
  entryCloseDate: '2026-12-27',
  entryCloseTime: '17:00',
};

function makeShow(overrides: Partial<Show> = {}) {
  return showFactory.build({
    id: 'show-1',
    name: 'Winter Trials',
    startDate: '2027-01-01',
    endDate: '2027-01-02',
    status: 'published',
    ...WINDOW,
    ...overrides,
  });
}

function renderCard(show: Show) {
  return render(
    <>
      <ShowPhaseCard show={show} phase="upcoming" />
    </>
  );
}

describe('Upcoming card entry chip follows the Entry Forms window', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    useTrialStore.setState({
      trials: [
        {
          id: 't1',
          showId: 'show-1',
          trialDate: '2027-01-01',
          order: '1',
          timezone: 'America/Chicago',
        },
      ] as unknown as SyncableTrial[],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    useTrialStore.setState({ trials: [] });
  });

  it('does not say Entries open before the window, even for a published show', () => {
    vi.setSystemTime(new Date('2026-12-20T18:00:00Z'));
    renderCard(makeShow());
    expect(screen.getByText('Entries open in 3 days')).toBeInTheDocument();
    expect(screen.queryByText('Entries open')).not.toBeInTheDocument();
    expect(screen.queryByText(/entries close in/i)).not.toBeInTheDocument();
  });

  it('opens at the opening minute and closes the minute after the closing minute, while the page stays open', () => {
    vi.setSystemTime(new Date('2026-12-23T13:59:30Z'));
    renderCard(makeShow());
    expect(screen.getByText('Entries open in under an hour')).toBeInTheDocument();

    act(() => {
      vi.setSystemTime(new Date('2026-12-23T13:59:40Z'));
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText('Entries open')).toBeInTheDocument();
    expect(screen.getByText('Entries close in 5 days')).toBeInTheDocument();

    act(() => {
      vi.setSystemTime(new Date('2026-12-27T22:59:30Z'));
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText('Entries open')).toBeInTheDocument();

    act(() => {
      vi.setSystemTime(new Date('2026-12-27T23:00:40Z'));
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText('Entries closed')).toBeInTheDocument();
    expect(screen.queryByText(/entries close in/i)).not.toBeInTheDocument();
  });

  it('does not crash on an invalid stored zone', () => {
    vi.setSystemTime(new Date('2026-12-20T18:00:00Z'));
    expect(() => renderCard(makeShow({ entryWindowTimeZone: 'Not/AZone' }))).not.toThrow();
    expect(screen.getByText(/^Entries open in/)).toBeInTheDocument();
  });

  it('reads the window in the first trial zone, not the viewer zone', () => {
    useTrialStore.setState({
      trials: [
        {
          id: 't1',
          showId: 'show-1',
          trialDate: '2027-01-01',
          order: '1',
          timezone: 'Pacific/Honolulu',
        },
      ] as unknown as SyncableTrial[],
    });
    vi.setSystemTime(new Date('2026-12-23T14:00:00Z'));
    renderCard(makeShow());
    // 08:00 in Honolulu is 18:00Z.
    expect(screen.getByText('Entries open in 4 hours')).toBeInTheDocument();
  });

  it('shows Entries open for the upcoming status when the window is open', () => {
    vi.setSystemTime(new Date('2026-12-24T18:00:00Z'));
    renderCard(makeShow({ status: 'upcoming' }));
    expect(screen.getByText('Entries open')).toBeInTheDocument();
    expect(screen.queryByText('Entries closed')).not.toBeInTheDocument();
  });

  it('prefers the zone already stamped on the show', () => {
    vi.setSystemTime(new Date('2026-12-23T14:00:00Z'));
    renderCard(makeShow({ entryWindowTimeZone: 'America/Chicago' }));
    expect(screen.getByText('Entries open')).toBeInTheDocument();
  });

  it('says the dates are not set rather than Entries open when they are missing', () => {
    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
    renderCard(makeShow({ entryOpenDate: '', entryCloseDate: '' }));
    expect(screen.getByText('Entry dates not set')).toBeInTheDocument();
    expect(screen.queryByText('Entries open')).not.toBeInTheDocument();
  });

  it('makes no entries claim until the show zone is known', () => {
    useTrialStore.setState({ trials: [] });
    vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
    renderCard(makeShow());
    expect(screen.queryByText(/entries/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manage Winter Trials' })).toBeInTheDocument();
  });
});

describe('Upcoming card for a published show with no trials once the trials sync finished', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    useTrialStore.setState({ trials: [], trialsReadStatus: 'ready' });
  });

  afterEach(() => {
    vi.useRealTimers();
    useTrialStore.setState({ trials: [], trialsReadStatus: 'idle' });
  });

  it('reads the window in the fallback zone: a known zone, never a false Entries open', () => {
    vi.setSystemTime(new Date('2026-12-21T18:00:00Z'));
    render(
      <ReplicationSyncTestProvider
        value={{
          syncTable: vi.fn(),
          triggerSync: vi.fn(),
          status: {
            isSyncing: false,
            lastSyncAt: null,
            error: null,
            tablesStatus: { trials: 'success' },
          },
        }}
      >
        <ShowPhaseCard show={makeShow()} phase="upcoming" />
      </ReplicationSyncTestProvider>
    );
    expect(screen.getByText('Entries open in 2 days')).toBeInTheDocument();
    expect(screen.queryByText('Entries open')).not.toBeInTheDocument();
  });
});

describe('Show cards name their show in the action', () => {
  it('gives each Manage link its show name so same-prefix shows differ', () => {
    const saturday = makeShow({ id: 'a', name: 'Prairie Valley Winter Trials • Saturday' });
    const sunday = makeShow({
      id: 'b',
      name: 'Prairie Valley Winter Trials • Sunday',
      entryWindowTimeZone: 'America/Chicago',
    });
    render(
      <>
        <ShowPhaseCard
          show={{ ...saturday, entryWindowTimeZone: 'America/Chicago' }}
          phase="upcoming"
        />
        <ShowPhaseCard show={sunday} phase="upcoming" />
      </>
    );
    expect(
      screen.getByRole('link', { name: 'Manage Prairie Valley Winter Trials • Saturday' })
    ).toHaveAttribute('href', '/shows/a');
    expect(
      screen.getByRole('link', { name: 'Manage Prairie Valley Winter Trials • Sunday' })
    ).toHaveAttribute('href', '/shows/b');
  });

  it.each([
    ['today', 'Go to show Winter Trials'],
    ['draft', 'Continue setup Winter Trials'],
    ['past', 'View Winter Trials'],
  ] as const)('names the %s action with the show', (phase, name) => {
    render(
      <>
        <ShowPhaseCard show={makeShow({ status: 'in_progress' })} phase={phase} />
      </>
    );
    expect(screen.getByRole('link', { name })).toBeInTheDocument();
  });
});
