import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { DayOfEntryCard } from '../DayOfEntryCard';
import { StagedCardsHarness } from '@/test/utils/stagedCardsHarness';

const { mockFrom, mockSingle, mockSelect, mockUpdate, mockUpdateEq, mockSaved } = vi.hoisted(() => {
  const mockSingle = vi.fn();
  const mockEq = vi.fn(() => ({ single: mockSingle }));
  const mockSelect = vi.fn(() => ({ eq: mockEq }));
  const mockSaved = vi.fn();
  const mockUpdateSelect = vi.fn(() => ({ single: mockSaved }));
  const mockUpdateEq = vi.fn(() => ({ select: mockUpdateSelect }));
  const mockUpdate = vi.fn(() => ({ eq: mockUpdateEq }));
  const mockFrom = vi.fn((_table?: string) => ({ select: mockSelect, update: mockUpdate }));
  return { mockFrom, mockSingle, mockSelect, mockUpdate, mockUpdateEq, mockSaved };
});

const network = vi.hoisted(() => ({ online: true }));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => network.online }));

const mockSyncTable = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@/hooks/useOptionalReplicationSyncActions', () => ({
  useOptionalReplicationSyncActions: () => ({ syncTable: mockSyncTable }),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => mockFrom(table),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    accepts_day_of_entries: false,
    early_discount_ends_on: null,
    pre_entry_fee: 25,
    day_of_show_fee: 30,
    entry_close_date: '2027-03-06T00:00:00+00:00',
    entry_close_time: '12:00:00',
    trials: [{ date: '2027-03-06', planned_start_time: '9:00 AM', deleted_at: null }],
    ...overrides,
  };
}

const SWITCH = 'We take day-of entries';

