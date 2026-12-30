// MYK9-2402 (Codex round 1): a cold open of /admin/health from a test alert's link must
// keep the confirmation's result as the board moves from loading to loaded or error. The
// card remounts across those layouts, so the page owns the confirmation.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { createChainableQuery, mockSupabase } from '@/test/mocks/supabase';
import SystemHealthPage from './SystemHealthPage';
import {
  useRunSystemHealthCheck,
  useSystemHealthSnapshots,
} from '@/features/admin-system-health/useSystemHealthSnapshots';
import {
  useOperatorAlerts,
  useResolveOperatorAlert,
} from '@/features/admin-system-health/useOperatorAlerts';

vi.mock('@/features/admin-system-health/useSystemHealthSnapshots', () => ({
  useSystemHealthSnapshots: vi.fn(),
  useRunSystemHealthCheck: vi.fn(),
  HISTORY_LIMIT: 7,
}));

vi.mock('@/features/admin-system-health/useOperatorAlerts', () => ({
  useOperatorAlerts: vi.fn(),
  useResolveOperatorAlert: vi.fn(),
  OPERATOR_ALERTS_QUERY_KEY: ['admin', 'system-health', 'operator-alerts'],
}));

vi.mock('@/features/admin-system-health/usePresenceSummary', () => ({
  usePresenceSummary: () => ({ data: undefined, isLoading: true, error: null, refetch: vi.fn() }),
}));
vi.mock('@/features/admin-system-health/usePresenceDay', () => ({
  usePresenceDay: () => ({ data: undefined, isLoading: true, error: null, refetch: vi.fn() }),
}));
vi.mock('@/features/admin-system-health/useRefundRequests', () => ({
  useRefundRequests: vi.fn(() => ({ data: [], isLoading: false, error: null })),
  useApproveRefundRequest: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
}));

const mockedSnapshots = vi.mocked(useSystemHealthSnapshots);
type SnapshotsResult = ReturnType<typeof useSystemHealthSnapshots>;

const LOADING = { data: undefined, isLoading: true, error: null } as unknown as SnapshotsResult;
const LOADED = {
  data: { latest: null, history: [] },
  isLoading: false,
  error: null,
} as unknown as SnapshotsResult;
const FAILED = {
  data: undefined,
  isLoading: false,
  error: new Error('snapshot read failed'),
  refetch: vi.fn(),
} as unknown as SnapshotsResult;

const confirmCalls = () =>
  mockSupabase.rpc.mock.calls.filter(([name]) => name === 'confirm_operator_page_test');

beforeEach(() => {
  mockedSnapshots.mockReset();
  vi.mocked(useOperatorAlerts).mockReturnValue({
    data: [],
    isLoading: false,
    error: null,
  } as unknown as ReturnType<typeof useOperatorAlerts>);
  vi.mocked(useResolveOperatorAlert).mockReturnValue({
    mutateAsync: vi.fn(),
    isPending: false,
  } as unknown as ReturnType<typeof useResolveOperatorAlert>);
  vi.mocked(useRunSystemHealthCheck).mockReturnValue({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
    data: undefined,
  } as unknown as ReturnType<typeof useRunSystemHealthCheck>);
  mockSupabase.rpc.mockReset();
});

describe('SystemHealthPage: confirmTest on a cold open', () => {
  it('keeps a refused confirmation on screen once the board finishes loading', async () => {
    mockSupabase.rpc.mockImplementation(() =>
      createChainableQuery({ data: null, error: { message: 'Test alert not found' } })
    );
    mockedSnapshots.mockReturnValue(LOADING);
    const { rerender } = render(<SystemHealthPage />, {
      initialRoute: '/admin/health?confirmTest=someone-elses',
    });
    expect(
      await screen.findByText('This test alert could not be confirmed. Send a new one.')
    ).toBeInTheDocument();

    mockedSnapshots.mockReturnValue(LOADED);
    rerender(<SystemHealthPage />);

    expect(
      screen.getByText('This test alert could not be confirmed. Send a new one.')
    ).toBeInTheDocument();
    expect(confirmCalls()).toHaveLength(1);
  });

  it('keeps a confirmation on screen when the board lands on its error layout', async () => {
    mockSupabase.rpc.mockImplementation(() => createChainableQuery({ data: null, error: null }));
    mockedSnapshots.mockReturnValue(LOADING);
    const { rerender } = render(<SystemHealthPage />, {
      initialRoute: '/admin/health?confirmTest=test-9',
    });
    expect(await screen.findByText('Confirmed: this device gets alerts.')).toBeInTheDocument();

    mockedSnapshots.mockReturnValue(FAILED);
    rerender(<SystemHealthPage />);

    expect(screen.getByText('Confirmed: this device gets alerts.')).toBeInTheDocument();
    expect(confirmCalls()).toHaveLength(1);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('confirm_operator_page_test', {
      p_test_id: 'test-9',
    });
  });
});
