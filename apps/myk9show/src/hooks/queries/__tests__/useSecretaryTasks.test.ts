import { createDatabaseError } from '@/services/database/databaseError';
import { renderHook, waitFor } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createTestQueryClient } from '@/test/utils/testUtils';
import {
  useSecretaryTasks,
  useCreateTask,
  useUpdateTask as _useUpdateTask,
  useDeleteTask,
} from '../useSecretaryTasks';
import { supabase } from '@/services/database/supabaseClient';

const undo = vi.hoisted(() => vi.fn());
vi.mock('@/lib/undoToast', () => ({ showUndoToast: undo }));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: vi.fn(),
  },
  logQuery: vi.fn(),
  createDatabaseError,
}));

const authState = vi.hoisted(() => ({
  userWithRoles: { databaseUserId: 'person-1' } as { databaseUserId: string | undefined } | null,
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ userWithRoles: authState.userWithRoles }),
}));

const mockFrom = supabase.from as ReturnType<typeof vi.fn>;

function wrapper({ children }: { children: React.ReactNode }) {
  return React.createElement(QueryClientProvider, { client: createTestQueryClient() }, children);
}

/** A paged read: one page of rows, then the empty page that ends it. */
function pagedQuery(rows: unknown[]) {
  const query = {
    eq: vi.fn(() => query),
    order: vi.fn(() => query),
    gt: vi.fn(() => query),
    limit: vi.fn().mockResolvedValueOnce({ data: rows, error: null }).mockResolvedValue({
      data: [],
      error: null,
    }),
  };
  return query;
}

const mockTask = {
  id: 'task-1',
  club_id: 'club-1',
  show_id: 'show-1',
  title: 'Print scoresheets',
  description: null,
  status: 'todo',
  priority: 'high',
  due_date: '2026-04-16',
  assignee_id: null,
  created_by: 'user-1',
  created_at: '2026-04-16T00:00:00Z',
  updated_at: '2026-04-16T00:00:00Z',
};

describe('useSecretaryTasks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches tasks and returns them', async () => {
    const query = pagedQuery([mockTask]);
    mockFrom.mockReturnValue({ select: vi.fn(() => query) });

    const { result } = renderHook(() => useSecretaryTasks(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toHaveLength(1);
    expect(result.current.data![0].title).toBe('Print scoresheets');
  });

  it('filters by showId when provided', async () => {
    const query = pagedQuery([mockTask]);
    mockFrom.mockReturnValue({ select: vi.fn(() => query) });

    const { result } = renderHook(() => useSecretaryTasks('show-1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(query.eq).toHaveBeenCalledWith('show_id', 'show-1');
  });

  it('reads past one page of tasks', async () => {
    const query = pagedQuery([mockTask]);
    query.limit
      .mockReset()
      .mockResolvedValueOnce({ data: [mockTask], error: null })
      .mockResolvedValueOnce({ data: [{ ...mockTask, id: 'task-2' }], error: null })
      .mockResolvedValue({ data: [], error: null });
    mockFrom.mockReturnValue({ select: vi.fn(() => query) });

    const { result } = renderHook(() => useSecretaryTasks(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data!.map(t => t.id)).toEqual(['task-1', 'task-2']);
    expect(query.gt).toHaveBeenLastCalledWith('id', 'task-2');
  });
});

describe('useCreateTask', () => {
  beforeEach(() => {
    authState.userWithRoles = { databaseUserId: 'person-1' };
  });

  it('inserts a task with created_by and invalidates the query', async () => {
    const singleMock = vi.fn().mockResolvedValue({ data: mockTask, error: null });
    const insertMock = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({ single: singleMock }),
    });
    mockFrom.mockReturnValue({ insert: insertMock });

    const { result } = renderHook(() => useCreateTask(), { wrapper });
    await result.current.mutateAsync({
      clubId: 'club-1',
      showId: 'show-1',
      title: 'New task',
    });

    expect(singleMock).toHaveBeenCalled();
    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        club_id: 'club-1',
        show_id: 'show-1',
        title: 'New task',
        created_by: 'person-1',
      })
    );
  });

  it('throws "Not authenticated" when no databaseUserId is present', async () => {
    authState.userWithRoles = null;
    const insertMock = vi.fn();
    mockFrom.mockReturnValue({ insert: insertMock });

    const { result } = renderHook(() => useCreateTask(), { wrapper });
    await expect(
      result.current.mutateAsync({ clubId: 'club-1', showId: 'show-1', title: 'x' })
    ).rejects.toThrow('Not authenticated');
    expect(insertMock).not.toHaveBeenCalled();
  });
});

describe('useDeleteTask', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('offers Undo, which writes the deleted row back as it was', async () => {
    const select = vi.fn().mockResolvedValue({ data: [mockTask], error: null });
    const insert = vi.fn().mockResolvedValue({ error: null });
    const byClub = vi.fn(() => ({ select }));
    mockFrom.mockReturnValue({ delete: () => ({ eq: () => ({ eq: byClub }) }), insert });

    const { result } = renderHook(() => useDeleteTask(), { wrapper });
    result.current.mutate({ id: 'task-1', clubId: 'club-1' });
    await waitFor(() => expect(undo).toHaveBeenCalled());
    expect(undo).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Deleted "Print scoresheets"' })
    );
    expect(byClub).toHaveBeenCalledWith('club_id', 'club-1');
    expect(insert).not.toHaveBeenCalled();

    undo.mock.calls[0][0].onUndo();
    await waitFor(() => expect(insert).toHaveBeenCalledWith(mockTask));
  });

  it('offers no Undo when nothing was deleted', async () => {
    const select = vi.fn().mockResolvedValue({ data: [], error: null });
    mockFrom.mockReturnValue({ delete: () => ({ eq: () => ({ eq: () => ({ select }) }) }) });

    const { result } = renderHook(() => useDeleteTask(), { wrapper });
    result.current.mutate({ id: 'task-1', clubId: 'club-1' });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(undo).not.toHaveBeenCalled();
  });
});
