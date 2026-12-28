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
  mockRefetchDogs,
  mockRefetchProfile,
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
  mockRefetchDogs: vi.fn(),
  mockRefetchProfile: vi.fn(),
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

const SHOW_ID = 'dededede-0000-0000-0000-000000001010';
const TRIAL_ID = 'trial-saturday';
const DOG_ID = 'dog-1';
const CLASS_ID = 'dec1a55e-0000-0000-0000-000000001010';
const CLUB_ID = 'club-heartland';

function registration(organization: string) {
  return {
    id: `reg-${organization}`,
    organization,
    registeredName: 'Rex of MyK9',
    breed: 'Beagle',
    registrationNumber: `${organization}123`,
    status: 'Active',
  };
}

function setupStepMocks(opts: { registryId?: string; held: string[] }) {
  const { registryId = 'AKC', held } = opts;

  mockUseDogStoreCompat.mockReturnValue({
    dogs: [
      {
        id: DOG_ID,
        name: 'Rex',
        callName: 'Rex',
        ownerId: 'person-owner',
        registrations: held.map(registration),
      },
    ],
    refetch: mockRefetchDogs,
  });
  mockUseShowStore.mockReturnValue({
    shows: [
      {
        id: SHOW_ID,
        name: 'Heartland Scent Work Classic',
        preEntryFee: '30',
        startDate: '2026-10-24',
        clubId: CLUB_ID,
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
      trialClasses: {},
    })
  );
  mockUseCartItems.mockReturnValue([]);
  mockUseCartStore.mockImplementation((selector: (s: unknown) => unknown) =>
    selector({
      cart: { id: 'cart-1', show_id: SHOW_ID, exhibitor_id: 'exhibitor-1', items: [] },
      isLoading: false,
      ensureCart: vi.fn().mockResolvedValue({
        kind: 'ready',
        cart: { id: 'cart-1', show_id: SHOW_ID, exhibitor_id: 'exhibitor-1', items: [] },
      }),
      addItem: vi.fn().mockResolvedValue(true),
      removeItem: vi.fn().mockResolvedValue(true),
    })
  );
  mockUseClassStoreCompat.mockReturnValue({ classes: [] });
  mockUseAuthContext.mockReturnValue({
    isSecretary: false,
    isAdmin: false,
    user: null,
    hasRole: vi.fn().mockReturnValue(false),
    userWithRoles: { scopes: [] },
  });
  mockUseExhibitorProfile.mockReturnValue({
    profile: { id: 'exhibitor-1' },
    refetch: mockRefetchProfile,
  });
  mockUseExistingEntries.mockReturnValue({
    getExistingEntry: vi.fn().mockReturnValue(undefined),
    getEntriesForDog: vi.fn().mockReturnValue([]),
    getReEntryBlockReason: vi.fn().mockReturnValue(null),
  });
  mockUseClassAvailability.mockReturnValue({
    classes: [
      {
        classId: CLASS_ID,
        className: 'Interior Advanced',
        element: 'Interior',
        level: 'Advanced',
        section: null,
        status: 'upcoming',
        hasStarted: false,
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
      },
    ],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    totalSpotsAvailable: 10,
    fullClasses: 0,
  });
}

function renderStep(props: Partial<React.ComponentProps<typeof ClassSelectionStep>> = {}) {
  return render(
    <ClassSelectionStep
      selectedDogs={[DOG_ID]}
      classSelections={[]}
      onSelectionChange={vi.fn()}
      showId={SHOW_ID}
      {...props}
    />
  );
}

describe('ClassSelectionStep "Add required registration" registry (MYK9-3009)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // The dog holds the other two registries, so the trial's registry is the missing one.
  it.each([
    ['AKC', ['UKC', 'ASCA'], 'AKC (American Kennel Club)'],
    ['UKC', ['AKC', 'ASCA'], 'UKC (United Kennel Club)'],
  ])('opens the panel on the %s trial registry', async (registryId, held, label) => {
    setupStepMocks({ registryId, held });
    const { user } = renderStep({ workflowMode: 'exhibitor' });
    await user.click(await screen.findByRole('button', { name: 'Add required registration' }));
    expect(
      await screen.findByRole('combobox', { name: /Registration Organization/ })
    ).toHaveTextContent(label);
  });

  it('requires no registration for an ASCA trial (MYK9-3684)', async () => {
    setupStepMocks({ registryId: 'ASCA', held: ['AKC', 'UKC'] });
    renderStep({ workflowMode: 'exhibitor' });
    // The class cards are up, and nothing asks for a number.
    expect((await screen.findAllByText(/Interior/)).length).toBeGreaterThan(0);
    expect(
      screen.queryByRole('button', { name: 'Add required registration' })
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('dog-readiness-note')).not.toBeInTheDocument();
  });

  it('opens the same panel from the readiness note on the dog tab (MYK9-3093)', async () => {
    setupStepMocks({ registryId: 'AKC', held: ['UKC'] });
    const { user } = renderStep({ workflowMode: 'exhibitor' });
    expect(await screen.findByTestId('dog-readiness-note')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fix registration' }));
    expect(
      await screen.findByRole('combobox', { name: /Registration Organization/ })
    ).toHaveTextContent('AKC (American Kennel Club)');
  });
});
