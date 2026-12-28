import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { fromPartial } from '@total-typescript/shoehorn';
import { fireEvent, render, screen, within } from '@/test/utils/testUtils';
import { TasksTab, TASKS_TAB_RESERVED_MIN_HEIGHT_PX } from '../TasksTab';
import type { SecretaryTask } from '../types';

const create = vi.fn();
const update = vi.fn();
const remove = vi.fn();
let query: { data?: SecretaryTask[]; isLoading: boolean; isError: boolean };
let team: unknown;
const refetch = vi.fn();
let phone = false;

vi.mock('@/hooks/queries/useSecretaryTasks', () => ({
  useSecretaryTasks: () => ({ ...query, refetch }),
  useCreateTask: () => ({ mutate: create, isPending: false }),
  useUpdateTask: () => ({ mutate: update, isPending: false }),
  useDeleteTask: () => ({ mutate: remove, isPending: false }),
}));
vi.mock('@/hooks/queries/useTaskAssignees', () => ({
  useTaskAssignees: () => ({ data: team }),
}));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => phone }));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => fromPartial({ userWithRoles: { databaseUserId: 'me' } }),
}));

const SHOWS = [
  { id: 's1', name: 'Spring Trial', clubId: 'club-1' },
  { id: 's2', name: 'Fall Trial', clubId: 'club-2' },
];

const TEAM = {
  clubs: [
    { id: 'club-1', name: 'Topeka' },
    { id: 'club-2', name: 'Wichita' },
  ],
  people: [
    { clubId: 'club-1', id: 'me', name: 'Sam Secretary' },
    { clubId: 'club-2', id: 'pat', name: 'Pat Admin' },
  ],
};

function task(title: string, over: Partial<SecretaryTask> = {}): SecretaryTask {
  return {
    id: title,
    clubId: 'club-1',
    showId: null,
    title,
    status: 'todo',
    createdBy: 'me',
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
    ...over,
  };
}

function renderBoard(tasks: SecretaryTask[] = []) {
  query = { data: tasks, isLoading: false, isError: false };
  return render(<TasksTab shows={SHOWS} clubIds={['club-1', 'club-2']} />);
}

const column = (name: string) => screen.getByRole('region', { name });

