/**
 * Tests for ClassSelectionStep waitlist status display.
 *
 * Covers:
 * - "Full: join waitlist" badge on ElementCard when isJudgeDayFull = true
 * - Badge includes waiting count when waitlistCount > 0
 * - No badge rendered for available classes
 * - ClassSelectionStep fetches availability and surfaces the badge
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ElementCard } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep.components';
import type { LevelInfo } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep.types';

// ─── ElementCard unit tests (no heavy mocks needed) ────────────────────────────

const baseLevel: LevelInfo = {
  classId: 'c1',
  level: 'Novice',
  section: 'A',
  displayLabel: 'Novice A',
  isSelected: false,
  isAlreadyEntered: false,
};

const defaultProps = {
  dogName: 'Rex',
  element: 'Container',
  levels: [baseLevel],
  fee: 15,
  isSingleClass: false,
  onToggle: vi.fn(),
};

describe('ElementCard — waitlist badge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows "Full: join waitlist" badge when judge-day is full', () => {
    const levels: LevelInfo[] = [{ ...baseLevel, isFull: true, waitlistCount: 0 }];
    render(<ElementCard {...defaultProps} levels={levels} />);
    expect(screen.getByText('Full: join waitlist')).toBeInTheDocument();
  });

  it('shows waiting count in badge when waitlistCount > 0', () => {
    const levels: LevelInfo[] = [{ ...baseLevel, isFull: true, waitlistCount: 4 }];
    render(<ElementCard {...defaultProps} levels={levels} />);
    expect(screen.getByText('Full: join waitlist')).toBeInTheDocument();
    expect(screen.getByText('(4 waiting)')).toBeInTheDocument();
  });

  it('does not show waitlist count when waitlistCount is 0', () => {
    const levels: LevelInfo[] = [{ ...baseLevel, isFull: true, waitlistCount: 0 }];
    render(<ElementCard {...defaultProps} levels={levels} />);
    expect(screen.queryByText(/waiting/)).not.toBeInTheDocument();
  });

  it('does not show the badge for available classes', () => {
    const levels: LevelInfo[] = [{ ...baseLevel, isFull: false, waitlistCount: 0 }];
    render(<ElementCard {...defaultProps} levels={levels} />);
    expect(screen.queryByText('Full: join waitlist')).not.toBeInTheDocument();
  });

  it('does not show the badge when isJudgeDayFull is undefined', () => {
    render(<ElementCard {...defaultProps} levels={[baseLevel]} />);
    expect(screen.queryByText('Full: join waitlist')).not.toBeInTheDocument();
  });

  it('does not show badge for already-entered full classes', () => {
    // If already entered, the badge is suppressed — no point in re-advertising waitlist
    const levels: LevelInfo[] = [
      { ...baseLevel, isFull: true, isAlreadyEntered: true, waitlistCount: 2 },
    ];
    render(<ElementCard {...defaultProps} levels={levels} />);
    expect(screen.queryByText('Full: join waitlist')).not.toBeInTheDocument();
  });

  it('labels a class whose availability was not read without calling it open', async () => {
    const onToggle = vi.fn();
    const levels: LevelInfo[] = [{ ...baseLevel, isAvailabilityUnknown: true }];
    const { user } = render(<ElementCard {...defaultProps} levels={levels} onToggle={onToggle} />);

    expect(screen.getByText('Availability unknown')).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByText('Novice A'));
    expect(onToggle).toHaveBeenCalledWith('c1');
  });

  it('surfaces already-entered classes with a visible badge', () => {
    const levels: LevelInfo[] = [{ ...baseLevel, isAlreadyEntered: true }];
    render(<ElementCard {...defaultProps} levels={levels} />);
    expect(screen.getByText('Already entered')).toBeInTheDocument();
  });

  it('labels a selected class as in the cart without calling it submitted', () => {
    const levels: LevelInfo[] = [{ ...baseLevel, isSelected: true }];
    render(<ElementCard {...defaultProps} levels={levels} />);

    expect(screen.getByText('In your entry')).toBeInTheDocument();
    expect(screen.queryByText('Already entered')).toBeNull();
  });

  it('still allows toggling (checkbox enabled) for a full-but-selectable class', async () => {
    const onToggle = vi.fn();
    const levels: LevelInfo[] = [{ ...baseLevel, isFull: true, waitlistCount: 1 }];
    const { user } = render(<ElementCard {...defaultProps} levels={levels} onToggle={onToggle} />);
    // The chip label text is the displayLabel
    await user.click(screen.getByText('Novice A'));
    expect(onToggle).toHaveBeenCalledWith('c1');
  });

  it('blocks class selection and explains a missing registry registration', () => {
    const onAddRegistration = vi.fn();
    const levels: LevelInfo[] = [
      {
        ...baseLevel,
        isRegistrationBlocked: true,
        registrationGuidance: "Add this dog's AKC registration before selecting this class.",
      },
    ];
    render(<ElementCard {...defaultProps} levels={levels} onAddRegistration={onAddRegistration} />);

    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(/Add this dog's AKC registration/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add required registration' })).toBeInTheDocument();
  });

  it('keeps a puppy-exception class selectable while explaining why', () => {
    const levels: LevelInfo[] = [
      {
        ...baseLevel,
        registrationGuidance:
          'Puppy conformation classes may be entered before registration is complete.',
      },
    ];
    render(<ElementCard {...defaultProps} levels={levels} />);

    expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(/Puppy conformation classes may be entered/i)).toBeInTheDocument();
  });
});

describe('ElementCard — checkbox accessible names (MYK9-1290)', () => {
  it('names a level chip checkbox for the dog and class', () => {
    render(<ElementCard {...defaultProps} />);
    expect(screen.getByRole('checkbox')).toHaveAccessibleName(/^Enter Rex in Container .+/);
  });

  it('names a single-class checkbox for the dog and class', () => {
    const levels: LevelInfo[] = [{ ...baseLevel, classId: 's1', displayLabel: '' }];
    render(<ElementCard {...defaultProps} levels={levels} isSingleClass />);
    expect(screen.getByRole('checkbox')).toHaveAccessibleName(/^Enter Rex in Container/);
  });
});

// ─── Single-class variant ──────────────────────────────────────────────────────

describe('ElementCard (single-class) — waitlist badge', () => {
  const singleClassLevel: LevelInfo = {
    classId: 's1',
    level: '',
    section: undefined,
    displayLabel: '',
    isSelected: false,
    isAlreadyEntered: false,
  };

  it('shows badge on single-class element when judge-day is full', () => {
    const levels: LevelInfo[] = [{ ...singleClassLevel, isFull: true, waitlistCount: 3 }];
    render(
      <ElementCard
        dogName="Rex"
        element="Detective"
        levels={levels}
        fee={10}
        isSingleClass={true}
        onToggle={vi.fn()}
      />
    );
    expect(screen.getByText('Full: join waitlist')).toBeInTheDocument();
    expect(screen.getByText('(3 waiting)')).toBeInTheDocument();
  });

  it('does not show badge on single-class element when available', () => {
    const levels: LevelInfo[] = [{ ...singleClassLevel, isFull: false }];
    render(
      <ElementCard
        dogName="Rex"
        element="Detective"
        levels={levels}
        fee={10}
        isSingleClass={true}
        onToggle={vi.fn()}
      />
    );
    expect(screen.queryByText('Full: join waitlist')).not.toBeInTheDocument();
  });

  it('surfaces an already-entered single class with a visible badge', () => {
    const levels: LevelInfo[] = [{ ...singleClassLevel, isAlreadyEntered: true }];
    render(
      <ElementCard
        dogName="Rex"
        element="Detective"
        levels={levels}
        fee={10}
        isSingleClass={true}
        onToggle={vi.fn()}
      />
    );
    expect(screen.getByText('Already entered')).toBeInTheDocument();
  });

  it('labels a selected single class as in the cart', () => {
    const levels: LevelInfo[] = [{ ...singleClassLevel, isSelected: true }];
    render(
      <ElementCard
        dogName="Rex"
        element="Detective"
        levels={levels}
        fee={10}
        isSingleClass={true}
        onToggle={vi.fn()}
      />
    );

    expect(screen.getByText('In your entry')).toBeInTheDocument();
  });
});

// ─── ClassSelectionStep integration (badge surfaced via useClassAvailability) ──

const {
  mockUseClassAvailability,
  mockUseDogStoreCompat,
  mockUseShowStore,
  mockUseTrialStore,
  mockUseCartStore,
  mockUseCartItems,
  mockUseClassStoreCompat,
  mockUseAuthContext,
  mockUseExhibitorProfile,
  mockUseExistingEntries,
} = vi.hoisted(() => ({
  mockUseClassAvailability: vi.fn(),
  mockUseDogStoreCompat: vi.fn(),
  mockUseShowStore: vi.fn(),
  mockUseTrialStore: vi.fn(),
  mockUseCartStore: vi.fn(),
  mockUseCartItems: vi.fn(),
  mockUseClassStoreCompat: vi.fn(),
  mockUseAuthContext: vi.fn(),
  mockUseExhibitorProfile: vi.fn(),
  mockUseExistingEntries: vi.fn(),
}));

vi.mock('@/hooks/useClassAvailability', () => ({ useClassAvailability: mockUseClassAvailability }));
vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: mockUseDogStoreCompat }));
vi.mock('@/store/showStore', () => ({ useShowStore: mockUseShowStore }));
vi.mock('@/store/trialStore', () => ({ useTrialStore: mockUseTrialStore }));
vi.mock('@/store/cartStore', () => ({
  useCartStore: mockUseCartStore,
  useCartItems: mockUseCartItems,
}));
vi.mock('@/hooks/useClassStoreCompat', () => ({ useClassStoreCompat: mockUseClassStoreCompat }));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: mockUseAuthContext }));
vi.mock('@/hooks/useExhibitorProfile', () => ({ useExhibitorProfile: mockUseExhibitorProfile }));
vi.mock('@/hooks/useExistingEntries', () => ({ useExistingEntries: mockUseExistingEntries }));
vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), debug: vi.fn(), info: vi.fn() },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/useReplicationSync', () => ({
  useReplicationSync: () => ({
    status: { isSyncing: false, tablesStatus: { trials: 'success' } },
  }),
}));

import { toast } from 'sonner';
import { ClassSelectionStep } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep';

const SHOW_ID = 'show-1';
const DEFAULT_EXHIBITOR_ID = 'exhibitor-1';
const TRIAL_ID = 'trial-1';
const DOG_ID = 'dog-1';
const CLASS_ID = 'class-full';

function setupDefaultMocks(overrides: { judgeDayFull?: boolean; waitlistCount?: number } = {}) {
  const { judgeDayFull = false, waitlistCount = 0 } = overrides;

  mockUseDogStoreCompat.mockReturnValue({
    dogs: [{ id: DOG_ID, name: 'Rex', callName: 'Rex', registrations: [] }],
  });
  mockUseShowStore.mockReturnValue({
    shows: [
      {
        id: SHOW_ID,
        name: 'Test Show',
        preEntryFee: '15',
        startDate: '2026-06-01',
      },
    ],
  });
  mockUseTrialStore.mockImplementation((selector: (s: unknown) => unknown) => {
    const state = {
      trials: [
        {
          id: TRIAL_ID,
          showId: SHOW_ID,
          name: 'Trial 1',
          registryId: 'AKC',
          trialType: 'Nosework',
          order: '1',
          trialDate: '2026-05-01',
        },
      ],
      trialClasses: {
        [TRIAL_ID]: [
          { id: CLASS_ID, element: 'Container', level: 'Novice', section: 'A', trial_id: TRIAL_ID },
        ],
      },
    };
    return selector(state);
  });
  mockUseCartItems.mockReturnValue([]);
  // ONE state object, built once: `ensureCart` is in the opener effect's
  // dependency array, so a fresh `vi.fn()` per hook call re-fired the effect on
  // every render and no fixture could ever have caught an "opener called
  // repeatedly" regression. The result also has to describe the cart the store
  // hands out, or the chips and the opener disagree by construction (review D5).
  const defaultCart = {
    id: 'cart-1',
    show_id: SHOW_ID,
    exhibitor_id: DEFAULT_EXHIBITOR_ID,
    items: [],
  };
  const defaultCartState = {
    cart: defaultCart,
    isLoading: false,
    error: null,
    ensureCart: vi.fn().mockResolvedValue({ kind: 'ready', cart: defaultCart }),
    addItem: vi.fn().mockResolvedValue(true),
    removeItem: vi.fn().mockResolvedValue(true),
  };
  mockUseCartStore.mockImplementation((selector: (s: unknown) => unknown) =>
    selector(defaultCartState)
  );
  mockUseClassStoreCompat.mockReturnValue({
    classes: [
      {
        id: CLASS_ID,
        trialId: TRIAL_ID,
        className: 'Container Novice',
        element: 'Container',
        level: 'Novice',
        section: undefined,
        entryFee: 15,
      },
    ],
  });
  mockUseAuthContext.mockReturnValue({ isSecretary: false, isAdmin: false, user: null });
  mockUseExhibitorProfile.mockReturnValue({ profile: null });
  mockUseExistingEntries.mockReturnValue({
    getExistingEntry: vi.fn().mockReturnValue(undefined),
    getEntriesForDog: vi.fn().mockReturnValue([]),
    getReEntryBlockReason: vi.fn().mockReturnValue(null),
  });
  mockUseClassAvailability.mockReturnValue({
    classes: [
      {
        classId: CLASS_ID,
        className: 'Container Novice A',
        level: 'Novice',
        trialId: TRIAL_ID,
        trialName: 'Trial 1',
        trialDate: '2026-05-01',
        entryLimit: 0,
        currentEntries: 125,
        spotsAvailable: 0,
        waitlistCount,
        isFull: judgeDayFull,
        hasWaitlist: waitlistCount > 0,
        judgeId: 'judge-1',
        judgeDayFull,
        judgeDayAvailable: judgeDayFull ? 0 : 10,
      },
    ],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    totalSpotsAvailable: judgeDayFull ? 0 : 10,
    fullClasses: judgeDayFull ? 1 : 0,
  });
}

describe('ClassSelectionStep — waitlist badge (integration)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows "Full: join waitlist" badge when judge-day is full', async () => {
    setupDefaultMocks({ judgeDayFull: true, waitlistCount: 0 });
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );
    expect(await screen.findByText('Full: join waitlist')).toBeInTheDocument();
    // MYK9-1013: the free-to-join promise sits with the waitlist option.
    expect(
      screen.getByText(
        'Joining the waitlist is free. You only pay if a spot opens and you claim it.'
      )
    ).toBeInTheDocument();
  });

  it('shows waiting count when waitlistCount > 0', async () => {
    setupDefaultMocks({ judgeDayFull: true, waitlistCount: 7 });
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );
    expect(await screen.findByText('(7 waiting)')).toBeInTheDocument();
  });

  it('does not show badge when class is available', async () => {
    setupDefaultMocks({ judgeDayFull: false, waitlistCount: 0 });
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );
    // Wait for the class chip to appear
    expect(await screen.findByText('Novice A')).toBeInTheDocument();
    expect(screen.queryByText('Full: join waitlist')).not.toBeInTheDocument();
    expect(screen.queryByText(/Joining the waitlist is free/)).not.toBeInTheDocument();
  });

  it('marks an omitted class unknown without hiding availability for its neighbor', async () => {
    setupDefaultMocks();
    const knownClassId = 'class-known';
    mockUseTrialStore.mockImplementation((selector: (s: unknown) => unknown) => {
      const state = {
        trials: [
          {
            id: TRIAL_ID,
            showId: SHOW_ID,
            name: 'Trial 1',
            registryId: 'AKC',
            trialType: 'Nosework',
            order: '1',
            trialDate: '2026-05-01',
          },
        ],
        trialClasses: {
          [TRIAL_ID]: [
            { id: CLASS_ID, element: 'Container', level: 'Novice', section: 'A' },
            { id: knownClassId, element: 'Container', level: 'Advanced', section: 'A' },
          ],
        },
      };
      return selector(state);
    });
    mockUseClassStoreCompat.mockReturnValue({
      classes: [
        {
          id: CLASS_ID,
          trialId: TRIAL_ID,
          className: 'Container Novice',
          element: 'Container',
          level: 'Novice',
          section: 'A',
          entryFee: 15,
        },
        {
          id: knownClassId,
          trialId: TRIAL_ID,
          className: 'Container Advanced',
          element: 'Container',
          level: 'Advanced',
          section: 'A',
          entryFee: 15,
        },
      ],
    });
    mockUseClassAvailability.mockReturnValue({
      classes: [
        {
          classId: knownClassId,
          className: 'Container Advanced A',
          level: 'Advanced',
          trialId: TRIAL_ID,
          trialName: 'Trial 1',
          trialDate: '2026-05-01',
          entryLimit: 10,
          currentEntries: 1,
          spotsAvailable: 9,
          waitlistCount: 0,
          isFull: false,
          hasWaitlist: false,
          judgeId: 'judge-1',
          judgeDayFull: false,
          judgeDayAvailable: 9,
        },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
      totalSpotsAvailable: 9,
      fullClasses: 0,
    });

    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );

    expect(await screen.findByText('Availability unknown')).toBeInTheDocument();
    expect(screen.getByText('Advanced A')).toBeInTheDocument();
    expect(screen.getByText('Novice A').closest('label')).toHaveTextContent('Novice A');
    expect(screen.queryByText('Full: join waitlist')).not.toBeInTheDocument();
  });
});

describe('ClassSelectionStep — availability that could not be read', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /**
   * Offline the availability query PAUSES: isLoading false, error null, no
   * rows. That is indistinguishable, to a bare `cls.isFull &&` check, from
   * every class having room — so the step used to render a full class as
   * selectable with no badge, and the exhibitor only discovered it at payment.
   * These mount the real component: the bug was a dropped projection, which a
   * test of the predicate alone cannot see.
   */
  it('says availability is unknown when the query is paused offline', async () => {
    setupDefaultMocks({ judgeDayFull: false, waitlistCount: 0 });
    mockUseClassAvailability.mockReturnValue({
      classes: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
      totalSpotsAvailable: 0,
      fullClasses: 0,
    });
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );
    expect(
      await screen.findByText(/could not check which classes still have room/i)
    ).toBeInTheDocument();
  });

  it('says availability is unknown when the query errored', async () => {
    setupDefaultMocks({ judgeDayFull: false, waitlistCount: 0 });
    mockUseClassAvailability.mockReturnValue({
      classes: [],
      isLoading: false,
      error: 'network unavailable',
      refetch: vi.fn(),
      totalSpotsAvailable: 0,
      fullClasses: 0,
    });
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );
    expect(
      await screen.findByText(/could not check which classes still have room/i)
    ).toBeInTheDocument();
  });

  it('does not claim availability is unknown once it resolves', async () => {
    setupDefaultMocks({ judgeDayFull: false, waitlistCount: 0 });
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );
    expect(await screen.findByText('Novice A')).toBeInTheDocument();
    expect(
      screen.queryByText(/could not check which classes still have room/i)
    ).not.toBeInTheDocument();
  });

  it('stays quiet while availability is still loading', async () => {
    setupDefaultMocks({ judgeDayFull: false, waitlistCount: 0 });
    mockUseClassAvailability.mockReturnValue({
      classes: [],
      isLoading: true,
      error: null,
      refetch: vi.fn(),
      totalSpotsAvailable: 0,
      fullClasses: 0,
    });
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );
    await screen.findByText('Trial 1');
    expect(
      screen.queryByText(/could not check which classes still have room/i)
    ).not.toBeInTheDocument();
  });
});

