import { OWNER_NAME_NOT_ON_DEVICE } from '@/hooks/entryDisplayNames';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TrialSecretaryAccessProvider } from '@/features/actions/TrialSecretaryAccessContext';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useNotificationStore } from '@/store/notificationStore';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import {
  groupEntriesByShowRegistration,
  type ShowRegistrationGroup,
} from '../showRegistrationProjection';
import { EntryFocusedRegistration } from '../EntryFocusedRegistration';

// MYK9-2791: these tests exercise the money menu as someone who may record payments; the
// role matrix is in EnrollmentCard.paymentRight.test.tsx.
vi.mock('@/components/shows/RegistrationWorkflow/PaymentStep/useCanRecordDeskPayment', () => ({
  useCanRecordDeskPayment: () => true,
}));

const targetedSend = vi.hoisted(() => ({ allowed: true }));
vi.mock('@/features/messages/hooks/useCanSendTargetedShowMessages', () => ({
  useCanSendTargetedShowMessages: () => targetedSend.allowed,
}));

function entry(
  id: string,
  dogName: string,
  handlerName: string,
  dogId: string
): EntryManagementEntry {
  return {
    id,
    registrationId: 'registration-1',
    entryNumber: id,
    showId: 'show-1',
    dogId,
    dogName,
    ownerName: 'Alice Martin',
    ownerEmail: 'alice@example.com',
    handlerName,
    classes: [
      {
        id: `class-entry-${id}`,
        classId: `class-${id}`,
        name: id === 'entry-1' ? 'Container Novice A' : 'Interior Advanced',
        number: id,
        fee: 25,
        status: 'entered',
      },
    ],
    totalFee: 25,
    paidAmount: 0,
    entryStatus: EntryStatus.PENDING,
    paymentStatus: PaymentStatus.PENDING,
    submittedAt: new Date('2026-07-12T13:42:00Z'),
    lastUpdated: new Date('2026-07-12T13:42:00Z'),
    confirmationNumber: 'MYK9-1001',
  };
}

/**
 * A mail-in form whose enrollment row loaded: its total is the server's, in cents. A form
 * with an enrollment id but entry-fee (dollars) figures is one whose row did not load, and
 * quotes no money at all (MYK9-1968).
 */
const enrolled = (
  registration: ShowRegistrationGroup,
  overrides: Partial<ShowRegistrationGroup> = {}
): ShowRegistrationGroup => ({
  ...registration,
  enrollmentId: 'enrollment-1',
  totalAmount: Math.round(registration.totalAmount * 100),
  totalAmountUnit: 'cents',
  ...overrides,
});

