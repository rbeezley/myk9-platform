import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('../exhibitorNotes', async importOriginal => ({
  ...(await importOriginal<typeof import('../exhibitorNotes')>()),
  fetchShowExhibitorNotes: fetchMock,
}));

import { useShowExhibitorNotes } from '../useShowExhibitorNotes';

const NOTE = { note: 'Arriving late', updatedAt: '2026-12-15T15:00:00Z' };

describe('useShowExhibitorNotes (MYK9-3095)', () => {
  it("never shows the last show's notes while the next show's notes load", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    fetchMock.mockResolvedValueOnce(new Map([['person-1', NOTE]]));
    fetchMock.mockReturnValueOnce(new Promise(() => {}));
    const { result, rerender } = renderHook(
      ({ showId }: { showId: string }) => useShowExhibitorNotes(showId, []),
      { wrapper, initialProps: { showId: 'show-a' } }
    );
    await waitFor(() => {
      expect(result.current.get('person-1')).toEqual(NOTE);
    });

    rerender({ showId: 'show-b' });

    expect(result.current.size).toBe(0);
    client.clear();
  });
});
