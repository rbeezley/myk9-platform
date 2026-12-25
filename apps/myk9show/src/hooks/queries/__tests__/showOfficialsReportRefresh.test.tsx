/**
 * MYK9-3513: saving the Chair or Secretary must reach the AKC and UKC trial report reads, which
 * cache for five minutes. The reads and the save are real; only the server is faked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { createAppQueryClient, queryKeys } from '@/lib/queryClient';
import { usePersonnelDraftState } from '@/components/panels/edit/usePersonnelDraft';
import { useTrialOfficials } from '../useTrialOfficials';
import { useUKCTrialReportContext } from '../useUKCTrialReportContext';
import { useEntryFormData } from '../useEntryFormData';

let chairFirstName = 'Old';
let failOfficials = false;

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(async () =>
      failOfficials
        ? { data: null, error: new Error('rpc down') }
        : {
            data: [
              { user_id: 'p-chair', role: 'chairman', email: null },
              { user_id: 'p-sec', role: 'secretary', email: null },
            ],
            error: null,
          }
    ),
    from: (table: string) =>
      table === 'trials' || table === 'classes' || table === 'entries'
        ? emptyRead()
        : table === 'people'
          ? {
              select: () => ({
                in: async () => ({
                  data: [
                    { id: 'p-chair', first_name: chairFirstName, last_name: 'Chair' },
                    { id: 'p-sec', first_name: chairFirstName, last_name: 'Secretary' },
                  ],
                  error: null,
                }),
              }),
            }
          : {
              select: () => ({
                eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
              }),
            },
  },
}));

/** A PostgREST builder that answers any chain with no rows. */
function emptyRead() {
  const read: Record<string, unknown> = {
    then: (resolve: (value: unknown) => void) => resolve({ data: [], error: null }),
  };
  for (const method of ['select', 'eq', 'in', 'is', 'order']) read[method] = () => read;
  return read;
}

vi.mock('@/components/panels/edit/savePersonnel', () => ({
  savePersonnel: vi.fn(async (_showId: string, draft: unknown) => ({
    remaining: draft,
    errors: {},
    wroteOfficials: true,
    wroteCommittee: false,
    committeeStale: false,
  })),
}));

describe('officials save refreshes the trial report reads', () => {
  beforeEach(() => {
    chairFirstName = 'Old';
    failOfficials = false;
  });

  const cases = [
    ['AKC', () => useTrialOfficials('show-1', true)],
    ['UKC', () => useUKCTrialReportContext('show-1', true)],
  ] as const;

  it.each(cases)('%s report re-reads the Chair after a save', async (_name, useRead) => {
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

    const settled: Array<string | undefined> = [];
    const after = renderHook(
      () => {
        const read = useRead();
        // What Print and Download accept: a read that is not being re-read.
        if (!read.isFetching) settled.push(read.data?.chairperson?.name);
        return read;
      },
      { wrapper }
    );
    await waitFor(() => expect(after.result.current.data?.chairperson?.name).toBe('New Chair'));
    expect(settled).not.toContain('Old Chair');
  });

  it.each(cases)('%s report is left alone by a background sync', async (_name, useRead) => {
    const client = createAppQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);
    const view = renderHook(useRead, { wrapper });
    await waitFor(() => expect(view.result.current.data?.chairperson?.name).toBe('Old Chair'));

    act(() => {
      void client.invalidateQueries({ queryKey: ['shows'] });
    });
    expect(client.isFetching()).toBe(0);
  });

  // MYK9-3572: the AKC transfer and UKC change-entry forms print this Secretary.
  const useForm = () => useEntryFormData({ showId: 'show-1', withSecretary: true });

  it('entry forms re-read the Secretary after a save', async () => {
    const client = createAppQueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);

    const before = renderHook(useForm, { wrapper });
    await waitFor(() => expect(before.result.current.secretary?.name).toBe('Old Secretary'));
    before.unmount();

    chairFirstName = 'New';
    const editor = renderHook(() => usePersonnelDraftState('show-1'), { wrapper });
    await act(async () => {
      await editor.result.current.save();
    });

    const settled: Array<string | undefined> = [];
    const after = renderHook(
      () => {
        const read = useForm();
        if (!read.secretaryUnread) settled.push(read.secretary?.name);
        return read;
      },
      { wrapper }
    );
    await waitFor(() => expect(after.result.current.secretary?.name).toBe('New Secretary'));
    expect(settled).not.toContain('Old Secretary');
  });

  it('entry forms do not take a failed officials read as no Secretary', async () => {
    failOfficials = true;
    const client = createAppQueryClient();
    client.setDefaultOptions({ queries: { retry: false } });
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);

    const view = renderHook(useForm, { wrapper });
    await waitFor(() => expect(view.result.current.secretaryRead.isError).toBe(true));
    expect(view.result.current.secretaryUnread).toBe(true);
  });

  it('drops the old Secretary when the re-read fails', async () => {
    const client = createAppQueryClient();
    client.setDefaultOptions({ queries: { retry: false } });
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children);
    const view = renderHook(useForm, { wrapper });
    await waitFor(() => expect(view.result.current.secretary?.name).toBe('Old Secretary'));

    failOfficials = true;
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKeys.showOfficialsReports('show-1') });
    });

    await waitFor(() => expect(view.result.current.secretaryRead.isError).toBe(true));
    expect(view.result.current.secretary).toBeNull();
  });
});
