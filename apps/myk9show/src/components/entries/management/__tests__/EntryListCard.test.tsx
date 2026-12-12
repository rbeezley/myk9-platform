import { getStatusDescriptor } from '@/components/status';
import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
// Custom render wraps QueryClient/Auth/Router — EntryListCard always mounts
// RefundEntryDialog, which now reads the policy snapshot via React Query.
import { render } from '@/test/utils/testUtils';
import { EntryListCard } from '../EntryListCard';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry, EntryClass } from '@/types/entry-management-types';

vi.mock('@/components/common/CheckInStatusIndicator', () => ({
  CheckInStatusIndicator: ({ status }: { status: string }) => (
    <span data-testid="checkin-status">{status}</span>
  ),
}));

vi.mock('@/components/entries/EmailStatusIcon', () => ({
  EmailStatusIcon: () => null,
}));

// The shared delete dialog's server and device halves (features/delete).
const deleteMocks = vi.hoisted(() => ({
  preview: vi.fn(),
  remove: vi.fn(),
  purge: vi.fn(),
  offerUndo: vi.fn(),
}));
vi.mock('@/features/delete/deletePreview', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/delete/deletePreview')>()),
  fetchDeletePreview: deleteMocks.preview,
}));
vi.mock('@/features/delete/deleteUnsyncedWork', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/delete/deleteUnsyncedWork')>()),
  deviceHasUnsavedWork: vi.fn().mockResolvedValue({ total: 0, failed: 0 }),
}));
vi.mock('@/features/delete/deleteServer', () => ({
  softDeleteOnServer: deleteMocks.remove,
  restoreOnServer: vi.fn(),
}));
vi.mock('@/features/delete/deleteLocalState', () => ({
  reconcileLocalDeletion: deleteMocks.purge,
}));
vi.mock('@/features/delete/deleteUndoToast', () => ({ offerUndoToast: deleteMocks.offerUndo }));

function makeClass(overrides: Partial<EntryClass> = {}): EntryClass {
  return {
    id: 'cls-1',
    name: 'Novice A',
    number: '101',
    fee: 25,
    status: 'entered',
    checkInStatus: 'no-status' as EntryClass['checkInStatus'],
    ...overrides,
  };
}

function makeEntry(overrides: Partial<EntryManagementEntry> = {}): EntryManagementEntry {
  return {
    id: 'entry-1',
    registrationId: 'reg-1',
    entryNumber: '#1',
    showId: 'show-1',
    dogId: 'dog-1',
    dogName: 'Fido',
    ownerName: 'Jane Smith',
    ownerEmail: 'jane@test.com',
    handlerName: 'Jane Smith',
    classes: [makeClass()],
    totalFee: 50,
    paidAmount: 50,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    submittedAt: new Date('2026-01-01'),
    lastUpdated: new Date('2026-01-01'),
    ...overrides,
  };
}

const defaultProps = {
  entries: [makeEntry()],
  onStatusChange: vi.fn(),
  onCheckInStatusChange: vi.fn(),
  onOpenArmbandDialog: vi.fn(),
  onEntryRemoved: vi.fn(),
};

describe('EntryListCard - fee line (MYK9-2283)', () => {
  it('shows the fee with no per-entry Paid amount', () => {
    render(
      <EntryListCard
        {...defaultProps}
        entries={[makeEntry({ totalFee: 30, paidAmount: 0, paymentStatus: PaymentStatus.PENDING })]}
      />
    );
    expect(screen.getByText('Fee: $30')).toBeInTheDocument();
    expect(screen.queryByText(/Paid:/)).toBeNull();
  });
});

describe('EntryListCard - Assign armband (MYK9-1672)', () => {
  it('renders Assign for an entry with no armband when the prop is absent', () => {
    render(<EntryListCard {...defaultProps} />);
    expect(screen.getByRole('button', { name: 'Assign armband to Fido' })).toBeInTheDocument();
  });

  it('renders no Assign when hideAssignArmband claims the entry, but keeps Change armband', () => {
    const { rerender } = render(<EntryListCard {...defaultProps} hideAssignArmband={() => true} />);
    expect(screen.queryByRole('button', { name: /Assign armband/ })).toBeNull();

    rerender(
      <EntryListCard
        {...defaultProps}
        entries={[makeEntry({ armbandNumber: '42' })]}
        hideAssignArmband={() => true}
      />
    );
    expect(screen.getByRole('button', { name: /change armband for Fido/i })).toBeInTheDocument();
  });
});

