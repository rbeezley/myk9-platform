import { renderHook } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { Show } from '@/types/show-types';
import { useBannerLandingData } from '../useBannerLandingData';

vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useEntriesByShowQuery: () => ({ data: [] }),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'test-user' }, loading: false }),
}));

const wrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(QueryClientProvider, { client: new QueryClient() }, children);

describe('useBannerLandingData', () => {
  it('says each entry fee is charged per class, as checkout does (MYK9-3381)', () => {
    const show = {
      id: 'show-1',
      name: 'Spring Scent Work',
      organization: 'AKC',
      preEntryFee: '25',
      dayOfShowFee: '22',
      acceptsDayOfEntries: true,
    } as unknown as Show;
    const { result } = renderHook(() => useBannerLandingData(show, null, []), { wrapper });
    expect(result.current.fees.map(fee => fee.sub)).toEqual([
      'per dog, per class',
      'per dog, per class, day of show',
    ]);
  });
});