describe('DayOfEntryCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    network.online = true;
    mockSingle.mockResolvedValue({ data: makeRow(), error: null });
    mockSaved.mockResolvedValue({ data: { id: 'show-1' }, error: null });
  });

  it('is off by default and saves only its own column when turned on', async () => {
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    const toggle = await screen.findByRole('switch', { name: SWITCH });
    await waitFor(() => expect(toggle).not.toHaveAttribute('aria-disabled', 'true'));
    expect(toggle).not.toBeChecked();
    expect(mockSelect).toHaveBeenCalledWith(
      'accepts_day_of_entries, early_discount_ends_on, pre_entry_fee, day_of_show_fee, entry_close_date, entry_close_time, trials(date, planned_start_time, deleted_at)'
    );
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith({ accepts_day_of_entries: true }));
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'show-1');
    await waitFor(() => expect(toggle).toBeChecked());
    expect(screen.getByRole('link', { name: 'Print the Show Flyer' })).toHaveAttribute(
      'href',
      '/shows/show-1/reports?report=show-flyer'
    );
  });

  it('will not turn on while the close is not the first trial day, and says why', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({ entry_close_date: '2027-03-01T00:00:00+00:00' }),
      error: null,
    });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    const toggle = await screen.findByRole('switch', { name: SWITCH });
    await screen.findByText(/need entries to close on the first trial day/);
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('will not turn on when the close is under an hour before the start', async () => {
    mockSingle.mockResolvedValue({ data: makeRow({ entry_close_time: '07:30:00' }), error: null });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    await screen.findByText(/cannot close earlier than one hour before the first trial starts/);
    expect(await screen.findByRole('switch', { name: SWITCH })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('lets a show that is on be turned off even when its close no longer fits', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({ accepts_day_of_entries: true, entry_close_time: '07:30:00' }),
      error: null,
    });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    const toggle = await screen.findByRole('switch', { name: SWITCH });
    await waitFor(() => expect(toggle).toBeChecked());
    expect(toggle).not.toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({
        accepts_day_of_entries: false,
        early_discount_ends_on: null,
      })
    );
  });

  it('names the database refusal when a save is refused anyway', async () => {
    mockSaved.mockResolvedValue({
      data: null,
      error: { message: 'refused', hint: 'close_too_early' },
    });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    const toggle = await screen.findByRole('switch', { name: SWITCH });
    await waitFor(() => expect(toggle).not.toHaveAttribute('aria-disabled', 'true'));
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await screen.findByText(/cannot close earlier than one hour before the first trial starts/);
    // The flip is kept for another try.
    expect(toggle).toBeChecked();
    // A refusal never locks the switch: it is the save's own message, not the saved state.
    expect(toggle).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('needs a connection to change', async () => {
    network.online = false;
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    expect(
      await screen.findByText('Changing this setting needs a connection.')
    ).toBeInTheDocument();
    expect(await screen.findByRole('switch', { name: SWITCH })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('saves the early-discount end date alone and clears it when turned off (MYK9-3085)', async () => {
    mockSingle.mockResolvedValue({ data: makeRow({ accepts_day_of_entries: true }), error: null });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    const field = await screen.findByLabelText('Early-entry discount ends (optional)');
    await userEvent.type(field, '2027-02-20');
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({ early_discount_ends_on: '2027-02-20' })
    );
    // MYK9-3098: registration prices from the replicated show, so the save pulls it.
    await waitFor(() => expect(mockSyncTable).toHaveBeenCalledWith('shows'));
    // The field never reaches the first trial day, when the day-of price applies.
    expect(field).toHaveAttribute('max', '2027-03-05');

    await userEvent.click(screen.getByRole('switch', { name: SWITCH }));
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({
        accepts_day_of_entries: false,
        early_discount_ends_on: null,
      })
    );
  });

  it('refuses the first trial day itself: the day-of price applies then (MYK9-3098)', async () => {
    mockSingle.mockResolvedValue({ data: makeRow({ accepts_day_of_entries: true }), error: null });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    const field = await screen.findByLabelText('Early-entry discount ends (optional)');
    expect(field).toHaveAttribute('max', '2027-03-05');
    await userEvent.type(field, '2027-03-06');
    await userEvent.tab();
    expect(await screen.findByText(/has to end before the first trial day/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await act(() => new Promise(resolve => setTimeout(resolve, 0)));
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('refuses a date after the first trial and says so, without saving (MYK9-3085)', async () => {
    mockSingle.mockResolvedValue({ data: makeRow({ accepts_day_of_entries: true }), error: null });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    const field = await screen.findByLabelText('Early-entry discount ends (optional)');
    await userEvent.type(field, '2027-03-09');
    await userEvent.tab();
    expect(await screen.findByText(/has to end before the first trial day/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await act(() => new Promise(resolve => setTimeout(resolve, 0)));
    expect(mockUpdate).not.toHaveBeenCalled();

    // Switching off removes the field and its message; switching back on starts clean.
    const toggle = screen.getByRole('switch', { name: SWITCH });
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    await userEvent.click(toggle);
    await screen.findByLabelText('Early-entry discount ends (optional)');
    expect(screen.queryByText(/has to end before the first trial day/)).toBeNull();
  });

  it('flags a stored date that is now after the first trial (MYK9-3085)', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({ accepts_day_of_entries: true, early_discount_ends_on: '2027-04-01' }),
      error: null,
    });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    expect(await screen.findByText(/premium leaves it out/)).toBeInTheDocument();
  });

  it('says the date sets the price from the next day (MYK9-3098)', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({ accepts_day_of_entries: true, early_discount_ends_on: '2027-02-20' }),
      error: null,
    });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    expect(
      await screen.findByText(/from the next day new entries are charged your day-of fee/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/does not change what entries cost/)).toBeNull();
  });

  it('warns when the day-of fee is not higher, so the date changes no price (MYK9-3098)', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({
        accepts_day_of_entries: true,
        early_discount_ends_on: '2027-02-20',
        day_of_show_fee: 25,
      }),
      error: null,
    });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    expect(await screen.findByText(/does not change what entries cost/)).toBeInTheDocument();
  });

  it('shows no discount field while day-of entries are off (MYK9-3085)', async () => {
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    await screen.findByRole('switch', { name: SWITCH });
    expect(screen.queryByLabelText('Early-entry discount ends (optional)')).toBeNull();
  });

  // MYK9-3680: putting the saved date back leaves nothing to save.
  it('stops counting as unsaved when the stored discount date is put back', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({ accepts_day_of_entries: true, early_discount_ends_on: '2027-02-20' }),
      error: null,
    });
    mockSaved.mockResolvedValue({ data: null, error: { message: 'offline' } });
    render(
      <StagedCardsHarness>
        <DayOfEntryCard showId="show-1" />
      </StagedCardsHarness>
    );
    const field = await screen.findByLabelText('Early-entry discount ends (optional)');
    fireEvent.change(field, { target: { value: '2027-02-21' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await screen.findByText(/Couldn't save that date/);
    const save = screen.getByRole('button', { name: 'Save Changes' });
    expect(save).toBeEnabled();

    fireEvent.change(field, { target: { value: '2027-02-20' } });

    await waitFor(() => expect(save).toBeDisabled());
    expect(screen.queryByText(/Couldn't save that date/)).not.toBeInTheDocument();
  });
});
