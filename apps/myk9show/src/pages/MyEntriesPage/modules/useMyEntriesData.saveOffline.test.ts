import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useMyEntriesData } from './useMyEntriesData';
import { getUserEntries } from '@/services/database/entries';
import { saveEnteredShowsOffline } from '@/features/account-entry-read/saveEnteredShowsOffline';
import { useAuthContext } from '@/hooks/useAuthContext';

vi.mock('@/services/database/entries', () => ({ getUserEntries: vi.fn() }));
vi.mock('@/features/account-entry-read/saveEnteredShowsOffline', () => ({
  saveEnteredShowsOffline: vi.fn(),
}));
vi.mock('@/hooks/useAuthContext');
vi.mock('@/services/AuditService', () => ({
  auditService: { log: vi.fn() },
  AuditAction: { READ: 'READ', UPDATE: 'UPDATE' },
}));
vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  LoggingService: { getInstance: () => ({ error: vi.fn(), log: vi.fn(), info: vi.fn() }) },
}));

/**
 * MYK9-601: offline My Shows reads whatever the device saved, and a confirmed
 * online read is the moment to save the entered shows. An offline or failed
 * read must not try (it could not, and would only retry noisily).
 */
const rows = [{ id: 'e1', show_id: 'show-1' }];

const renderData = () =>
  renderHook(() =>
    useMyEntriesData({ persistCheckInStatus: vi.fn().mockResolvedValue(undefined) })
  );

describe('useMyEntriesData saves entered shows for offline use', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useAuthContext as ReturnType<typeof vi.fn>).mockReturnValue({
      user: { id: 'user-1', email: 'exhibitor@test.com' },
      personId: 'person-1',
      personIdentityState: 'resolved',
    });
  });

  it('saves the shows after a confirmed read', async () => {
    (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
      source: 'confirmed',
      data: rows,
      error: null,
    });
    renderData();
    await waitFor(() => expect(saveEnteredShowsOffline).toHaveBeenCalledWith(rows));
  });

  it.each(['replica-offline', 'replica-after-error'] as const)(
    'does not save after a %s read',
    async source => {
      (getUserEntries as ReturnType<typeof vi.fn>).mockResolvedValue({
        source,
        data: rows,
        error: null,
      });
      const { result } = renderData();
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(saveEnteredShowsOffline).not.toHaveBeenCalled();
    }
  );
});
