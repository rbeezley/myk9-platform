/**
 * MYK9-3430 — who is judging each class, on the class step.
 *
 * Driven through the real step, so the judge read, the placement and the rows are exercised together.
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

const { mockFetchJudges, mockReadClasses } = vi.hoisted(() => ({
  mockFetchJudges: vi.fn(),
  mockReadClasses: vi.fn(),
}));
vi.mock('@/services/database/_shared/judgeNamesByClass', () => ({
  fetchShowJudgeNameParts: mockFetchJudges,
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: { getAllWithStatus: mockReadClasses },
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
  status?: string;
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

function Host() {
  const [selections, setSelections] = useState<ClassSelectionData[]>([]);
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

const PAT = { personId: 'pat', firstName: 'Pat', lastName: 'Donovan' };
const LEE = { personId: 'lee', firstName: 'Lee', lastName: 'Ortiz' };
const TWO_LEVELS = [
  { element: 'Container', level: 'Novice', section: 'A' },
  { element: 'Container', level: 'Novice', section: 'B' },
  { element: 'Interior', level: 'Novice', section: 'A' },
];
const classId = (trial: string, n: number) =>
  `${trial}-${TWO_LEVELS[n]!.element}-Novice-${TWO_LEVELS[n]!.section}-${n}`;

/** Every class of every trial under Pat, except what `overrides` changes. */
function judgesBy(overrides: Record<string, typeof PAT | undefined> = {}) {
  const map = new Map(TRIALS.flatMap(t => [0, 1, 2].map(n => [classId(t, n), PAT] as const)));
  for (const [id, judge] of Object.entries(overrides)) {
    if (judge) map.set(id, judge);
    else map.delete(id);
  }
  return map;
}

describe('ClassSelectionStep: judges (MYK9-3430)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReadClasses.mockResolvedValue({ ok: true, rows: [] });
    setup(TWO_LEVELS);
  });

  it('names one judge once per trial and tells each checkbox', async () => {
    mockFetchJudges.mockResolvedValue(judgesBy());
    render(<Host />);

    expect(await screen.findAllByText('Judge Pat Donovan, all classes')).not.toHaveLength(0);
    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).toHaveAccessibleDescription(/Judge Pat Donovan/);
    }
    expect(screen.queryByText('Judge names are unavailable right now.')).not.toBeInTheDocument();
  });

  it('names each class only where an element has two judges', async () => {
    mockFetchJudges.mockResolvedValue(
      judgesBy({ [classId('trial-1', 1)]: LEE, [classId('trial-1', 2)]: undefined })
    );
    render(<Host />);

    const first = (await screen.findByText('Trial 1')).closest('.mb-4') as HTMLElement;
    const boxes = await within(first).findAllByRole('checkbox');
    await waitFor(() => expect(boxes[1]).toHaveAccessibleDescription(/Judge Lee Ortiz/));
    expect(boxes[0]).toHaveAccessibleDescription(/Judge Pat Donovan/);
    expect(boxes[2]).toHaveAccessibleDescription(/Judge to be announced/);
  });

  it('says when a copied class has a different judge', async () => {
    const user = userEvent.setup();
    mockFetchJudges.mockResolvedValue(judgesBy({ [classId('trial-2', 0)]: LEE }));
    render(<Host />);

    await screen.findAllByText('Judge Pat Donovan, all classes');
    await user.click(screen.getAllByText('Novice A')[0]!);
    await user.click(screen.getByRole('button', { name: /Apply to all trials/ }));

    const result = await screen.findByTestId('class-copy-result');
    expect(result).toHaveTextContent('Check the judge.');
    expect(result).toHaveTextContent(/Container Novice A in Trial 2.*different judge: Lee Ortiz\./);
    expect(result).not.toHaveTextContent(/in Trial 3.*different judge/);
  });

  it('leaves a cancelled class out of who judges "all classes"', async () => {
    setup([TWO_LEVELS[0]!, { ...TWO_LEVELS[1]!, status: 'Cancelled' }, TWO_LEVELS[2]!]);
    mockFetchJudges.mockResolvedValue(judgesBy({ [classId('trial-1', 1)]: LEE }));
    render(<Host />);

    expect(await screen.findAllByText('Judge Pat Donovan, all classes')).not.toHaveLength(0);
    expect(screen.queryByText(/Lee Ortiz/)).not.toBeInTheDocument();
  });

  it('keeps the judges on a closed trial', async () => {
    const user = userEvent.setup();
    mockFetchJudges.mockResolvedValue(judgesBy({ [classId('trial-1', 1)]: LEE }));
    render(<Host />);

    const trial = await screen.findByText('Trial 1');
    await screen.findAllByText('Judge Lee Ortiz');
    await user.click(trial);
    expect(await screen.findByText('Pat Donovan, Lee Ortiz')).toBeInTheDocument();
  });

  it('says once that names are unavailable, keeps entry open, and retries', async () => {
    const user = userEvent.setup();
    mockFetchJudges.mockResolvedValueOnce(null).mockResolvedValue(judgesBy());
    render(<Host />);

    expect(await screen.findByText('Judge names are unavailable right now.')).toBeInTheDocument();
    expect(screen.queryByText(/Judge to be announced/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('checkbox')[0]).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findAllByText('Judge Pat Donovan, all classes')).not.toHaveLength(0);
    expect(screen.queryByText('Judge names are unavailable right now.')).not.toBeInTheDocument();
  });

  it('uses the names saved on the device when the server cannot be read', async () => {
    mockFetchJudges.mockResolvedValue(null);
    mockReadClasses.mockResolvedValue({
      ok: true,
      rows: TRIALS.flatMap(t =>
        [0, 1, 2].map(n => ({ id: classId(t, n), judgeId: 'pat', judgeName: 'Pat Donovan' }))
      ),
    });
    render(<Host />);

    expect(await screen.findAllByText('Judge Pat Donovan, all classes')).not.toHaveLength(0);
    expect(screen.queryByText('Judge names are unavailable right now.')).not.toBeInTheDocument();
  });

  it('reads a saved class with no judge as not announced', async () => {
    mockFetchJudges.mockResolvedValue(null);
    mockReadClasses.mockResolvedValue({
      ok: true,
      rows: TRIALS.flatMap(t =>
        [0, 1, 2].map(n => ({ id: classId(t, n), judgeName: null, judgeResolved: true }))
      ),
    });
    render(<Host />);

    expect(await screen.findAllByText('Judge to be announced')).not.toHaveLength(0);
  });
});
