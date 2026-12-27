import { createDatabaseError } from '@/services/database/databaseError';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, createTestQueryClient } from '@/test/utils/testUtils';
import { supabase } from '@/services/database/supabaseClient';
import { TasksNotesCard } from '@/features/show-workbench/TasksNotesCard';
import { TasksTab } from '@/pages/secretary/SecretaryDashboardPage/TasksTab';

// The real task hooks run here: a mocked `mutate` cannot show that React Query
// drops per-call callbacks on a second tick or on unmount.
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: vi.fn() },
  logQuery: vi.fn(),
  createDatabaseError,
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ userWithRoles: { databaseUserId: 'person-1' } }),
}));

vi.mock('sonner', async importOriginal => ({
  ...(await importOriginal<typeof import('sonner')>()),
  toast: { error: vi.fn() },
}));

const FAILED = "We couldn't save your change to this task. It is back the way it was. Try again.";

const row = (id: string, title: string) => ({
  id,
  club_id: 'club-1',
  show_id: null,
  title,
  description: null,
  status: 'todo',
  priority: null,
  due_date: null,
  assignee_id: null,
  created_by: 'person-1',
  created_at: '2026-04-16T00:00:00Z',
  updated_at: '2026-04-16T00:00:00Z',
});

const rows = [row('task-1', 'Order ribbons'), row('task-2', 'Print armbands')];
const update = vi.fn();
let failSaves: Array<() => void> = [];

/** A query builder that resolves to the two tasks however it is filtered. */
function listQuery() {
  // A later page asks for ids after the last row; there are none.
  let after = false;
  const query = {
    order: () => query,
    eq: () => query,
    gt: () => {
      after = true;
      return query;
    },
    limit: () => query,
    then: (resolve: (result: unknown) => unknown) =>
      resolve({ data: after ? [] : rows, error: null }),
  };
  return query;
}

/** Finishes the nth open task the way each surface offers it. */
async function tick(index: number) {
  fireEvent.click(screen.getAllByRole('checkbox')[index]!);
}

async function moveToCompleted(index: number) {
  await userEvent.click(screen.getAllByRole('button', { name: 'Move' })[index]!);
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Move to Completed' }));
}

const surfaces = [
  ['the show Tasks and notes card', <TasksNotesCard showId="show-1" clubId="club-1" />, tick],
  ['the dashboard task board', <TasksTab shows={[]} clubIds={[]} />, moveToCompleted],
] as const;

describe.each(surfaces)('a failed tick on %s', (_name, surface, finish) => {
  const mount = () =>
    render(<QueryClientProvider client={createTestQueryClient()}>{surface}</QueryClientProvider>);

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    failSaves = [];
    update.mockImplementation(() => {
      const save = {
        eq: () => save,
        select: () =>
          new Promise(resolve => {
            failSaves.push(() => resolve({ data: null, error: new Error('offline') }));
          }),
      };
      return save;
    });
    vi.mocked(supabase.from).mockReturnValue({
      select: () => listQuery(),
      update,
    } as unknown as ReturnType<typeof supabase.from>);
  });

  it('is reported for every task, even when the next one is ticked first', async () => {
    mount();
    await screen.findByText('Order ribbons');

    // The second task first: an optimistic move takes a card out of its column.
    await finish(1);
    await finish(0);
    await waitFor(() => expect(failSaves).toHaveLength(2));
    failSaves.forEach(fail => fail());

    expect(update).toHaveBeenCalledWith({ status: 'done' });
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(toast.error).toHaveBeenCalledWith(FAILED);
  });

  it('is reported after the list has been closed', async () => {
    const { unmount } = mount();
    await screen.findByText('Order ribbons');

    await finish(0);
    await waitFor(() => expect(failSaves).toHaveLength(1));
    unmount();
    failSaves[0]!();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(FAILED));
  });
  it('is reported when the save matched no task', async () => {
    update.mockImplementation(() => {
      const save = { eq: () => save, select: () => Promise.resolve({ data: [], error: null }) };
      return save;
    });
    mount();
    await screen.findByText('Order ribbons');

    await finish(0);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(FAILED));
  });
});
