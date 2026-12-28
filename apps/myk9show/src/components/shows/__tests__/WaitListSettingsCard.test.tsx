import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render, createTestQueryClient } from '@/test/utils/testUtils';
import { judgeDayCapacityKey } from '@/hooks/queries/useJudgeDayCapacity';
import { classAvailabilityQueryKey } from '@/hooks/useClassAvailability';
import { WaitListSettingsCard } from '../WaitListSettingsCard';
import { StagedCardsHarness } from '@/test/utils/stagedCardsHarness';

// ---------------------------------------------------------------------------
// Supabase mock (vi.hoisted ensures the factory runs before vi.mock hoisting)
// ---------------------------------------------------------------------------

const { mockFrom, mockSingle, mockUpdate, mockUpdateEq } = vi.hoisted(() => {
  const mockSingle = vi.fn();
  const mockEq = vi.fn(() => ({ single: mockSingle }));
  const mockSelect = vi.fn(() => ({ eq: mockEq }));

  const mockUpdateEq = vi.fn();
  const mockUpdate = vi.fn(() => ({
    eq: (...args: unknown[]) => {
      const result = mockUpdateEq(...args) as Promise<unknown>;
      // The entry method asks for the updated row back (.select) to confirm it saved.
      return Object.assign(result, { select: () => result });
    },
  }));

  const mockFrom = vi.fn((_table?: string) => ({ select: mockSelect, update: mockUpdate }));

  return { mockFrom, mockSingle, mockUpdate, mockUpdateEq };
});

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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    default_judge_day_capacity: 125,
    mail_in_strategy: 'none',
    mail_in_value: null,
    mail_in_deadline: null,
    mail_in_auto_release: false,
    mail_in_release_date: null,
    waitlist_payment_deadline_hours: 48,
    waitlist_limit: null,
    waitlist_close_date: null,
    waitlist_close_time: null,
    entry_close_date: null,
    entry_close_time: null,
    waitlist_auto_offer: true,
    allow_waitlist: false,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

/** The panel leaves Save on and refuses the click, writing nothing. */
async function expectSaveRefused() {
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  await act(() => new Promise(resolve => setTimeout(resolve, 0)));
  expect(mockUpdate).not.toHaveBeenCalled();
}

