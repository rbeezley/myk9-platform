import '@/test/utils/pageRenderWait';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { expectMenuBeforeUp } from '@/test/utils/ringsideHeaderAssertions';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { AtShowMyEntriesToday } from './AtShowMyEntriesToday';
import type { AtShowEntryDetail } from './myAtShowEntryDetails.helpers';

const mockMutateAsync = vi.hoisted(() => vi.fn());
const mockSync = vi.hoisted(() => vi.fn());
const mockNavigate = vi.hoisted(() => vi.fn());

// The ringside menu has its own tests; these render the screen on its own.
vi.mock('./menu/RingsideMenu', () => ({
  RingsideMenu: () => <button type="button">Ringside menu</button>,
}));

vi.mock('react-router-dom', async importOriginal => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => mockNavigate,
}));

vi.mock('@/hooks/mutations/useCheckInMutation', () => ({
  useCheckInMutation: () => ({ mutateAsync: mockMutateAsync, isPending: false }),
}));

vi.mock('@/lib/notifications', () => ({
  notifications: { error: vi.fn(), success: vi.fn() },
}));

vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { sync: mockSync, subscribe: vi.fn(() => () => undefined) },
}));

function entry(overrides: Partial<AtShowEntryDetail>): AtShowEntryDetail {
  return {
    entryId: 'entry-1',
    classId: 'class-1',
    dogName: 'Rex',
    armband: '101',
    checkInStatus: 'no-status',
    className: 'Novice Container',
    expectedStartLabel: null,
    isRevisedStart: false,
    hasRunOrder: true,
    isScored: false,
    resultStatus: null,
    resultTimeSeconds: null,
    resultFaults: null,
    isPreliminary: false,
    selfCheckinState: 'allowed',
    trialLabel: null,
    ...overrides,
  };
}

describe('AtShowMyEntriesToday — status badge falls back to the staff-grade label', () => {
  beforeEach(() => {
    mockMutateAsync.mockReset();
  });

  it.each([
    ['at-gate', 'At gate'],
    ['come-to-gate', 'Come to gate'],
    ['in-ring', 'In the ring'],
    ['completed', 'Completed'],
  ] as const)('shows "%s" as "%s", not a misleading "not checked in"', async (status, label) => {
    const { container } = render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ checkInStatus: status, isScored: status === 'completed' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(container.querySelector(`[data-status="${status}"][data-shape]`)).toBeTruthy();
    expect(screen.queryByText('Not checked in yet')).not.toBeInTheDocument();
  });

  it('still shows the plain-language override for statuses that have one', async () => {
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ checkInStatus: 'conflict' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(await screen.findByText('Conflict')).toBeInTheDocument();
  });
});

describe('AtShowMyEntriesToday — own result on the existing row (MYK9-1026)', () => {
  const renderToday = (entries: AtShowEntryDetail[]) =>
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={entries}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

  it('shows a released Q and time beside Completed, with no preliminary label', async () => {
    renderToday([
      entry({
        dogName: 'Ranger',
        checkInStatus: 'completed',
        isScored: true,
        resultStatus: 'qualified',
        resultTimeSeconds: 58,
        resultLine: 'Qualified, 0:58.00, 2nd of 14',
      }),
    ]);

    expect(await screen.findByText('Completed')).toBeInTheDocument();
    expect(screen.getByText('Qualified, 0:58.00, 2nd of 14')).toBeInTheDocument();
    expect(screen.queryByText(/preliminary/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/fault/i)).not.toBeInTheDocument();
  });

  it('labels an unreleased result preliminary and shows its faults', async () => {
    renderToday([
      entry({
        dogName: 'Ranger',
        checkInStatus: 'completed',
        isScored: true,
        resultStatus: 'qualified',
        resultTimeSeconds: 58,
        resultFaults: 2,
        resultLine: 'Qualified, 0:58.00',
        isPreliminary: true,
      }),
    ]);

    expect(await screen.findByText('Qualified, 0:58.00')).toBeInTheDocument();
    expect(screen.getByText('2 faults')).toBeInTheDocument();
    expect(screen.getByText('preliminary')).toBeInTheDocument();
  });

  it('shows faults only on a qualified run, like the at-show Completed tab', async () => {
    renderToday([
      entry({
        checkInStatus: 'completed',
        isScored: true,
        resultStatus: 'nq',
        resultTimeSeconds: 58,
        resultFaults: 3,
      }),
    ]);

    expect(await screen.findByText('Completed')).toBeInTheDocument();
    expect(screen.queryByText(/fault/i)).not.toBeInTheDocument();
  });

  it('does not display a result or time when visibility masked the score', () => {
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ isScored: true, checkInStatus: 'completed' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(screen.queryByText('Q')).not.toBeInTheDocument();
    expect(screen.queryByText(/58\.0s/)).not.toBeInTheDocument();
  });
});