describe('secretary task board', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    team = TEAM;
    phone = false;
  });

  it('puts each task in its column with its show and assignee', () => {
    renderBoard([
      task('Order ribbons', { showId: 's1', assigneeId: 'me' }),
      task('Book judge', { status: 'in_progress' }),
      task('Send premium', { status: 'done' }),
    ]);
    const pending = within(column('Pending'));
    expect(pending.getByText('Order ribbons')).toBeInTheDocument();
    expect(pending.getByText('Spring Trial')).toBeInTheDocument();
    expect(pending.getByText('Assigned to: Sam Secretary (you)')).toBeInTheDocument();
    expect(within(column('In progress')).getByText('Book judge')).toBeInTheDocument();
    expect(within(column('In progress')).getByText('No show')).toBeInTheDocument();
    expect(within(column('Completed')).getByText('Send premium')).toBeInTheDocument();
  });

  it('moves a task from the Move menu', async () => {
    renderBoard([task('Order ribbons')]);
    await userEvent.click(screen.getByRole('button', { name: /^Move/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Move to In progress' }));
    expect(update).toHaveBeenCalledWith({
      id: 'Order ribbons',
      clubId: 'club-1',
      update: { status: 'in_progress' },
    });
  });

  it('deletes a task from the Edit window, and only from there', async () => {
    renderBoard([task('Order ribbons')]);
    await userEvent.click(screen.getByRole('button', { name: /^Move/ }));
    await screen.findByRole('menuitem', { name: 'Move to Completed' });
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Edit "Order ribbons"' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete task' }));
    expect(remove).toHaveBeenCalledWith({ id: 'Order ribbons', clubId: 'club-1' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers no delete while adding a task', async () => {
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));
    expect(screen.queryByRole('button', { name: 'Delete task' })).not.toBeInTheDocument();
  });

  it('shows one column at a time on a phone and moves from a bottom sheet', async () => {
    phone = true;
    renderBoard([task('Order ribbons'), task('Book judge', { status: 'in_progress' })]);
    expect(screen.queryByText('Book judge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('task-grip')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Move' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Move to Completed' }));
    expect(update).toHaveBeenCalledWith({
      id: 'Order ribbons',
      clubId: 'club-1',
      update: { status: 'done' },
    });
    await userEvent.click(screen.getByRole('tab', { name: 'In progress 1' }));
    expect(screen.getByText('Book judge')).toBeInTheDocument();
  });

  it('adds a task for a show under that show’s club, assigned to its staff', async () => {
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Task'), 'Print armbands');
    await userEvent.selectOptions(dialog.getByLabelText('Show'), 's2');
    expect(dialog.queryByLabelText('Club')).not.toBeInTheDocument();
    await userEvent.selectOptions(dialog.getByLabelText('Assigned to'), 'pat');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(create).toHaveBeenCalledWith(
      {
        title: 'Print armbands',
        showId: 's2',
        clubId: 'club-2',
        assigneeId: 'pat',
        dueDate: null,
      },
      expect.any(Object)
    );
  });

  it('asks which club a task with no show belongs to', async () => {
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Task'), 'Renew insurance');
    await userEvent.selectOptions(dialog.getByLabelText('Club'), 'club-2');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ showId: null, clubId: 'club-2', assigneeId: null }),
      expect.any(Object)
    );
  });

  it('moving a task to another club’s show drops the old assignee and changes its club', async () => {
    renderBoard([task('Order ribbons', { showId: 's1', assigneeId: 'me' })]);
    await userEvent.click(screen.getByRole('button', { name: 'Edit "Order ribbons"' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.selectOptions(dialog.getByLabelText('Show'), 's2');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(update).toHaveBeenCalledWith({
      id: 'Order ribbons',
      clubId: 'club-1',
      update: { showId: 's2', clubId: 'club-2', assigneeId: null },
    });
  });

  it('keeps an assignee who has left the team through an edit', async () => {
    renderBoard([task('Order ribbons', { assigneeId: 'gone' })]);
    expect(screen.getByText('Assigned to: Someone no longer on this team')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit "Order ribbons"' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Task'), '!');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(update).toHaveBeenCalledWith({
      id: 'Order ribbons',
      clubId: 'club-1',
      update: { title: 'Order ribbons!' },
    });
  });

  it('folds away long-finished tasks until asked, or searched for', async () => {
    renderBoard([task('Old one', { status: 'done', completedAt: '2020-01-01T00:00:00Z' })]);
    expect(screen.queryByText('Old one')).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Show tasks finished more than 14 days ago (1)' })
    );
    expect(screen.getByText('Old one')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Hide tasks finished more than 14 days ago' })
    );
    fireEvent.change(screen.getByPlaceholderText('Search tasks'), { target: { value: 'old' } });
    expect(screen.getByText('Old one')).toBeInTheDocument();
  });

  it('says how many tasks are on screen, and “Show all tasks” clears every filter', async () => {
    renderBoard([
      task('Call vet'),
      task('Order ribbons'),
      task('Old one', { status: 'done', completedAt: '2020-01-01T00:00:00Z' }),
    ]);
    expect(screen.getByText(/Showing 2 of 3 tasks/)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search tasks'), { target: { value: 'call' } });
    expect(screen.getByText(/Showing 1 of 3 tasks/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show all tasks' }));
    expect(screen.getByText(/Showing all 3 tasks/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search tasks')).toHaveValue('');
    expect(screen.getByText('Old one')).toBeInTheDocument();
  });

  it.each([
    ['loading', { isLoading: true, isError: false }],
    ['failed', { isLoading: false, isError: true }],
  ])('states no count while the tasks are %s', (_name, state) => {
    query = state;
    render(<TasksTab shows={SHOWS} clubIds={[]} />);
    expect(screen.queryByText(/^Showing/)).not.toBeInTheDocument();
  });

  it('sends only the edited field, and nothing when nothing changed', async () => {
    renderBoard([task('Order ribbons', { assigneeId: 'me' })]);
    await userEvent.click(screen.getByRole('button', { name: 'Edit "Order ribbons"' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(update).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Edit "Order ribbons"' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Task'), ' today');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(update).toHaveBeenCalledWith({
      id: 'Order ribbons',
      clubId: 'club-1',
      update: { title: 'Order ribbons today' },
    });
  });

  it('does not call someone who left this club by name, though they serve another', () => {
    renderBoard([task('Order ribbons', { assigneeId: 'pat' })]);
    expect(screen.getByText('Assigned to: Someone no longer on this team')).toBeInTheDocument();
  });

  it('can still add to a show’s club when the team list has not arrived', async () => {
    team = undefined;
    renderBoard();
    await userEvent.click(screen.getByRole('button', { name: 'Add task' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Task'), 'Offline idea');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ clubId: 'club-1' }),
      expect.any(Object)
    );
  });

  it('reserves height while loading', () => {
    query = { isLoading: true, isError: false };
    render(<TasksTab shows={SHOWS} clubIds={[]} />);
    const skeleton = screen.getByRole('status', { name: 'Loading tasks' });
    expect(skeleton.style.minHeight).toBe(`${TASKS_TAB_RESERVED_MIN_HEIGHT_PX}px`);
  });

  it('offers a retry when the tasks fail to load', () => {
    query = { isLoading: false, isError: true };
    render(<TasksTab shows={SHOWS} clubIds={[]} />);
    expect(screen.getByText("We couldn't load your tasks. Try again.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalled();
  });
});
