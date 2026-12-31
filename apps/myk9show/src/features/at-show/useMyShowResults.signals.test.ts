import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const getUserEntries = vi.fn();
vi.mock('@/services/database/entries', () => ({
  getUserEntries: (...args: unknown[]) => getUserEntries(...args),
}));
vi.mock('@/hooks/useEntriesPersonId', () => ({
  useEntriesPersonId: () => 'person-1',
}));

const listeners = vi.hoisted(() => ({
  entries: (_rows: unknown[]) => {},
  classes: (_rows: unknown[]) => {},
}));
vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: {
    subscribe: (callback: (rows: unknown[]) => void) => {
      listeners.entries = callback;
      return () => undefined;
    },
  },
  replicatedClassesTable: {
    subscribe: (callback: (rows: unknown[]) => void) => {
      listeners.classes = callback;
      return () => undefined;
    },
  },
}));

import { useMyShowResults } from './useMyShowResults';

const mine = { id: 'e1', showId: 'show-1', classId: 'c1', handlerId: 'person-1' };
const theirs = { id: 'e2', showId: 'show-1', classId: 'c1', handlerId: 'person-9' };
const myClass = { id: 'c1', classStatus: 'in_progress', scoredCount: 1 };
const otherClass = { id: 'c2', classStatus: 'in_progress', scoredCount: 1 };

const emit = (table: 'entries' | 'classes', rows: unknown[]) =>
  act(async () => {
    listeners[table](rows);
  });

async function mountRead(source = 'confirmed', row: Record<string, unknown> = {}) {
  getUserEntries.mockResolvedValue({
    data: [{ id: 'e1', show_id: 'show-1', class_id: 'c1', ...row }],
    error: null,
    source,
  });
  // As the app: a fresh answer is not re-read just because another view mounted.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  const hook = renderHook(() => useMyShowResults('show-1'), { wrapper });
  await waitFor(() => expect(hook.result.current.size).toBe(1));
  await emit('entries', [mine, theirs]);
  await emit('classes', [myClass, otherClass]);
  return { client, wrapper };
}

describe('useMyShowResults re-reads only for this person (MYK9-3861)', () => {
  beforeEach(() => {
    getUserEntries.mockReset();
  });

  it('reads once on open: the replica describing what it holds is not a change', async () => {
    await mountRead();
    expect(getUserEntries).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the same rows are written again', 'entries', [theirs, mine]],
    ["someone else's dog is scored", 'entries', [mine, { ...theirs, isScored: true }]],
    [
      'the dog count moves in my class, mine not yet run',
      'classes',
      [{ ...myClass, scoredCount: 2 }],
    ],
    ['a class I am not in changes', 'classes', [myClass, { ...otherClass, classStatus: 'done' }]],
    [
      "another show's entry changes",
      'entries',
      [mine, theirs, { id: 'e9', showId: 'show-2', handlerId: 'person-1' }],
    ],
  ] as const)('does not re-read when %s', async (_name, table, rows) => {
    await mountRead();
    await emit(table, [...rows]);
    expect(getUserEntries).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['my entry is scored', 'entries', [{ ...mine, isScored: true }, theirs]],
    ['I check in', 'entries', [{ ...mine, checkInStatus: 'checked-in' }, theirs]],
    ['my entry goes', 'entries', [theirs]],
    ['an entry is added to the show', 'entries', [mine, theirs, { id: 'e3', showId: 'show-1' }]],
    ['my class is released', 'classes', [{ ...myClass, resultsReleasedAt: '2030-01-01' }]],
    ['my class closes', 'classes', [{ ...myClass, classStatus: 'completed' }]],
    ['the judge signs my class off', 'classes', [{ ...myClass, judgeSignedOffAt: '2030-01-01' }]],
  ] as const)('re-reads when %s', async (_name, table, rows) => {
    await mountRead();
    await emit(table, [...rows]);
    await waitFor(() => expect(getUserEntries).toHaveBeenCalledTimes(2));
  });

  it('follows the dog count of a class once my dog has run in it (the "of N" of a place)', async () => {
    await mountRead();
    await emit('entries', [{ ...mine, isScored: true }, theirs]);
    await waitFor(() => expect(getUserEntries).toHaveBeenCalledTimes(2));
    await emit('classes', [{ ...myClass, scoredCount: 2 }, otherClass]);
    await waitFor(() => expect(getUserEntries).toHaveBeenCalledTimes(3));
  });

  it('retries on any signal while the server has not answered', async () => {
    await mountRead('replica-after-error');
    const calls = getUserEntries.mock.calls.length;
    await emit('entries', [theirs, mine]);
    await waitFor(() => expect(getUserEntries.mock.calls.length).toBeGreaterThan(calls));
  });

  it('retries on a signal after a read that failed outright', async () => {
    getUserEntries.mockResolvedValue({ data: [], error: new Error('boom'), source: 'confirmed' });
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);
    renderHook(() => useMyShowResults('show-1'), { wrapper });
    // The hook's own single retry, then the query stands in error.
    await waitFor(
      () =>
        expect(client.getQueryState(['at-show', 'my-results', 'person-1', 'show-1'])?.status).toBe(
          'error'
        ),
      { timeout: 5000 }
    );
    const calls = getUserEntries.mock.calls.length;

    await emit('entries', [mine]);

    await waitFor(() => expect(getUserEntries.mock.calls.length).toBeGreaterThan(calls));
  });

  it('follows the dog count of a class the read says my dog ran in, replica or not', async () => {
    await mountRead('confirmed', { is_scored: true });
    await emit('entries', []);
    await waitFor(() => expect(getUserEntries).toHaveBeenCalledTimes(2));
    await emit('classes', [{ ...myClass, scoredCount: 2 }, otherClass]);
    await waitFor(() => expect(getUserEntries).toHaveBeenCalledTimes(3));
  });

  it('re-reads an answer cached from before this mount', async () => {
    const { wrapper } = await mountRead();
    renderHook(() => useMyShowResults('show-1'), { wrapper });
    await emit('entries', [mine, theirs]);
    await waitFor(() => expect(getUserEntries).toHaveBeenCalledTimes(2));
  });
});
