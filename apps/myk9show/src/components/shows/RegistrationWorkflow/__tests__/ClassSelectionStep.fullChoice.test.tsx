/**
 * MYK9-3666: a secretary who picks a full class chooses between the waitlist and entering the dog
 * over the limit. With no internet, fullness is counted on this device and there is no waitlist.
 */
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { act, render, screen, waitFor } from '@/test/utils/testUtils';
import type { ClassSelectionData } from '@/types/show-registration-types';

const mocks = vi.hoisted(() => ({
  availability: vi.fn(),
  staffCapacity: vi.fn(),
  deviceCounts: vi.fn(),
  unsentDog: vi.fn(),
}));

const SHOW_ID = 'show-1';
const TRIAL = {
  id: 'trial-1',
  showId: 'show-1',
  name: 'Saturday Trial',
  registryId: 'UKC',
  trialType: 'Nosework',
  order: '1',
  trialDate: '2026-10-24',
};

vi.mock('@/features/registration/offlineCapacityOverride', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/registration/offlineCapacityOverride')>()),
  loadOfflineCapacityCounts: mocks.deviceCounts,
}));
vi.mock('@/features/registration/entrySaveTarget', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/registration/entrySaveTarget')>()),
  useHasUnsentDog: (_dogIds: string[], enabled: boolean) => enabled && mocks.unsentDog(),
}));
vi.mock('@/hooks/useClassAvailability', () => ({ useClassAvailability: mocks.availability }));
vi.mock('@/hooks/queries/useStaffCapacity', () => ({ useStaffCapacity: mocks.staffCapacity }));
vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({
    dogs: [
      ['dog-1', 'Rex'],
      ['dog-2', 'Fern'],
    ].map(([id, name]) => ({
      id,
      name,
      callName: name,
      ownerId: 'person-owner',
      registrations: [{ id: 'r', organization: 'UKC', registrationNumber: 'U1', status: 'Active' }],
    })),
    refetch: vi.fn(),
  }),
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: () => ({
    shows: [{ id: 'show-1', name: 'S', preEntryFee: '30', startDate: '2026-10-24', clubId: 'c1' }],
  }),
}));
vi.mock('@/store/trialStore', () => ({
  useTrialStore: (selector: (s: unknown) => unknown) =>
    selector({ trials: [TRIAL], trialClasses: {} }),
}));
vi.mock('@/store/cartStore', () => ({
  useCartStore: (selector: (s: unknown) => unknown) =>
    selector({ cart: null, isLoading: false, ensureCart: vi.fn(), addItem: vi.fn() }),
  useCartItems: () => [],
}));
vi.mock('@/hooks/useClassStoreCompat', () => ({ useClassStoreCompat: () => ({ classes: [] }) }));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    isSecretary: true,
    isAdmin: false,
    user: null,
    hasRole: () => false,
    userWithRoles: { scopes: [{ scopeType: 'club', scopeId: 'c1', roleId: 'secretary' }] },
  }),
}));
vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({ profile: null, refetch: vi.fn() }),
}));
vi.mock('@/hooks/useExistingEntries', () => ({
  useExistingEntries: () => ({
    getExistingEntry: () => undefined,
    getEntriesForDog: () => [],
    getReEntryBlockReason: () => null,
  }),
}));
vi.mock('@/hooks/useReplicationSync', () => ({
  useReplicationSync: () => ({
    status: { isSyncing: false, tablesStatus: { trials: 'success' } },
  }),
}));

import { staffLimitsFromServer } from '@/features/registration/entryCapacity';
import { ClassSelectionStep } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep';

type JudgeDay = { judge: string; capacity: number; taken: number; mailIn?: number };

/** One class as the server reports it: `left` is its own spots left, null for no limit. */
interface ServerClass {
  id?: string;
  left?: number | null;
  allowsWaitlist?: boolean;
  judgeDays?: JudgeDay[];
}