describe('ClassSelectionStep — empty class inventory', () => {
  it('renders availability-backed classes when trialStore has trials but no class groups yet', async () => {
    setupDefaultMocks({ judgeDayFull: false, waitlistCount: 0 });
    mockUseTrialStore.mockImplementation((selector: (s: unknown) => unknown) => {
      const state = {
        trials: [
          {
            id: TRIAL_ID,
            showId: SHOW_ID,
            name: 'Trial 1',
            registryId: 'AKC',
            trialType: 'Nosework',
            order: '1',
            trialDate: '2026-05-01',
          },
        ],
        trialClasses: {},
      };
      return selector(state);
    });
    mockUseClassStoreCompat.mockReturnValue({ classes: [] });
    mockUseClassAvailability.mockReturnValue({
      classes: [
        {
          classId: CLASS_ID,
          className: 'Container Novice',
          element: 'Container',
          level: 'Novice',
          section: undefined,
          trialId: TRIAL_ID,
          trialName: 'Trial 1',
          trialDate: '2026-05-01',
          entryLimit: 0,
          currentEntries: 0,
          spotsAvailable: 10,
          waitlistCount: 0,
          isFull: false,
          hasWaitlist: false,
          judgeId: null,
          judgeDayFull: false,
          judgeDayAvailable: 10,
        },
      ],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
      totalSpotsAvailable: 10,
      fullClasses: 0,
    });

    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );

    expect(await screen.findByText('Container')).toBeInTheDocument();
    expect(screen.getByText('Novice')).toBeInTheDocument();
  });

  const setupEmptyInventory = () => {
    setupDefaultMocks({ judgeDayFull: false, waitlistCount: 0 });
    mockUseTrialStore.mockImplementation((selector: (s: unknown) => unknown) => {
      const state = {
        trials: [
          {
            id: TRIAL_ID,
            showId: SHOW_ID,
            name: 'Trial 1',
            registryId: 'AKC',
            trialType: 'Nosework',
            order: '1',
            trialDate: '2026-05-01',
          },
        ],
        trialClasses: {},
      };
      return selector(state);
    });
    mockUseClassStoreCompat.mockReturnValue({ classes: [] });
    mockUseClassAvailability.mockReturnValue({
      classes: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
      totalSpotsAvailable: 0,
      fullClasses: 0,
    });
  };

  const renderStep = () =>
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );

  it('shows a no-classes alert instead of a blank panel when every source is empty', async () => {
    setupEmptyInventory();
    renderStep();

    expect(await screen.findByText(/No classes available yet/i)).toBeInTheDocument();
  });

  it('gives an exhibitor a recovery path (contact the organizer) when no classes exist', async () => {
    setupEmptyInventory();
    // Default auth context is a non-organizer (isSecretary/isAdmin false).
    renderStep();

    expect(await screen.findByText(/Please contact the show secretary/i)).toBeInTheDocument();
  });

  it('tells an organizer where to add classes when no classes exist', async () => {
    setupEmptyInventory();
    mockUseAuthContext.mockReturnValue({ isSecretary: true, isAdmin: false, user: null });
    renderStep();

    expect(await screen.findByText(/Add classes in the show management page/i)).toBeInTheDocument();
  });
});

