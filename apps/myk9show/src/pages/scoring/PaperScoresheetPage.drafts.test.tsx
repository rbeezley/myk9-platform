import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Routes, Route } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import { scoreStamp } from './scoreStamp';
import type { ScoringEntry } from './types';

/** MYK9-3901: an unsaved paper score stays with its dog through dog and view switches. */
const rows = vi.hoisted(() => ({
  list: [] as unknown[],
  changed: [] as (() => void)[],
  writes: [] as { entryId: string; updates: Record<string, unknown> }[],
  stored: {} as Record<string, Record<string, unknown>>,
}));

vi.mock('@/pages/ShowDetailsPage.viewer', () => ({ useShowManageGate: () => true }));
vi.mock('./useDeskMaxTimeGate', () => ({
  useDeskMaxTimeGate: () => ({ blocking: false, dialog: null, reopen: vi.fn() }),
}));
vi.mock('./useScoringBreadcrumb', () => ({
  useScoringBreadcrumb: () => ({ isLoading: true }),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
}));
vi.mock('./components/SessionToolbar', () => ({ SessionToolbar: () => null }));
vi.mock('./paperScoresheetData', () => ({
  loadUnlistedScoredEntries: vi.fn(async () => []),
  loadEntriesWithDogs: vi.fn(async () => rows.list),
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    sync: vi.fn().mockResolvedValue({ success: false }),
    getCurrentAuthUserId: async () => 'user-test',
    getSyncMetadata: vi.fn(async () => ({ totalRows: 1, syncedByAuthUserId: 'user-test' })),
    subscribe: vi.fn((listener: () => void) => {
      rows.changed.push(listener);
      return () => undefined;
    }),
    updateEntryWith: vi.fn(
      async (
        entryId: string,
        build: (current: Record<string, unknown>) => Record<string, unknown>,
        check: (stored: Record<string, unknown>) => void
      ) => {
        const stored = rows.stored[entryId] ?? { id: entryId };
        check(stored);
        rows.writes.push({ entryId, updates: build(stored) });
      }
    ),
    whenShowSyncSettles: vi.fn(() => null),
  },
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    getClassById: vi.fn().mockResolvedValue({
      id: 'class-1',
      name: 'Container Novice',
      trialId: 'trial-1',
    }),
    subscribe: vi.fn(() => () => undefined),
  },
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: {
    getTrialById: vi.fn(async () => ({ id: 'trial-1', showId: 'show-1' })),
    subscribe: vi.fn(() => () => undefined),
  },
}));
vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: {
    get: vi.fn().mockResolvedValue(null),
    getShowById: vi.fn().mockResolvedValue(null),
    subscribe: vi.fn(() => () => {}),
  },
}));

import { PaperScoresheetPage } from './PaperScoresheetPage';

const dog = (entryId: string, callName: string, order: number): ScoringEntry =>
  ({
    entryId,
    classId: 'class-1',
    dogId: `dog-${entryId}`,
    callName,
    handler: 'Pat Handler',
    breed: 'Beagle',
    armband: 100 + order,
    status: 'pending',
    inRing: false,
    isScored: false,
    exhibitorOrder: order,
    // Every loaded dog carries the stamp of its stored score, here none.
    scoreStamp: scoreStamp({ id: entryId } as never),
  }) as ScoringEntry;

const time = () => screen.getByLabelText(/search time/i);
/** The field shows digits while it has focus, and the time once it is left. */
const shownTime = () => {
  fireEvent.blur(time());
  return time();
};
const row = (name: string) => screen.getByRole('button', { name: new RegExp(name) });
const view = (name: 'List' | 'Card') => fireEvent.click(screen.getByRole('tab', { name }));
const pick = (label: string) => fireEvent.click(screen.getByRole('button', { name: label }));
const selected = (label: string) =>
  screen.getByRole('button', { name: label }).getAttribute('data-selected') === 'true';

async function renderWithDraft(mode: 'split' | 'sequential' = 'split') {
  render(
    <Routes>
      <Route path="/scoring/classes/:classId/entries" element={<PaperScoresheetPage />} />
    </Routes>,
    { initialRoute: `/scoring/classes/class-1/entries?mode=${mode}` }
  );
  await screen.findByRole('button', { name: 'Q' });
  pick('Q');
  fireEvent.change(time(), { target: { value: '4250' } });
  fireEvent.blur(time());
}

beforeEach(() => {
  localStorage.clear();
  rows.list = [dog('e1', 'Willow', 1), dog('e2', 'Cooper', 2)];
  rows.changed = [];
  rows.writes = [];
  rows.stored = {};
});

