/**
 * MYK9-3092 — "Apply to all trials" / "Same as previous trial" on the class step.
 *
 * Driven through the real step with a stateful host, so the buttons, the copy hook, the plan
 * and the selection writes are all exercised together (not the plan alone).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { render, screen, waitFor, within } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import type { ClassSelectionData } from '@/types/show-registration-types';

// ─── Hoisted mocks ─────────────────────────────────────────────────────────────

const {
  mockUseTrialStore,
  mockUseDogStoreCompat,
  mockUseShowStore,
  mockUseCartStore,
  mockUseCartItems,
  mockUseClassStoreCompat,
  mockUseAuthContext,
  mockUseExhibitorProfile,
  mockUseExistingEntries,
  mockUseClassAvailability,
} = vi.hoisted(() => ({
  mockUseTrialStore: vi.fn(),
  mockUseDogStoreCompat: vi.fn(),
  mockUseShowStore: vi.fn(),
  mockUseCartStore: vi.fn(),
  mockUseCartItems: vi.fn(),
  mockUseClassStoreCompat: vi.fn(),
  mockUseAuthContext: vi.fn(),
  mockUseExhibitorProfile: vi.fn(),
  mockUseExistingEntries: vi.fn(),
  mockUseClassAvailability: vi.fn(),
}));

vi.mock('@/store/trialStore', () => ({ useTrialStore: mockUseTrialStore }));
vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: mockUseDogStoreCompat }));
vi.mock('@/store/showStore', () => ({ useShowStore: mockUseShowStore }));
vi.mock('@/store/cartStore', () => ({
  useCartStore: mockUseCartStore,
  useCartItems: mockUseCartItems,
}));
vi.mock('@/hooks/useClassStoreCompat', () => ({ useClassStoreCompat: mockUseClassStoreCompat }));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: mockUseAuthContext }));
vi.mock('@/hooks/useExhibitorProfile', () => ({ useExhibitorProfile: mockUseExhibitorProfile }));
vi.mock('@/hooks/useExistingEntries', () => ({ useExistingEntries: mockUseExistingEntries }));
vi.mock('@/hooks/useClassAvailability', () => ({
  useClassAvailability: mockUseClassAvailability,
}));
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

// ─── Fixtures ──────────────────────────────────────────────────────────────────

const SHOW_ID = 'show-copy-1';
const DOG_ID = 'dog-copy-1';
const TRIALS = ['trial-1', 'trial-2', 'trial-3'];

interface ClassSpec {
  element: string;
  level: string;
  section?: string;
}

/** Every trial offers the same classes unless `overrides` says otherwise. */
function setup(classes: ClassSpec[], overrides: Record<string, ClassSpec[]> = {}) {
  const trials = TRIALS.map((id, i) => ({
    id,
    showId: SHOW_ID,
    name: `Trial ${i + 1}`,
    registryId: 'AKC',
    trialType: 'Nosework',
    order: String(i + 1),
    trialDate: `2026-05-0${i + 1}`,
  }));
  const trialClasses: Record<string, unknown[]> = {};
  for (const id of TRIALS) {
    trialClasses[id] = (overrides[id] ?? classes).map((c, n) => ({
      id: `${id}-${c.element}-${c.level}-${c.section ?? ''}-${n}`,
      trial_id: id,
      ...c,
    }));
  }
  const state = { trials, trialClasses };
  mockUseTrialStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  mockUseDogStoreCompat.mockReturnValue({
    dogs: [
      {
        id: DOG_ID,
        name: 'Buddy',
        callName: 'Buddy',
        registrations: [
          {
            id: 'reg-akc',
            organization: 'AKC',
            registeredName: 'Buddy of MyK9',
            breed: 'Beagle',
            registrationNumber: 'AKC123',
            status: 'Active',
          },
        ],
      },
    ],
    refetch: vi.fn(),
  });
  mockUseShowStore.mockReturnValue({
    shows: [{ id: SHOW_ID, name: 'Test Show', preEntryFee: '15', startDate: '2026-06-01' }],
  });
  mockUseCartItems.mockReturnValue([]);
  mockUseClassStoreCompat.mockReturnValue({ classes: [] });
  mockUseCartStore.mockImplementation((selector: (s: unknown) => unknown) =>
    selector({
      cart: null,
      isLoading: false,
      ensureCart: vi.fn(),
      addItem: vi.fn(),
      removeItem: vi.fn(),
    })
  );
  mockUseAuthContext.mockReturnValue({ isSecretary: false, isAdmin: false, user: null });
  mockUseExhibitorProfile.mockReturnValue({ profile: null });
  mockUseExistingEntries.mockReturnValue({
    getExistingEntry: vi.fn().mockReturnValue(undefined),
    getEntriesForDog: vi.fn().mockReturnValue([]),
    getReEntryBlockReason: vi.fn().mockReturnValue(null),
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

function Host({ initial = [] }: { initial?: ClassSelectionData[] }) {
  const [selections, setSelections] = useState<ClassSelectionData[]>(initial);
  return (
    <>
      <ClassSelectionStep
        selectedDogs={[DOG_ID]}
        classSelections={selections}
        onSelectionChange={setSelections}
        showId={SHOW_ID}
      />
      <output data-testid="chosen">
        {selections
          .flatMap(s => s.selectedClasses.map(c => c.classId))
          .sort()
          .join(',')}
      </output>
    </>
  );
}

const chosen = () => screen.getByTestId('chosen').textContent;

describe('ClassSelectionStep: copy classes between trials (MYK9-3092)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('copies the first trial to every other trial and undoes it in one tap', async () => {
    const user = userEvent.setup();
    setup([
      { element: 'Container', level: 'Novice', section: 'A' },
      { element: 'Interior', level: 'Novice', section: 'A' },
    ]);
    render(<Host />);

    const checkboxes = await screen.findAllByRole('checkbox');
    expect(checkboxes.length).toBe(6);
    await user.click(screen.getAllByText('Novice A')[0]!);
    expect(chosen()).toBe('trial-1-Container-Novice-A-0');

    // The only trial holding a class offers "Apply to all"; none has a previous trial yet
    // except the ones after it, and those hold nothing.
    // The button states exactly what it copies before the tap (MYK9-3149).
    expect(screen.getByRole('button', { name: /Apply to all trials/ })).toHaveTextContent(
      'Add this class to 2 trials'
    );
    await user.click(screen.getByRole('button', { name: /Apply to all trials/ }));

    await waitFor(() =>
      expect(chosen()).toBe(
        [
          'trial-1-Container-Novice-A-0',
          'trial-2-Container-Novice-A-0',
          'trial-3-Container-Novice-A-0',
        ].join(',')
      )
    );
    expect(screen.getByTestId('class-copy-result')).toHaveTextContent('Added 2 classes for Buddy');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(chosen()).toBe('trial-1-Container-Novice-A-0'));
    expect(screen.queryByTestId('class-copy-result')).not.toBeInTheDocument();
  });

  it('keeps what is already chosen in another trial and never removes anything', async () => {
    const user = userEvent.setup();
    setup([
      { element: 'Container', level: 'Novice', section: 'A' },
      { element: 'Interior', level: 'Novice', section: 'A' },
    ]);
    render(<Host />);

    await screen.findAllByRole('checkbox');
    // Container in trial 1; Interior (a different class) already chosen in trial 2.
    await user.click(screen.getAllByText('Novice A')[0]!);
    await user.click(screen.getAllByText('Novice A')[3]!);
    const before = chosen();

    await user.click(screen.getAllByRole('button', { name: /Apply to all trials/ })[0]!);
    await waitFor(() => expect(chosen()).not.toBe(before));
    for (const id of before!.split(',')) expect(chosen()).toContain(id);
  });

  it('copies from the previous trial only into the trial whose button was pressed', async () => {
    const user = userEvent.setup();
    setup([{ element: 'Container', level: 'Novice', section: 'A' }]);
    render(<Host />);

    await screen.findAllByRole('checkbox');
    await user.click(screen.getAllByText('Novice A')[0]!);
    await user.click(screen.getByRole('button', { name: /Same as previous trial/ }));

    await waitFor(() =>
      expect(chosen()).toBe('trial-1-Container-Novice-A-0,trial-2-Container-Novice-A-0')
    );

    // The result sits under the trial whose button was pressed (Trial 2), not the source.
    const trialTwo = screen
      .getByRole('heading', { name: 'Trial 2' })
      .closest('.mb-4') as HTMLElement;
    const trialOne = screen
      .getByRole('heading', { name: 'Trial 1' })
      .closest('.mb-4') as HTMLElement;
    expect(within(trialTwo).getByTestId('class-copy-result')).toBeInTheDocument();
    expect(within(trialOne).queryByTestId('class-copy-result')).not.toBeInTheDocument();

    await user.click(within(trialTwo).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(chosen()).toBe('trial-1-Container-Novice-A-0'));
  });

  it('explains a class that the other trial does not offer', async () => {
    const user = userEvent.setup();
    setup([{ element: 'Container', level: 'Novice', section: 'A' }], {
      'trial-2': [{ element: 'Container', level: 'Novice', section: 'B' }],
    });
    render(<Host />);

    await screen.findAllByRole('checkbox');
    await user.click(screen.getAllByText('Novice A')[0]!);
    await user.click(screen.getByRole('button', { name: /Apply to all trials/ }));

    const result = await screen.findByTestId('class-copy-result');
    expect(result).toHaveTextContent('Added 1 class');
    expect(result).toHaveTextContent('1 not copied');
    expect(result).toHaveTextContent('Container Novice A');
    expect(result).toHaveTextContent('Not offered in this trial.');
    expect(chosen()).not.toContain('trial-2');
  });

  it('offers no copy buttons when nothing is selected', async () => {
    setup([{ element: 'Container', level: 'Novice', section: 'A' }]);
    render(<Host />);
    await screen.findAllByRole('checkbox');
    expect(screen.queryByRole('button', { name: /Apply to all trials/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Same as previous trial/ })
    ).not.toBeInTheDocument();
  });
});

