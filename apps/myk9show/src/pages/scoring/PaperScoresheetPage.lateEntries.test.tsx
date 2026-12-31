import { Routes, Route } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import type { ScoringEntry } from './types';

/**
 * MYK9-1130: a direct cold visit read a present class and an empty, never-synced
 * entries replica, committed that empty read as "0 of 0 scored", and never
 * looked again when the show's entries arrived. The local replica here is a
 * stand-in whose rows, sync metadata and change listeners the test controls.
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

describe('PaperScoresheetPage — entries that reach the replica after mount (MYK9-1130)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    replica.rows = [];
    replica.stored.clear();
    replica.synced = false;
    replica.failRead = false;
    replica.inFlight = null;
    replica.listeners.clear();
    replica.trialPresent = true;
    replica.trialListeners.clear();
    replica.trialCalls = 0;
    replica.holdSecondTrialLookup = null;
    replica.sync.mockResolvedValue({ success: false });
    onlineManager.setOnline(true);
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('never calls a never-synced empty class "0 of 0", and lists the dogs once they sync in', async () => {
    renderPage();

    // The show's entries have not loaded on this device: not a definitive empty.
    expect(await screen.findByText(/not finished loading on this device/)).toBeInTheDocument();
    expect(screen.queryByText('0 of 0 scored')).not.toBeInTheDocument();

    await deliver([dog('e1', 'Willow', 1, true), dog('e2', 'Cooper', 2)]);

    expect(await screen.findByRole('button', { name: /Willow/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cooper/ })).toBeInTheDocument();
    expect(screen.getByText('1 of 2 scored')).toBeInTheDocument();
    expect(screen.queryByText(/not finished loading/)).not.toBeInTheDocument();
  });

  it('picks up rows that arrive after a synced-empty read, without a reload', async () => {
    replica.synced = true;
    renderPage();
    expect(await screen.findByText('0 of 0 scored')).toBeInTheDocument();

    await deliver([dog('e1', 'Willow', 1), dog('e2', 'Cooper', 2)]);

    expect(await screen.findByText('0 of 2 scored')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Willow/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cooper/ })).toBeInTheDocument();
  });

  it('shows the real empty state for a fully synced class with no dogs', async () => {
    replica.synced = true;
    renderPage();

    expect(await screen.findByText('0 of 0 scored')).toBeInTheDocument();
    expect(screen.getByText('No dogs are on this class’s run list.')).toBeInTheDocument();
    expect(screen.queryByText(/not finished loading/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('keeps a failed local read distinct: an error with Try again, which then loads', async () => {
    replica.synced = true;
    replica.failRead = true;
    renderPage();

    expect(await screen.findByText('IndexedDB read failed')).toBeInTheDocument();
    expect(screen.queryByText(/of \d+ scored/)).not.toBeInTheDocument();

    replica.failRead = false;
    replica.rows = [dog('e1', 'Willow', 1)];
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('0 of 1 scored')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Willow/ })).toBeInTheDocument();
  });

  it('scores from a warm replica offline, local results included, without asking to sync', async () => {
    onlineManager.setOnline(false);
    replica.synced = true;
    replica.rows = [dog('e1', 'Willow', 1, true), dog('e2', 'Cooper', 2)];
    renderPage();

    expect(await screen.findByText('1 of 2 scored')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cooper/ })).toBeInTheDocument();
    expect(replica.sync).not.toHaveBeenCalled();
  });

  it('lists the dogs when the cold sync writes rows before it records the scope as synced', async () => {
    // syncReplicatedTable writes the rows (notifying listeners) and only then
    // updates the scope's sync metadata; a reload on that notification must not
    // overrule the load that is waiting for the sync to finish.
    replica.sync.mockImplementation(async () => {
      replica.rows = [dog('e1', 'Willow', 1), dog('e2', 'Cooper', 2)];
      for (const listener of [...replica.listeners]) listener();
      await new Promise(resolve => setTimeout(resolve, 20));
      replica.synced = true;
      return { success: true };
    });
    renderPage();

    expect(await screen.findByText('0 of 2 scored')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cooper/ })).toBeInTheDocument();
    expect(screen.queryByText(/not finished loading/)).not.toBeInTheDocument();
  });

  it('asks a cold online device to sync the show once, and not on every change', async () => {
    renderPage();
    await screen.findByText(/not finished loading on this device/);
    await waitFor(() => expect(replica.sync).toHaveBeenCalledWith('show-1'));

    await deliver([dog('e1', 'Willow', 1)]);
    await screen.findByText('0 of 1 scored');
    expect(replica.sync).toHaveBeenCalledTimes(1);
  });

  it('lists the dogs once a sync that outlived the bounded wait settles', async () => {
    // The bounded wait gave up; the sync keeps running. Its rows notify before
    // it records the scope as synced, and recording that notifies nothing.
    let settle!: () => void;
    replica.inFlight = new Promise<void>(resolve => {
      settle = resolve;
    });
    renderPage();
    await screen.findByText(/not finished loading on this device/);

    replica.rows = [dog('e1', 'Willow', 1), dog('e2', 'Cooper', 2)];
    await act(async () => {
      for (const listener of [...replica.listeners]) listener();
    });
    expect(screen.getByText(/not finished loading on this device/)).toBeInTheDocument();

    replica.synced = true;
    replica.inFlight = null;
    await act(async () => settle());

    expect(await screen.findByText('0 of 2 scored')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cooper/ })).toBeInTheDocument();
  });

  it('lists the dogs when the sync settles while the recheck is still looking up the trial (MYK9-1136)', async () => {
    // The bounded wait gave up with the sync running. By the time the recheck's
    // trial lookup returns, the sync has left the in-flight map and recorded
    // the scope as synced; an empty sync notifies nobody.
    let releaseLookup!: () => void;
    replica.holdSecondTrialLookup = new Promise<void>(resolve => {
      releaseLookup = resolve;
    });
    renderPage();
    await screen.findByText(/not finished loading on this device/);
    await waitFor(() => expect(replica.trialCalls).toBe(2));

    replica.rows = [dog('e1', 'Willow', 1), dog('e2', 'Cooper', 2)];
    replica.synced = true;
    replica.inFlight = null;
    await act(async () => releaseLookup());

    expect(await screen.findByText('0 of 2 scored')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cooper/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});

/**
 * A replica update can remove the dog being scored (a pull, a move-up). The
 * score must go to the dog on screen, never to the one that left.
 */
