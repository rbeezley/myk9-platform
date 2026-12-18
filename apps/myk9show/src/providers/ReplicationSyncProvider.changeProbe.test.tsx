/**
 * MYK9-3017: an untargeted pass sends ONE `replication_changes_since` probe for every table that
 * has a watermark, and hands each table only its own answer; a failed or garbled probe, the flag
 * off, or a scoped pass hands nothing, so every table reads as before.
 */
import { useEffect } from 'react';
import { act, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';

const WATERMARK = 1_765_700_000_000;

const mocks = vi.hoisted(() => {
  const makeTable = (name: string) => ({
    name,
    setMutationManager: vi.fn(),
    sync: vi.fn(async () => ({
      tableName: name,
      success: true,
      operation: 'incremental-sync',
      rowsAffected: 0,
      duration: 0,
    })),
    getSyncMetadata: vi.fn(async () => ({ lastIncrementalSyncAt: 1_765_700_000_000 })),
    get: vi.fn(),
    getAllLocalIds: vi.fn(async () => new Set(['e1'])),
    clearCache: vi.fn(async () => undefined),
  });
  const names = [
    'shows',
    'trials',
    'classes',
    'entries',
    'dogs',
    'dog_registrations',
    'people',
    'clubs',
    'judge_assignments',
    'armbands',
    'waitlist_entries',
    'paperwork_prints',
  ] as const;
  const tables = Object.fromEntries(names.map(n => [n, makeTable(n)])) as Record<
    (typeof names)[number],
    ReturnType<typeof makeTable>
  >;
  return { tables, rpc: vi.fn(), upload: vi.fn(async () => []), features: { probe: true } };
});

vi.mock('@/config/features', async importOriginal => {
  const actual = await importOriginal<typeof import('@/config/features')>();
  return {
    ...actual,
    features: new Proxy(actual.features, {
      get: (target, key) =>
        key === 'replicationChangeProbe'
          ? mocks.features.probe
          : (target as Record<string | symbol, unknown>)[key],
    }),
  };
});
vi.mock('@/services/database/supabaseClient', async () => ({
  supabase: {
    rpc: mocks.rpc,
    auth: {
      ...(await import('@/test/mocks/providerAuthSession')).providerAuthSessionStub,
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        cb('INITIAL_SESSION', { user: { id: 'u1' } });
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
  },
}));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: {
    uploadPendingMutations: mocks.upload,
    getPendingCount: vi.fn(async () => 0),
    getFailedMutations: vi.fn(async () => []),
  },
}));
vi.mock('@/hooks/useStoreSubscriptions', () => ({ useStoreSubscriptions: vi.fn() }));
vi.mock('./useDiscardRevertCacheSync', () => ({ useDiscardRevertCacheSync: vi.fn() }));
vi.mock('./useRegistrationsReplicaCacheSync', () => ({
  useRegistrationsReplicaCacheSync: vi.fn(),
}));
vi.mock('./useSyncPassScheduler', () => ({ useSyncPassScheduler: vi.fn() }));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: mocks.tables.entries,
}));
vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: mocks.tables.shows,
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: mocks.tables.trials,
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: mocks.tables.classes,
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: mocks.tables.dogs,
}));
vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  replicatedDogRegistrationsTable: mocks.tables.dog_registrations,
}));
vi.mock('@/services/replication/ReplicatedShowDeskPeopleTable', () => ({
  replicatedShowDeskPeopleTable: mocks.tables.people,
}));
vi.mock('@/services/replication/ReplicatedClubsTable', () => ({
  replicatedClubsTable: mocks.tables.clubs,
}));
vi.mock('@/services/replication/ReplicatedJudgeAssignmentsTable', () => ({
  replicatedJudgeAssignmentsTable: mocks.tables.judge_assignments,
}));
vi.mock('@/services/replication/ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: mocks.tables.armbands,
}));
vi.mock('@/services/replication/ReplicatedWaitlistEntriesTable', () => ({
  replicatedWaitlistEntriesTable: mocks.tables.waitlist_entries,
}));
vi.mock('@/services/replication/ReplicatedPaperworkPrintsTable', () => ({
  replicatedPaperworkPrintsTable: mocks.tables.paperwork_prints,
}));

import { ReplicationSyncProvider } from './ReplicationSyncProvider';
import { resetChangeProbeWarning } from '@/services/replication/changeProbe';