describe('AtShowMyEntriesToday — check-in gives visible feedback', () => {
  beforeEach(() => {
    mockMutateAsync.mockReset();
    mockSync.mockReset();
    mockSync.mockResolvedValue(undefined);
  });

  it("pulls this show's rows back down after a successful check-in — the RPC write never reaches replicatedEntriesTable any other way, so the subscription would otherwise have nothing real to reconcile against", async () => {
    mockMutateAsync.mockResolvedValue(undefined);
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ checkInStatus: 'no-status' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Check in/ }));

    await waitFor(() => {
      expect(mockSync).toHaveBeenCalledWith('show-1');
    });
  });

  it('flips the badge to "Checked in" and hides the Check in button immediately on tap', async () => {
    mockMutateAsync.mockResolvedValue(undefined);
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ checkInStatus: 'no-status' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(screen.getByText('Not checked in')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Check in/ }));

    await waitFor(() => {
      expect(screen.getByText('Checked in')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Check in/ })).not.toBeInTheDocument();
  });

  it('rolls back the optimistic update if the check-in RPC fails', async () => {
    mockMutateAsync.mockRejectedValue(new Error('offline'));
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ checkInStatus: 'no-status' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Check in/ }));

    await waitFor(() => {
      expect(screen.getByText('Not checked in')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Check in/ })).toBeInTheDocument();
  });

  it('defers to fresh authoritative data once it arrives, even from another surface', async () => {
    mockMutateAsync.mockResolvedValue(undefined);
    const { rerender } = render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ checkInStatus: 'no-status' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Check in/ }));
    await waitFor(() => {
      expect(screen.getByText('Checked in')).toBeInTheDocument();
    });

    // A fresh fetch lands (dataUpdatedAt changed) showing the secretary
    // reverted the exhibitor back to not-checked-in — the stale optimistic
    // "Checked in" must not linger.
    rerender(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ checkInStatus: 'no-status' })]}
        isLoading={false}
        dataUpdatedAt={2}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Not checked in')).toBeInTheDocument();
    });
  });
});