describe('PaperScoresheetPage — the selected dog leaves the class', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    replica.stored.clear();
    replica.rows = [dog('e1', 'Willow', 1), dog('e2', 'Cooper', 2)];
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

  it.each(['sequential', 'split'] as const)(
    'saves to the dog on screen, not the removed one (%s)',
    async mode => {
      renderPage(mode);
      expect((await screen.findAllByText('0 of 2 scored'))[0]).toBeInTheDocument();

      await putOnScreen(mode, 'Willow');
      await deliver([dog('e2', 'Cooper', 2)]);
      expect((await screen.findAllByText('0 of 1 scored'))[0]).toBeInTheDocument();

      fireEvent.click(await screen.findByRole('button', { name: /^Q$/ }));
      fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

      await waitFor(() => expect(replica.updateEntry).toHaveBeenCalledTimes(1));
      expect(replica.updateEntry).toHaveBeenCalledWith('e2', expect.anything());
      expect(replica.updateEntry).not.toHaveBeenCalledWith('e1', expect.anything());
    }
  );

  /** Ask for a dog explicitly, so the test exercises a chosen dog, not the default. */
  async function putOnScreen(mode: 'split' | 'sequential', name: 'Willow' | 'Cooper') {
    if (mode === 'split') {
      fireEvent.click(await screen.findByRole('button', { name: new RegExp(name) }));
    } else {
      fireEvent.click(await screen.findByRole('button', { name: 'next' }));
      if (name === 'Willow') fireEvent.click(screen.getByRole('button', { name: 'prev' }));
    }
    expect((await screen.findAllByText(name))[0]).toBeInTheDocument();
  }

  async function saveOnScreen(button: RegExp = /^Save$/) {
    fireEvent.click(await screen.findByRole('button', { name: /^Q$/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: button })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: button }));
  }

  it('a plain Save keeps the same dog on screen, and a second Save rewrites that dog', async () => {
    renderPage('sequential');
    expect((await screen.findAllByText('0 of 2 scored'))[0]).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'next' }));
    expect(await screen.findByText('Cooper')).toBeInTheDocument();

    await saveOnScreen();
    await waitFor(() => expect(replica.updateEntry).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Cooper')).toBeInTheDocument();
    expect(screen.queryByText('Willow')).not.toBeInTheDocument();

    await saveOnScreen();
    await waitFor(() => expect(replica.updateEntry).toHaveBeenCalledTimes(2));
    expect(replica.updateEntry).toHaveBeenNthCalledWith(1, 'e2', expect.anything());
    expect(replica.updateEntry).toHaveBeenNthCalledWith(2, 'e2', expect.anything());
  });

  it.each(['sequential', 'split'] as const)(
    'refuses to save over a score that arrived after the form opened (%s, MYK9-3761)',
    async mode => {
      replica.rows = [{ ...dog('e2', 'Cooper', 2), scoreStamp: scoreStamp({} as never) }];
      renderPage(mode);
      expect((await screen.findAllByText('0 of 1 scored'))[0]).toBeInTheDocument();
      // The newer score reaches both the store and the open page.
      const newer = { id: 'e2', result_status: 'nq' };
      replica.stored.set('e2', newer);
      await deliver([{ ...dog('e2', 'Cooper', 2, true), scoreStamp: scoreStamp(newer as never) }]);
      expect((await screen.findAllByText('1 of 1 scored'))[0]).toBeInTheDocument();

      await saveOnScreen();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Cooper. Its score changed after this form opened.'
      );
      expect(replica.updateEntry).not.toHaveBeenCalled();
    }
  );

  it.each(['sequential', 'split'] as const)(
    'reloads after refusing a score the page missed, so Cancel reopens it (%s, MYK9-3761)',
    async mode => {
      replica.rows = [{ ...dog('e2', 'Cooper', 2), scoreStamp: scoreStamp({} as never) }];
      renderPage(mode);
      expect((await screen.findAllByText('0 of 1 scored'))[0]).toBeInTheDocument();
      // No listener is told: only the refusal can bring the page up to date.
      const newer = { id: 'e2', result_status: 'nq' };
      replica.stored.set('e2', newer);
      replica.rows = [{ ...dog('e2', 'Cooper', 2, true), scoreStamp: scoreStamp(newer as never) }];

      await saveOnScreen();
      expect((await screen.findAllByText('1 of 1 scored'))[0]).toBeInTheDocument();
      expect(replica.updateEntry).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/ }));
      // MYK9-3786: the warning goes with the form it was about.
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      if (mode === 'split') fireEvent.click(screen.getByText('Cooper'));
      await saveOnScreen();
      await waitFor(() => expect(replica.updateEntry).toHaveBeenCalledTimes(1));
    }
  );

  it('refuses to save when the dog was pulled after the form opened (MYK9-3786)', async () => {
    replica.rows = [{ ...dog('e2', 'Cooper', 2), scoreStamp: scoreStamp({} as never) }];
    renderPage();
    expect((await screen.findAllByText('0 of 1 scored'))[0]).toBeInTheDocument();
    await screen.findByRole('button', { name: /^Q$/ });
    replica.stored.set('e2', { id: 'e2', check_in_status: 'pulled' });

    await saveOnScreen();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cooper. It was pulled after this form opened.'
    );
    expect(replica.updateEntry).not.toHaveBeenCalled();
  });

  it('refuses when a flagged pull became a secretary Pull after the form opened (MYK9-3786)', async () => {
    replica.rows = [
      { ...dog('e2', 'Cooper', 2), scoreStamp: scoreStamp({} as never), pullLevel: 1 },
    ];
    renderPage();
    await screen.findByRole('button', { name: /^Q$/ });
    replica.stored.set('e2', { id: 'e2', check_in_status: 'pulled', entryStatus: 'scratched' });

    await saveOnScreen();

    expect(await screen.findByRole('alert')).toHaveTextContent('It was pulled after this form');
    expect(replica.updateEntry).not.toHaveBeenCalled();
  });

  it('says a dog that was already pulled stays pulled when its score saves (MYK9-3786)', async () => {
    const success = vi.spyOn(toast, 'success');
    replica.rows = [
      { ...dog('e2', 'Cooper', 2), scoreStamp: scoreStamp({} as never), pullLevel: 1 },
    ];
    replica.stored.set('e2', { id: 'e2', check_in_status: 'pulled' });
    renderPage();
    expect((await screen.findAllByText('0 of 1 scored'))[0]).toBeInTheDocument();

    await saveOnScreen();

    await waitFor(() =>
      expect(success).toHaveBeenCalledWith(
        'Saved. 102 Cooper is still pulled, so it gets no ribbon.'
      )
    );
  });

  it.each(['sequential', 'split'] as const)(
    'an earlier dog arriving mid-entry leaves the opened dog and its unsaved input alone (%s)',
    async mode => {
      // Willow ran and is scored, so the class opens on Cooper by itself.
      replica.rows = [dog('e1', 'Willow', 1, true), dog('e2', 'Cooper', 2)];
      renderPage(mode);
      expect((await screen.findAllByText('1 of 2 scored'))[0]).toBeInTheDocument();

      fireEvent.click(await screen.findByRole('button', { name: /^Q$/ }));
      const time = screen.getByLabelText(/Search Time/) as HTMLInputElement;
      fireEvent.change(time, { target: { value: '4231' } });
      const typed = time.value;
      expect(typed).not.toBe('');

      await deliver([dog('e0', 'Ace', 0), ...(replica.rows as ScoringEntry[])]);
      expect((await screen.findAllByText('1 of 3 scored'))[0]).toBeInTheDocument();

      expect((screen.getByLabelText(/Search Time/) as HTMLInputElement).value).toBe(typed);
      fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
      await waitFor(() => expect(replica.updateEntry).toHaveBeenCalledTimes(1));
      expect(replica.updateEntry).toHaveBeenCalledWith('e2', expect.anything());
    }
  );

  it.each(['sequential', 'split'] as const)(
    'after the class empties and refills, a save goes to the dog that arrived (%s)',
    async mode => {
      renderPage(mode);
      expect((await screen.findAllByText('0 of 2 scored'))[0]).toBeInTheDocument();

      await putOnScreen(mode, 'Cooper');
      await deliver([]);
      expect(await screen.findByText('No dogs are on this class’s run list.')).toBeInTheDocument();

      await deliver([dog('e3', 'Biscuit', 3)]);
      expect((await screen.findAllByText('0 of 1 scored'))[0]).toBeInTheDocument();

      await saveOnScreen();
      await waitFor(() => expect(replica.updateEntry).toHaveBeenCalledTimes(1));
      expect(replica.updateEntry).toHaveBeenCalledWith('e3', expect.anything());
    }
  );

  it.each(['sequential', 'split'] as const)(
    'a failed background refresh keeps the scoresheet and the draft, and says so (%s)',
    async mode => {
      replica.rows = [dog('e1', 'Willow', 1, true), dog('e2', 'Cooper', 2)];
      renderPage(mode);
      expect((await screen.findAllByText('1 of 2 scored'))[0]).toBeInTheDocument();
      fireEvent.click(await screen.findByRole('button', { name: /^Q$/ }));
      const time = screen.getByLabelText(/Search Time/) as HTMLInputElement;
      fireEvent.change(time, { target: { value: '4231' } });
      const typed = time.value;

      replica.failRead = true;
      await act(async () => {
        for (const listener of [...replica.listeners]) listener();
      });

      expect(await screen.findByText(/Couldn.t refresh the run list/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
      expect((screen.getByLabelText(/Search Time/) as HTMLInputElement).value).toBe(typed);

      // The next change retries; a success clears the note and keeps the draft.
      replica.failRead = false;
      await act(async () => {
        for (const listener of [...replica.listeners]) listener();
      });
      await waitFor(() =>
        expect(screen.queryByText(/Couldn.t refresh the run list/)).not.toBeInTheDocument()
      );
      expect((screen.getByLabelText(/Search Time/) as HTMLInputElement).value).toBe(typed);

      fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
      await waitFor(() => expect(replica.updateEntry).toHaveBeenCalledTimes(1));
      expect(replica.updateEntry).toHaveBeenCalledWith(
        'e2',
        expect.objectContaining({ isScored: true, searchTimeSeconds: expect.any(Number) })
      );
      expect(replica.updateEntry.mock.calls[0]![1].searchTimeSeconds).toBeGreaterThan(0);
    }
  );

  it('lists the dogs once the class’s trial reaches the replica, with no Try again', async () => {
    // The class row synced before its trial, so the show cannot be named yet.
    replica.trialPresent = false;
    replica.rows = [];
    renderPage('split');
    expect(await screen.findByText(/not finished loading on this device/)).toBeInTheDocument();

    replica.rows = [dog('e1', 'Willow', 1), dog('e2', 'Cooper', 2)];
    replica.trialPresent = true;
    await act(async () => {
      for (const listener of [...replica.trialListeners]) listener();
    });

    expect((await screen.findAllByText('0 of 2 scored'))[0]).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cooper/ })).toBeInTheDocument();
  });
});
