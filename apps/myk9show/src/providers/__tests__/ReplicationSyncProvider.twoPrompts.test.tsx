import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AuthChangeEvent, Session, Subscription } from '@supabase/supabase-js';
import { Toaster, toast } from 'sonner';
import { CONFLICT_CHANGED_NOTICE } from '@/lib/offlineCopy';
import { NetworkStatusTestProvider } from '@/test/utils/NetworkStatusTestProvider';

// MYK9-2357: two conflict events for one row leave one actionable prompt, the newer one, and a
// choice made on the older prompt is refused before anything is discarded.

const hoisted = vi.hoisted(() => ({
  resolveClassConflict: vi.fn().mockResolvedValue(true),
  getClassToken: vi.fn(),
}));

vi.mock('@/lib/notifications', () => ({
  notifications: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

vi.mock('sonner', async importOriginal => {
  const actual = await importOriginal<typeof import('sonner')>();
  return {
    ...actual,
    toast: Object.assign(vi.fn(actual.toast), {
      ...actual.toast,
      warning: vi.fn(actual.toast.warning),
      info: vi.fn(actual.toast.info),
      dismiss: vi.fn(actual.toast.dismiss),
    }),
  };
});

vi.mock('@/hooks/useStoreSubscriptions', () => ({ useStoreSubscriptions: () => undefined }));
vi.mock('@/features/show-presence/conflictSurfacingFlag', () => ({
  showConflictSurfacingEnabled: () => true,
}));

vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
    resolveReplicationConflict: hoisted.resolveClassConflict,
    getConflictToken: hoisted.getClassToken,
  },
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  replicatedDogRegistrationsTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
    subscribe: () => () => undefined,
  },
}));
vi.mock('@/services/replication/ReplicatedShowDeskPeopleTable', () => ({
  replicatedShowDeskPeopleTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('@/services/replication/ReplicatedClubsTable', () => ({
  replicatedClubsTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('@/services/replication/ReplicatedJudgeAssignmentsTable', () => ({
  replicatedJudgeAssignmentsTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('@/services/replication/ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('@/services/replication/ReplicatedWaitlistEntriesTable', () => ({
  replicatedWaitlistEntriesTable: {
    setMutationManager: vi.fn(),
    sync: vi.fn().mockResolvedValue({ success: true, rowsAffected: 0 }),
    getConflictedRows: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('@/services/database/supabaseClient', async () => ({
  supabase: {
    auth: {
      ...(await import('@/test/mocks/providerAuthSession')).providerAuthSessionStub,
      onAuthStateChange: (_cb: (e: AuthChangeEvent, s: Session | null) => void) => ({
        data: { subscription: { unsubscribe: vi.fn() } as unknown as Subscription },
      }),
    },
  },
}));

vi.mock(import('@myk9/replication'), async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    configureConflictSurfacing: vi.fn(),
    MutationManager: class {
      rowRefetchers = { register: () => () => undefined };
      uploadPendingMutations = vi.fn().mockResolvedValue([]);
      getPendingCount = vi.fn().mockResolvedValue(0);
      updateMutationServerVersions = vi.fn().mockResolvedValue(undefined);
      getFailedMutations = vi.fn().mockResolvedValue([]);
      discardPendingMutationsForRow = vi.fn().mockResolvedValue(undefined);
      sendRowNow = vi.fn().mockResolvedValue([]);
      discardFailedMutation = vi.fn().mockResolvedValue(undefined);
    } as unknown as typeof actual.MutationManager,
  };
});

import { ReplicationSyncProvider } from '../ReplicationSyncProvider';
import { mutationManager } from '@/services/replication/sharedMutationManager';

const conflictAt = (detectedAt: number) => ({
  tableName: 'classes',
  rowId: 'row-1',
  fields: ['status'],
  localData: { id: 'row-1', status: 'checked-in' },
  remoteData: { id: 'row-1', status: 'absent' },
  baseData: { id: 'row-1', status: 'no-status' },
  baseVersion: 1,
  localVersion: 2,
  remoteServerVersion: 7,
  detectedAt,
});

afterEach(async () => {
  const { toast: actualToast } = await vi.importActual<typeof import('sonner')>('sonner');
  act(() => {
    actualToast.dismiss();
  });
  await waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toBeNull());
  cleanup();
});

describe('ReplicationSyncProvider: two prompts for one row (MYK9-2357)', () => {
  beforeEach(async () => {
    const { toast: actualToast } = await vi.importActual<typeof import('sonner')>('sonner');
    vi.mocked(toast.warning).mockReset().mockImplementation(actualToast.warning);
    vi.mocked(toast.info).mockReset().mockImplementation(actualToast.info);
    vi.mocked(toast.dismiss).mockReset().mockImplementation(actualToast.dismiss);
    actualToast.dismiss();
    hoisted.resolveClassConflict.mockReset().mockResolvedValue(true);
    hoisted.getClassToken.mockReset().mockResolvedValue({ version: 2, detectedAt: 2 });
    vi.mocked(mutationManager.discardPendingMutationsForRow)
      .mockReset()
      .mockResolvedValue(undefined);
  });

  async function showBothPrompts() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <NetworkStatusTestProvider value={{ isOnline: true, quality: null }}>
          <ReplicationSyncProvider autoSync={false} syncOnReconnect={false}>
            <div />
          </ReplicationSyncProvider>
        </NetworkStatusTestProvider>
      </QueryClientProvider>
    );
    render(<Toaster />);
    await act(async () => {
      window.dispatchEvent(new CustomEvent('replication:conflict', { detail: conflictAt(1) }));
      window.dispatchEvent(new CustomEvent('replication:conflict', { detail: conflictAt(2) }));
    });
  }

  it('leaves one actionable prompt, and it answers for the newer conflict', async () => {
    await showBothPrompts();

    const buttons = await screen.findAllByRole('button', { name: 'Keep the other change' });
    expect(buttons).toHaveLength(1);
    await act(async () => {
      buttons[0]!.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    expect(hoisted.resolveClassConflict).toHaveBeenCalledWith('row-1', 'take-remote', {
      expected: { version: 2, detectedAt: 2 },
    });
  });

  it('refuses a choice made on the older prompt before discarding anything', async () => {
    await showBothPrompts();

    const older = vi.mocked(toast.warning).mock.calls[0]?.[1]?.action;
    expect(older && typeof older === 'object' && 'onClick' in older).toBe(true);
    await act(async () => {
      if (older && typeof older === 'object' && 'onClick' in older) older.onClick({} as never);
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    expect(mutationManager.discardPendingMutationsForRow).not.toHaveBeenCalled();
    expect(hoisted.resolveClassConflict).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith(CONFLICT_CHANGED_NOTICE);
  });
});
