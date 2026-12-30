import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { findOpenWaitlistSpots, toSpotClass } from '@/features/waiting-for-you';
import type { JudgeDayCapacity } from '@/types/waitlist-types';
import { WaitlistTable } from '../WaitlistTable';
import { toSpotEntry } from '../spotEntry';
import type { WaitlistEntry, ClassWithWaitlistCount } from '../types';

const mockEntries: WaitlistEntry[] = [
  {
    id: 'w1',
    class_id: 'c1',
    dog_id: 'd1',
    exhibitor_id: 'ex1',
    handler_id: null,
    joined_via: null,
    position: 1,
    status: 'waiting',
    offered_at: null,
    offer_expires_at: null,
    created_at: '2026-03-01T10:00:00Z',
    updated_at: '2026-03-01T10:00:00Z',
    dog: { id: 'd1', name: 'Rex', call_name: 'Rexy' },
    class: { id: 'c1', name: 'Novice Agility', class_number: '1', max_entries: 5 },
  },
  {
    id: 'w2',
    class_id: 'c1',
    dog_id: 'd2',
    exhibitor_id: 'ex2',
    handler_id: null,
    joined_via: null,
    position: 2,
    status: 'waiting',
    offered_at: null,
    offer_expires_at: null,
    created_at: '2026-03-01T11:00:00Z',
    updated_at: '2026-03-01T11:00:00Z',
    dog: { id: 'd2', name: 'Bella', call_name: null },
    class: { id: 'c1', name: 'Novice Agility', class_number: '1', max_entries: 5 },
  },
];

const mockClassWithSpots: ClassWithWaitlistCount = {
  id: 'c1',
  name: 'Novice Agility',
  class_number: '1',
  max_entries: 5,
  trial_id: 't1',
  trial: { id: 't1', name: 'Trial 1', date: '2026-04-01' },
  accepted_count: 3,
  waitlist_count: 2,
};

const mockClassFull: ClassWithWaitlistCount = {
  ...mockClassWithSpots,
  accepted_count: 5,
};

// 2026-04-06 is a Monday. Two open spots in the judge's day; the class has room too.
const openDay: JudgeDayCapacity = {
  judgeId: 'j1',
  judgeName: 'Pat Donovan',
  showDate: '2026-04-06',
  capacity: 10,
  confirmedCount: 8,
  waitlistCount: 2,
  mailInReserved: 0,
  availableSpots: 2,
  classIds: ['c1'],
  classNames: ['Novice Agility'],
};

/** The page's own calculation, run on the fixture. */
function spotFor(
  cls: ClassWithWaitlistCount,
  day: JudgeDayCapacity | null,
  offers: WaitlistEntry[] = []
) {
  const result = findOpenWaitlistSpots({
    classes: [toSpotClass(cls)],
    waitlist: [...mockEntries, ...offers].map(toSpotEntry),
    judgeDays: day ? [day] : null,
    trialSpotsLeft: null,
  });
  return result.classes[0];
}

const defaultProps = {
  entries: mockEntries,
  selectedClass: mockClassWithSpots,
  onSetActionDialog: vi.fn(),
};

const more = (name: string) => screen.getByRole('button', { name: `More for ${name}` });

