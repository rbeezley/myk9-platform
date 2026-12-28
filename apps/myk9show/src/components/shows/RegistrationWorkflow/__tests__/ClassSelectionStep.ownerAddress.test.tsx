/**
 * MYK9-1010 — an AKC class needs the owner's address (AKC Scent Work
 * Regulations Ch.3 §36 item 8: the marked catalog prints it). The class step
 * blocks an AKC class for a dog whose owner has an incomplete address, names
 * the missing parts and offers the fix; UKC/ASCA trials and complete addresses
 * are untouched; the staff desk late-entry path warns but does not block.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@/test/utils/testUtils';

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
  mockSaveOwnAddress,
  mockFillAddress,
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
  mockSaveOwnAddress: vi.fn(),
  mockFillAddress: vi.fn(),
}));

vi.mock('@/hooks/useClassAvailability', () => ({ useClassAvailability: mockUseClassAvailability }));
// The staff counts (MYK9-3666) agree with the availability row: each class full or not.
vi.mock('@/hooks/queries/useStaffCapacity', () => ({
  useStaffCapacity: () => {
    const { classes } = mockUseClassAvailability() as {
      classes: { classId: string; isFull: boolean }[];
    };
    return {
      isLoading: false,
      isFetching: false,
      capacity: {
        limits: {
          spotsLeft: new Map(classes.map(cls => [cls.classId, cls.isFull ? 0 : 5])),
          limitsOf: new Map(classes.map(cls => [cls.classId, new Set([cls.classId])])),
        },
        waitlistClassIds: new Set<string>(),
      },
    };
  },
}));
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
// The staff fix calls the show-scoped fill-blanks RPC (Codex P1): the full
// person editor needs a prior entry, which a mail-in owner does not have.
vi.mock('@/features/registration/fillEntryOwnerAddress', () => ({
  fillEntryOwnerAddress: mockFillAddress,
}));

import { ClassSelectionStep } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep';

const SHOW_ID = 'dededede-0000-0000-0000-000000001010';
const TRIAL_ID = 'trial-saturday';
const DOG_ID = 'dog-1';
const CLASS_ID = 'dec1a55e-0000-0000-0000-000000001010';
const SECOND_CLASS_ID = 'dec1a55e-0000-0000-0000-000000001011';
const CLUB_ID = 'club-heartland';

const NO_STREET_OR_ZIP = {
  id: 'person-owner',
  name: 'Pat Owner',
  streetAddress: '  ',
  city: 'Springfield',
  state: 'IL',
};
const COMPLETE = { ...NO_STREET_OR_ZIP, streetAddress: '12 Elm St', zipCode: '62701' };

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

function setupStepMocks(opts: {
  registryId?: string;
  owner?: Record<string, unknown> | undefined;
  isStaff?: boolean;
  /** The signed-in person; the dog's owner is always `person-owner`. */
  personId?: string;
}) {
  const { registryId = 'AKC', owner, isStaff = false, personId = 'person-owner' } = opts;

  mockUseDogStoreCompat.mockReturnValue({
    dogs: [
      {
        id: DOG_ID,
        name: 'Rex',
        callName: 'Rex',
        ownerId: 'person-owner',
        ...(owner && { owner }),
        registrations: [registration('AKC'), registration('UKC')],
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
    isSecretary: isStaff,
    isAdmin: false,
    user: null,
    hasRole: vi.fn().mockReturnValue(false),
    userWithRoles: isStaff
      ? { scopes: [{ scopeType: 'club', scopeId: CLUB_ID, roleId: 'secretary' }] }
      : { scopes: [] },
  });
  mockUseExhibitorProfile.mockReturnValue({
    profile: {
      id: 'exhibitor-1',
      person_id: personId,
      person: {
        id: 'person-owner',
        street_address: null,
        city: 'Springfield',
        state: 'IL',
        zip_code: null,
      },
    },
    saveOwnAddressAsync: mockSaveOwnAddress,
    isSavingOwnAddress: false,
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

const enabled = () =>
  waitFor(() => expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-disabled', 'true'));

describe("ClassSelectionStep — the owner's address on AKC classes (MYK9-1010)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFillAddress.mockResolvedValue({
      streetAddress: '12 Elm St',
      city: 'Springfield',
      state: 'IL',
      zipCode: '62701',
    });
  });

  it('blocks an AKC class, names the missing parts, and offers the address in place', async () => {
    setupStepMocks({ owner: NO_STREET_OR_ZIP });
    renderStep({ workflowMode: 'exhibitor' });

    expect(
      await screen.findByText(
        "Add your street address and ZIP or postal code to enter AKC classes. AKC prints the owner's address in the catalog."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Add your address' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add your address' })).not.toBeInTheDocument();
  });

  it('names what one dog still needs, with a fix button and no tab bar (MYK9-3093)', async () => {
    setupStepMocks({ owner: NO_STREET_OR_ZIP });
    renderStep({ workflowMode: 'exhibitor' });

    expect(await screen.findByTestId('dog-readiness-note')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByTestId('dog-readiness-note')).toHaveTextContent(/needs your address/i);
    await userEvent.click(screen.getByRole('button', { name: 'Fix address' }));
    expect(await screen.findByRole('dialog', { name: 'Your home address' })).toBeVisible();
  });

  it('opens the staff address dialog from the readiness note, and shows no chip for a complete address', async () => {
    setupStepMocks({ owner: NO_STREET_OR_ZIP, isStaff: true });
    const staff = renderStep({ workflowMode: 'secretary_new' });
    await userEvent.click(await screen.findByRole('button', { name: 'Fix address' }));
    expect(await screen.findByRole('dialog', { name: "Add Pat Owner's address" })).toBeVisible();
    staff.unmount();

    setupStepMocks({ owner: COMPLETE });
    renderStep({ workflowMode: 'exhibitor' });
    await screen.findByRole('checkbox');
    expect(screen.queryByText(/to enter/)).not.toBeInTheDocument();
  });

  it('saves only the missing parts of her own address without leaving, then re-reads the dogs', async () => {
    mockSaveOwnAddress.mockResolvedValue(undefined);
    setupStepMocks({ owner: NO_STREET_OR_ZIP });
    renderStep({ workflowMode: 'exhibitor' });

    await userEvent.click(await screen.findByRole('button', { name: 'Add your address' }));
    expect(screen.queryByRole('textbox', { name: 'City' })).not.toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save address' });
    await userEvent.type(screen.getByRole('textbox', { name: 'Street address' }), ' 12 Elm St ');
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox', { name: 'ZIP or postal code' }), '62701');
    await userEvent.click(save);

    await waitFor(() =>
      expect(mockSaveOwnAddress).toHaveBeenCalledWith({
        streetAddress: '12 Elm St',
        zipCode: '62701',
      })
    );
    await waitFor(() => expect(mockRefetchDogs).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps her form open with the reason when the save fails', async () => {
    mockSaveOwnAddress.mockRejectedValueOnce(new Error('network down'));
    setupStepMocks({ owner: NO_STREET_OR_ZIP });
    renderStep({ workflowMode: 'exhibitor' });

    await userEvent.click(await screen.findByRole('button', { name: 'Add your address' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Street address' }), '1 A');
    await userEvent.type(screen.getByRole('textbox', { name: 'ZIP or postal code' }), '62701');
    await userEvent.click(screen.getByRole('button', { name: 'Save address' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(mockRefetchDogs).not.toHaveBeenCalled();
  });

  it('tells a co-owner who can add it, and never opens their own address form', async () => {
    setupStepMocks({ owner: NO_STREET_OR_ZIP, personId: 'person-co-owner' });
    renderStep({ workflowMode: 'exhibitor' });

    expect(
      await screen.findByText("Ask the dog's owner to add it to their account.")
    ).toBeInTheDocument();
    expect(screen.getByText(/Add the owner's street address/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /address/i })).not.toBeInTheDocument();
  });

  it("opens the owner's form for staff entering someone else's dog on the exhibitor page", async () => {
    setupStepMocks({ owner: NO_STREET_OR_ZIP, personId: 'person-staff', isStaff: true });
    renderStep({ workflowMode: 'exhibitor' });

    await userEvent.click(await screen.findByRole('button', { name: 'Fix address' }));
    expect(await screen.findByRole('dialog', { name: "Add Pat Owner's address" })).toBeVisible();
  });

  it('leaves a UKC class selectable for the same owner', async () => {
    setupStepMocks({ owner: NO_STREET_OR_ZIP, registryId: 'UKC' });
    renderStep({ workflowMode: 'exhibitor' });

    expect(await screen.findByText('Advanced')).toBeInTheDocument();
    expect(screen.queryByText(/to enter AKC classes/)).not.toBeInTheDocument();
    await enabled();
  });

  it('leaves an AKC class selectable when the address is complete', async () => {
    setupStepMocks({ owner: COMPLETE });
    renderStep({ workflowMode: 'exhibitor' });

    expect(await screen.findByText('Advanced')).toBeInTheDocument();
    expect(screen.queryByText(/to enter AKC classes/)).not.toBeInTheDocument();
    await enabled();
  });

  it('does not block when the owner was not read (unknown is not missing)', async () => {
    setupStepMocks({ owner: undefined });
    renderStep({ workflowMode: 'exhibitor' });

    expect(await screen.findByText('Advanced')).toBeInTheDocument();
    expect(screen.queryByText(/to enter AKC classes/)).not.toBeInTheDocument();
    await enabled();
  });

  it("staff fix the owner's address in place, and the dogs refresh after the save", async () => {
    setupStepMocks({ owner: NO_STREET_OR_ZIP, isStaff: true });
    renderStep({ workflowMode: 'secretary_new' });

    expect(
      await screen.findByText(
        "Add the owner's street address and ZIP or postal code to enter AKC classes. AKC prints the owner's address in the catalog."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-disabled', 'true');

    await userEvent.click(screen.getByRole('button', { name: "Add the owner's address" }));
    const dialog = await screen.findByRole('dialog', { name: "Add Pat Owner's address" });
    // Only the missing parts are asked for; the parts on file are named as kept.
    expect(screen.queryByRole('textbox', { name: 'City' })).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent('Already on file, and kept: Springfield, IL.');

    await userEvent.type(screen.getByRole('textbox', { name: 'Street address' }), '12 Elm St');
    await userEvent.type(screen.getByRole('textbox', { name: 'ZIP or postal code' }), '62701');
    await userEvent.click(screen.getByRole('button', { name: 'Save address' }));

    await waitFor(() =>
      expect(mockFillAddress).toHaveBeenCalledWith({
        showId: SHOW_ID,
        dogId: DOG_ID,
        streetAddress: '12 Elm St',
        city: '',
        state: '',
        zipCode: '62701',
      })
    );
    await waitFor(() => expect(mockRefetchDogs).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps the dialog open and the dogs unrefreshed when the server refuses', async () => {
    mockFillAddress.mockRejectedValueOnce(new Error('Permission denied for show'));
    setupStepMocks({ owner: NO_STREET_OR_ZIP, isStaff: true });
    renderStep({ workflowMode: 'secretary_new' });

    await userEvent.click(await screen.findByRole('button', { name: "Add the owner's address" }));
    await userEvent.type(await screen.findByRole('textbox', { name: 'Street address' }), '1 A');
    await userEvent.click(screen.getByRole('button', { name: 'Save address' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Permission denied for show');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(mockRefetchDogs).not.toHaveBeenCalled();
  });

  // Codex round 2: a class already in the selection when the block appears
  // (an existing cart, a loaded draft) must stay removable, as a selected
  // closed class does, or the submit refuses a line nobody can take out.
  it('keeps an already-selected AKC class removable while an unselected one stays blocked', async () => {
    setupStepMocks({ owner: NO_STREET_OR_ZIP, isStaff: true });
    // Add an unselected second AKC class to the one setupStepMocks provides.
    const availability = mockUseClassAvailability();
    const second = {
      ...availability.classes[0],
      classId: SECOND_CLASS_ID,
      className: 'Interior Excellent',
      level: 'Excellent',
    };
    mockUseClassAvailability.mockReturnValue({
      ...availability,
      classes: [...availability.classes, second],
    });
    const onSelectionChange = vi.fn();
    renderStep({
      workflowMode: 'secretary_new',
      onSelectionChange,
      classSelections: [
        { dogId: DOG_ID, trialId: TRIAL_ID, selectedClasses: [{ classId: CLASS_ID }] },
      ],
    });

    const selected = await screen.findByRole('checkbox', { name: /Advanced/ });
    const unselected = screen.getByRole('checkbox', { name: /Excellent/ });
    await waitFor(() => expect(selected).not.toHaveAttribute('aria-disabled', 'true'));
    expect(selected).toHaveAttribute('aria-checked', 'true');
    expect(unselected).toHaveAttribute('aria-disabled', 'true');

    await userEvent.click(selected);
    await waitFor(() =>
      expect(onSelectionChange).toHaveBeenCalledWith(
        expect.not.arrayContaining([
          expect.objectContaining({
            selectedClasses: expect.arrayContaining([{ classId: CLASS_ID }]),
          }),
        ])
      )
    );
  });

  it('keeps a pre-selected single-class AKC element removable too', async () => {
    setupStepMocks({ owner: NO_STREET_OR_ZIP, isStaff: true });
    const onSelectionChange = vi.fn();
    renderStep({
      workflowMode: 'secretary_new',
      onSelectionChange,
      classSelections: [
        { dogId: DOG_ID, trialId: TRIAL_ID, selectedClasses: [{ classId: CLASS_ID }] },
      ],
    });

    const selected = await screen.findByRole('checkbox');
    await waitFor(() => expect(selected).not.toHaveAttribute('aria-disabled', 'true'));
    await userEvent.click(selected);
    await waitFor(() => expect(onSelectionChange).toHaveBeenCalled());
  });

  it('the desk late-entry path warns but leaves the class selectable', async () => {
    setupStepMocks({ owner: NO_STREET_OR_ZIP, isStaff: true });
    renderStep({ workflowMode: 'secretary_new', ownerAddressWarnOnly: true });

    expect(
      await screen.findByText(
        "The owner's address is missing its street address and ZIP or postal code. AKC prints it in the catalog, so add it when you can."
      )
    ).toBeInTheDocument();
    await enabled();
  });
});

// Shares this file's step harness; the subject is the secretary's wording.
describe('ClassSelectionStep — wording for a secretary keying in an entry (MYK9-2020)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const NOVICE_ADVICE = /New to this sport\? Start with Novice/;

  function fillTheClass() {
    // The availability setupStepMocks just installed, with its one class full.
    const availability = mockUseClassAvailability();
    const [row] = availability.classes;
    mockUseClassAvailability.mockReturnValue({
      ...availability,
      classes: [{ ...row, entryLimit: 3, currentEntries: 3, spotsAvailable: 0, isFull: true }],
    });
  }

  // The fixture lists only Advanced; add a Novice class to make it a mixed-level show.
  function addNoviceClass() {
    const availability = mockUseClassAvailability();
    const [row] = availability.classes;
    mockUseClassAvailability.mockReturnValue({
      ...availability,
      classes: [
        ...availability.classes,
        { ...row, classId: SECOND_CLASS_ID, className: 'Interior Novice', level: 'Novice' },
      ],
    });
  }

  async function openLevelAdvice() {
    (await screen.findByRole('button', { name: 'Which level should I pick?' })).click();
  }

  it('gives the exhibitor the class-choice advice, and the secretary none', async () => {
    setupStepMocks({ owner: COMPLETE });
    addNoviceClass();
    const { unmount } = renderStep({ workflowMode: 'exhibitor' });
    await openLevelAdvice();
    expect(await screen.findByText(NOVICE_ADVICE)).toBeInTheDocument();
    unmount();

    setupStepMocks({ owner: COMPLETE, isStaff: true });
    addNoviceClass();
    renderStep({ workflowMode: 'secretary_new' });
    expect(await screen.findByText('Advanced')).toBeInTheDocument();
    expect(screen.queryByText(NOVICE_ADVICE)).not.toBeInTheDocument();
  });

  it('does not recommend Novice at a show that lists none, and says so plainly (MYK9-2984)', async () => {
    setupStepMocks({ owner: COMPLETE });
    renderStep({ workflowMode: 'exhibitor' });

    await openLevelAdvice();
    expect(await screen.findByText(/does not list a Novice class/)).toBeInTheDocument();
    expect(screen.queryByText(NOVICE_ADVICE)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'show details' })).toHaveAttribute(
      'href',
      `/shows/${SHOW_ID}`
    );
    expect(screen.getByRole('link', { name: 'Find Shows' })).toHaveAttribute('href', '/shows');
    // Opens beside the wizard so the exhibitor keeps their place.
    expect(screen.getByRole('link', { name: 'show details' })).toHaveAttribute('target', '_blank');
  });

  it('gives no level advice while the class list has not resolved (MYK9-2984)', async () => {
    setupStepMocks({ owner: COMPLETE });
    mockUseClassAvailability.mockReturnValue({
      ...mockUseClassAvailability(),
      classes: [],
    });
    renderStep({ workflowMode: 'exhibitor' });

    expect(await screen.findByText(/No classes available yet/)).toBeInTheDocument();
    expect(screen.queryByText(NOVICE_ADVICE)).not.toBeInTheDocument();
    expect(screen.queryByText(/does not list a Novice class/)).not.toBeInTheDocument();
  });

  it('tells the secretary what she can do about a full class, not to contact herself', async () => {
    setupStepMocks({ owner: COMPLETE, isStaff: true });
    fillTheClass();
    renderStep({ workflowMode: 'secretary_new' });

    expect(
      await screen.findByText('This class is full. Selecting it enters this dog over the limit.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Contact the show secretary/)).not.toBeInTheDocument();
  });

  it('still tells the exhibitor to contact the show secretary about a full class', async () => {
    setupStepMocks({ owner: COMPLETE });
    fillTheClass();
    renderStep({ workflowMode: 'exhibitor' });

    expect(
      await screen.findByText('This class is full. Contact the show secretary.')
    ).toBeInTheDocument();
  });
});