const PROBED = [
  'shows',
  'trials',
  'dogs',
  'dog_registrations',
  'clubs',
  'armbands',
  'waitlist_entries',
];
const SERVER_NOW = '2026-12-14T15:00:00.000Z';

function rpcAnswer(changed: Record<string, unknown>) {
  const answer = { data: { server_now: SERVER_NOW, changed }, error: null };
  return { abortSignal: () => Promise.resolve(answer), then: undefined };
}

describe('ReplicationSyncProvider change probe (MYK9-3017)', () => {
  let latest: ReplicationSyncContextValue | null;

  function Probe() {
    const value = useReplicationSync();
    useEffect(() => {
      latest = value;
    });
    return null;
  }

  async function runPass(targets?: Parameters<ReplicationSyncContextValue['triggerSync']>[0]) {
    render(
      <NetworkStatusTestProvider value={{ isOnline: true, quality: null }}>
        <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
          <Probe />
        </ReplicationSyncProvider>
      </NetworkStatusTestProvider>
    );
    await waitFor(() => expect(latest).not.toBeNull());
    await act(async () => {
      await latest!.triggerSync(targets);
    });
  }

  const optionsFor = (name: keyof typeof mocks.tables) =>
    mocks.tables[name].sync.mock.calls.map(call => (call as unknown[])[1]);

  beforeEach(() => {
    latest = null;
    mocks.features.probe = true;
    resetChangeProbeWarning();
    window.localStorage.setItem(
      'myk9:entry-result-replica-version',
      '20260620-authenticated-entry-results-view-v2'
    );
    for (const table of Object.values(mocks.tables)) table.sync.mockClear();
    mocks.rpc.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends one probe for every watermarked table and hands each table its own answer', async () => {
    mocks.rpc.mockReturnValue(
      rpcAnswer(Object.fromEntries(PROBED.map(name => [name, name === 'dogs'])))
    );
    await runPass();

    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('replication_changes_since', {
      p_watermarks: Object.fromEntries(
        PROBED.map(name => [name, new Date(WATERMARK).toISOString()])
      ),
    });
    for (const name of PROBED) {
      expect(optionsFor(name as keyof typeof mocks.tables)).toEqual([
        expect.objectContaining({
          changeProbe: {
            watermark: WATERMARK,
            changed: name === 'dogs',
            serverNow: Date.parse(SERVER_NOW),
            account: 'u1',
            epoch: expect.any(Number),
          },
        }),
      ]);
    }
    // Tables outside the probe read exactly as before, including the two whose rows carry values
    // derived from other tables (classes enrichment, judge assignments' embedded schedule).
    for (const name of [
      'entries',
      'people',
      'paperwork_prints',
      'classes',
      'judge_assignments',
    ] as const) {
      expect(optionsFor(name)[0]).not.toHaveProperty('changeProbe');
    }
  });

  it('a table the server left out, or answered oddly, gets no answer and reads', async () => {
    mocks.rpc.mockReturnValue(rpcAnswer({ dogs: false, clubs: 'no' }));
    await runPass();
    expect(optionsFor('dogs')[0]).toHaveProperty('changeProbe');
    expect(optionsFor('clubs')[0]).not.toHaveProperty('changeProbe');
    expect(optionsFor('shows')[0]).not.toHaveProperty('changeProbe');
  });

  it.each([
    ['an error', { abortSignal: () => Promise.resolve({ data: null, error: { message: 'x' } }) }],
    ['a garbled answer', { abortSignal: () => Promise.resolve({ data: [true], error: null }) }],
    [
      'a throw',
      {
        abortSignal: () => {
          throw new Error('network');
        },
      },
    ],
  ])('hands no table an answer after %s', async (_label, call) => {
    mocks.rpc.mockReturnValue(call);
    await runPass();
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    for (const name of PROBED) {
      expect(optionsFor(name as keyof typeof mocks.tables)[0]).not.toHaveProperty('changeProbe');
    }
  });

  it('sends no probe with the flag off', async () => {
    mocks.features.probe = false;
    await runPass();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(optionsFor('dogs')[0]).not.toHaveProperty('changeProbe');
  });

  it('sends no probe on a scoped pass', async () => {
    await runPass([{ name: 'entries', scopeId: 'show-1' }]);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.tables.entries.sync).toHaveBeenCalledTimes(1);
  });
});