describe('WaitlistTable', () => {
  it('heads the card with the class, its trial, how full it is, the judge and the day', () => {
    render(<WaitlistTable {...defaultProps} judgeName="Pat Donovan" />);
    expect(screen.getByText('#1 - Novice Agility · Trial 1')).toBeInTheDocument();
    expect(screen.getByText('3 of 5 entered · Pat Donovan · Wed, Apr 1')).toBeInTheDocument();
  });

  it('renders entry data rows with dog names', () => {
    render(<WaitlistTable {...defaultProps} />);
    // MYK9-90 §5.2 — the call name leads. `dogs.name` is a nullable legacy alias
    // shown only in parentheses when it says something different, so a dog with
    // no legacy name (d2) still renders a name rather than "Unknown Dog".
    expect(screen.getByText('Rexy')).toBeInTheDocument();
    expect(screen.getByText('(Rex)')).toBeInTheDocument();
    expect(screen.getByText('Bella')).toBeInTheDocument();
  });

  it('renders the call name when the legacy dogs.name is null', () => {
    render(
      <WaitlistTable
        {...defaultProps}
        entries={[
          {
            ...defaultProps.entries[0]!,
            dog: { id: 'd3', name: null, call_name: 'Tera' },
          },
        ]}
      />
    );
    expect(screen.getByText('Tera')).toBeInTheDocument();
    expect(screen.queryByText('Unknown Dog')).not.toBeInTheDocument();
  });

  it('lists the dogs by position with the day each joined', () => {
    render(<WaitlistTable {...defaultProps} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/^1Rexy\(Rex\)joined Mar 1/);
    expect(rows[1]).toHaveTextContent(/^2Bellajoined Mar 1/);
  });

  it("names the dog's owner before the day joined", () => {
    const [first] = defaultProps.entries;
    render(<WaitlistTable {...defaultProps} ownerNames={{ [first!.dog_id]: 'Alex Rivera' }} />);
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Alex Rivera · joined Mar 1');
  });

  it('shows the day the dog joined here, not its UTC day', () => {
    vi.stubEnv('TZ', 'America/Chicago');
    // 8 PM on March 1 in Chicago is already March 2 in UTC.
    const [first] = defaultProps.entries;
    render(
      <WaitlistTable
        {...defaultProps}
        entries={[{ ...first!, created_at: '2026-03-02T02:00:00Z' }]}
      />
    );
    expect(screen.getByRole('listitem')).toHaveTextContent('joined Mar 1');
    vi.unstubAllEnvs();
  });

  describe('spot recommendation', () => {
    it('gives the next dog the one main button; others are offered from their menu', async () => {
      const onSetActionDialog = vi.fn();
      const { user } = render(
        <WaitlistTable
          {...defaultProps}
          autoOffer={false}
          spot={spotFor(mockClassWithSpots, openDay)}
          nextEntry={mockEntries[0]!}
          onSetActionDialog={onSetActionDialog}
        />
      );
      expect(screen.getByTestId('waitlist-spot-notice')).toHaveTextContent(
        '2 spots open. Next in line: Rexy (joined Mar 1)'
      );
      expect(screen.getAllByRole('button', { name: /^Offer spot to / })).toHaveLength(1);
      await user.click(screen.getByRole('button', { name: 'Offer spot to Rexy' }));
      expect(onSetActionDialog).toHaveBeenCalledWith({
        open: true,
        action: 'offer',
        entry: mockEntries[0],
      });
      await user.click(more('Bella'));
      await user.click(await screen.findByRole('menuitem', { name: 'Offer spot to Bella' }));
      expect(onSetActionDialog).toHaveBeenLastCalledWith({
        open: true,
        action: 'offer',
        entry: mockEntries[1],
      });
    });

    it('with automatic offering on, recommends no one and offers from every menu', async () => {
      const { user } = render(
        <WaitlistTable
          {...defaultProps}
          autoOffer
          spot={spotFor(mockClassWithSpots, openDay)}
          nextEntry={mockEntries[0]!}
        />
      );
      expect(screen.getByTestId('waitlist-spot-notice')).toHaveTextContent('2 spots open');
      expect(screen.getByTestId('waitlist-spot-notice')).not.toHaveTextContent('Next in line');
      expect(screen.queryByRole('button', { name: /^Offer spot to / })).not.toBeInTheDocument();
      await user.click(more('Rexy'));
      expect(
        await screen.findByRole('menuitem', { name: 'Offer spot to Rexy' })
      ).toBeInTheDocument();
    });

    it('disables the menu offer offline for a dog that is not next in line', async () => {
      const { user } = render(
        <WaitlistTable
          {...defaultProps}
          offline
          autoOffer={false}
          spot={spotFor(mockClassWithSpots, openDay)}
          nextEntry={mockEntries[0]!}
        />
      );
      await user.click(more('Bella'));
      expect(await screen.findByRole('menuitem', { name: 'Offer spot to Bella' })).toHaveAttribute(
        'aria-disabled',
        'true'
      );
    });

    it.each([
      [
        'the settings are not read',
        { autoOffer: null, spot: spotFor(mockClassWithSpots, openDay) },
      ],
      ['the spot is not decided', { autoOffer: false, spot: undefined }],
    ])('offers nothing from the row or its menu while %s', async (_name, over) => {
      const { user } = render(
        <WaitlistTable {...defaultProps} {...over} nextEntry={mockEntries[0]!} />
      );
      expect(screen.queryByRole('button', { name: /^Offer spot to / })).not.toBeInTheDocument();
      await user.click(more('Rexy'));
      await screen.findByRole('menuitem', { name: 'Remove from waitlist' });
      expect(screen.queryByRole('menuitem', { name: /^Offer spot to / })).not.toBeInTheDocument();
    });

    it('disables the offer offline and says it is online only', () => {
      render(
        <WaitlistTable
          {...defaultProps}
          offline
          autoOffer={false}
          spot={spotFor(mockClassWithSpots, openDay)}
          nextEntry={mockEntries[0]!}
        />
      );
      expect(screen.getByRole('button', { name: 'Offer spot to Rexy' })).toBeDisabled();
      expect(screen.getAllByText('Online only')).toHaveLength(2);
    });

    it('recommends no one and offers nothing while the automatic-offer setting is unread', () => {
      render(
        <WaitlistTable
          {...defaultProps}
          autoOffer={null}
          spot={spotFor(mockClassWithSpots, openDay)}
          nextEntry={mockEntries[0]!}
        />
      );
      expect(screen.getByTestId('waitlist-spot-notice')).not.toHaveTextContent('Next in line');
      expect(screen.queryByRole('button', { name: /^offer/i })).not.toBeInTheDocument();
    });

    it('says plainly that the device is offline when spots cannot be checked', () => {
      render(
        <WaitlistTable
          {...defaultProps}
          offline
          autoOffer={false}
          spot={spotFor(mockClassWithSpots, null)}
          nextEntry={mockEntries[0]!}
        />
      );
      expect(screen.getByRole('status')).toHaveTextContent(
        "You're offline, so open spots can't be checked against the judge and trial limits. Offers need a connection."
      );
    });

    it('one open spot with one open offer leaves nothing to offer and no offer button', () => {
      const offered = { ...mockEntries[1]!, id: 'o1', dog_id: 'd9', status: 'offered' };
      const cls = { ...mockClassWithSpots, max_entries: 4, accepted_count: 4, offered_count: 1 };
      render(
        <WaitlistTable
          {...defaultProps}
          selectedClass={cls}
          spot={spotFor(cls, { ...openDay, availableSpots: 0 }, [offered])}
          nextEntry={mockEntries[0]!}
        />
      );
      expect(screen.getByTestId('waitlist-spot-notice')).toHaveTextContent(
        '1 offered, waiting for payment · none left to offer'
      );
      // MYK9-3498: a place held by an unpaid offer is not "entered", and not "open".
      expect(screen.getByTestId('waitlist-spot-notice')).not.toHaveTextContent('spot open');
      expect(screen.getByText(/4 of 4 places taken \(1 offer open\)/)).toBeVisible();
      expect(screen.queryByRole('button', { name: /^offer/i })).not.toBeInTheDocument();
    });

    it("names the judge's day when the class has room but the day is full", () => {
      render(
        <WaitlistTable
          {...defaultProps}
          spot={spotFor(mockClassWithSpots, { ...openDay, availableSpots: 0 })}
          nextEntry={mockEntries[0]!}
        />
      );
      expect(screen.getByTestId('waitlist-spot-notice')).toHaveTextContent(
        "Novice Agility has room, but Pat Donovan's Monday is full."
      );
      expect(screen.queryByRole('button', { name: /^offer/i })).not.toBeInTheDocument();
    });

    it('offers nothing while the judge-day figures are not known', () => {
      render(
        <WaitlistTable
          {...defaultProps}
          spot={spotFor(mockClassWithSpots, null)}
          nextEntry={mockEntries[0]!}
        />
      );
      expect(screen.queryByRole('button', { name: /^offer/i })).not.toBeInTheDocument();
    });
  });

  it('does not render Offer buttons when no spot has been decided', () => {
    render(<WaitlistTable {...defaultProps} selectedClass={mockClassFull} />);
    expect(screen.queryByRole('button', { name: /^offer/i })).not.toBeInTheDocument();
  });

  it('removes a dog from its menu', async () => {
    const onSetActionDialog = vi.fn();
    const { user } = render(
      <WaitlistTable {...defaultProps} onSetActionDialog={onSetActionDialog} />
    );
    await user.click(more('Rexy'));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from waitlist' }));
    expect(onSetActionDialog).toHaveBeenCalledWith({
      open: true,
      action: 'remove',
      entry: mockEntries[0],
    });
  });
});

