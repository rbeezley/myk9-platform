import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useCanEditPerson } from './useCanEditPerson';

const rpc = vi.fn();
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args) },
}));

let viewerId = 'viewer-auth';
let isAdmin = false;
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: viewerId },
    hasPermission: (permission: string) => isAdmin && permission === 'admin:manage',
  }),
}));

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return createElement(QueryClientProvider, { client }, children);
}

// MYK9-1134: the same decision as useCanEditDog (canEditFromCheck), asked of
// can_edit_person, the function people_update and update_person_details share.
describe('useCanEditPerson', () => {
  beforeEach(() => {
    rpc.mockReset();
    viewerId = 'viewer-auth';
    isAdmin = false;
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  it('does not ask when the caller already knows (own record, site admin, made here)', () => {
    const { result } = renderHook(() => useCanEditPerson({ id: 'person-1' }, true), { wrapper });
    expect(result.current).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('withholds editing once the server answers no', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    const { result } = renderHook(() => useCanEditPerson({ id: 'person-1' }, false), { wrapper });
    await waitFor(() => expect(result.current).toBe(false));
    expect(rpc).toHaveBeenCalledWith('can_edit_person', { p_person_id: 'person-1' });
  });

  it('allows editing when the server answers yes', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const { result } = renderHook(() => useCanEditPerson({ id: 'person-1' }, false), { wrapper });
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(result.current).toBe(true);
  });

  it('fails open when the server has no such person yet (made on this device)', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const { result } = renderHook(() => useCanEditPerson({ id: 'person-1' }, false), { wrapper });
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(result.current).toBe(true);
  });

  it('fails open when the first check fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'JWT expired' } });
    const { result } = renderHook(() => useCanEditPerson({ id: 'person-1' }, false), { wrapper });
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(result.current).toBe(true);
  });

  // MYK9-3437: the database refuses staff on a signed-in record, so it is never offered blind.
  it('does not offer a signed-in person while the check is unanswered', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    const { result } = renderHook(
      () => useCanEditPerson({ id: 'person-1', user_id: 'auth-1' }, false),
      { wrapper }
    );
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(result.current).toBe(false);
  });

  it('offers a signed-in person once the server answers yes', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const { result } = renderHook(
      () => useCanEditPerson({ id: 'person-1', user_id: 'auth-1' }, false),
      { wrapper }
    );
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('asks again once the person gains a sign-in', async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null });
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    const { result, rerender } = renderHook(
      ({ user_id }: { user_id?: string }) => useCanEditPerson({ id: 'person-1', user_id }, false),
      { wrapper, initialProps: {} }
    );
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    rerender({ user_id: 'auth-1' });
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(result.current).toBe(false);
  });

  // Both callers get these without passing anything, so neither can forget them offline.
  it.each([
    ['their own record, matched by sign-in', { id: 'person-1', user_id: 'viewer-auth' }],
    ['their own record, matched by id', { id: 'viewer-auth', user_id: 'viewer-auth' }],
  ])('offers %s without asking', (_name, person) => {
    const { result } = renderHook(() => useCanEditPerson(person), { wrapper });
    expect(result.current).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('offers a site admin an account holder without asking', () => {
    isAdmin = true;
    const { result } = renderHook(() => useCanEditPerson({ id: 'person-1', user_id: 'auth-1' }), {
      wrapper,
    });
    expect(result.current).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });
});
