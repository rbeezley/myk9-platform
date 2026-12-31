import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { createTestQueryClient } from '@/test/utils/testUtils';
import { useUKCJudgeNumbers, useUKCTrialReportContext } from '../useUKCTrialReportContext';

const fromMock = vi.fn();
const rpcMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (...args: unknown[]) => fromMock(...args),
    rpc: (...args: unknown[]) => rpcMock(...args),
  },
}));

function createWrapper() {
  const queryClient = createTestQueryClient();
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
}

function tableStub(result: { data: unknown; error?: unknown }) {
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue(result),
  };
  // `.in(...)` resolves directly (no `.maybeSingle()` call) for the people read.
  chain.in = vi.fn().mockResolvedValue(result);
  return chain;
}

describe('useUKCTrialReportContext', () => {
  beforeEach(() => {
    fromMock.mockReset();
    rpcMock.mockReset();
  });

  it('does not fetch when disabled', () => {
    const { result } = renderHook(() => useUKCTrialReportContext('show-1', false), {
      wrapper: createWrapper(),
    });
    expect(result.current.fetchStatus).toBe('idle');
    expect(fromMock).not.toHaveBeenCalled();
  });

  it.each([
    [
      { city: null, state: null, location: 'Expo Hall\n1 Main St, Topeka, KS 66601' },
      'Topeka',
      'KS',
    ],
    [{ city: 'Lawrence', state: null, location: '1 Main St, Topeka, KS' }, 'Lawrence', null],
    [{ city: null, state: null, location: 'Expo Hall' }, null, null],
  ])(
    'reads city and state off the Location when the show has neither (MYK9-3835): %j',
    async (show, city, state) => {
      fromMock.mockImplementation(() => tableStub({ data: { ...show, club_id: null } }));
      const { result } = renderHook(
        () => useUKCTrialReportContext('show-1', true, { withOfficials: false }),
        { wrapper: createWrapper() }
      );

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toMatchObject({ venueCity: city, venueState: state });
    }
  );

  it('assembles venue location, club number, and both officials from real rows', async () => {
    const registryStub = tableStub({ data: { number: 'UKC-4821' } });
    fromMock.mockImplementation((table: string) => {
      if (table === 'shows') {
        return tableStub({ data: { city: 'Springfield', state: 'IL', club_id: 'club-1' } });
      }
      if (table === 'club_registry_numbers') {
        return registryStub;
      }
      if (table === 'people') {
        return tableStub({
          data: [
            {
              id: 'chair-1',
              first_name: 'Alex',
              last_name: 'Chairperson',
              street_address: '1 Chair Way',
              city: 'Springfield',
              state: 'IL',
              zip_code: '62701',
              phone: '2175551000',
              email: null,
            },
            {
              id: 'sec-1',
              first_name: 'Sam',
              last_name: 'Secretary',
              street_address: '2 Secretary Ave',
              city: 'Decatur',
              state: 'IL',
              zip_code: '62521',
              phone: '2175552000',
              email: 'secretary@example.com',
            },
          ],
        });
      }
      throw new Error(`Unexpected table: ${table}`);
    });
    rpcMock.mockResolvedValue({
      data: [
        { user_id: 'chair-1', role: 'chairman', email: 'chair-rpc@example.com' },
        { user_id: 'sec-1', role: 'secretary', email: 'sec-rpc@example.com' },
      ],
      error: null,
    });

    const { result } = renderHook(() => useUKCTrialReportContext('show-1', true), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // MYK9-1235: the UKC form prints the club's UKC number, not whichever it has.
    expect(registryStub.select).toHaveBeenCalledWith('number');
    expect(registryStub.eq).toHaveBeenCalledWith('club_id', 'club-1');
    expect(registryStub.eq).toHaveBeenCalledWith('organization', 'UKC');
    expect(result.current.data).toEqual({
      venueCity: 'Springfield',
      venueState: 'IL',
      clubNumber: 'UKC-4821',
      chairperson: {
        name: 'Alex Chairperson',
        streetAddress: '1 Chair Way',
        city: 'Springfield',
        state: 'IL',
        zipCode: '62701',
        phone: '2175551000',
        // The RPC's email is the fallback only when `people.email` is null.
        email: 'chair-rpc@example.com',
      },
      secretary: {
        name: 'Sam Secretary',
        streetAddress: '2 Secretary Ave',
        city: 'Decatur',
        state: 'IL',
        zipCode: '62521',
        phone: '2175552000',
        email: 'secretary@example.com',
      },
    });
  });

  it('leaves an official null when no one holds that role, rather than guessing', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'shows') {
        return tableStub({ data: { city: null, state: null, club_id: null } });
      }
      if (table === 'people') {
        return tableStub({ data: [] });
      }
      throw new Error(`Unexpected table: ${table}`);
    });
    rpcMock.mockResolvedValue({ data: [], error: null });

    const { result } = renderHook(() => useUKCTrialReportContext('show-1', true), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual({
      venueCity: null,
      venueState: null,
      clubNumber: null,
      chairperson: null,
      secretary: null,
    });
  });

  it('fails rather than caching a Supabase error as a successful blank context (MYK9-828 review)', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'shows') {
        return tableStub({ data: null, error: new Error('RLS denied') });
      }
      throw new Error(`Unexpected table: ${table}`);
    });
    rpcMock.mockResolvedValue({ data: [], error: null });

    const { result } = renderHook(() => useUKCTrialReportContext('show-1', true), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });

  it('reads UKC judge numbers by name, leaving out a name two numbers answer to', async () => {
    const qualifications = tableStub({
      data: [
        { person_id: 'j1', judge_number: '9876' },
        { person_id: 'j2', judge_number: '1111' },
        { person_id: 'j3', judge_number: '2222' },
      ],
    });
    fromMock.mockImplementation(() => qualifications);
    const judges = [
      { judgeId: 'j1', judgeName: 'Jamie Judge' },
      { judgeId: 'j2', judgeName: 'Pat Twin' },
      { judgeId: 'j3', judgeName: 'Pat Twin' },
    ];

    const { result } = renderHook(() => useUKCJudgeNumbers(judges, true), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(qualifications.eq).toHaveBeenCalledWith('organization', 'UKC');
    expect(result.current.data).toEqual({ 'Jamie Judge': '9876' });
  });

  it('reads no officials for a form that prints none (MYK9-3829)', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'shows') {
        return tableStub({ data: { city: null, state: null, club_id: null } });
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const { result } = renderHook(
      () => useUKCTrialReportContext('show-1', true, { withOfficials: false }),
      { wrapper: createWrapper() }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('picks the same official every time when a show names more than one per role', async () => {
    fromMock.mockImplementation((table: string) => {
      if (table === 'shows') {
        return tableStub({ data: { city: null, state: null, club_id: null } });
      }
      if (table === 'people') {
        return tableStub({
          data: [
            { id: 'sec-b', first_name: 'Blair', last_name: 'B', email: null },
            { id: 'sec-a', first_name: 'Ana', last_name: 'A', email: null },
          ],
        });
      }
      throw new Error(`Unexpected table: ${table}`);
    });
    // Two secretaries, deliberately returned with the "later" id first — the
    // RPC carries no ordering, so the hook must not just take row [0].
    rpcMock.mockResolvedValue({
      data: [
        { user_id: 'sec-b', role: 'secretary', email: null },
        { user_id: 'sec-a', role: 'secretary', email: null },
      ],
      error: null,
    });

    const { result } = renderHook(() => useUKCTrialReportContext('show-1', true), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.secretary?.name).toBe('Ana A');
  });
});
