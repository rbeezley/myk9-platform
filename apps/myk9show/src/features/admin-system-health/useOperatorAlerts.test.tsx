// MYK9-2847: the board's unresolved-alerts read leaves out the daily payout page's
// phone-delivery rows, so a waiting payout is one alert (its reminder), not two.
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createTestQueryClient } from '@/test/utils/testUtils';
import { PHONE_DELIVERY_ALERT_SOURCE, useOperatorAlerts } from './useOperatorAlerts';

const { mockFrom, steps } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  steps: [] as unknown[][],
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: mockFrom },
}));

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>;
}

describe('useOperatorAlerts', () => {
  it('reads unresolved alerts without the payout page delivery rows', async () => {
    const builder: Record<string, unknown> = {};
    for (const name of ['select', 'is', 'neq']) {
      builder[name] = (...args: unknown[]) => {
        steps.push([name, ...args]);
        return builder;
      };
    }
    builder.order = async (...args: unknown[]) => {
      steps.push(['order', ...args]);
      return { data: [], error: null };
    };
    mockFrom.mockReturnValue(builder);

    const { result } = renderHook(() => useOperatorAlerts(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockFrom).toHaveBeenCalledWith('operator_alerts');
    expect(PHONE_DELIVERY_ALERT_SOURCE).toBe('payout-waiting-page');
    expect(steps).toContainEqual(['is', 'resolved_at', null]);
    expect(steps).toContainEqual(['neq', 'source', 'payout-waiting-page']);
  });
});
