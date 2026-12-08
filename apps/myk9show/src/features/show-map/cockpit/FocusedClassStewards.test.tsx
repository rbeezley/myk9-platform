import { beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@/test/utils/testUtils';
import type { ClassAssignment, Volunteer } from '@/types/volunteer';
import { FocusedClassStewards } from './FocusedClassStewards';
import { ShowDayHarness, harnessSettings } from './__tests__/showDayHarness';

const writes = vi.hoisted(() => ({
  assign: vi.fn(async () => undefined),
  unassign: vi.fn(async () => undefined),
}));
const online = vi.hoisted(() => ({ value: true }));
vi.mock('@/lib/networkUtils', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/networkUtils')>()),
  useOnlineStatus: () => online.value,
}));
vi.mock('@/hooks/queries/volunteerQueries', () => ({
  useAssignToClass: () => ({ mutateAsync: writes.assign }),
  useUnassignFromClass: () => ({ mutateAsync: writes.unassign }),
}));

/** The stewards as Edit class shows them: a draft held above, Save Changes writes it (MYK9-2805). */
function renderStewards() {
  return render(
    <ShowDayHarness settings={harnessSettings()}>
      {draft => <FocusedClassStewards showId="show-1" classId="class-1" draft={draft} />}
    </ShowDayHarness>
  );
}

const stewards = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('@/hooks/queries/useClassStewards', () => ({
  useClassStewards: () => stewards.current,
}));

const volunteer = (id: string, name: string, personId: string | null = null): Volunteer => ({
  id,
  personId,
  name,
  phone: null,
  notes: null,
  isAvailable: true,
  selfOffered: false,
  showId: 'show-1',
  createdAt: '',
  updatedAt: '',
});
const assignment = (over: Partial<ClassAssignment>): ClassAssignment => ({
  id: 'a-1',
  volunteerId: 'vol-1',
  classId: 'class-1',
  roleName: 'Table Steward',
  status: 'assigned',
  notes: null,
  createdAt: '',
  volunteerName: 'Sarah Miller',
  ...over,
});

function ready(assignments: ClassAssignment[], conflictMap = new Map<string, Set<string>>()) {
  const byClass = new Map<string, ClassAssignment[]>();
  for (const a of assignments) byClass.set(a.classId, [...(byClass.get(a.classId) ?? []), a]);
  stewards.current = {
    status: 'ready',
    conflictsStatus: 'ready',
    volunteers: [volunteer('vol-1', 'Sarah Miller', 'p-1'), volunteer('vol-2', 'Tom Kennedy')],
    assignments,
    assignmentsByClass: byClass,
    conflictMap,
  };
}