describe('WaitlistTable when only held mail-in spots are left (MYK9-3805)', () => {
  const entries: WaitlistEntry[] = [
    { ...mockEntries[0]!, joined_via: 'online' },
    { ...mockEntries[1]!, joined_via: 'mail_in' },
  ];
  const spot = findOpenWaitlistSpots({
    classes: [toSpotClass(mockClassWithSpots)],
    waitlist: entries.map(toSpotEntry),
    judgeDays: [{ ...openDay, mailInReserved: 2, availableSpots: 0 }],
    trialSpotsLeft: null,
  }).classes[0]!;

  it('puts Offer spot on the mailed dog and says why', () => {
    render(
      <WaitlistTable
        {...defaultProps}
        entries={entries}
        spot={spot}
        nextEntry={entries[1]!}
        autoOffer={false}
      />
    );
    expect(screen.getByRole('button', { name: 'Offer spot to Bella' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      '2 spots open, held for mail-in entries. Next mailed dog: Bella'
    );
  });

  it('gives an online dog no offer in its menu', async () => {
    const user = userEvent.setup();
    render(<WaitlistTable {...defaultProps} entries={entries} spot={spot} autoOffer />);
    await user.click(more('Rexy'));
    await screen.findByRole('menuitem', { name: 'Remove from waitlist' });
    expect(screen.queryByRole('menuitem', { name: /Offer spot/ })).not.toBeInTheDocument();
  });
});