describe('Apply to all trials scope through the step (MYK9-3149)', () => {
  const ENTERED = 'trial-1-Interior-Novice-B-0';

  function setupWithEntered(enteredClassIds: string[]) {
    setup([
      { element: 'Interior', level: 'Novice', section: 'B' },
      { element: 'Buried', level: 'Master' },
    ]);
    mockUseExistingEntries.mockReturnValue({
      getExistingEntry: vi
        .fn()
        .mockImplementation((_dog: string, classId: string) =>
          enteredClassIds.includes(classId) ? { id: 'entry-1', classId } : undefined
        ),
      getEntriesForDog: vi.fn().mockReturnValue([]),
      getReEntryBlockReason: vi.fn().mockReturnValue(null),
    });
  }

  it('copies only the new pick, not the class already entered', async () => {
    const user = userEvent.setup();
    setupWithEntered([ENTERED]);
    render(<Host />);

    await screen.findAllByRole('checkbox');
    await user.click(screen.getAllByText('Master')[0]!);
    const apply = screen.getByRole('button', { name: /Apply to all trials/ });
    expect(apply).toHaveTextContent('Add this class to 2 trials');
    await user.click(apply);

    await waitFor(() =>
      expect(chosen()).toBe(
        ['trial-1-Buried-Master--1', 'trial-2-Buried-Master--1', 'trial-3-Buried-Master--1'].join(
          ','
        )
      )
    );
    expect(chosen()).not.toContain('Interior');
  });

  it('falls back to the entered class when nothing new is picked, and says so', async () => {
    const user = userEvent.setup();
    setupWithEntered([ENTERED]);
    render(<Host />);

    await screen.findAllByRole('checkbox');
    const apply = screen.getAllByRole('button', { name: /Apply to all trials/ })[0]!;
    expect(apply).toHaveTextContent('Add your entered class to 2 trials');
    await user.click(apply);

    await waitFor(() =>
      expect(chosen()).toBe(
        ['trial-2-Interior-Novice-B-0', 'trial-3-Interior-Novice-B-0'].join(',')
      )
    );
  });

  it('keeps Same as previous trial copying everything held, entered included', async () => {
    const user = userEvent.setup();
    setupWithEntered([ENTERED]);
    render(<Host />);

    await screen.findAllByRole('checkbox');
    await user.click(screen.getAllByText('Master')[0]!);
    await user.click(screen.getAllByRole('button', { name: /Same as previous trial/ })[0]!);

    await waitFor(() =>
      expect(chosen()).toBe(
        [
          'trial-1-Buried-Master--1',
          'trial-2-Buried-Master--1',
          'trial-2-Interior-Novice-B-0',
        ].join(',')
      )
    );
  });
});
