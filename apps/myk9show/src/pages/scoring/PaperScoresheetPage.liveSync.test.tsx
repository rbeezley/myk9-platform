import { Routes, Route } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import type { ScoringEntry } from './types';

/**
 * MYK9-3833: while the paper scoresheet is open, other devices' changes arrive, nothing typed is
 * lost when they do, and a score still on this device is said on the page.
 */
import { scoreStamp } from './scoreStamp';

const replica = vi.hoisted(() => ({
  rows: [] as unknown[],
  synced: false,
  failRead: false,
  listeners: new Set<() => void>(),
  sync: vi.fn(),
  updateEntry: vi.fn(),
  stored: new Map<string, object>(),
  inFlight: null as Promise<void> | null,
  trialPresent: true,
  trialListeners: new Set<() => void>(),
  trialCalls: 0,
  holdSecondTrialLookup: null as Promise<void> | null,
}));

const live = vi.hoisted(() => ({ show: vi.fn(), unsent: [] as unknown[] }));
vi.mock('@/features/show-live-sync/useShowLiveSync', () => ({ useShowLiveSync: live.show }));
vi.mock('@/hooks/useUnsentWork', () => ({ useUnsentWork: () => ({ scores: live.unsent }) }));
vi.mock('./useDeskMaxTimeGate', () => ({
  useDeskMaxTimeGate: () => ({ blocking: false, dialog: null, reopen: () => undefined }),
}));
vi.mock('./useScoringBreadcrumb', () => ({
  useScoringBreadcrumb: () => ({ isLoading: true, showId: 'show-1' }),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
}));
vi.mock('./components/SessionToolbar', () => ({ SessionToolbar: () => null }));
vi.mock('./paperScoresheetData', () => ({
  loadUnlistedScoredEntries: vi.fn(async () => []),
  loadEntriesWithDogs: vi.fn(async () => {
    if (replica.failRead) throw new Error('IndexedDB read failed');
    return replica.rows;
  }),
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    sync: replica.sync,
    getCurrentAuthUserId: async () => 'user-test',
    getSyncMetadata: vi.fn(async () =>
      replica.synced ? { totalRows: replica.rows.length, syncedByAuthUserId: 'user-test' } : null
    ),
    subscribe: vi.fn((listener: () => void) => {
      replica.listeners.add(listener);
      return () => replica.listeners.delete(listener);
    }),
    updateEntry: replica.updateEntry,
    // The write is built on the stored row; the spy records what would be written.
    updateEntryWith: async (
      id: string,
      build: (row: object) => object,
      assertStored?: (stored: object) => void
    ) => {
      // The listed rows are scoring entries, so the stored rows are kept here.
      const stored = replica.stored.get(id) ?? { id };
      const updates = build(stored);
      assertStored?.(stored);
      await replica.updateEntry(id, updates);
      replica.stored.set(id, { id, ...replica.stored.get(id), ...updates });
    },
    whenShowSyncSettles: vi.fn(() => replica.inFlight),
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
    getTrialById: vi.fn(async () => {
      replica.trialCalls += 1;
      if (replica.trialCalls === 2) await replica.holdSecondTrialLookup;
      return replica.trialPresent ? { id: 'trial-1', showId: 'show-1' } : null;
    }),
    subscribe: vi.fn((listener: () => void) => {
      replica.trialListeners.add(listener);
      return () => replica.trialListeners.delete(listener);
    }),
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

const dog = (entryId: string, callName: string, order: number, isScored = false): ScoringEntry =>
  ({
    entryId,
    classId: 'class-1',
    dogId: `dog-${entryId}`,
    callName,
    handler: 'Pat Handler',
    breed: 'Beagle',
    armband: 100 + order,
    status: isScored ? 'scored' : 'pending',
    inRing: false,
    isScored,
    exhibitorOrder: order,
  }) as ScoringEntry;

/** Rows landing in the replica: a sync download writes them, then notifies. */
async function deliver(rows: ScoringEntry[]) {
  replica.rows = rows;
  replica.synced = true;
  await act(async () => {
    for (const listener of [...replica.listeners]) listener();
  });
}

function renderPage(mode: 'split' | 'sequential' = 'split') {
  return render(
    <Routes>
      <Route path="/scoring/classes/:classId/entries" element={<PaperScoresheetPage />} />
    </Routes>,
    { initialRoute: `/scoring/classes/class-1/entries?mode=${mode}` }
  );
}

describe('PaperScoresheetPage — other devices (MYK9-3833)', () => {
  const cooper = () => ({ ...dog('e2', 'Cooper', 2), scoreStamp: scoreStamp({} as never) });

  beforeEach(() => {
    vi.clearAllMocks();
    live.unsent = [];
    replica.rows = [dog('e1', 'Willow', 1), cooper()];
    replica.stored.clear();
    replica.synced = true;
    replica.failRead = false;
    replica.inFlight = null;
    replica.listeners.clear();
    replica.trialPresent = true;
    replica.trialListeners.clear();
    replica.updateEntry.mockResolvedValue(undefined);
    onlineManager.setOnline(true);
  });

  /** Open Cooper and choose Q: something typed and not saved. */
  async function startScoringCooper(mode: 'split' | 'sequential') {
    renderPage(mode);
    expect((await screen.findAllByText('0 of 2 scored'))[0]).toBeInTheDocument();
    if (mode === 'split') fireEvent.click(screen.getByRole('button', { name: /Cooper/ }));
    else fireEvent.click(screen.getByRole('button', { name: 'next' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Q$/ }));
  }

  it('registers the show once a late trial names it', async () => {
    replica.trialPresent = false;
    renderPage();
    await screen.findByText(/not finished loading on this device/);
    expect(live.show).not.toHaveBeenCalledWith('show-1');

    replica.trialPresent = true;
    await act(async () => {
      for (const listener of [...replica.trialListeners]) listener();
    });

    await waitFor(() => expect(live.show).toHaveBeenLastCalledWith('show-1'));
  });

  it('keeps the show’s entries arriving while the page is open', async () => {
    const dispatch = vi.spyOn(window, 'dispatchEvent');
    renderPage();
    expect((await screen.findAllByText('0 of 2 scored'))[0]).toBeInTheDocument();

    expect(live.show).toHaveBeenLastCalledWith('show-1');
    // The list can be on screen before the page's effect has asked, so wait for the request.
    await waitFor(() => {
      const asked = dispatch.mock.calls
        .map(([event]) => event as CustomEvent)
        .find(event => event.type === 'replication:sync-requested');
      expect(asked?.detail).toEqual({ targets: [{ name: 'entries', scopeId: 'show-1' }] });
    });
  });

  it.each([
    ['split', 'scratched', 'It was pulled after this form opened.'],
    ['sequential', 'scratched', 'It was pulled after this form opened.'],
    ['split', 'moved', 'It is no longer on this run list.'],
    ['sequential', 'moved', 'It is no longer on this run list.'],
  ] as const)(
    'keeps a dog with a typed score on screen when it leaves the class (%s, %s)',
    async (mode, entryStatus, warning) => {
      await startScoringCooper(mode);
      replica.stored.set('e2', { id: 'e2', entryStatus });
      await deliver([dog('e1', 'Willow', 1)]);
      expect((await screen.findAllByText('0 of 1 scored'))[0]).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));

      expect(await screen.findByRole('alert')).toHaveTextContent(`Cooper. ${warning}`);
      expect(replica.updateEntry).not.toHaveBeenCalled();

      // Cancel drops the typed score, and the dog with it.
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/ }));
      await waitFor(() => expect(screen.queryByText('Cooper')).not.toBeInTheDocument());
    }
  );

  it.each(['split', 'sequential'] as const)(
    'does not count a held dog in the class (%s)',
    async mode => {
      await startScoringCooper(mode);
      await deliver([dog('e1', 'Willow', 1, true)]);

      expect((await screen.findAllByText('1 of 1 scored')).length).toBe(mode === 'split' ? 1 : 2);
      expect(screen.queryByText('1 of 2 scored')).not.toBeInTheDocument();
    }
  );

  it.each(['split', 'sequential'] as const)(
    'refuses a save for a dog now held for a registration number (%s)',
    async mode => {
      await startScoringCooper(mode);
      replica.stored.set('e2', { id: 'e2', awaitingRegistrationNumber: true });

      fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'It is no longer on this run list'
      );
      expect(replica.updateEntry).not.toHaveBeenCalled();
    }
  );

  it('does not let a late deep link take over a form with something typed', async () => {
    replica.rows = [dog('e1', 'Willow', 1), cooper()];
    render(
      <Routes>
        <Route path="/scoring/classes/:classId/entries" element={<PaperScoresheetPage />} />
      </Routes>,
      { initialRoute: '/scoring/classes/class-1/entries?mode=split&entryId=e3' }
    );
    fireEvent.click(await screen.findByRole('button', { name: /Cooper/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Q$/ }));

    await deliver([dog('e1', 'Willow', 1), cooper(), dog('e3', 'Juniper', 3)]);

    expect(await screen.findByRole('button', { name: /Juniper/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Q$/ })).toHaveAttribute('data-selected', 'true');
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    await waitFor(() => expect(replica.updateEntry).toHaveBeenCalledTimes(1));
    expect(replica.updateEntry).toHaveBeenCalledWith('e2', expect.anything());
  });

  it('names a saved score that has not reached the server', async () => {
    live.unsent = [{ entryId: 'e2', state: 'waiting' }];
    renderPage();

    expect(
      await screen.findByText('1 score not sent yet: 102 Cooper. Saved on this device only.')
    ).toBeInTheDocument();
    expect(screen.getByText('Not sent yet')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Review' })).not.toBeInTheDocument();
  });

  it('links a refused score to the Scores not sent list, and ignores a replaced one', async () => {
    live.unsent = [
      { entryId: 'e2', state: 'refused' },
      { entryId: 'e1', state: 'superseded' },
    ];
    renderPage();

    expect(await screen.findByRole('link', { name: 'Review' })).toHaveAttribute(
      'href',
      '/at-show/show-1/scores-not-sent'
    );
    expect(screen.getByText(/^1 score not sent yet: 102 Cooper\./)).toBeInTheDocument();
  });
});