function serverRows(classes: ServerClass[], showRemaining: number | null) {
  return classes.flatMap(({ id = 'class-1', left = 8, allowsWaitlist = true, judgeDays = [] }) =>
    (judgeDays.length ? judgeDays : [null]).map(day => ({
      class_id: id,
      class_max_entries: left === null ? 0 : 10,
      class_entry_count: left === null ? 0 : 10 - left,
      class_remaining: left,
      class_full: left === 0,
      allow_waitlist: allowsWaitlist,
      self_service_block: null,
      judge_id: day?.judge ?? null,
      show_date: day ? TRIAL.trialDate : null,
      day_capacity: day?.capacity ?? null,
      day_taken: day?.taken ?? null,
      day_mail_in_reserved: day?.mailIn ?? null,
      day_remaining: day ? Math.max(0, day.capacity - day.taken - (day.mailIn ?? 0)) : null,
      show_remaining: showRemaining,
    }))
  ) as unknown as Parameters<typeof staffLimitsFromServer>[0];
}

function serverHas(classes: ServerClass[], showRemaining: number | null = null) {
  const rows = serverRows(classes, showRemaining);
  mocks.staffCapacity.mockReturnValue({
    capacity: {
      limits: staffLimitsFromServer(rows),
      waitlistClassIds: new Set(rows.filter(row => row.allow_waitlist).map(row => row.class_id)),
    },
    isLoading: false,
    isFetching: false,
  });
  mocks.availability.mockReturnValue({
    classes: classes.map(({ id = 'class-1', allowsWaitlist = true }, index) => {
      const own = rows.filter(row => row.class_id === id);
      const onlineDayLeft = own.map(row => row.day_remaining ?? Infinity);
      return {
        classId: id,
        className: ['Interior Advanced', 'Container Novice'][index],
        element: ['Interior', 'Container'][index],
        level: ['Advanced', 'Novice'][index],
        section: null,
        status: 'upcoming',
        hasStarted: false,
        trialId: TRIAL.id,
        trialName: TRIAL.name,
        trialDate: TRIAL.trialDate,
        entryLimit: own[0]!.class_max_entries,
        currentEntries: own[0]!.class_entry_count,
        waitlistCount: 0,
        allowsWaitlist,
        // The online figures: the mail-in reserve is held back.
        judgeDayFull: Math.min(...onlineDayLeft) <= 0,
        isFull: own[0]!.class_full || Math.min(...onlineDayLeft) <= 0 || showRemaining === 0,
      };
    }),
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
}

const serverSays = ({ isFull, allowsWaitlist }: { isFull: boolean; allowsWaitlist: boolean }) =>
  serverHas([{ left: isFull ? 0 : 8, allowsWaitlist }]);

/** This device's own copy: class-1 takes two dogs, and `taken` are in it. */
const deviceHolds = (taken: number) => ({
  classes: [{ id: 'class-1', trialId: TRIAL.id, maxEntries: 2 }],
  trials: [{ id: TRIAL.id, date: TRIAL.trialDate }],
  assignments: [],
  entries: Array.from({ length: taken }, () => ({ classId: 'class-1', entryStatus: 'confirmed' })),
  defaultJudgeDayCapacity: 125,
});

const unanswered = vi.fn<(value: boolean) => void>();
const saved = vi.fn<(selections: ClassSelectionData[]) => void>();

function Harness({
  initial = [],
  dogs = ['dog-1'],
}: {
  initial?: ClassSelectionData[];
  dogs?: string[];
}) {
  const [value, setValue] = useState(initial);
  useEffect(() => saved(value), [value]);
  return (
    <ClassSelectionStep
      selectedDogs={dogs}
      classSelections={value}
      onSelectionChange={setValue}
      onFullChoiceUnansweredChange={unanswered}
      showId={SHOW_ID}
      workflowMode="secretary_new"
    />
  );
}

const choice = () => saved.mock.lastCall?.[0][0]?.selectedClasses[0]?.fullClassChoice;
const picked = (fullClassChoice?: 'waitlist' | 'enter'): ClassSelectionData[] => [
  { dogId: 'dog-1', trialId: TRIAL.id, selectedClasses: [{ classId: 'class-1', fullClassChoice }] },
];

describe('ClassSelectionStep: a full class for staff (MYK9-3666)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    mocks.deviceCounts.mockResolvedValue(deviceHolds(0));
    mocks.unsentDog.mockReturnValue(false);
    // clearAllMocks keeps return values, so reset what `serverHas` set in an earlier test.
    mocks.staffCapacity.mockReturnValue({
      capacity: undefined,
      isLoading: false,
      isFetching: false,
    });
    mocks.availability.mockReturnValue({
      classes: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
  });
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('starts on the waitlist and lets her enter the dog anyway', async () => {
    serverSays({ isFull: true, allowsWaitlist: true });
    render(<Harness />);
    await userEvent.click(await screen.findByRole('checkbox'));

    expect(choice()).toBe('waitlist');
    expect(screen.getByText('On your waitlist request')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: 'Enter anyway, over the limit' }));
    expect(choice()).toBe('enter');
    expect(screen.getByText('In your entry')).toBeInTheDocument();
  });

  it('enters over the limit when the class takes no waitlist, saying so before she picks', async () => {
    serverSays({ isFull: true, allowsWaitlist: false });
    render(<Harness />);
    expect(await screen.findByRole('checkbox')).toHaveAccessibleDescription(
      /Selecting it enters this dog over the limit/
    );
    await userEvent.click(screen.getByRole('checkbox'));
    expect(choice()).toBe('enter');
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('asks nothing about a class with room', async () => {
    serverSays({ isFull: false, allowsWaitlist: true });
    render(<Harness />);
    await userEvent.click(await screen.findByRole('checkbox'));
    expect(choice()).toBeUndefined();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('asks again when a class on the waitlist has room, changing nothing for her', async () => {
    serverSays({ isFull: false, allowsWaitlist: true });
    render(<Harness initial={picked('waitlist')} />);

    const enter = await screen.findByRole('radio', { name: 'Enter this class' });
    expect(enter).not.toBeChecked();
    expect(screen.getByText('The waitlist cannot be joined right now.')).toBeInTheDocument();
    expect(screen.getByText('On your waitlist request')).toBeInTheDocument();
    expect(choice()).toBe('waitlist');
    expect(unanswered).toHaveBeenLastCalledWith(true);

    // An ordinary entry: it carries no permission to go over the limit if the class fills again.
    await userEvent.click(enter);
    expect(choice()).toBeUndefined();
    expect(screen.getByText('In your entry')).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(unanswered).toHaveBeenLastCalledWith(false);
  });

  it('asks about a class that filled after it was picked', async () => {
    serverSays({ isFull: true, allowsWaitlist: true });
    render(<Harness initial={picked()} />);

    const waitlist = await screen.findByRole('radio', { name: 'Join the waitlist' });
    expect(waitlist).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Enter anyway, over the limit' })).not.toBeChecked();
    expect(screen.getByText('In your entry')).toBeInTheDocument();
    expect(unanswered).toHaveBeenLastCalledWith(true);

    await userEvent.click(waitlist);
    expect(choice()).toBe('waitlist');
    expect(unanswered).toHaveBeenLastCalledWith(false);
  });

  it('leaving the step does not count as an answer', async () => {
    serverSays({ isFull: true, allowsWaitlist: true });
    const { unmount } = render(<Harness initial={picked()} />);
    await screen.findByRole('radio', { name: 'Join the waitlist' });
    unmount();
    expect(unanswered).toHaveBeenLastCalledWith(true);
  });

  it('asks again when the full class stops taking a waitlist', async () => {
    serverSays({ isFull: true, allowsWaitlist: false });
    render(<Harness initial={picked('waitlist')} />);

    expect(
      await screen.findByRole('radio', { name: 'Enter anyway, over the limit' })
    ).not.toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Join the waitlist' })).not.toBeInTheDocument();
    expect(choice()).toBe('waitlist');
    expect(unanswered).toHaveBeenLastCalledWith(true);
  });

  it('with no internet, a waitlist request stays in sight when this device sees room', async () => {
    act(() => onlineManager.setOnline(false));
    serverSays({ isFull: false, allowsWaitlist: true });
    mocks.deviceCounts.mockResolvedValue(deviceHolds(0));
    render(<Harness initial={picked('waitlist')} />);

    expect(await screen.findByRole('radio', { name: 'Enter this class' })).not.toBeChecked();
    expect(screen.getByText('On your waitlist request')).toBeInTheDocument();
    expect(choice()).toBe('waitlist');
    await waitFor(() => expect(unanswered).toHaveBeenLastCalledWith(true));
  });

  it('with no internet and nothing to count from, a waitlist request still waits for her', async () => {
    act(() => onlineManager.setOnline(false));
    render(<Harness initial={picked('waitlist')} />);

    await waitFor(() => expect(unanswered).toHaveBeenLastCalledWith(true));
    expect(choice()).toBe('waitlist');
  });

  it('with no internet, says the class looks full and enters the dog over the limit', async () => {
    act(() => onlineManager.setOnline(false));
    serverSays({ isFull: false, allowsWaitlist: true });
    mocks.deviceCounts.mockResolvedValue(deviceHolds(2));
    render(<Harness />);

    expect(
      await screen.findByText(
        'This class looks full on this device. Selecting it enters this dog over the limit.'
      )
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox'));
    expect(choice()).toBe('enter');
    expect(screen.queryByText(/waitlist/i)).not.toBeInTheDocument();
  });

  it('when the internet drops after she chose the waitlist, offers only Enter anyway, unpicked', async () => {
    act(() => onlineManager.setOnline(false));
    serverSays({ isFull: true, allowsWaitlist: true });
    mocks.deviceCounts.mockResolvedValue(deviceHolds(2));
    render(<Harness initial={picked('waitlist')} />);

    const enter = await screen.findByRole('radio', { name: 'Enter anyway, over the limit' });
    expect(enter).not.toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Join the waitlist' })).not.toBeInTheDocument();
    await userEvent.click(enter);
    expect(choice()).toBe('enter');
  });

  it('with no internet, two dogs cannot both take the last spot unasked', async () => {
    act(() => onlineManager.setOnline(false));
    serverSays({ isFull: false, allowsWaitlist: true });
    mocks.deviceCounts.mockResolvedValue(deviceHolds(1));
    const both = [picked()[0]!, { ...picked()[0]!, dogId: 'dog-2' }];
    render(<Harness initial={both} dogs={['dog-1', 'dog-2']} />);

    await waitFor(() => expect(unanswered).toHaveBeenLastCalledWith(true));
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: /Fern/ }));
    await userEvent.click(
      await screen.findByRole('radio', { name: 'Enter anyway, over the limit' })
    );
    await waitFor(() => expect(unanswered).toHaveBeenLastCalledWith(false));
    expect(saved.mock.lastCall?.[0].map(s => s.selectedClasses[0]?.fullClassChoice)).toEqual([
      undefined,
      'enter',
    ]);
  });

  it('with no internet, a second dog is told the class is full once the first takes it', async () => {
    act(() => onlineManager.setOnline(false));
    serverSays({ isFull: false, allowsWaitlist: true });
    mocks.deviceCounts.mockResolvedValue(deviceHolds(1));
    render(<Harness initial={picked()} dogs={['dog-2', 'dog-1']} />);

    expect(
      await screen.findByText(
        'This class looks full on this device. Selecting it enters this dog over the limit.'
      )
    ).toBeInTheDocument();
  });

  it('online with a dog still being sent, asks about a class only this device sees as full', async () => {
    serverSays({ isFull: false, allowsWaitlist: true });
    mocks.unsentDog.mockReturnValue(true);
    mocks.deviceCounts.mockResolvedValue(deviceHolds(2));
    render(<Harness initial={picked()} />);

    const enter = await screen.findByRole('radio', { name: 'Enter anyway, over the limit' });
    expect(screen.queryByRole('radio', { name: 'Join the waitlist' })).not.toBeInTheDocument();
    expect(unanswered).toHaveBeenLastCalledWith(true);
    await userEvent.click(enter);
    expect(choice()).toBe('enter');
    expect(unanswered).toHaveBeenLastCalledWith(false);
  });

  it('online with a dog still being sent, the waitlist stays on offer', async () => {
    serverSays({ isFull: true, allowsWaitlist: true });
    mocks.unsentDog.mockReturnValue(true);
    mocks.deviceCounts.mockResolvedValue(deviceHolds(2));
    render(<Harness initial={picked('waitlist')} />);

    expect(await screen.findByRole('radio', { name: 'Join the waitlist' })).toBeChecked();
    expect(unanswered).toHaveBeenLastCalledWith(false);
  });

  it('a waitlist request takes no spot in the device count', async () => {
    serverSays({ isFull: true, allowsWaitlist: true });
    mocks.unsentDog.mockReturnValue(true);
    const counts = deviceHolds(0);
    mocks.deviceCounts.mockResolvedValue({
      ...counts,
      maxTotalEntries: 1,
      classes: [...counts.classes, { id: 'class-2', trialId: TRIAL.id, maxEntries: 2 }],
    });
    const waitlistAndOpen: ClassSelectionData[] = [
      {
        dogId: 'dog-1',
        trialId: TRIAL.id,
        selectedClasses: [
          { classId: 'class-1', fullClassChoice: 'waitlist' },
          { classId: 'class-2' },
        ],
      },
    ];
    render(<Harness initial={waitlistAndOpen} />);

    await waitFor(() => expect(mocks.deviceCounts).toHaveBeenCalled());
    await act(async () => {});
    expect(unanswered).toHaveBeenLastCalledWith(false);
  });

  describe('online, one spot left', () => {
    const both = () => [picked()[0]!, { ...picked()[0]!, dogId: 'dog-2' }];

    const roomy: JudgeDay = { judge: 'judge-1', capacity: 100, taken: 0 };

    it.each<[string, ServerClass, number | null]>([
      ['in the class', { left: 1 }, null],
      ["on the judge's day", { judgeDays: [{ ...roomy, taken: 99 }] }, null],
      [
        "on a second judge's day",
        { judgeDays: [roomy, { judge: 'judge-2', capacity: 10, taken: 9 }] },
        null,
      ],
      ['in the show', {}, 1],
    ])('%s: the second dog is asked about, not sent in unasked', async (_where, cls, show) => {
      serverHas([cls], show);
      render(<Harness initial={both()} dogs={['dog-1', 'dog-2']} />);

      await waitFor(() => expect(unanswered).toHaveBeenLastCalledWith(true));
      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('tab', { name: /Fern/ }));
      expect(
        screen.getByText(
          'The rest of this entry takes the last spot. Select it to join the waitlist or enter this dog anyway.'
        )
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('radio', { name: 'Join the waitlist' }));
      expect(unanswered).toHaveBeenLastCalledWith(false);
      expect(saved.mock.lastCall?.[0].map(s => s.selectedClasses[0]?.fullClassChoice)).toEqual([
        undefined,
        'waitlist',
      ]);
    });

    it('asks nothing while both dogs fit', async () => {
      serverHas([{ left: 2 }]);
      render(<Harness initial={both()} dogs={['dog-1', 'dog-2']} />);
      expect(await screen.findByText('In your entry')).toBeInTheDocument();
      expect(unanswered).toHaveBeenLastCalledWith(false);
    });

    it('counts a judge two classes share, though each class has another judge too', async () => {
      const shared: JudgeDay = { judge: 'judge-3', capacity: 10, taken: 9 };
      serverHas([
        { judgeDays: [{ ...roomy, taken: 95 }, shared] },
        { id: 'class-2', judgeDays: [{ ...roomy, judge: 'judge-2', taken: 95 }, shared] },
      ]);
      const oneEach: ClassSelectionData[] = [
        picked()[0]!,
        { dogId: 'dog-2', trialId: TRIAL.id, selectedClasses: [{ classId: 'class-2' }] },
      ];
      render(<Harness initial={oneEach} dogs={['dog-1', 'dog-2']} />);
      await waitFor(() => expect(unanswered).toHaveBeenLastCalledWith(true));
    });

    it('staff may use the spots reserved for mail-in entries', async () => {
      serverHas([{ judgeDays: [{ judge: 'judge-1', capacity: 10, taken: 5, mailIn: 5 }] }]);
      render(<Harness initial={both()} dogs={['dog-1', 'dog-2']} />);
      expect(await screen.findByText('In your entry')).toBeInTheDocument();
      expect(unanswered).toHaveBeenLastCalledWith(false);
      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
      expect(screen.queryByText('Full')).not.toBeInTheDocument();
    });

    it('says availability is unknown when the staff counts could not be read', async () => {
      serverSays({ isFull: true, allowsWaitlist: true });
      mocks.staffCapacity.mockReturnValue({
        capacity: undefined,
        isLoading: false,
        isFetching: false,
      });
      render(<Harness initial={picked('waitlist')} />);
      await waitFor(() => expect(unanswered).toHaveBeenLastCalledWith(true));
      expect(choice()).toBe('waitlist');
      expect(screen.queryByText('Full')).not.toBeInTheDocument();
    });
  });
});