describe('EntryFocusedRegistration', () => {
  beforeEach(() => {
    targetedSend.allowed = true;
  });

  it('keeps registration context while preserving each child Entry handler', () => {
    const registration = groupEntriesByShowRegistration([
      entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
      entry('entry-2', 'Bean', 'Jamie Lee', 'dog-2'),
    ])[0]!;

    render(
      <EntryFocusedRegistration
        registration={registration}
        onStatusChange={vi.fn()}
        onCheckInStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        onEntryRemoved={vi.fn()}
        onBulkStatusChange={vi.fn()}
        paymentLedger={{ record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' }}
        showCheckInStatus={false}
        matchingEntryIds={new Set(['entry-2'])}
      />
    );

    expect(screen.getByRole('heading', { name: 'Alice Martin' })).toBeInTheDocument();
    expect(screen.getAllByText('Poppy').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Bean').length).toBeGreaterThan(0);
    expect(screen.getByText('Handler: Alice Martin')).toBeInTheDocument();
    expect(screen.getByText('Handler: Jamie Lee')).toBeInTheDocument();
    expect(screen.getByText('2 entries need review')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /change check-in status/i })
    ).not.toBeInTheDocument();
    expect(screen.getAllByText('Search match')).toHaveLength(2);
  });

  it('says why a dog is marked when a link, not a search, marked it (MYK9-2704)', () => {
    const registration = groupEntriesByShowRegistration([
      entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
      entry('entry-2', 'Bean', 'Jamie Lee', 'dog-2'),
    ])[0]!;

    render(
      <EntryFocusedRegistration
        registration={registration}
        onStatusChange={vi.fn()}
        onCheckInStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        onEntryRemoved={vi.fn()}
        onBulkStatusChange={vi.fn()}
        paymentLedger={{ record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' }}
        showCheckInStatus={false}
        matchingEntryIds={new Set(['entry-2'])}
        matchLabel="Same handler"
      />
    );

    expect(screen.getAllByText('Same handler')).toHaveLength(2);
    expect(screen.queryByText('Search match')).not.toBeInTheDocument();
  });

  it('offers an explicit return action in the compact layout', async () => {
    const registration = groupEntriesByShowRegistration([
      entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
    ])[0]!;
    const onBack = vi.fn();
    const { user } = render(
      <EntryFocusedRegistration
        registration={registration}
        onBack={onBack}
        onStatusChange={vi.fn()}
        onCheckInStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        onEntryRemoved={vi.fn()}
        onBulkStatusChange={vi.fn()}
        paymentLedger={{ record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' }}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Back to list' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('keeps Entries, Payment, and Communication and history in stable order', () => {
    const registration = groupEntriesByShowRegistration([
      entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
    ])[0]!;

    render(
      <EntryFocusedRegistration
        registration={{ ...registration, enrollmentId: 'enrollment-1' }}
        onStatusChange={vi.fn()}
        onCheckInStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        onEntryRemoved={vi.fn()}
        onBulkStatusChange={vi.fn()}
        paymentLedger={{ record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' }}
        onSendDecisionEmail={vi.fn()}
      />
    );

    const entries = screen.getByRole('heading', { name: 'Entries' });
    const payment = screen.getByRole('heading', { name: 'Payment' });
    const communication = screen.getByRole('heading', { name: 'Communication and history' });

    expect(
      entries.compareDocumentPosition(payment) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      payment.compareDocumentPosition(communication) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Email Exhibitor' })).toBeInTheDocument();
  });

  it('names the confirmation number once, in the header facts line (MYK9-2970)', () => {
    const registration = groupEntriesByShowRegistration([
      entry('entry-1', 'Bean', 'Alice Martin', 'dog-1'),
    ])[0]!;
    render(
      <EntryFocusedRegistration
        registration={{ ...registration, enrollmentId: null }}
        onStatusChange={vi.fn()}
        onCheckInStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        onEntryRemoved={vi.fn()}
        onBulkStatusChange={vi.fn()}
        paymentLedger={{ record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' }}
      />
    );

    expect(screen.getAllByText(/Confirmation number MYK9-1001/)).toHaveLength(1);
  });

  describe('one armband control per dog (MYK9-1672)', () => {
    const renderForm = (entries: EntryManagementEntry[]) => {
      // No enrollment record: these tests are about armbands, and a form whose record did
      // not load would add an "Amount not available" item to the checklist (MYK9-1968).
      const registration = { ...groupEntriesByShowRegistration(entries)[0]!, enrollmentId: null };
      return render(
        <EntryFocusedRegistration
          registration={registration}
          onStatusChange={vi.fn()}
          onCheckInStatusChange={vi.fn()}
          onOpenArmbandDialog={vi.fn()}
          onEntryRemoved={vi.fn()}
          onBulkStatusChange={vi.fn()}
          paymentLedger={{
            record: vi.fn(),
            markPaidOnline: vi.fn(),
            todayInShowZone: '2026-09-17',
          }}
        />
      );
    };

    it('a dog with no armband gets exactly one Assign control, the checklist item', () => {
      renderForm([entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1')]);

      const assign = screen.getAllByRole('button', { name: /Assign armband to Poppy/ });
      expect(assign).toHaveLength(1);
      expect(
        within(screen.getByRole('region', { name: 'To finish this form' })).getByRole('button', {
          name: 'Assign armband to Poppy',
        })
      ).toBe(assign[0]);
    });

    it('a dog with an armband keeps the card Change armband and has no checklist item', () => {
      renderForm([{ ...entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'), armbandNumber: '201' }]);

      expect(screen.queryByRole('button', { name: /Assign armband to Poppy/ })).toBeNull();
      expect(screen.getAllByRole('button', { name: /change armband for Poppy/i })).toHaveLength(1);
    });

    it('a dog the checklist does not list keeps the card Assign (waitlisted entry)', () => {
      renderForm([
        {
          ...entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
          entryStatus: EntryStatus.WAITLIST,
        },
      ]);

      expect(screen.getAllByRole('button', { name: /Assign armband to Poppy/ })).toHaveLength(1);
      // The form still shows its $25.00 balance (MYK9-2155), but no armband item for Poppy.
      expect(screen.queryByText(/Poppy has no armband/)).toBeNull();
    });
  });

  it("does not name one owner on Accept and Reject when a form holds several owners' dogs (MYK9-3247)", () => {
    const mixed = groupEntriesByShowRegistration([
      { ...entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'), ownerId: 'person-alice' },
      {
        ...entry('entry-2', 'Rex', 'Bob Jones', 'dog-2'),
        ownerId: 'person-bob',
        ownerName: 'Bob Jones',
      },
    ])[0]!;

    render(
      <EntryFocusedRegistration
        registration={mixed}
        onStatusChange={vi.fn()}
        onCheckInStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        onEntryRemoved={vi.fn()}
        onBulkStatusChange={vi.fn()}
        paymentLedger={{ record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' }}
      />
    );

    expect(screen.queryByText(/Alice Martin's form only/)).toBeNull();
    expect(
      screen.getByRole('button', { name: /^Accept these 2 entries on this form/ })
    ).toBeVisible();
  });

  it('does not name an owner on Accept and Reject when no owner is recorded (MYK9-3247)', () => {
    const unowned = groupEntriesByShowRegistration([
      entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
    ])[0]!;

    render(
      <EntryFocusedRegistration
        registration={unowned}
        onStatusChange={vi.fn()}
        onCheckInStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        onEntryRemoved={vi.fn()}
        onBulkStatusChange={vi.fn()}
        paymentLedger={{ record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' }}
      />
    );

    expect(screen.getByRole('button', { name: /^Accept this entry on this form/ })).toBeVisible();
  });

  it('does not print the offline placeholder as an owner name on Accept and Reject (MYK9-3247)', () => {
    const offline = groupEntriesByShowRegistration([
      {
        ...entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
        ownerId: 'person-alice',
        ownerName: OWNER_NAME_NOT_ON_DEVICE,
      },
    ])[0]!;

    render(
      <EntryFocusedRegistration
        registration={offline}
        onStatusChange={vi.fn()}
        onCheckInStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        onEntryRemoved={vi.fn()}
        onBulkStatusChange={vi.fn()}
        paymentLedger={{ record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' }}
      />
    );

    expect(screen.queryByText(/Owner name not on this device's form only/)).toBeNull();
    expect(screen.getByRole('button', { name: /^Accept this entry on this form/ })).toBeVisible();
  });

  describe('Add entry for the exhibitor (MYK9-1594)', () => {
    const props = () => ({
      onStatusChange: vi.fn(),
      onCheckInStatusChange: vi.fn(),
      onOpenArmbandDialog: vi.fn(),
      onEntryRemoved: vi.fn(),
      onBulkStatusChange: vi.fn(),
      paymentLedger: { record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' },
    });
    const registration = () =>
      groupEntriesByShowRegistration([
        { ...entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'), ownerId: 'person-alice' },
      ])[0]!;

    it('offers "Add entry for <exhibitor>" in the header menu, opening the wizard on them and returning to this form', async () => {
      const { user } = render(
        <EntryFocusedRegistration registration={registration()} {...props()} />
      );

      await user.click(screen.getByRole('button', { name: 'More actions for Alice Martin' }));
      const item = await screen.findByRole('menuitem', { name: 'Add entry for Alice Martin' });

      const href = new URL(item.getAttribute('href') ?? '', 'http://localhost');
      expect(href.pathname).toBe('/secretary/register/show-1');
      expect(href.searchParams.get('exhibitor')).toBe('person-alice');
      expect(href.searchParams.get('returnForm')).toBe('registration-1');
    });

    it('draws the menu items as 44px touch targets', async () => {
      const { user } = render(
        <EntryFocusedRegistration registration={registration()} {...props()} />
      );

      await user.click(screen.getByRole('button', { name: 'More actions for Alice Martin' }));
      const item = await screen.findByRole('menuitem', { name: 'Add entry for Alice Martin' });
      const items = screen.getAllByRole('menuitem');

      expect(item).toHaveClass('min-h-11');
      expect(items.length).toBeGreaterThan(1);
      items.forEach(each => expect(each).toHaveClass('min-h-11'));
    });

    it('greys it with the reason for a viewer who is not the trial secretary', async () => {
      const { user } = render(
        <TrialSecretaryAccessProvider reason="Trial secretary access only">
          <EntryFocusedRegistration registration={registration()} {...props()} />
        </TrialSecretaryAccessProvider>
      );

      await user.click(screen.getByRole('button', { name: 'More actions for Alice Martin' }));
      const item = await screen.findByRole('menuitem', { name: /Add entry for Alice Martin/ });

      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).toHaveTextContent('Trial secretary access only');
    });

    it('is not offered on an online-checkout form with no enrollment row to join', async () => {
      const { user } = render(
        <EntryFocusedRegistration
          registration={{ ...registration(), enrollmentId: null }}
          {...props()}
        />
      );

      await user.click(screen.getByRole('button', { name: 'More actions for Alice Martin' }));
      await screen.findByRole('menu');

      expect(screen.queryByRole('menuitem', { name: /Add entry for/ })).toBeNull();
    });

    it('is not offered when the form names no exhibitor to add for', async () => {
      const bare = groupEntriesByShowRegistration([
        entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
      ])[0]!;
      const { user } = render(<EntryFocusedRegistration registration={bare} {...props()} />);

      await user.click(screen.getByRole('button', { name: 'More actions for Alice Martin' }));
      await screen.findByRole('menu');

      expect(screen.queryByRole('menuitem', { name: /Add entry for/ })).toBeNull();
    });
  });

  describe('To finish this form', () => {
    const baseProps = () => ({
      onStatusChange: vi.fn(),
      onCheckInStatusChange: vi.fn(),
      onOpenArmbandDialog: vi.fn(),
      onEntryRemoved: vi.fn(),
      onBulkStatusChange: vi.fn(),
      paymentLedger: {
        record: vi.fn().mockResolvedValue('saved'),
        markPaidOnline: vi.fn().mockResolvedValue(true),
        todayInShowZone: '2026-09-17',
      },
    });
    const accepted = (id: string, dogName: string, dogId: string) => ({
      ...entry(id, dogName, 'Alice Martin', dogId),
      entryStatus: EntryStatus.ACCEPTED,
      rawEntryStatus: 'confirmed',
      armbandNumber: '201',
    });

    it('lists review, payment, armband and registration number, each with its buttons', async () => {
      const props = baseProps();
      const onOpenEditEntry = vi.fn();
      const openRegistration = vi.fn();
      const registration = groupEntriesByShowRegistration([
        entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
        {
          ...accepted('entry-2', 'Bean', 'dog-2'),
          armbandNumber: undefined as unknown as string,
          awaitingRegistrationNumber: true,
        },
      ])[0]!;
      const { user } = render(
        <EntryFocusedRegistration
          {...props}
          registration={enrolled(registration)}
          onOpenEditEntry={onOpenEditEntry}
          registrationNumberDoor={() => ({ kind: 'add', open: openRegistration })}
        />
      );

      const list = screen.getByRole('region', { name: 'To finish this form' });
      expect(within(list).getByText('5 to do')).toBeInTheDocument();
      expect(within(list).getByText('1 entry needs review')).toBeInTheDocument();
      expect(within(list).getByText(/due$/)).toBeInTheDocument();
      expect(within(list).getByText('Poppy has no armband')).toBeInTheDocument();
      expect(within(list).getByText('Bean has no armband')).toBeInTheDocument();
      expect(within(list).getByText('Bean needs a registration number')).toBeInTheDocument();

      await user.click(within(list).getByRole('button', { name: /^Accept this entry/ }));
      expect(props.onBulkStatusChange).toHaveBeenCalledWith(['entry-1'], EntryStatus.ACCEPTED);
      await user.click(within(list).getByRole('button', { name: /^Reject this entry/ }));
      expect(props.onBulkStatusChange).toHaveBeenCalledWith(['entry-1'], EntryStatus.REJECTED);

      await user.click(within(list).getByRole('button', { name: /assign armband to Bean/i }));
      expect(props.onOpenArmbandDialog).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'entry-2' })
      );
      await user.click(within(list).getByRole('button', { name: /add registration number/i }));
      // MYK9-2591: the registration panel, never the Change handler sheet.
      expect(openRegistration).toHaveBeenCalledTimes(1);
      expect(onOpenEditEntry).not.toHaveBeenCalled();
    });

    it('collapses to one All set line with the Done summary when nothing is open', () => {
      const registration = groupEntriesByShowRegistration([
        {
          ...accepted('entry-1', 'Poppy', 'dog-1'),
          paymentStatus: PaymentStatus.PAID_BY_CHECK,
          paidAmount: 25,
        },
        {
          ...accepted('entry-2', 'Poppy', 'dog-1'),
          paymentStatus: PaymentStatus.PAID_BY_CHECK,
          paidAmount: 25,
        },
      ])[0]!;
      render(
        <EntryFocusedRegistration
          {...baseProps()}
          registration={enrolled(registration, {
            paymentStatus: PaymentStatus.PAID_BY_CHECK,
            paidAmount: 50,
          })}
        />
      );

      expect(screen.getByText('All set.')).toBeInTheDocument();
      expect(
        screen.getByText(/2 accepted · \$50\.00 paid by check · armband 201/)
      ).toBeInTheDocument();
      expect(screen.queryByText(/to do$/)).not.toBeInTheDocument();
      expect(screen.getByText('Paid in full')).toBeInTheDocument();
    });

    it('names what is finished while items remain', () => {
      const registration = groupEntriesByShowRegistration([
        accepted('entry-1', 'Poppy', 'dog-1'),
      ])[0]!;
      render(<EntryFocusedRegistration {...baseProps()} registration={enrolled(registration)} />);
      expect(screen.getByText('Done: 1 accepted · armband 201')).toBeInTheDocument();
      expect(screen.getByText('1 to do')).toBeInTheDocument();
    });

    it('never says "due" or offers to take money when the money received covers the total', () => {
      const registration = groupEntriesByShowRegistration([
        accepted('entry-1', 'Poppy', 'dog-1'),
        accepted('entry-2', 'Poppy', 'dog-1'),
      ])[0]!;
      render(
        <EntryFocusedRegistration
          {...baseProps()}
          registration={enrolled(registration, { paidAmount: 50 })}
        />
      );
      const list = screen.getByRole('region', { name: 'To finish this form' });
      expect(within(list).getByText('Entries still marked unpaid')).toBeInTheDocument();
      expect(within(list).queryByText(/due$/)).not.toBeInTheDocument();
      expect(within(list).queryByRole('button', { name: /^Cash/ })).not.toBeInTheDocument();
      expect(screen.getByText('Paid in full')).toBeInTheDocument();
    });

    it('asks for an armband only for entries headed for the run, never a waitlisted one', () => {
      const registration = groupEntriesByShowRegistration([
        accepted('entry-1', 'Poppy', 'dog-1'),
        {
          ...entry('entry-2', 'Bean', 'Alice Martin', 'dog-2'),
          entryStatus: EntryStatus.WAITLIST,
          rawEntryStatus: 'waitlist',
        },
      ])[0]!;
      render(<EntryFocusedRegistration {...baseProps()} registration={enrolled(registration)} />);
      expect(screen.queryByText('Bean has no armband')).not.toBeInTheDocument();
    });

    it('credits armbands only to accepted entries in the Done line', () => {
      const registration = groupEntriesByShowRegistration([
        accepted('entry-1', 'Poppy', 'dog-1'),
        {
          ...accepted('entry-2', 'Bean', 'dog-2'),
          entryStatus: EntryStatus.REJECTED,
          rawEntryStatus: 'rejected',
          armbandNumber: '105',
        },
      ])[0]!;
      render(<EntryFocusedRegistration {...baseProps()} registration={enrolled(registration)} />);
      expect(screen.getByText(/^Done: 1 accepted · armband 201$/)).toBeInTheDocument();
    });

    it('offers no payment buttons on an online-checkout form (no enrollment row)', () => {
      const registration = groupEntriesByShowRegistration([
        accepted('entry-1', 'Poppy', 'dog-1'),
      ])[0]!;
      render(
        <EntryFocusedRegistration
          {...baseProps()}
          registration={{ ...registration, enrollmentId: null }}
        />
      );
      const list = screen.getByRole('region', { name: 'To finish this form' });
      expect(within(list).getByText(/due$/)).toBeInTheDocument();
      expect(within(list).queryByRole('button', { name: /Cash/ })).not.toBeInTheDocument();
      expect(within(list).queryByRole('button', { name: /Check/ })).not.toBeInTheDocument();
      expect(
        within(list).queryByRole('button', { name: /More payment options/ })
      ).not.toBeInTheDocument();
    });

    it('Cash... and the Payment badge menu record the same ledger payment', async () => {
      const viaChecklist = baseProps();
      const registration = groupEntriesByShowRegistration([
        accepted('entry-1', 'Poppy', 'dog-1'),
      ])[0]!;
      const form = enrolled(registration);
      const first = render(<EntryFocusedRegistration {...viaChecklist} registration={form} />);
      await first.user.click(screen.getByRole('button', { name: 'Record cash payment' }));
      await first.user.click(screen.getByRole('button', { name: 'Confirm' }));
      first.unmount();

      const viaBadge = baseProps();
      const second = render(<EntryFocusedRegistration {...viaBadge} registration={form} />);
      await second.user.click(screen.getByRole('button', { name: 'Change payment' }));
      await second.user.click(
        await screen.findByRole('menuitem', { name: 'Record cash payment in full' })
      );
      await second.user.click(screen.getByRole('button', { name: 'Confirm' }));

      const expected = [
        'enrollment-1',
        {
          kind: 'payment',
          method: 'cash',
          amount: null,
          receivedOn: '2026-09-17',
          reference: null,
          clientPaymentId: expect.any(String),
        },
      ];
      expect(viaChecklist.paymentLedger.record).toHaveBeenCalledTimes(1);
      expect(viaChecklist.paymentLedger.record).toHaveBeenCalledWith(
        ...expected,
        expect.any(Array)
      );
      expect(viaBadge.paymentLedger.record).toHaveBeenCalledWith(...expected, expect.any(Array));
    });

    it('Check... keeps the check number and received-on date; Partial and Online stay reachable', async () => {
      const props = baseProps();
      const registration = groupEntriesByShowRegistration([
        accepted('entry-1', 'Poppy', 'dog-1'),
      ])[0]!;
      const { user } = render(
        <EntryFocusedRegistration {...props} registration={enrolled(registration)} />
      );
      await user.click(screen.getByRole('button', { name: 'Record check payment' }));
      await user.type(screen.getByPlaceholderText('Check number (optional)'), '9');
      await user.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(props.paymentLedger.record).toHaveBeenCalledWith(
        'enrollment-1',
        {
          kind: 'payment',
          method: 'check',
          amount: null,
          receivedOn: '2026-09-17',
          reference: '9',
          clientPaymentId: expect.any(String),
        },
        expect.any(Array)
      );

      await user.click(screen.getByRole('button', { name: 'More payment options' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Record part payment' }));
      expect(screen.getByPlaceholderText('Amount of this payment ($)')).toBeInTheDocument();
    });

    it('Online goes to the server, not the ledger', async () => {
      const props = baseProps();
      const registration = groupEntriesByShowRegistration([
        accepted('entry-1', 'Poppy', 'dog-1'),
      ])[0]!;
      const { user } = render(
        <EntryFocusedRegistration {...props} registration={enrolled(registration)} />
      );
      await user.click(screen.getByRole('button', { name: 'More payment options' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Paid in Full: Online…' }));
      expect(props.paymentLedger.markPaidOnline).not.toHaveBeenCalled();
      await user.click(await screen.findByRole('button', { name: 'Mark Paid Online' }));
      expect(props.paymentLedger.markPaidOnline).toHaveBeenCalledTimes(1);
      expect(props.paymentLedger.markPaidOnline).toHaveBeenCalledWith(
        'enrollment-1',
        expect.any(Array)
      );
      expect(props.paymentLedger.record).not.toHaveBeenCalled();
    });
  });

  describe('header menu', () => {
    it('holds Email exhibitor and Accept all / Reject all, and the Entries section has no Actions button', async () => {
      const onBulkStatusChange = vi.fn();
      const onSendDecisionEmail = vi.fn().mockResolvedValue(undefined);
      const registration = groupEntriesByShowRegistration([
        { ...entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'), ownerId: 'person-alice' },
        entry('entry-2', 'Bean', 'Jamie Lee', 'dog-2'),
      ])[0]!;
      const { user } = render(
        <EntryFocusedRegistration
          registration={enrolled(registration)}
          onStatusChange={vi.fn()}
          onCheckInStatusChange={vi.fn()}
          onOpenArmbandDialog={vi.fn()}
          onEntryRemoved={vi.fn()}
          onBulkStatusChange={onBulkStatusChange}
          onSendDecisionEmail={onSendDecisionEmail}
          paymentLedger={{
            record: vi.fn(),
            markPaidOnline: vi.fn(),
            todayInShowZone: '2026-09-17',
          }}
        />
      );

      expect(screen.queryByRole('button', { name: 'Actions' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'More actions for Alice Martin' }));
      expect(await screen.findByRole('menuitem', { name: /Email exhibitor/ })).toBeInTheDocument();
      expect(screen.getByText(/Add entry for Alice Martin/)).toBeInTheDocument();
      await user.click(screen.getByRole('menuitem', { name: 'Accept all' }));
      expect(onBulkStatusChange).toHaveBeenCalledWith(['entry-1', 'entry-2'], EntryStatus.ACCEPTED);

      await user.click(screen.getByRole('button', { name: 'More actions for Alice Martin' }));
      await user.click(await screen.findByRole('menuitem', { name: /Email exhibitor/ }));
      // Opens the show message composer scoped to this owner and show, not a decision-email dialog.
      expect(useNotificationStore.getState().isCenterOpen).toBe(true);
      expect(useNotificationStore.getState().composeRequest).toEqual({
        showId: 'show-1',
        personId: 'person-alice',
        personName: 'Alice Martin',
      });
      expect(onSendDecisionEmail).not.toHaveBeenCalled();
    });

    it('omits Email exhibitor for a viewer who cannot send targeted messages (club admin)', async () => {
      targetedSend.allowed = false;
      const registration = groupEntriesByShowRegistration([
        { ...entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'), ownerId: 'person-alice' },
      ])[0]!;
      const { user } = render(
        <EntryFocusedRegistration
          registration={registration}
          onStatusChange={vi.fn()}
          onCheckInStatusChange={vi.fn()}
          onOpenArmbandDialog={vi.fn()}
          onEntryRemoved={vi.fn()}
          onBulkStatusChange={vi.fn()}
          paymentLedger={{
            record: vi.fn(),
            markPaidOnline: vi.fn(),
            todayInShowZone: '2026-09-17',
          }}
        />
      );
      await user.click(screen.getByRole('button', { name: 'More actions for Alice Martin' }));
      expect(await screen.findByRole('menuitem', { name: 'Accept all' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: /Email exhibitor/ })).not.toBeInTheDocument();
    });

    it('omits Email exhibitor when the form has no owner to message', async () => {
      const registration = groupEntriesByShowRegistration([
        entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
      ])[0]!;
      const { user } = render(
        <EntryFocusedRegistration
          registration={registration}
          onStatusChange={vi.fn()}
          onCheckInStatusChange={vi.fn()}
          onOpenArmbandDialog={vi.fn()}
          onEntryRemoved={vi.fn()}
          onBulkStatusChange={vi.fn()}
          paymentLedger={{
            record: vi.fn(),
            markPaidOnline: vi.fn(),
            todayInShowZone: '2026-09-17',
          }}
        />
      );
      await user.click(screen.getByRole('button', { name: 'More actions for Alice Martin' }));
      expect(await screen.findByRole('menuitem', { name: 'Accept all' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: /Email exhibitor/ })).not.toBeInTheDocument();
    });
  });

  it.each([
    [true, 'moves focus to the heading when it opens on a narrow screen'],
    [false, 'leaves focus alone in the side-by-side layout'],
  ])('focusHeadingOnMount=%s %s', focusHeadingOnMount => {
    const registration = groupEntriesByShowRegistration([
      entry('entry-1', 'Poppy', 'Alice Martin', 'dog-1'),
    ])[0]!;

    render(
      <EntryFocusedRegistration
        registration={registration}
        focusHeadingOnMount={focusHeadingOnMount}
        onStatusChange={vi.fn()}
        onCheckInStatusChange={vi.fn()}
        onOpenArmbandDialog={vi.fn()}
        onEntryRemoved={vi.fn()}
        onBulkStatusChange={vi.fn()}
        paymentLedger={{ record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' }}
        showCheckInStatus={false}
      />
    );

    const heading = screen.getByRole('heading', { name: 'Alice Martin' });
    if (focusHeadingOnMount) expect(heading).toHaveFocus();
    else expect(heading).not.toHaveFocus();
  });
});