describe('PaperScoresheetPage unsaved scores (MYK9-3901)', () => {
  it('keeps the score through a view change and back', async () => {
    await renderWithDraft();
    view('Card');
    expect(shownTime()).toHaveValue('0:42.50');
    view('List');
    expect(shownTime()).toHaveValue('0:42.50');
    expect(selected('Q')).toBe(true);
  });

  it('keeps each dog its own score, never another dog’s', async () => {
    await renderWithDraft();
    fireEvent.click(row('Cooper'));
    expect(selected('Q')).toBe(false);
    expect(screen.queryByLabelText(/search time/i)).not.toBeInTheDocument();
    expect(row('Willow')).toHaveTextContent('Not saved');
    expect(row('Cooper')).not.toHaveTextContent('Not saved');
    pick('NQ');
    fireEvent.click(row('Willow'));
    expect(shownTime()).toHaveValue('0:42.50');
    fireEvent.click(row('Cooper'));
    expect(selected('NQ')).toBe(true);
  });

  it('keeps faults and the reason in card view', async () => {
    await renderWithDraft('sequential');
    pick('+');
    fireEvent.click(screen.getByRole('button', { name: 'next' }));
    fireEvent.click(screen.getByRole('button', { name: 'prev' }));
    expect(screen.getByText('Faults').parentElement).toHaveTextContent('1');
    pick('NQ');
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Max Time' } });
    view('List');
    expect(screen.getByLabelText('Reason')).toHaveValue('Max Time');
  });

  it('Save & Next writes the kept score to its own dog and drops it', async () => {
    await renderWithDraft();
    fireEvent.click(row('Cooper'));
    fireEvent.click(row('Willow'));
    pick('Save & Next');
    await waitFor(() => expect(rows.writes).toHaveLength(1));
    expect(rows.writes[0]).toMatchObject({
      entryId: 'e1',
      updates: { search_time_seconds: 42.5, result_status: 'qualified' },
    });
    await waitFor(() => expect(row('Willow')).not.toHaveTextContent('Not saved'));
  });

  it('Save in card view drops the draft', async () => {
    await renderWithDraft('sequential');
    pick('Save');
    await waitFor(() => expect(rows.writes).toHaveLength(1));
    view('List');
    await waitFor(() => expect(row('Willow')).not.toHaveTextContent('Not saved'));
  });

  it.each(['split', 'sequential'] as const)('Cancel discards it (%s)', async mode => {
    await renderWithDraft(mode);
    pick('Cancel');
    view(mode === 'split' ? 'Card' : 'List');
    expect(screen.queryByLabelText(/search time/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Not saved')).not.toBeInTheDocument();
  });

  it('still refuses a kept score when the dog was rescored elsewhere meanwhile', async () => {
    await renderWithDraft();
    fireEvent.click(row('Cooper'));
    const rescored = { result_status: 'absent', is_scored: true };
    rows.stored.e1 = { id: 'e1', ...rescored };
    rows.list = [
      {
        ...dog('e1', 'Willow', 1),
        isScored: true,
        scoreStamp: scoreStamp(rows.stored.e1 as never),
        result: { qualification: 'Absent', time: 0, faults: 0 },
      },
      dog('e2', 'Cooper', 2),
    ];
    rows.changed.forEach(listener => listener());
    await waitFor(() => expect(row('Willow')).toHaveTextContent('ABS'));
    fireEvent.click(row('Willow'));
    pick('Save');
    expect(await screen.findByText(/score changed after this form opened/i)).toBeInTheDocument();
    expect(rows.writes).toHaveLength(0);
  });

  it('keeps a dog with a kept score listed when it leaves the class', async () => {
    await renderWithDraft();
    fireEvent.click(row('Cooper'));
    rows.list = [dog('e2', 'Cooper', 2)];
    rows.changed.forEach(listener => listener());
    await waitFor(() => expect(screen.getByText('0 of 1 scored')).toBeInTheDocument());
    fireEvent.click(row('Willow'));
    expect(shownTime()).toHaveValue('0:42.50');
  });

  it.each(['split', 'sequential'] as const)(
    'offers no Save & Next when the only other dog left the class (%s)',
    async mode => {
      await renderWithDraft(mode);
      rows.list = [dog('e2', 'Cooper', 2)];
      rows.changed.forEach(listener => listener());
      await waitFor(() => expect(screen.getAllByText('0 of 1 scored')).not.toHaveLength(0));
      if (mode === 'split') fireEvent.click(row('Cooper'));
      else fireEvent.click(screen.getByRole('button', { name: 'next' }));
      // The Save buttons show once a result is chosen.
      pick('Q');
      expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save & Next' })).not.toBeInTheDocument();
    }
  );
});
