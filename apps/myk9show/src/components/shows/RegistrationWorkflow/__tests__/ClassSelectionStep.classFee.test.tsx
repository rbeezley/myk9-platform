/**
 * MYK9-3160: the class step priced every chip at the show's fee, while the Entries panel and
 * checkout charge a class's own fee (MYK9-1931). Renders the real step and reads the prices.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';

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

import { ClassSelectionStep } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep';
import { levelFee } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep.helpers';

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const TRIAL_ID = 'trial-saturday';
const DOG_ID = 'dog-1';

interface SeedClass {
  id: string;
  name: string;
  element: string;
  level: string;
  section: string | null;
  entryFee?: number;
}

function setupMocks(
  classes: SeedClass[],
  opts: {
    isStaff?: boolean;
    registryId?: string;
    dogs?: { id: string; callName: string }[];
    /** Neither class store has loaded: the step reads the availability fallback. */
    availabilityOnly?: boolean;
  } = {}
) {
  const {
    isStaff = false,
    registryId = 'AKC',
    dogs = [{ id: DOG_ID, callName: 'Rex' }],
    availabilityOnly = false,
  } = opts;

  mockUseDogStoreCompat.mockReturnValue({
    dogs: dogs.map(d => ({ id: d.id, name: d.callName, callName: d.callName, registrations: [] })),
    refetch: vi.fn(),
  });
  mockUseShowStore.mockReturnValue({
    shows: [
      {
        id: SHOW_ID,
        name: 'Heartland Scent Work Classic',
        preEntryFee: '30',
        startDate: '2026-10-24',
      },
    ],
  });
  mockUseTrialStore.mockImplementation((selector: (s: unknown) => unknown) =>
    selector({
      trials: [
        {
          id: TRIAL_ID,
          showId: SHOW_ID,
          name: 'Saturday Trial',
          registryId,
          trialType: 'Nosework',
          order: '1',
          trialDate: '2026-10-24',
        },
      ],
      trialClasses: {
        [TRIAL_ID]: availabilityOnly ? [] : classes.map(cls => ({ ...cls, trial_id: TRIAL_ID })),
      },
    })
  );
  mockUseCartItems.mockReturnValue([]);
  mockUseCartStore.mockImplementation((selector: (s: unknown) => unknown) =>
    selector({
      cart: null,
      isLoading: false,
      ensureCart: vi.fn().mockResolvedValue({ kind: 'ready', cart: { id: 'cart-1', items: [] } }),
      addItem: vi.fn().mockResolvedValue(true),
      removeItem: vi.fn().mockResolvedValue(true),
    })
  );
  mockUseClassStoreCompat.mockReturnValue({ classes: [] });
  mockUseAuthContext.mockReturnValue({
    isSecretary: isStaff,
    isAdmin: false,
    user: null,
  });
  mockUseExhibitorProfile.mockReturnValue({ profile: null });
  mockUseExistingEntries.mockReturnValue({
    getExistingEntry: vi.fn().mockReturnValue(undefined),
    getEntriesForDog: vi.fn().mockReturnValue([]),
    getReEntryBlockReason: vi.fn().mockReturnValue(null),
  });
  mockUseClassAvailability.mockReturnValue({
    classes: classes.map(cls => ({
      classId: cls.id,
      className: cls.name,
      element: cls.element,
      level: cls.level,
      section: cls.section,
      status: 'upcoming',
      entryFee: cls.entryFee ?? null,
      trialId: TRIAL_ID,
      trialName: 'Saturday Trial',
      trialDate: '2026-10-24',
      entryLimit: 0,
      currentEntries: 3,
      spotsAvailable: 10,
      waitlistCount: 0,
      isFull: false,
      hasWaitlist: false,
      allowsWaitlist: false,
      judgeId: 'judge-1',
      judgeDayFull: false,
      judgeDayAvailable: 10,
    })),
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    totalSpotsAvailable: 10,
    fullClasses: 0,
  });
}

const OWN_FEE_TRIAL: SeedClass[] = [
  { id: 'c-novice', name: 'Interior Novice', element: 'Interior', level: 'Novice', section: null },
  {
    id: 'c-advanced',
    name: 'Interior Advanced',
    element: 'Interior',
    level: 'Advanced',
    section: null,
    entryFee: 42,
  },
];

describe('ClassSelectionStep: a class with its own fee (MYK9-3160)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("prices that class at its own fee and drops the element's single price", async () => {
    setupMocks(OWN_FEE_TRIAL);
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );

    expect(await screen.findByText('Advanced')).toBeInTheDocument();
    expect(screen.getByText('$42')).toBeInTheDocument();
    expect(screen.queryByText(/\/class/)).not.toBeInTheDocument();
  });

  it('prices the availability fallback at the class fee too', async () => {
    setupMocks(OWN_FEE_TRIAL, { availabilityOnly: true });
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );

    expect(await screen.findByText('Advanced')).toBeInTheDocument();
    expect(screen.getByText('$42')).toBeInTheDocument();
  });

  it('keeps one element price when no class has a fee of its own', async () => {
    // 0 is how the stores carry "no fee of its own".
    setupMocks(OWN_FEE_TRIAL.map(cls => ({ ...cls, entryFee: 0 })));
    render(
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={[]}
        onSelectionChange={vi.fn()}
        showId={SHOW_ID}
      />
    );

    const prices = await screen.findAllByText(/^\$\d+$/);
    expect(new Set(prices.map(node => node.textContent)).size).toBe(1);
    expect(screen.queryByText('$42')).not.toBeInTheDocument();
  });
});

describe('levelFee', () => {
  const group = { fee: 30, levels: [{ classId: 'a', fee: 42 }, { classId: 'b' }] };

  it("writes the tapped class's own fee to the cart", () => {
    expect(levelFee(group, 'a')).toBe(42);
  });

  it("falls back to the element's fee", () => {
    expect(levelFee(group, 'b')).toBe(30);
    expect(levelFee(group, 'missing')).toBe(30);
  });
});
