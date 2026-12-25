/**
 * MYK9-3513: saving the Chair or Secretary must reach the AKC and UKC trial report reads, which
 * cache for five minutes. The reads and the save are real; only the server is faked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { createAppQueryClient } from '@/lib/queryClient';
import { usePersonnelDraftState } from '@/components/panels/edit/usePersonnelDraft';
import { useTrialOfficials } from '../useTrialOfficials';
import { useUKCTrialReportContext } from '../useUKCTrialReportContext';

let chairFirstName = 'Old';
let serverChanged = true;
const peopleRead = vi.fn(async () => ({
  data: [{ id: 'p-chair', first_name: chairFirstName, last_name: 'Chair' }],
  error: null,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(async () => ({
      data: [{ user_id: 'p-chair', role: 'chairman', email: null }],
      error: null,
    })),
    from: (table: string) =>
      table === 'people'
        ? { select: () => ({ in: peopleRead }) }
        : {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            }),
          },
  },
}));

vi.mock('@/components/panels/edit/savePersonnel', () => ({
  savePersonnel: vi.fn(async (_showId: string, draft: unknown) => ({
    remaining: draft,
    errors: {},
    wroteOfficials: true,
    changedOfficials: serverChanged,
    wroteCommittee: false,
    committeeStale: false,
  })),
}));

describe('officials save refreshes the trial report reads', () => {
  beforeEach(() => {
    chairFirstName = 'Old';
    serverChanged = true;
  });

  const cases = [
    ['AKC', () => useTrialOfficials('show-1', true)],
    ['UKC', () => useUKCTrialReportContext('show-1', true)],
  ] as const;

  it.each(cases)('%s report never shows the old Chair after a save', async (_name, useRead) => {
    const client = createAppQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);

    const before = renderHook(useRead, { wrapper });
    await waitFor(() => expect(before.result.current.data?.chairperson?.name).toBe('Old Chair'));
    before.unmount();

    chairFirstName = 'New';
    const editor = renderHook(() => usePersonnelDraftState('show-1'), { wrapper });
    await act(async () => {
      await editor.result.current.save();
    });

    const seen: Array<string | undefined> = [];
    const after = renderHook(
      () => {
        const read = useRead();
        seen.push(read.data?.chairperson?.name);
        return read;
      },
      { wrapper }
    );
    await waitFor(() => expect(after.result.current.data?.chairperson?.name).toBe('New Chair'));
    expect(seen).not.toContain('Old Chair');
  });

  it.each(cases)('%s report already on screen drops the old Chair', async (_name, useRead) => {
    const client = createAppQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);
    const view = renderHook(() => ({ read: useRead(), editor: usePersonnelDraftState('show-1') }), {
      wrapper,
    });
    await waitFor(() => expect(view.result.current.read.data?.chairperson?.name).toBe('Old Chair'));

    chairFirstName = 'New';
    let release = () => {};
    peopleRead.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          release = () =>
            resolve({
              data: [{ id: 'p-chair', first_name: 'New', last_name: 'Chair' }],
              error: null,
            });
        })
    );
    let saved: Promise<boolean> | undefined;
    act(() => {
      saved = view.result.current.editor.save();
    });
    // While the re-read is still out, the old Chair must already be gone.
    await waitFor(() => expect(view.result.current.read.data).toBeUndefined());
    await act(async () => {
      release();
      await saved;
    });
    await waitFor(() => expect(view.result.current.read.data?.chairperson?.name).toBe('New Chair'));
  });

  it.each(cases)('%s report keeps its Chair when the save reached nothing', async (_n, useRead) => {
    const client = createAppQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);
    const before = renderHook(useRead, { wrapper });
    await waitFor(() => expect(before.result.current.data?.chairperson?.name).toBe('Old Chair'));
    before.unmount();

    serverChanged = false;
    const editor = renderHook(() => usePersonnelDraftState('show-1'), { wrapper });
    await act(async () => {
      await editor.result.current.save();
    });

    const after = renderHook(useRead, { wrapper });
    expect(after.result.current.data?.chairperson?.name).toBe('Old Chair');
  });
});