// MYK9-774: a failed device read of this show's entries used to leave an
// exhibitor with "Your entries for this show haven't loaded yet" and nothing to
// do. It now says the device could not read them and offers a retry.
describe('AtShowMyEntriesToday — a failed device read', () => {
  it('says the entries could not be read and retries on request', async () => {
    const onRetry = vi.fn();
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[]}
        isLoading={false}
        dataUpdatedAt={0}
        loadFailed
        onRetry={onRetry}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(
      await screen.findByText("We couldn't read your entries on this device.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/haven't loaded yet/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the last list but marks it out of date when a later read fails', async () => {
    const onRetry = vi.fn();
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({})]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed
        onRetry={onRetry}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(await screen.findByText(/This may be out of date/)).toBeInTheDocument();
    expect(screen.getByRole('list')).toBeInTheDocument();
    expect(
      screen.queryByText("We couldn't read your entries on this device.")
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

// MYK9-800 follow-up: an owner production walk hit "Check-in failed — ask
// the secretary to check you in" because this page offered Check In for a
// class where self-check-in is off; `self_checkin_entry` refused the write.
describe('AtShowMyEntriesToday — never offers a check-in the server will refuse', () => {
  it('hides the Check in button and explains why when self-check-in is off for the class', async () => {
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ selfCheckinState: 'not-allowed' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: /Check in/ })).not.toBeInTheDocument();
    expect(await screen.findByText(/Self check-in is off for this class/)).toBeInTheDocument();
  });

  it('still shows the Check in button when self-check-in is enabled', async () => {
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ selfCheckinState: 'allowed' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(await screen.findByRole('button', { name: /Check in/ })).toBeInTheDocument();
  });

  // MYK9-800 follow-up P1 (Codex): an unresolved cascade (batch query error,
  // still loading, or the device is offline — this is a server RPC with no
  // replicated fallback) must show the same calm, non-actionable state as a
  // known 'not-allowed' class, never fall open to a tappable Check In.
  it('hides the Check in button and shows a calm message when self-check-in is unresolved', async () => {
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ selfCheckinState: 'unknown' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: /Check in/ })).not.toBeInTheDocument();
    expect(
      await screen.findByText(/Check-in isn't available right now\. Ask at the show desk\./)
    ).toBeInTheDocument();
  });
});

// MYK9-800 walk finding #2: the owner asked for the trial date and trial
// number alongside element/level/section so a multi-day show's rows are
// unambiguous.
describe('AtShowMyEntriesToday — row shows trial context (MYK9-800 finding #2)', () => {
  it("renders the trial's label ahead of the class name when it's known", async () => {
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ trialLabel: 'Trial 2 · Sun, Sep 27' })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(await screen.findByText('Trial 2 · Sun, Sep 27')).toBeInTheDocument();
    expect(screen.getByText('Novice Container')).toBeInTheDocument();
  });

  it('falls back to just the class name when the trial label is not known yet', async () => {
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({ trialLabel: null })]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    expect(await screen.findByText('Novice Container')).toBeInTheDocument();
  });
});

// MYK9-800 walk finding #3: the owner had no way back to the exhibitor
// dashboard from this show-day page.
describe('AtShowMyEntriesToday — back navigation (MYK9-800 finding #3)', () => {
  it('offers an Up control back to the dashboard', async () => {
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({})]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Dashboard' }));
    expect(mockNavigate).toHaveBeenCalledWith('/');
  });

  it('puts the ringside menu before the Up control, top-left (MYK9-1770)', async () => {
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        entries={[entry({})]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

    expectMenuBeforeUp(
      await screen.findByRole('button', { name: 'Ringside menu' }),
      screen.getByRole('button', { name: 'Dashboard' })
    );
  });
});

describe('AtShowMyEntriesToday — names the show above the heading (MYK9-1287)', () => {
  const renderToday = (showDateLabel: string | null, venue: string | null = null) =>
    render(
      <AtShowMyEntriesToday
        showId="show-1"
        showName="Spring Scent Trial"
        showDateLabel={showDateLabel}
        venue={venue}
        entries={[entry({})]}
        isLoading={false}
        dataUpdatedAt={1}
        loadFailed={false}
        onRetry={vi.fn()}
        onSeeAllClasses={vi.fn()}
      />
    );

  it('renders the show name, date and venue before the "Your dogs today" heading', () => {
    renderToday('Aug 1-3, 2030', 'Des Moines, IA');

    const heading = screen.getByRole('heading', { name: 'Your dogs today' });
    for (const text of ['Spring Scent Trial', 'Aug 1-3, 2030', 'Des Moines, IA']) {
      const node = screen.getByText(text);
      expect(node.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('renders no date or venue line when there is none', () => {
    renderToday(null);

    expect(screen.getByText('Spring Scent Trial')).toBeInTheDocument();
    expect(screen.getByTestId('at-show-identity').querySelectorAll('p')).toHaveLength(1);
  });
});
