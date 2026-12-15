import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  DRAW_PERIOD_ENDED_REASON,
  drawPeriodEndedKey,
  useDrawPeriodGate,
} from './useDrawPeriodGate';
import type { EntryCloseAvailability } from '@/pages/RegistrationWizardPage/entryCloseGuard';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

const open: EntryCloseAvailability = {
  canEnter: true,
  unavailableReason: null,
  reason: null,
  recoveryHref: '/messages/show-1',
};

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useDrawPeriodGate (MYK9-3091)', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('closes the wizard with its own reason when the draw period has ended', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const { result } = renderHook(() => useDrawPeriodGate('show-1', open, true), { wrapper });
    await waitFor(() => expect(result.current.canEnter).toBe(false));
    expect(rpc).toHaveBeenCalledWith('show_draw_period_ended', { p_show_id: 'show-1' });
    expect(result.current.unavailableReason).toBe('draw_pending');
    expect(result.current.reason).toBe(DRAW_PERIOD_ENDED_REASON);
  });

  it('leaves the wizard open while the draw period is open', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    const { result } = renderHook(() => useDrawPeriodGate('show-1', open, true), { wrapper });
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(result.current).toBe(open);
  });

  it('asks for the entry phase again before reopening once the draw has run (Codex r2)', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const phase = vi.fn().mockResolvedValue('first_received');
    client.setQueryDefaults(['show-entry-method', 'show-1'], { queryFn: phase });
    const own = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useDrawPeriodGate('show-1', open, true), { wrapper: own });
    await waitFor(() => expect(result.current.canEnter).toBe(false));
    await client.fetchQuery({ queryKey: ['show-entry-method', 'show-1'], queryFn: phase });
    phase.mockClear();

    rpc.mockResolvedValueOnce({ data: false, error: null });
    await client.refetchQueries({ queryKey: drawPeriodEndedKey('show-1') });
    await waitFor(() => expect(result.current.canEnter).toBe(true));
    expect(phase).toHaveBeenCalled();
  });

  it('does not ask for staff modes or a show that is not a draw show', () => {
    const { result } = renderHook(() => useDrawPeriodGate('show-1', open, false), { wrapper });
    expect(rpc).not.toHaveBeenCalled();
    expect(result.current).toBe(open);
  });
});