// ─── 6.4 — entry-action tests (add-only wizard, tasks.md exhibitor-journey-completion) ──

describe('ClassSelectionStep — add-only entry actions (6.4)', () => {
  const NEW_CLASS_ID = 'class-new';
  const EXHIBITOR_ID = DEFAULT_EXHIBITOR_ID;

  function setupAddOnlyMocks() {
    mockUseDogStoreCompat.mockReturnValue({
      dogs: [
        {
          id: DOG_ID,
          name: 'Rex',
          callName: 'Rex',
          registrations: [
            {
              id: 'reg-akc',
              organization: 'AKC',
              registeredName: 'Rex of MyK9',
              breed: 'Beagle',
              registrationNumber: 'AKC123',
              status: 'Active',
            },
          ],
        },
      ],
    });
    mockUseShowStore.mockReturnValue({
      shows: [{ id: SHOW_ID, name: 'Test Show', preEntryFee: '15', startDate: '2026-06-01' }],
    });
    mockUseTrialStore.mockImplementation((selector: (s: unknown) => unknown) => {
      const state = {
        trials: [
          {
            id: TRIAL_ID,
            showId: SHOW_ID,
            name: 'Trial 1',
            registryId: 'AKC',
            trialType: 'Nosework',
            order: '1',
            trialDate: '2026-05-01',
          },
        ],
        trialClasses: {
          [TRIAL_ID]: [
            {
              id: CLASS_ID,
              element: 'Container',
              level: 'Novice',
              section: 'A',
              trial_id: TRIAL_ID,
            },
            {
              id: NEW_CLASS_ID,
              element: 'Interior',
              level: 'Novice',
              section: 'A',
              trial_id: TRIAL_ID,
            },
          ],
        },
      };
      return selector(state);
    });
    mockUseCartItems.mockReturnValue([]);
    mockUseCartStore.mockImplementation((selector: (s: unknown) => unknown) => {
      const state = {
        cart: null,
        ensureCart: vi.fn().mockResolvedValue({ kind: 'ready', cart: { id: 'cart-1', items: [] } }),
        addItem: vi.fn().mockResolvedValue(true),
        removeItem: vi.fn().mockResolvedValue(true),
      };
      return selector(state);
    });
    mockUseClassStoreCompat.mockReturnValue({
      classes: [
        {
          id: CLASS_ID,
          trialId: TRIAL_ID,
          className: 'Container Novice',
          element: 'Container',
          level: 'Novice',
          section: undefined,
          entryFee: 15,
        },
        {
          id: NEW_CLASS_ID,
          trialId: TRIAL_ID,
          className: 'Interior Novice',
          element: 'Interior',
          level: 'Novice',
          section: undefined,
          entryFee: 15,
        },
      ],
    });
    mockUseAuthContext.mockReturnValue({ isSecretary: false, isAdmin: false, user: null });
    mockUseExhibitorProfile.mockReturnValue({ profile: null });
    // Rex is already entered in CLASS_ID only — NEW_CLASS_ID is add-only.
    mockUseExistingEntries.mockReturnValue({
      getExistingEntry: vi.fn((_dogId: string, classId: string) =>
        classId === CLASS_ID ? { id: 'entry-1', dogId: DOG_ID, classId: CLASS_ID } : undefined
      ),
      getEntriesForDog: vi.fn(() => [{ id: 'entry-1', dogId: DOG_ID, classId: CLASS_ID }]),
      getReEntryBlockReason: vi.fn(() => null),
    });
    mockUseClassAvailability.mockReturnValue({
      classes: [],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
      totalSpotsAvailable: 10,
      fullClasses: 0,
    });
  }

  const renderAddOnlyStep = (onSelectionChange = vi.fn()) => {
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={onSelectionChange}
        showId={SHOW_ID}
      />
    );
    return onSelectionChange;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    setupAddOnlyMocks();
  });

  it('says so when the existing entries could not be checked (MYK9-3726)', async () => {
    mockUseExistingEntries.mockReturnValue({
      getExistingEntry: vi.fn(),
      getEntriesForDog: vi.fn(() => []),
      getReEntryBlockReason: vi.fn(() => null),
      unverified: true,
    });
    renderAddOnlyStep();

    expect(await screen.findByTestId('existing-entries-unverified')).toBeInTheDocument();
  });

  it('(a) renders the already-entered class as a disabled checkbox labeled "Already entered"', async () => {
    renderAddOnlyStep();

    const entered = await screen.findByRole('checkbox', {
      name: /Rex is already entered in .*novice a/i,
    });
    expect(entered).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getAllByText('Already entered').length).toBeGreaterThan(0);
  });

  it('(b) renders a newly-available class as a selectable, enabled checkbox', async () => {
    renderAddOnlyStep();

    const selectable = await screen.findByRole('checkbox', { name: /enter rex in .*novice a/i });
    expect(selectable).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('(c) points existing entries to My Shows and class changes to the secretary', async () => {
    renderAddOnlyStep();

    expect(await screen.findByText(/is already entered in this show/i)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'My Shows' });
    expect(link).toHaveAttribute('href', '/exhibitor/entries');
  });

  it('(d) selecting a newly-available class reports the addition (enables Next upstream)', async () => {
    const onSelectionChange = vi.fn();
    const { user } = render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={onSelectionChange}
        showId={SHOW_ID}
      />
    );

    const selectable = await screen.findByRole('checkbox', { name: /enter rex in .*novice a/i });
    await user.click(selectable);

    expect(onSelectionChange).toHaveBeenCalled();
    const [selections] = onSelectionChange.mock.calls[onSelectionChange.mock.calls.length - 1];
    const dogSelection = selections.find((s: { dogId: string }) => s.dogId === DOG_ID);
    expect(
      dogSelection?.selectedClasses.some((c: { classId: string }) => c.classId === NEW_CLASS_ID)
    ).toBe(true);
  });

  /**
   * Mock the cart store for the self-service (cart) flow.
   *
   * `cart` was `null` here when these tests were written (#1990, MYK9-328),
   * which made every click land while the store held no cart at all. The
   * readiness gate (MYK9-542) now refuses exactly that click, so a test that
   * wants to exercise the ADD path has to hand the step the cart it is adding
   * to — this show's and this exhibitor's, finished loading.
   */
  const mockCartStore = (opts: {
    cart: { show_id: string; exhibitor_id: string } | null;
    isLoading?: boolean;
    error?: string | null;
    addItem?: ReturnType<typeof vi.fn>;
    ensureCart?: ReturnType<typeof vi.fn>;
  }) => {
    const addItem = opts.addItem ?? vi.fn().mockResolvedValue(true);
    const cart = opts.cart ? { id: 'cart-1', items: [], ...opts.cart } : null;
    // `null` is not an `EnsureCartResult`; a fixture that returns one drives the
    // step through a state the type forbids and passes for the wrong reason. The
    // honest default is the result that MATCHES the cart being supplied — and a
    // never-settling opener when there is no cart, which is what "still loading"
    // actually looks like (review D5 / C P3-3).
    const ensureCart =
      opts.ensureCart ??
      (cart
        ? vi.fn().mockResolvedValue({ kind: 'ready', cart })
        : vi.fn().mockReturnValue(new Promise(() => {})));
    const state = {
      cart,
      isLoading: opts.isLoading ?? false,
      error: opts.error ?? null,
      ensureCart,
      addItem,
      removeItem: vi.fn().mockResolvedValue(true),
    };
    mockUseCartStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
    mockUseExhibitorProfile.mockReturnValue({ profile: { id: EXHIBITOR_ID } });
    return addItem;
  };

  it('(i) a cart that failed to open says so and offers a retry, instead of inert chips (MYK9-581)', async () => {
    // The opener can fail for a reason the exhibitor can act on (offline, a
    // denied entries read). Before this, `isLoading` simply never cleared and
    // every chip stayed disabled behind "Loading your entry…" with nothing said.
    //
    // `error: null` is the load-bearing half: the store's error flag is NOT
    // set on every failing path (`createCart`'s 23505 branch resolves null
    // without one), so the alert has to come from the opener's own result or it
    // is back to a silent hang.
    const ensureCart = vi
      .fn()
      .mockResolvedValue({ kind: 'failed', error: 'entries reconcile read failed' });
    mockCartStore({ cart: null, error: null, ensureCart });

    const { user } = render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );

    expect(await screen.findByText(/couldn’t open your entry/i)).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: /^try again$/i });

    await waitFor(() => expect(ensureCart).toHaveBeenCalledTimes(1));
    await user.click(retry);
    await waitFor(() => expect(ensureCart).toHaveBeenCalledTimes(2));
    expect(ensureCart).toHaveBeenLastCalledWith(SHOW_ID, EXHIBITOR_ID);
  });

  it('(i4) tells the wizard while the cart is failed, through a repeated failure, and clears it on success (MYK9-2985)', async () => {
    const ensureCart = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'failed', error: 'first' })
      .mockResolvedValueOnce({ kind: 'failed', error: 'second' })
      .mockResolvedValue({ kind: 'ready', cart: { show_id: SHOW_ID, exhibitor_id: EXHIBITOR_ID } });
    mockCartStore({ cart: null, error: null, ensureCart });
    const onCartOpenFailedChange = vi.fn();

    const { user } = render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
        onCartOpenFailedChange={onCartOpenFailedChange}
      />
    );

    await screen.findByText(/couldn’t open your entry/i);
    await waitFor(() => expect(onCartOpenFailedChange).toHaveBeenLastCalledWith(true));

    await user.click(screen.getByRole('button', { name: /^try again$/i }));
    await waitFor(() => expect(ensureCart).toHaveBeenCalledTimes(2));
    await screen.findByText(/couldn’t open your entry/i);
    expect(onCartOpenFailedChange).toHaveBeenLastCalledWith(true);

    await user.click(screen.getByRole('button', { name: /^try again$/i }));
    await waitFor(() => expect(ensureCart).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(onCartOpenFailedChange).toHaveBeenLastCalledWith(false));
  });

  it('(i5) staff never get the Try again footer, and leaving the step clears it (MYK9-2985)', async () => {
    mockCartStore({
      cart: null,
      error: null,
      ensureCart: vi.fn().mockResolvedValue({ kind: 'failed', error: 'offline' }),
    });
    const onCartOpenFailedChange = vi.fn();
    mockUseAuthContext.mockReturnValue({ isSecretary: true, isAdmin: false, user: null });
    const staff = render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
        onCartOpenFailedChange={onCartOpenFailedChange}
      />
    );
    await screen.findByRole('checkbox', { name: /enter rex in .*novice a/i });
    expect(onCartOpenFailedChange).not.toHaveBeenCalledWith(true);
    staff.unmount();

    mockUseAuthContext.mockReturnValue({ isSecretary: false, isAdmin: false, user: null });
    const exhibitor = render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
        onCartOpenFailedChange={onCartOpenFailedChange}
      />
    );
    await waitFor(() => expect(onCartOpenFailedChange).toHaveBeenLastCalledWith(true));
    exhibitor.unmount();
    expect(onCartOpenFailedChange).toHaveBeenLastCalledWith(false);
  });

  it('(i2) a failed open stops the chips claiming to be loading, and a pending one does not (MYK9-581)', async () => {
    // The round-3 restructure had two halves; shipping only the alert left every
    // chip captioned "Loading your entry…" forever underneath it, including as
    // the accessible description a screen reader reads (review D1). Nothing is
    // loading once the opener has answered.
    mockCartStore({
      cart: null,
      error: null,
      ensureCart: vi.fn().mockResolvedValue({ kind: 'failed', error: 'entries read failed' }),
    });

    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );

    const chip = await screen.findByRole('checkbox', { name: /enter rex in .*novice a/i });
    expect(chip).toHaveAttribute('aria-disabled', 'true');
    await waitFor(() => expect(screen.queryAllByText(/loading your entry/i)).toEqual([]));
    // ...and it still says WHY, so the chip is not silently inert either.
    expect(screen.getAllByText(/could not be opened/i).length).toBeGreaterThan(0);
  });

  it('(i3) while the opener is still in flight the chips do say "Loading your entry…"', async () => {
    // Positive control for (i2): the caption is not simply gone.
    mockCartStore({ cart: null, ensureCart: vi.fn().mockReturnValue(new Promise(() => {})) });

    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );

    await screen.findByRole('checkbox', { name: /enter rex in .*novice a/i });
    expect(screen.getAllByText(/loading your entry/i).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/could not be opened/i)).toEqual([]);
  });

  it('(f) a failed add-to-cart mutation surfaces an error and preserves the prior selection', async () => {
    const failingAddItem = vi.fn().mockResolvedValue(false);
    mockCartStore({
      cart: { show_id: SHOW_ID, exhibitor_id: EXHIBITOR_ID },
      addItem: failingAddItem,
    });

    const onSelectionChange = vi.fn();
    const { user } = render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={onSelectionChange}
        showId={SHOW_ID}
      />
    );

    const selectable = await screen.findByRole('checkbox', { name: /enter rex in .*novice a/i });
    await user.click(selectable);

    expect(failingAddItem).toHaveBeenCalled();
    // The failed mutation must not report a (nonexistent) selection change,
    // and the wizard must not close/crash — the checkbox is still present
    // and still unchecked, ready to retry.
    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(
      await screen.findByRole('checkbox', { name: /enter rex in .*novice a/i })
    ).not.toBeChecked();
  });

  it('(g) before this show\u2019s cart has loaded the chip is disabled and mutates nothing (MYK9-542)', async () => {
    const addItem = mockCartStore({ cart: null, isLoading: true });

    const onSelectionChange = vi.fn();
    const { user } = render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={onSelectionChange}
        showId={SHOW_ID}
      />
    );

    const chip = await screen.findByRole('checkbox', { name: /enter rex in .*novice a/i });
    expect(chip).toHaveAttribute('aria-disabled', 'true');
    // Every disabled chip says why, the same way a full or started one does.
    expect(screen.getAllByText(/loading your entry/i).length).toBeGreaterThan(0);
    expect(chip.getAttribute('aria-describedby')).toContain(`chip-reason-${NEW_CLASS_ID}`);

    await user.click(chip);

    expect(addItem).not.toHaveBeenCalled();
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it('(g2) a cart still holding ANOTHER show\u2019s rows is not this show\u2019s cart (MYK9-542)', async () => {
    const addItem = mockCartStore({
      cart: { show_id: 'some-other-show', exhibitor_id: EXHIBITOR_ID },
    });

    const onSelectionChange = vi.fn();
    const { user } = render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={onSelectionChange}
        showId={SHOW_ID}
      />
    );

    await user.click(await screen.findByRole('checkbox', { name: /enter rex in .*novice a/i }));

    expect(addItem).not.toHaveBeenCalled();
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it('(h) positive control: once this show\u2019s cart is present the same click adds (MYK9-542)', async () => {
    const addItem = mockCartStore({ cart: { show_id: SHOW_ID, exhibitor_id: EXHIBITOR_ID } });

    const onSelectionChange = vi.fn();
    const { user } = render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={onSelectionChange}
        showId={SHOW_ID}
      />
    );

    const chip = await screen.findByRole('checkbox', { name: /enter rex in .*novice a/i });
    expect(chip).not.toHaveAttribute('aria-disabled', 'true');

    await user.click(chip);

    expect(addItem).toHaveBeenCalledWith(
      expect.objectContaining({ dogId: DOG_ID, classId: NEW_CLASS_ID })
    );
    // MYK9-3296: no pop-up; the row says it and screen readers hear it.
    expect(await screen.findByText('Added to your entry')).toHaveAttribute('role', 'status');
    expect(toast.success).not.toHaveBeenCalled();
    expect(onSelectionChange).toHaveBeenCalled();
  });
});