describe('WaitListSettingsCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: query returns a show row
    mockSingle.mockResolvedValue({ data: makeRow(), error: null });
    // Default: update succeeds
    mockUpdateEq.mockResolvedValue({ data: [{ id: 'show-1' }], error: null });
  });

  // MYK9-3700: the judge limit is Entry limits' alone, so this card neither shows nor writes it.
  it('has no judge limit field, and a save leaves that column alone', async () => {
    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );
    await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
    expect(screen.queryByLabelText('Judge Daily Capacity')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
      target: { value: '72' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({ waitlist_payment_deadline_hours: 72 })
    );
  });

  it('saves the waitlist size and closing moment, and clears them when blank (MYK9-3059)', async () => {
    const user = userEvent.setup();
    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );
    await waitFor(() => expect(screen.getByLabelText('Waitlist size')).toHaveValue(null));
    expect(screen.getByLabelText('Waitlist closing time')).toBeDisabled();

    await user.type(screen.getByLabelText('Waitlist size'), '12');
    fireEvent.change(screen.getByLabelText('Waitlist closes'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('Waitlist closing time'), {
      target: { value: '17:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          waitlist_limit: 12,
          waitlist_close_date: '2027-03-01',
          waitlist_close_time: '17:00',
        })
      );
    });
  });

  it('clears a saved size and closing moment back to null (MYK9-3059)', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({
        waitlist_limit: 8,
        waitlist_close_date: '2027-03-01T00:00:00+00:00',
        waitlist_close_time: '17:00:00',
      }),
      error: null,
    });
    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );
    await waitFor(() => expect(screen.getByLabelText('Waitlist size')).toHaveValue(8));
    fireEvent.change(screen.getByLabelText('Waitlist size'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Waitlist closes'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          waitlist_limit: null,
          waitlist_close_date: null,
          waitlist_close_time: null,
        })
      );
    });
  });

  it('refuses a waitlist closing day after the entry close day (MYK9-3059)', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({ entry_close_date: '2027-02-20T00:00:00+00:00' }),
      error: null,
    });
    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );
    await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
    // A real edit, so only the refusal below keeps Save off.
    fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
      target: { value: '72' },
    });
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Waitlist closes'), { target: { value: '2027-03-01' } });
    await expectSaveRefused();
    expect(screen.getByText(/cannot stay open after entries close/)).toBeVisible();
  });

  it('refuses a same-day waitlist closing time after the entry close time (MYK9-3059)', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({
        entry_close_date: '2027-02-20T00:00:00+00:00',
        entry_close_time: '12:00:00',
      }),
      error: null,
    });
    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );
    await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
    // A real edit, so only the refusal below keeps Save off.
    fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
      target: { value: '72' },
    });
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Waitlist closes'), { target: { value: '2027-02-20' } });
    await expectSaveRefused();
    fireEvent.change(screen.getByLabelText('Waitlist closing time'), {
      target: { value: '11:00' },
    });
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
  });

  it('refuses a size that is not a whole number of 1 or more (MYK9-3059)', async () => {
    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );
    await waitFor(() => expect(screen.getByLabelText('Waitlist size')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Waitlist size'), { target: { value: '0' } });
    await expectSaveRefused();
    expect(screen.getByText(/whole number of 1 or more/)).toBeVisible();
  });

  it('shows "Reserved Spots" input when strategy is fixed', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({ mail_in_strategy: 'fixed', mail_in_value: 10 }),
      error: null,
    });

    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Reserved Spots')).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Reserved Percentage')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Mail-In Deadline')).not.toBeInTheDocument();
  });

  it('shows "Reserved Percentage" input when strategy is percentage', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({ mail_in_strategy: 'percentage', mail_in_value: 20 }),
      error: null,
    });

    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Reserved Percentage')).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Reserved Spots')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Mail-In Deadline')).not.toBeInTheDocument();
  });

  it('replaces a legacy deadline strategy with none only when settings are saved', async () => {
    mockSingle.mockResolvedValue({
      data: makeRow({ mail_in_strategy: 'deadline', mail_in_deadline: '2026-05-01' }),
      error: null,
    });

    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled();
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(screen.getByText(/Deadline reservations did not hold any spots/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
      target: { value: '72' },
    });
    expect(screen.queryByLabelText('Reserved Spots')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Reserved Percentage')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ mail_in_strategy: 'none', mail_in_deadline: null })
      );
    });
    expect(screen.queryByLabelText('Mail-In Deadline')).not.toBeInTheDocument();
  });

  it('offers only strategies that reserve spots as described', async () => {
    const user = userEvent.setup();
    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );
    await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
    expect(screen.getByText('No spots are reserved for mail-in entries.')).toBeVisible();
    await user.click(screen.getByRole('combobox', { name: 'Mail-In Reservation Strategy' }));
    // Wait for the popup before asserting an absence, or the absence passes on a closed list.
    const fixedCount = await screen.findByRole('option', { name: 'Fixed Count' });
    expect(screen.queryByRole('option', { name: 'Deadline' })).not.toBeInTheDocument();
    await user.click(fixedCount);
    expect(await screen.findByText(/Hold this many spots per judge day/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('Reserved Spots'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ mail_in_strategy: 'fixed', mail_in_value: 10 })
      )
    );
  });

  it('Save button submits updated config', async () => {
    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>
    );

    // Wait for data to load
    await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());

    // Change a number
    const deadlineInput = screen.getByLabelText('Payment Deadline (hours)');
    fireEvent.change(deadlineInput, { target: { value: '72' } });

    // Click save
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ waitlist_payment_deadline_hours: 72 })
      );
      expect(mockUpdateEq).toHaveBeenCalledWith('id', 'show-1');
    });
  });

  // The Waitlist tab's Full / spots-available cards derive from these settings (Codex review of #2735).
  it('a successful save refreshes the judge-day capacity cards', async () => {
    mockUpdateEq.mockResolvedValue({ data: [{ id: 'show-1' }], error: null });
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    render(
      <StagedCardsHarness>
        <WaitListSettingsCard showId="show-1" />
      </StagedCardsHarness>,
      { queryClient }
    );
    await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
      target: { value: '72' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: judgeDayCapacityKey('show-1') })
    );
  });

  // MYK9-3184: nothing on the card saves by itself; the switches are staged like every other field.
  describe('automatic offers switch', () => {
    const switchName = 'Offer open spots automatically';

    it('shows the stored setting: on, with what that means', async () => {
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      await waitFor(() => expect(screen.getByRole('switch', { name: switchName })).toBeChecked());
      expect(
        screen.getByText(/the next dog in line is offered it within 15 minutes/)
      ).toBeVisible();
    });

    it('shows a show that offers by hand as off', async () => {
      mockSingle.mockResolvedValue({ data: makeRow({ waitlist_auto_offer: false }), error: null });
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      await waitFor(() =>
        expect(screen.getByRole('switch', { name: switchName })).not.toBeChecked()
      );
      expect(
        screen.getByText('You offer every open spot yourself, from the queue below.')
      ).toBeVisible();
    });

    it('writes nothing until Save, then saves only the switch that moved', async () => {
      const user = userEvent.setup();
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      const toggle = await screen.findByRole('switch', { name: switchName });
      await waitFor(() => expect(toggle).toBeChecked());

      await user.click(toggle);

      expect(toggle).not.toBeChecked();
      expect(mockUpdate).not.toHaveBeenCalled();
      // What the refetch after the save reads back.
      mockSingle.mockResolvedValue({ data: makeRow({ waitlist_auto_offer: false }), error: null });
      await user.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
      expect(mockFrom).toHaveBeenCalledWith('shows');
      expect(mockUpdate).toHaveBeenCalledWith({ waitlist_auto_offer: false });
      expect(mockUpdateEq).toHaveBeenCalledWith('id', 'show-1');
      await waitFor(() => expect(toggle).not.toBeChecked());
    });

    it('a failed save says so and keeps the staged position for another try', async () => {
      mockUpdateEq.mockResolvedValue({ data: null, error: { message: 'permission denied' } });
      const user = userEvent.setup();
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      const toggle = await screen.findByRole('switch', { name: switchName });
      await waitFor(() => expect(toggle).toBeChecked());

      await user.click(toggle);
      await user.click(screen.getByRole('button', { name: 'Save Changes' }));

      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save these settings");
      expect(toggle).not.toBeChecked();
      expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    });
  });

  // MYK9-1019: one show-wide "Allow waitlists"; classes follow it unless set on their own.
  describe('allow waitlists switch', () => {
    const switchName = 'Allow waitlists';

    it('shows the stored setting: off by default, with what that means', async () => {
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      const toggle = await screen.findByRole('switch', { name: switchName });
      await waitFor(() => expect(mockSingle).toHaveBeenCalled());
      expect(toggle).not.toBeChecked();
      expect(toggle).toHaveAccessibleDescription(/new entries are turned away/);
    });

    it('shows a show that takes waitlists as on', async () => {
      mockSingle.mockResolvedValue({ data: makeRow({ allow_waitlist: true }), error: null });
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      const toggle = await screen.findByRole('switch', { name: switchName });
      await waitFor(() => expect(toggle).toBeChecked());
      expect(toggle).toHaveAccessibleDescription(/new entries join the waitlist/);
    });

    it('turning it on saves with Save, with a number edit, and refreshes class availability', async () => {
      const user = userEvent.setup();
      const queryClient = createTestQueryClient();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>,
        { queryClient }
      );
      const toggle = await screen.findByRole('switch', { name: switchName });
      await waitFor(() => expect(toggle).not.toBeDisabled());
      fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
        target: { value: '72' },
      });

      await user.click(toggle);
      expect(mockUpdate).not.toHaveBeenCalled();
      mockSingle.mockResolvedValue({
        data: makeRow({ allow_waitlist: true, waitlist_payment_deadline_hours: 72 }),
        error: null,
      });
      await user.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
      expect(mockUpdate).toHaveBeenCalledWith({
        allow_waitlist: true,
        waitlist_payment_deadline_hours: 72,
      });
      expect(mockUpdateEq).toHaveBeenCalledWith('id', 'show-1');
      await waitFor(() => expect(toggle).toBeChecked());
      expect(invalidate).toHaveBeenCalledWith({ queryKey: classAvailabilityQueryKey('show-1') });
      expect(screen.getByRole('switch', { name: 'Offer open spots automatically' })).toBeChecked();
    });

    it('Save leaves a switch that did not move out of the write', async () => {
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
      fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
        target: { value: '72' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
      await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
      expect(mockUpdate.mock.calls[0]).toEqual([
        expect.not.objectContaining({
          allow_waitlist: expect.anything(),
          waitlist_auto_offer: expect.anything(),
        }),
      ]);
    });
  });

  describe('save feedback (MYK9-3184)', () => {
    it('keeps Save off until something changes', async () => {
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
      expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
        target: { value: '72' },
      });
      expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    });

    it('goes clean after a save', async () => {
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
      fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
        target: { value: '72' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled()
      );
      // And a later edit is staged again.
      fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
        target: { value: '96' },
      });
      expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    });
  });

  // docs/INTENT.md § Accessibility First: the switch track is 20px, so its label is the 44px
  // target. jsdom has no layout, so this proves the label really operates the switch (a click on
  // it saves) and carries the floor token; the geometry itself is the measurement sweep's job.
  it.each([
    ['allow-waitlists', 'Allow waitlists', { allow_waitlist: true }],
    ['auto-offer', 'Offer open spots automatically', { waitlist_auto_offer: false }],
  ])(
    '"%s": clicking its label flips the switch, and the label keeps the 44px floor',
    async (id, name, payload) => {
      const user = userEvent.setup();
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      const toggle = await screen.findByRole('switch', { name });
      await waitFor(() => expect(toggle).not.toBeDisabled());
      const label = document.querySelector(`label[for="${id}"]`) as HTMLLabelElement | null;
      expect(label).not.toBeNull();
      expect(label!.className.split(/\s+/)).toContain('min-h-11');

      await user.click(label!);

      await user.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith(payload));
    }
  );

  describe('how entries are accepted (MYK9-3045)', () => {
    it('saves random draw with Save, touching only entry_method', async () => {
      const user = userEvent.setup();
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );

      const select = await screen.findByRole('combobox', { name: 'How entries are accepted' });
      await waitFor(() => expect(select).not.toBeDisabled());
      await user.click(select);
      await user.click(await screen.findByRole('option', { name: 'Random draw' }));
      expect(mockUpdate).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith({ entry_method: 'random_draw' }));
      expect(mockUpdate).toHaveBeenCalledTimes(1);
    });

    it('does not offer random draw while spots are held for mail-in entries', async () => {
      mockSingle.mockResolvedValue({
        data: makeRow({ mail_in_strategy: 'fixed', mail_in_value: 10 }),
        error: null,
      });
      const user = userEvent.setup();
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );

      const select = await screen.findByRole('combobox', { name: 'How entries are accepted' });
      await waitFor(() => expect(select).not.toBeDisabled());
      await user.click(select);

      expect(await screen.findByRole('option', { name: 'Random draw' })).toHaveAttribute(
        'aria-disabled',
        'true'
      );
      expect(screen.getByText(/Set the mail-in reservation to None first/)).toBeVisible();
    });

    it('treats an update that changed no row as a failed save', async () => {
      mockUpdateEq.mockResolvedValue({ data: [], error: null });
      const user = userEvent.setup();
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );

      const select = await screen.findByRole('combobox', { name: 'How entries are accepted' });
      await waitFor(() => expect(select).not.toBeDisabled());
      await user.click(select);
      await user.click(await screen.findByRole('option', { name: 'Random draw' }));
      await user.click(screen.getByRole('button', { name: 'Save Changes' }));

      expect(await screen.findByRole('alert')).toBeVisible();
      expect(window.localStorage.getItem('myk9.showEntryPhase.v3.show-1')).toBeNull();
    });

    it('says why the method cannot change once the show has entries', async () => {
      mockUpdateEq.mockResolvedValue({ data: null, error: { code: '55000', message: 'locked' } });
      const user = userEvent.setup();
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );

      const select = await screen.findByRole('combobox', { name: 'How entries are accepted' });
      await waitFor(() => expect(select).not.toBeDisabled());
      await user.click(select);
      await user.click(await screen.findByRole('option', { name: 'Random draw' }));
      await user.click(screen.getByRole('button', { name: 'Save Changes' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/can no longer change/);
    });
  });
  describe('what a save writes (MYK9-3184 review)', () => {
    it('stays locked, and says so, when the stored settings cannot be read', async () => {
      mockSingle.mockResolvedValue({ data: null, error: { message: 'offline' } });
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load these settings");
      expect(screen.getByLabelText('Payment Deadline (hours)')).toBeDisabled();
      expect(screen.getByRole('switch', { name: 'Allow waitlists' })).toHaveAttribute(
        'aria-disabled',
        'true'
      );
      expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
    });

    it('locks every field until the stored settings arrive, so Save cannot write placeholders', async () => {
      let release: (value: unknown) => void = () => {};
      mockSingle.mockReturnValue(new Promise(resolve => (release = resolve)));
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      const capacity = await screen.findByLabelText('Payment Deadline (hours)');
      expect(capacity).toBeDisabled();
      expect(screen.getByLabelText('Waitlist size')).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
      release({ data: makeRow(), error: null });
      await waitFor(() => expect(capacity).toBeEnabled());
    });

    it('sends only the columns that changed', async () => {
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
      fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
        target: { value: '72' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
      await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
      expect(mockUpdate).toHaveBeenCalledWith({ waitlist_payment_deadline_hours: 72 });
    });

    it('treats an update that changed no row as a failed save, not Saved', async () => {
      mockUpdateEq.mockResolvedValue({ data: [], error: null });
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
      fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
        target: { value: '72' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save these settings");
    });

    it('refuses a held-spots strategy with no number', async () => {
      const user = userEvent.setup();
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>
      );
      await waitFor(() => expect(screen.getByLabelText('Payment Deadline (hours)')).toBeEnabled());
      await user.click(screen.getByRole('combobox', { name: 'Mail-In Reservation Strategy' }));
      await user.click(await screen.findByRole('option', { name: 'Fixed Count' }));
      await expectSaveRefused();
      fireEvent.change(screen.getByLabelText('Reserved Spots'), { target: { value: '5' } });
      expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    });

    it('leaving random draw writes the method first, then the settings, with its follow-ups', async () => {
      mockSingle.mockResolvedValue({ data: makeRow({ entry_method: 'random_draw' }), error: null });
      const user = userEvent.setup();
      const queryClient = createTestQueryClient();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>,
        { queryClient }
      );
      const select = await screen.findByRole('combobox', { name: 'How entries are accepted' });
      await waitFor(() => expect(select).toHaveTextContent('Random draw'));
      await user.click(select);
      await user.click(await screen.findByRole('option', { name: 'First received' }));
      fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
        target: { value: '72' },
      });
      await user.click(screen.getByRole('button', { name: 'Save Changes' }));

      await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(2));
      expect(mockUpdate.mock.calls[0]).toEqual([{ entry_method: 'first_received' }]);
      expect(mockUpdate.mock.calls[1]).toEqual([{ waitlist_payment_deadline_hours: 72 }]);
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['show-entry-method', 'show-1'] });
    });

    it('runs the method follow-ups even when the settings write fails afterwards', async () => {
      mockSingle.mockResolvedValue({ data: makeRow({ entry_method: 'random_draw' }), error: null });
      mockUpdateEq
        .mockResolvedValueOnce({ data: [{ id: 'show-1' }], error: null })
        .mockResolvedValue({ data: null, error: { code: '23514', message: 'value required' } });
      const user = userEvent.setup();
      const queryClient = createTestQueryClient();
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      render(
        <StagedCardsHarness>
          <WaitListSettingsCard showId="show-1" />
        </StagedCardsHarness>,
        { queryClient }
      );
      const select = await screen.findByRole('combobox', { name: 'How entries are accepted' });
      await waitFor(() => expect(select).toHaveTextContent('Random draw'));
      await user.click(select);
      await user.click(await screen.findByRole('option', { name: 'First received' }));
      fireEvent.change(screen.getByLabelText('Payment Deadline (hours)'), {
        target: { value: '72' },
      });
      await user.click(screen.getByRole('button', { name: 'Save Changes' }));

      expect(await screen.findByRole('alert')).toBeVisible();
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['show-entry-method', 'show-1'] });
    });
  });
});