describe('EntryListCard - Change handler… lives in an always-present row menu (MYK9-928)', () => {
  const cases: Array<[string, Partial<EntryManagementEntry>]> = [
    ['an ordinary entry', {}],
    ['a MOVED entry, which has no status popover', { entryStatus: EntryStatus.MOVED }],
    [
      'an entry with no status transitions',
      { entryStatus: EntryStatus.CANCELLED, classes: [makeClass()] },
    ],
    ['an entry with no classes', { classes: [] }],
  ];

  it.each(cases)(
    '%s: has no pencil, and Change handler… is the first row-menu item',
    async (_n, over) => {
      const user = userEvent.setup();
      const onOpenEditEntry = vi.fn();
      const entry = makeEntry(over);
      render(
        <EntryListCard {...defaultProps} entries={[entry]} onOpenEditEntry={onOpenEditEntry} />
      );

      expect(
        screen.queryByRole('button', { name: /edit entry for Fido/i })
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Actions for Fido' }));
      const items = await screen.findAllByRole('menuitem');
      expect(items[0]).toHaveTextContent('Change handler…');

      await user.click(items[0] as HTMLElement);
      expect(onOpenEditEntry).toHaveBeenCalledWith(entry);
    }
  );

  it('renders the row menu without Edit when the viewer has no editor to open', async () => {
    const { user } = render(<EntryListCard {...defaultProps} entries={[makeEntry()]} />);
    await user.click(screen.getByRole('button', { name: 'Actions for Fido' }));
    expect(screen.queryByRole('menuitem', { name: 'Change handler…' })).not.toBeInTheDocument();
    expect(await screen.findByRole('menuitem', { name: /^Remove entry/ })).toBeInTheDocument();
  });
});

describe('EntryListCard - check-in button affordance', () => {
  it('renders check-in status button with cursor-pointer class', () => {
    render(<EntryListCard {...defaultProps} />);

    const statusIndicator = screen.getByTestId('checkin-status');
    const button = statusIndicator.closest('button');
    expect(button).toHaveClass('cursor-pointer');
  });

  it('renders the check-in status control as plain text, not a bordered box', () => {
    render(<EntryListCard {...defaultProps} />);

    const statusIndicator = screen.getByTestId('checkin-status');
    const button = statusIndicator.closest('button');
    expect(button).not.toHaveClass('border');
  });

  // Each chip control still names its own action distinctly. The names now also
  // LEAD with the control's visible text, which WCAG 2.5.3 (Label in Name)
  // requires: an aria-label that replaces the visible text leaves a speech-input
  // user unable to activate the control by saying what they can see.
  it('names chip-style armband, entry status, and check-in controls by visible label and action', () => {
    render(
      <EntryListCard
        {...defaultProps}
        entries={[makeEntry({ armbandNumber: '42', classes: [makeClass({ name: 'Novice A' })] })]}
      />
    );

    const armband = screen.getByRole('button', { name: /change armband for Fido/i });
    const status = screen.getByRole('button', {
      name: /change entry status for Fido in Novice A/i,
    });
    const checkIn = screen.getByRole('button', {
      name: /change check-in status for Fido in Novice A/i,
    });

    // The visible text of each control must appear in its accessible name.
    // The status and check-in chips render their label from
    // `getStatusDescriptor`, so assert against that same source rather than
    // against `textContent` -- CheckInStatusIndicator is mocked here, and
    // comparing to the mock's output would only test the mock.
    expect(armband).toHaveAccessibleName(/^42,/);
    expect(status.getAttribute('aria-label')).toContain(
      getStatusDescriptor('entry', 'accepted').label
    );
    expect(checkIn.getAttribute('aria-label')).toContain(
      getStatusDescriptor('entry', 'no-status').label
    );
  });

  it('renders check-in buttons for all classes in an entry', () => {
    const entry = makeEntry({
      classes: [
        makeClass({ id: 'cls-1', name: 'Novice A' }),
        makeClass({ id: 'cls-2', name: 'Open B' }),
      ],
    });
    render(<EntryListCard {...defaultProps} entries={[entry]} />);

    const indicators = screen.getAllByTestId('checkin-status');
    expect(indicators).toHaveLength(2);
    indicators.forEach(indicator => {
      const button = indicator.closest('button');
      expect(button).toHaveClass('cursor-pointer');
    });
  });

  it('omits "Waitlisted" from the per-entry status menu', () => {
    // The inline status write maps WAITLIST → 'submitted', so it never creates
    // `waitlist_entries` membership and leaves the entry Pending. Real
    // waitlisting is the dedicated per-class workflow (WaitlistManagementPage).
    render(<EntryListCard {...defaultProps} />);

    // The status dropdown trigger shows the entry's current status badge.
    fireEvent.click(screen.getByText('Accepted'));

    // Valid status transitions remain reachable…
    expect(screen.getByText('Reject')).toBeTruthy();
    // …but the broken no-op "Waitlisted" option is gone.
    expect(screen.queryByText('Waitlisted')).toBeNull();
  });

  it('keeps a pending entry marked Payment Due under a paid order (MYK9-495)', () => {
    // `enrollments` is one row per (show, handler), reused by every later
    // submission, so its `paid` cannot vouch for this entry. Letting it badge
    // "Paid" is how $30 of live debt read as settled on every money surface.
    render(
      <EntryListCard
        {...defaultProps}
        entries={[
          makeEntry({
            paymentStatus: PaymentStatus.PENDING,
            enrollmentPaymentStatus: PaymentStatus.PAID_BY_CHECK,
          }),
        ]}
      />
    );

    expect(screen.getByText('Payment Due')).toBeInTheDocument();
    expect(screen.queryByText('Paid')).not.toBeInTheDocument();
  });

  it('still renders the order-level payment method once the entry row is settled', () => {
    render(
      <EntryListCard
        {...defaultProps}
        entries={[
          makeEntry({
            paymentStatus: PaymentStatus.PAID_ONLINE,
            enrollmentPaymentStatus: PaymentStatus.PAID_BY_CHECK,
          }),
        ]}
      />
    );

    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.queryByText('Payment Due')).not.toBeInTheDocument();
  });

  it('groups payment actions under a "Payment" header in the status menu', () => {
    // Phase B de-overloads the 9-item status menu: money actions now sit under
    // their own quiet "Payment" header, distinct from the lifecycle items above
    // and the destructive Remove below. An entry that still owes money
    // (active + payment pending) surfaces "Request payment…".
    render(
      <EntryListCard
        {...defaultProps}
        entries={[makeEntry({ paymentStatus: PaymentStatus.PENDING, paidAmount: 0 })]}
      />
    );

    // Open the status menu via the entry's status badge (ACCEPTED → "Accepted").
    fireEvent.click(screen.getByText('Accepted'));

    expect(screen.getByText('Payment')).toBeInTheDocument();
    expect(screen.getByText('Request payment…')).toBeInTheDocument();
  });

  it('has one Remove control per entry row: the status menu carries no duplicate', () => {
    // CRUD standard Phase 3: the popover's "Remove Entry" went; the row's own Remove stays.
    render(
      <EntryListCard
        {...defaultProps}
        entries={[makeEntry({ paymentStatus: PaymentStatus.PENDING, paidAmount: 0 })]}
      />
    );

    fireEvent.click(screen.getByText('Accepted'));

    // Positive control: the status menu is open.
    expect(screen.getByText('Payment')).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /remove entry/i })).not.toBeInTheDocument();
    // The bare trash icon is gone: Remove is the row menu's last item.
    expect(
      screen.queryByRole('button', { name: /remove entry for fido/i })
    ).not.toBeInTheDocument();
  });

  it('lists Remove entry last in the row menu, after Change handler…', async () => {
    const user = userEvent.setup();
    render(<EntryListCard {...defaultProps} onOpenEditEntry={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Actions for Fido' }));
    const items = (await screen.findAllByRole('menuitem')).map(
      item => item.querySelector('span > span')?.textContent ?? item.textContent
    );
    expect(items).toEqual(['Change handler…', 'Remove entry']);
  });

  it('keeps the row menu, with Remove entry alone, where no Edit is offered', async () => {
    const user = userEvent.setup();
    render(<EntryListCard {...defaultProps} />);

    await user.click(screen.getByRole('button', { name: 'Actions for Fido' }));
    const items = (await screen.findAllByRole('menuitem')).map(
      item => item.querySelector('span > span')?.textContent ?? item.textContent
    );
    expect(items).toEqual(['Remove entry']);
  });

  it('asks through the shared delete dialog before removing an entry', async () => {
    deleteMocks.preview.mockResolvedValue({
      trials: 0,
      classes: 0,
      entries: 0,
      shows: 0,
      dogs: 0,
      paid: 0,
      scored: 0,
      blocking: 0,
    });
    deleteMocks.remove.mockResolvedValue(undefined);
    const user = userEvent.setup();
    const onEntryRemoved = vi.fn();
    render(<EntryListCard {...defaultProps} onEntryRemoved={onEntryRemoved} />);

    await user.click(screen.getByRole('button', { name: 'Actions for Fido' }));
    await user.click(await screen.findByRole('menuitem', { name: /^Remove entry/ }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Delete the entry for Fido?' });
    expect(deleteMocks.remove).not.toHaveBeenCalled();

    const confirm = within(dialog).getByRole('button', { name: 'Delete entry' });
    await waitFor(() => expect(confirm).toBeEnabled());
    await user.click(confirm);

    await waitFor(() => expect(onEntryRemoved).toHaveBeenCalledWith('entry-1'));
    expect(deleteMocks.remove).toHaveBeenCalledWith('entry', 'entry-1', { override: false });
  });
  it.each([
    [
      'scored',
      { paid: 0, scored: 1 },
      'This entry is scored. Use Withdraw or Pull instead of deleting it.',
    ],
    [
      'paid',
      { paid: 1, scored: 0 },
      'This entry is paid. Use Withdraw or Pull instead of deleting it.',
    ],
  ])(
    'refuses to delete a %s entry from the Entry Forms row and points to Withdraw or Pull',
    async (_label, counts, reason) => {
      deleteMocks.remove.mockReset();
      deleteMocks.preview.mockResolvedValue({
        trials: 0,
        classes: 0,
        entries: 0,
        shows: 0,
        dogs: 0,
        ...counts,
        blocking: 1,
      });
      const user = userEvent.setup();
      const onEntryRemoved = vi.fn();
      render(<EntryListCard {...defaultProps} onEntryRemoved={onEntryRemoved} />);

      await user.click(screen.getByRole('button', { name: 'Actions for Fido' }));
      await user.click(await screen.findByRole('menuitem', { name: /^Remove entry/ }));

      const dialog = await screen.findByRole('alertdialog', { name: /Delete the entry for Fido/ });
      expect(await within(dialog).findByText(reason)).toBeInTheDocument();
      expect(
        within(dialog).getByRole('link', { name: 'Withdraw / Pull entries' })
      ).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Delete entry' })).toBeDisabled();
      expect(deleteMocks.remove).not.toHaveBeenCalled();
      expect(onEntryRemoved).not.toHaveBeenCalled();
    }
  );

  it('reloads the entries when Undo brings a deleted entry back', async () => {
    deleteMocks.preview.mockResolvedValue({
      trials: 0,
      classes: 0,
      entries: 0,
      shows: 0,
      dogs: 0,
      paid: 0,
      scored: 0,
      blocking: 0,
    });
    deleteMocks.remove.mockResolvedValue(undefined);
    deleteMocks.offerUndo.mockReset();
    const user = userEvent.setup();
    const onEntryRestored = vi.fn();
    render(<EntryListCard {...defaultProps} onEntryRestored={onEntryRestored} />);

    await user.click(screen.getByRole('button', { name: 'Actions for Fido' }));
    await user.click(await screen.findByRole('menuitem', { name: /^Remove entry/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete the entry for Fido?' });
    const confirm = within(dialog).getByRole('button', { name: 'Delete entry' });
    await waitFor(() => expect(confirm).toBeEnabled());
    await user.click(confirm);

    await waitFor(() => expect(deleteMocks.offerUndo).toHaveBeenCalled());
    expect(onEntryRestored).not.toHaveBeenCalled();
    deleteMocks.offerUndo.mock.calls[0]?.[0].onRestored([{ id: 'entry-1', name: 'Fido' }]);
    expect(onEntryRestored).toHaveBeenCalledTimes(1);
  });

  /**
   * MYK9-639: a destination whose paying source did not come back in the read
   * shows its own $0 fee. Without this the number reads as a settled figure.
   */
  it("says so when the entry holding this run's money is not loaded", () => {
    render(
      <EntryListCard {...defaultProps} entries={[makeEntry({ moneyRootUnresolved: true })]} />
    );

    expect(screen.getByText('Payment record not loaded')).toBeInTheDocument();
  });

  it('shows no such warning for an ordinary entry', () => {
    render(<EntryListCard {...defaultProps} />);

    expect(screen.queryByText('Payment record not loaded')).not.toBeInTheDocument();
  });
});

describe('EntryListCard - class rows name their trial and day (MYK9-1107)', () => {
  it('tells apart the same class on two days, in the row text and the status chip name', () => {
    render(
      <EntryListCard
        {...defaultProps}
        entries={[
          makeEntry({
            classes: [
              makeClass({
                id: 'cls-mon',
                name: 'Container Novice A',
                trialDate: '2026-10-12',
                trialNumber: '7',
              }),
              makeClass({
                id: 'cls-tue',
                name: 'Container Novice A',
                trialDate: '2026-10-13',
                trialNumber: '8',
              }),
            ],
          }),
        ]}
      />
    );

    expect(screen.getByText('Mon, Oct 12 · Trial 7')).toBeInTheDocument();
    expect(screen.getByText('Tue, Oct 13 · Trial 8')).toBeInTheDocument();

    const chips = screen.getAllByRole('button', {
      name: /change entry status for Fido in Container Novice A/i,
    });
    expect(chips).toHaveLength(2);
    expect(chips[0]).toHaveAccessibleName(/Mon, Oct 12 · Trial 7/);
    expect(chips[1]).toHaveAccessibleName(/Tue, Oct 13 · Trial 8/);
  });

  it('falls back to the bare class name when the trial is unknown', () => {
    render(<EntryListCard {...defaultProps} entries={[makeEntry()]} />);
    const chip = screen.getByRole('button', { name: /change entry status for Fido in Novice A/i });
    expect(chip.getAttribute('aria-label')).not.toMatch(/undefined|Invalid|null/);
    expect(chip.getAttribute('aria-label')).toMatch(/in Novice A$/);
  });
});

describe('EntryListCard - one verb set with one line of help each (MYK9-1687)', () => {
  it('explains Pull and Withdraw in the status menu and names the second one as a verb', async () => {
    const user = userEvent.setup();
    render(<EntryListCard {...defaultProps} entries={[makeEntry()]} />);

    await user.click(screen.getByRole('button', { name: /change entry status for Fido/i }));
    const pull = await screen.findByRole('menuitem', { name: 'Pull' });
    expect(pull).toHaveAccessibleDescription(
      'Not competing, for any reason. No refund promise; the club decides.'
    );
    const withdraw = screen.getByRole('menuitem', { name: /^Withdraw/ });
    expect(withdraw).toHaveTextContent('Withdraw…');
    expect(withdraw).toHaveAccessibleDescription(
      'Only for In Season or Judge Change. Refund per the premium.'
    );
    expect(screen.queryByRole('menuitem', { name: 'Withdrawn' })).not.toBeInTheDocument();
  });

  it('explains Remove entry in the row menu', async () => {
    const user = userEvent.setup();
    render(<EntryListCard {...defaultProps} entries={[makeEntry()]} />);

    await user.click(screen.getByRole('button', { name: 'Actions for Fido' }));
    const remove = await screen.findByRole('menuitem', { name: /^Remove entry/ });
    expect(remove).toHaveTextContent('Entered by mistake. Removes this entry.');
  });
});
