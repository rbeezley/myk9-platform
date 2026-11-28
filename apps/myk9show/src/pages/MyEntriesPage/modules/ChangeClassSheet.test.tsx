/**
 * MYK9-1978: the exhibitor's "Change class" sheet. The values that matter are
 * the ones sent to the server (entry, class, reason) and the sentences a refusal
 * turns into, so the request call is asserted with its exact arguments.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { ChangeClassSheet } from './ChangeClassSheet';

const mocks = vi.hoisted(() => ({
  requestClassChange: vi.fn(),
  juniorDeclared: vi.fn(),
  isOnline: vi.fn(),
  classes: [] as unknown[],
}));

vi.mock('@/services/database/entries/classChangeRequests', async importActual => ({
  ...(await importActual<typeof import('@/services/database/entries/classChangeRequests')>()),
  requestClassChange: mocks.requestClassChange,
  getEntriesJuniorFeeDeclared: mocks.juniorDeclared,
}));
vi.mock('@/hooks/guestServerRead', () => ({ useQueryOnlineStatus: () => mocks.isOnline() }));
vi.mock('@/hooks/useClassAvailability', () => ({
  useClassAvailability: () => ({ classes: mocks.classes, isLoading: false, error: null }),
}));

function availability(overrides: Record<string, unknown>) {
  return {
    classId: 'x',
    className: 'X',
    element: 'Container',
    level: 'Novice',
    section: null,
    status: 'upcoming',
    hasStarted: false,
    trialId: 't1',
    trialName: 'Trial 2',
    isFull: false,
    ...overrides,
  };
}

const onSent = vi.fn();
const onOpenChange = vi.fn();

// `null` renders the sheet with the day-of flag unread.
function renderSheet(allowSameDayMoveUps?: boolean, isDayOfShow: boolean | null = false) {
  render(
    <ChangeClassSheet
      open
      onOpenChange={onOpenChange}
      entryId="entry-scout-novice"
      isDayOfShow={isDayOfShow ?? undefined}
      showId="show-1"
      dogName="Scout"
      className="Container Novice A"
      currentClassId="class-novice-a"
      dogClassIds={new Set(['class-novice-a', 'class-interior'])}
      allowSameDayMoveUps={allowSameDayMoveUps}
      onSent={onSent}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isOnline.mockReturnValue(true);
  mocks.requestClassChange.mockResolvedValue({ error: null });
  mocks.juniorDeclared.mockResolvedValue({ 'entry-scout-novice': false });
  mocks.classes = [
    availability({ classId: 'class-novice-a', className: 'Container Novice A' }),
    availability({ classId: 'class-interior', className: 'Interior Novice A' }),
    availability({ classId: 'class-adv', className: 'Container Advanced' }),
    availability({ classId: 'class-full', className: 'Container Excellent', isFull: true }),
    availability({ classId: 'class-started', className: 'Container Master', hasStarted: true }),
  ];
});

const LATE_WARNING =
  'This is less than 30 minutes before the trial starts. The club may not be able to accept it.';

describe('ChangeClassSheet', () => {
  it('lists only classes the request could land in, and a full class cannot be picked', () => {
    renderSheet();
    expect(screen.getByText(/Container Advanced/)).toBeInTheDocument();
    expect(screen.getByText(/Container Excellent/)).toBeInTheDocument();
    expect(screen.getByText('Full')).toBeInTheDocument();
    // The dog's own class, a class it is already in, and a started class are not offered.
    expect(screen.queryByText(/Container Novice A\b.*Trial/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Interior Novice A/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Container Master/)).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Container Excellent/ })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  describe('same-day move-ups switch (shows.allow_same_day_move_ups)', () => {
    beforeEach(() => {
      mocks.classes = [
        availability({
          classId: 'class-novice-a',
          className: 'Container Novice A',
          trialId: 't1',
          trialDate: '2026-03-07',
        }),
        availability({
          classId: 'class-same-trial',
          className: 'Container Advanced',
          trialId: 't1',
          trialDate: '2026-03-07',
        }),
        availability({
          classId: 'class-other-trial-same-day',
          className: 'Container Excellent',
          trialId: 't2',
          trialName: 'Trial 3',
          trialDate: '2026-03-07',
        }),
        availability({
          classId: 'class-other-day',
          className: 'Container Master',
          trialId: 't3',
          trialName: 'Trial 4',
          trialDate: '2026-03-08',
        }),
      ];
    });

    it('omits classes in another trial on the same day when the switch is off', () => {
      renderSheet(false);
      expect(screen.queryByText(/Container Excellent/)).not.toBeInTheDocument();
      expect(screen.getByText(/Container Advanced/)).toBeInTheDocument();
      expect(screen.getByText(/Container Master/)).toBeInTheDocument();
    });

    it.each([
      ['on', true],
      ['unknown', undefined],
    ])('lists them when the switch is %s', (_label, value) => {
      renderSheet(value);
      expect(screen.getByText(/Container Excellent/)).toBeInTheDocument();
    });
  });

  it('offers the three reasons in plain words', () => {
    renderSheet();
    expect(screen.getByText('Finished this level')).toBeInTheDocument();
    expect(screen.getByText('Entered the wrong level')).toBeInTheDocument();
    expect(screen.getByText('Wrong section')).toBeInTheDocument();
  });

  it('sends the chosen entry, class and reason, and nothing else', async () => {
    const user = userEvent.setup();
    renderSheet();
    const send = screen.getByRole('button', { name: 'Send request' });
    expect(send).toBeDisabled();

    await user.click(screen.getByRole('radio', { name: /Container Advanced/ }));
    await user.click(screen.getByRole('radio', { name: 'Finished this level' }));
    await user.click(send);

    await waitFor(() =>
      expect(mocks.requestClassChange).toHaveBeenCalledWith({
        entryId: 'entry-scout-novice',
        targetClassId: 'class-adv',
        reason: 'finished_level',
      })
    );
    await waitFor(() => expect(onSent).toHaveBeenCalled());
  });

  it.each([
    ['class_full', 'That class is full, so it cannot take another dog.'],
    ['class_started', 'That class has already started, so it cannot take a changed entry.'],
    [
      'class_changes_not_allowed',
      'This show does not take class change requests after entries close. Ask the secretary.',
    ],
    [
      'same_day_move_ups_not_allowed',
      'This show does not take requests to move to another trial on the same day. Ask the secretary.',
    ],
    [
      'request_already_open',
      'This entry already has a class change request. Take it back before asking again.',
    ],
    ['entry_not_accepted', 'This entry has to be accepted by the club before it can change class.'],
    [
      'entry_started',
      'This dog has already started at the show, so its class cannot be changed here.',
    ],
  ])('says %s in a plain sentence and keeps the sheet open', async (hint, sentence) => {
    mocks.requestClassChange.mockResolvedValue({
      error: { code: '22023', hint, message: 'Entry 22eb47a9 raw postgres text' },
    });
    const user = userEvent.setup();
    renderSheet();
    await user.click(screen.getByRole('radio', { name: /Container Advanced/ }));
    await user.click(screen.getByRole('radio', { name: 'Wrong section' }));
    await user.click(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(screen.queryByText(/22eb47a9/)).not.toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onSent).not.toHaveBeenCalled();
  });

  it('maps a version conflict to a sentence', async () => {
    mocks.requestClassChange.mockResolvedValue({ error: { code: '40001' } });
    const user = userEvent.setup();
    renderSheet();
    await user.click(screen.getByRole('radio', { name: /Container Advanced/ }));
    await user.click(screen.getByRole('radio', { name: 'Wrong section' }));
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(
      await screen.findByText('Someone else changed this entry. Reopen it and try again.')
    ).toBeInTheDocument();
  });

  it('says so offline and does not send', async () => {
    mocks.isOnline.mockReturnValue(false);
    renderSheet();
    expect(
      screen.getByText(
        'You need a connection to ask for a class change. Try again when you are back online.'
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    expect(mocks.requestClassChange).not.toHaveBeenCalled();
  });

  describe('the fee difference (MYK9-2571)', () => {
    // $25 pre-entry, $20 day-of, $15 junior; class fees as named.
    const showFees = { preEntryFee: 25, dayOfShowFee: 20, juniorHandlerFee: 15 };
    beforeEach(() => {
      mocks.classes = [
        availability({ classId: 'class-novice-a', className: 'Container Novice A', showFees }),
        availability({
          classId: 'class-adv',
          className: 'Container Advanced',
          classEntryFee: 40,
          showFees,
        }),
        availability({
          classId: 'class-ext',
          className: 'Exterior Novice A',
          classEntryFee: 20,
          showFees,
        }),
        availability({ classId: 'class-buried', className: 'Buried Novice A', showFees }),
        availability({
          classId: 'class-unset',
          className: 'Handler Discrimination',
          classEntryFee: 40,
          showFees: null,
        }),
      ];
    });

    it.each([
      ['a dearer class', /Container Advanced/, false, 'You owe the club $15.00'],
      ['a cheaper class', /Exterior Novice A/, false, 'The club owes you $5.00'],
      // A day-of entrant paid $20 in the show-priced class; the $40 class charges $40.
      ['a dearer class, day-of', /Container Advanced/, true, 'You owe the club $20.00'],
    ])('names the difference for %s', async (_label, option, dayOf, sentence) => {
      const user = userEvent.setup();
      renderSheet(undefined, dayOf);
      await user.click(screen.getByRole('radio', { name: option }));
      expect(await screen.findByTestId('class-change-fee-difference')).toHaveTextContent(sentence);
    });

    it.each([
      ['the same fee', /Buried Novice A/, false, false],
      ['an unknown show fee', /Handler Discrimination/, false, false],
      ['an unknown day-of flag', /Container Advanced/, null, false],
      ['a declared junior fee', /Container Advanced/, false, true],
    ])('says nothing for %s', async (_label, option, dayOf, declared) => {
      mocks.juniorDeclared.mockResolvedValue({ 'entry-scout-novice': declared });
      const user = userEvent.setup();
      renderSheet(undefined, dayOf);
      await user.click(screen.getByRole('radio', { name: option }));
      await waitFor(() => expect(mocks.juniorDeclared).toHaveBeenCalled());
      expect(screen.queryByTestId('class-change-fee-difference')).not.toBeInTheDocument();
      expect(screen.queryByText(/\$0/)).not.toBeInTheDocument();
    });

    it('reads the junior declaration for this entry', async () => {
      renderSheet();
      await waitFor(() =>
        expect(mocks.juniorDeclared).toHaveBeenCalledWith(['entry-scout-novice'])
      );
    });
  });

  describe('the late warning (MYK9-2122)', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      mocks.classes = [
        availability({
          classId: 'class-adv',
          className: 'Container Advanced',
          trialDate: '2026-11-16',
          trialPlannedStartTime: '9:00 AM',
          trialTimezone: 'UTC',
        }),
      ];
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('warns, and still sends, when asked inside 30 minutes of the trial start', async () => {
      vi.setSystemTime(new Date('2026-11-16T08:45:00Z'));
      const user = userEvent.setup({ advanceTimers: () => undefined });
      renderSheet();
      expect(screen.queryByText(LATE_WARNING)).not.toBeInTheDocument();
      await user.click(screen.getByRole('radio', { name: /Container Advanced/ }));
      await user.click(screen.getByRole('radio', { name: 'Finished this level' }));
      expect(screen.getByText(LATE_WARNING)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Send request' }));
      await waitFor(() => expect(mocks.requestClassChange).toHaveBeenCalled());
    });

    it('says nothing when the trial is more than 30 minutes away', async () => {
      vi.setSystemTime(new Date('2026-11-16T07:00:00Z'));
      const user = userEvent.setup({ advanceTimers: () => undefined });
      renderSheet();
      await user.click(screen.getByRole('radio', { name: /Container Advanced/ }));
      expect(screen.queryByText(LATE_WARNING)).not.toBeInTheDocument();
    });
  });
});