describe('FocusedClassStewards (MYK9-2328)', () => {
  beforeEach(() => {
    writes.assign.mockClear();
    writes.unassign.mockClear();
    online.value = true;
  });

  it('says before Save that stewards need a connection while offline', () => {
    ready([]);
    online.value = false;
    renderStewards();
    expect(screen.getByText(/Stewards need a connection to save/)).toBeInTheDocument();
  });

  it('lists the four ring jobs with only this class’s people', () => {
    ready([
      assignment({}),
      assignment({
        id: 'a-2',
        classId: 'class-2',
        volunteerId: 'vol-2',
        volunteerName: 'Tom Kennedy',
      }),
    ]);
    renderStewards();

    for (const role of ['Table Steward', 'Gate Steward', 'Timer', 'Ring Steward']) {
      expect(screen.getByRole('button', { name: `Assign ${role}` })).toBeInTheDocument();
    }
    expect(screen.getByText('Sarah M.')).toBeInTheDocument();
    expect(screen.queryByText('Tom K.')).not.toBeInTheDocument();
    expect(screen.queryByText('No steward yet.')).not.toBeInTheDocument();
  });

  it('says when the class has no steward, and links to the whole volunteer list', () => {
    ready([]);
    renderStewards();
    expect(screen.getByText('No steward yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All volunteers' })).toHaveAttribute(
      'href',
      '/secretary/volunteers?showId=show-1'
    );
  });

  it('takes a steward off the chips at once, and off the class only at Save', async () => {
    ready([assignment({})]);
    const { user } = renderStewards();
    await user.click(screen.getByRole('button', { name: 'Remove Sarah Miller' }));
    expect(screen.queryByText('Sarah M.')).not.toBeInTheDocument();
    expect(writes.unassign).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(writes.unassign).toHaveBeenCalledWith('a-1'));
  });

  it('adds a steward to the chips at once, and to the class only at Save', async () => {
    ready([]);
    const { user } = renderStewards();
    await user.click(screen.getByRole('button', { name: 'Assign Timer' }));
    await user.click(screen.getAllByTestId('volunteer-option')[0]!);
    expect(screen.getByText('Sarah M.')).toBeInTheDocument();
    expect(writes.assign).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(writes.assign).toHaveBeenCalledWith({
        volunteerId: 'vol-1',
        classId: 'class-1',
        roleName: 'Timer',
      })
    );
  });

  it('writes nothing for a steward added and then removed in the same draft', async () => {
    ready([]);
    const { user } = renderStewards();
    await user.click(screen.getByRole('button', { name: 'Assign Timer' }));
    await user.click(screen.getAllByTestId('volunteer-option')[0]!);
    await user.click(screen.getByRole('button', { name: 'Remove Sarah Miller' }));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(writes.assign).not.toHaveBeenCalled();
  });

  it('warns on a steward who handles a dog in this class', () => {
    ready([assignment({})], new Map([['vol-1', new Set(['class-1'])]]));
    renderStewards();
    expect(screen.getByTestId('volunteer-chip').querySelector('[title*="onflict"]')).not.toBeNull();
  });

  it('sends the secretary to the Volunteers page when the show has no volunteers', () => {
    ready([]);
    stewards.current = { ...stewards.current, volunteers: [] };
    renderStewards();
    expect(screen.getByRole('link', { name: 'Add them on the Volunteers page' })).toHaveAttribute(
      'href',
      '/secretary/volunteers?showId=show-1'
    );
    expect(screen.queryByRole('button', { name: /^Assign/ })).not.toBeInTheDocument();
  });

  it('says why the list is missing when it cannot load', () => {
    stewards.current = { status: 'unavailable', conflictMap: new Map() };
    renderStewards();
    expect(
      screen.getByText("We couldn't load the stewards. Try again when you're back online.")
    ).toBeInTheDocument();
  });

  describe('handler check gate', () => {
    it('blocks person-linked volunteers while the check loads, but not walk-ups', async () => {
      ready([]);
      stewards.current = { ...stewards.current, conflictsStatus: 'loading' };
      const { user } = renderStewards();
      await user.click(screen.getByRole('button', { name: 'Assign Timer' }));
      expect(screen.getByText('Checking entries…')).toBeInTheDocument();
      const options = screen.getAllByTestId('volunteer-option');
      expect(within(options[0]!).getByText('Sarah Miller')).toBeInTheDocument();
      expect(options[0]).toBeDisabled();
      expect(options[1]).toBeEnabled();
      await user.click(options[0]!);
      expect(screen.queryByText('Sarah M.')).not.toBeInTheDocument();
    });

    it('blocks person-linked volunteers when the check failed', async () => {
      ready([]);
      stewards.current = { ...stewards.current, conflictsStatus: 'unavailable' };
      const { user } = renderStewards();
      await user.click(screen.getByRole('button', { name: 'Assign Timer' }));
      expect(
        screen.getByText("We couldn't check which volunteers handle a dog in this class.")
      ).toBeInTheDocument();
      expect(screen.getAllByTestId('volunteer-option')[0]).toBeDisabled();
    });

    it('allows a volunteer who handles a dog here, with the conflict mark', async () => {
      ready([], new Map([['vol-1', new Set(['class-1'])]]));
      const { user } = renderStewards();
      await user.click(screen.getByRole('button', { name: 'Assign Timer' }));
      const option = screen.getAllByTestId('volunteer-option')[0]!;
      expect(option.querySelector('[title*="onflict"]')).not.toBeNull();
      await user.click(option);
      expect(screen.getByText('Sarah M.')).toBeInTheDocument();
    });

    it('assigns a clear volunteer once the check is ready', async () => {
      ready([]);
      const { user } = renderStewards();
      await user.click(screen.getByRole('button', { name: 'Assign Timer' }));
      expect(screen.queryByText('Checking entries…')).not.toBeInTheDocument();
      await user.click(screen.getAllByTestId('volunteer-option')[0]!);
      expect(screen.getByText('Sarah M.')).toBeInTheDocument();
    });
  });
});
