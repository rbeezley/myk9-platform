/**
 * MYK9-2998 — see the describe block below.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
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

const mockEnsureCart = vi.hoisted(() => vi.fn());
const mockAddItem = vi.hoisted(() => vi.fn());

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const TRIAL_ID = 'trial-saturday';
const DOG_ID = 'dog-1';
const CLASS_ID = 'dec1a55e-0000-0000-0000-000000000040';
const CLUB_ID = 'club-heartland';

function setupStepMocks(opts: {
  /** Status on the REPLICATED class — the source the step prefers. */
  replicatedStatus?: string | undefined;
  /** Status on the availability row — the fallback source. */
  availabilityStatus?: string | null;
  /** `hasStarted` on the availability payload: a dog in the ring, or a score. */
  hasStarted?: boolean;
  reEntryReason?: string | null;
}) {
  const {
    replicatedStatus,
    availabilityStatus = 'upcoming',
    hasStarted = false,
    reEntryReason = null,
  } = opts;

  mockUseDogStoreCompat.mockReturnValue({
    dogs: [
      {
        id: DOG_ID,
        name: 'Rex',
        callName: 'Rex',
        registrations: [],
      },
    ],
    refetch: vi.fn(),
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
          registryId: 'AKC',
          trialType: 'Nosework',
          order: '1',
          trialDate: '2026-10-24',
        },
      ],
      trialClasses: replicatedStatus
        ? {
            [TRIAL_ID]: [
              {
                id: CLASS_ID,
                name: 'Buried Excellent',
                element: 'Buried',
                level: 'Excellent',
                section: '',
                status: replicatedStatus,
                trial_id: TRIAL_ID,
              },
            ],
          }
        : {},
    })
  );
  mockUseCartItems.mockReturnValue([]);
  mockUseCartStore.mockImplementation((selector: (s: unknown) => unknown) =>
    selector({
      cart: { id: 'cart-1', show_id: SHOW_ID, exhibitor_id: 'exhibitor-1', items: [] },
      isLoading: false,
      ensureCart: mockEnsureCart,
      addItem: mockAddItem,
      removeItem: vi.fn().mockResolvedValue(true),
    })
  );
  mockUseClassStoreCompat.mockReturnValue({ classes: [] });
  // The staff carve-out is SCOPED to the show's owning club, so a bare
  // `isSecretary` is not enough — the viewer must hold the secretary role on
  // CLUB_ID. That is the whole point of the scoping: a secretary of another
  // club must see the chip blocked, exactly as the RPC would refuse them.
  mockUseAuthContext.mockReturnValue({
    isSecretary: false,
    isAdmin: false,
    user: null,
    hasRole: vi.fn((role: string) => role === 'club_admin'),
    userWithRoles: { scopes: [{ scopeType: 'club', scopeId: CLUB_ID, roleId: 'club_admin' }] },
  });
  mockUseExhibitorProfile.mockReturnValue({ profile: { id: 'exhibitor-1' } });
  mockUseExistingEntries.mockReturnValue({
    getExistingEntry: vi.fn().mockReturnValue(undefined),
    getEntriesForDog: vi.fn().mockReturnValue([]),
    getReEntryBlockReason: vi.fn().mockReturnValue(reEntryReason),
  });
  mockUseClassAvailability.mockReturnValue({
    classes: [
      {
        classId: CLASS_ID,
        className: 'Buried Excellent',
        element: 'Buried',
        level: 'Excellent',
        section: null,
        status: availabilityStatus,
        hasStarted,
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

function renderStep(
  workflowMode: 'exhibitor' | 'club_admin',
  onSelectionChange: () => void = vi.fn()
) {
  return render(
    <ClassSelectionStep
      selectedDogs={[DOG_ID]}
      classSelections={[]}
      onSelectionChange={onSelectionChange}
      showId={SHOW_ID}
      workflowMode={workflowMode}
    />
  );
}

/**
 * MYK9-2998: a club admin who also has an exhibitor profile, entering someone
 * else's dog in the staff wizard, must not open or write to their own cart.
 */
describe('ClassSelectionStep — club admin with an exhibitor profile (MYK9-2998)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnsureCart.mockResolvedValue({
      kind: 'ready',
      cart: { id: 'cart-1', show_id: SHOW_ID, exhibitor_id: 'exhibitor-1', items: [] },
    });
    mockAddItem.mockResolvedValue(true);
    setupStepMocks({ replicatedStatus: 'upcoming' });
  });

  it('never opens a personal cart in the staff club admin workflow', async () => {
    renderStep('club_admin');
    await screen.findByRole('checkbox');
    expect(mockEnsureCart).not.toHaveBeenCalled();
  });

  it('toggles through local selection, never the cart, even with a leftover personal cart line', async () => {
    mockUseCartItems.mockReturnValue([
      { id: 'line-1', dog_id: DOG_ID, class_id: CLASS_ID, entry_fee_cents: 3000 },
    ]);
    const onSelectionChange = vi.fn();
    renderStep('club_admin', onSelectionChange);
    const chip = await screen.findByRole('checkbox');
    expect(chip).not.toBeChecked();
    expect(chip).not.toHaveAttribute('aria-disabled', 'true');

    await userEvent.click(chip);

    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenCalledWith([
      expect.objectContaining({
        dogId: DOG_ID,
        trialId: TRIAL_ID,
        selectedClasses: [expect.objectContaining({ classId: CLASS_ID })],
      }),
    ]);
    expect(mockAddItem).not.toHaveBeenCalled();
  });

  it('control: the same user in the exhibitor workflow still opens their cart', async () => {
    renderStep('exhibitor');
    await screen.findByRole('checkbox');
    expect(mockEnsureCart).toHaveBeenCalledWith(SHOW_ID, 'exhibitor-1');
  });
});
