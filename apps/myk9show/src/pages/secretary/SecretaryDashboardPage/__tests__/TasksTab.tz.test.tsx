import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { TaskRow } from '../TaskRow';
import { TasksTab } from '../TasksTab';
import type { SecretaryTask } from '../types';

// MYK9-3526: due_date is a date-only column. Read as UTC midnight it is the
// evening before in US zones, so tomorrow's task looked due today.

const tasks: SecretaryTask[] = [];

vi.mock('@/hooks/queries/useTaskAssignees', () => ({
  useTaskAssignees: () => ({ data: undefined }),
}));

vi.mock('@/hooks/queries/useSecretaryTasks', () => ({
  useSecretaryTasks: () => ({ data: tasks, isLoading: false, isError: false, refetch: vi.fn() }),
  useCreateTask: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateTask: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTask: () => ({ mutate: vi.fn(), isPending: false }),
}));

function makeTask(title: string, dueDate: string): SecretaryTask {
  return {
    id: title,
    clubId: 'club-1',
    showId: null,
    title,
    status: 'todo',
    createdBy: 'user-1',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    dueDate,
  };
}

/** The row is the nearest ancestor carrying the left urgency border. */
function row(title: string): Element {
  const found = screen.getByText(title).closest('.border-l-4');
  if (!found) throw new Error(`no row for ${title}`);
  return found;
}

describe('secretary task due dates in Central time', () => {
  const originalTz = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = 'America/Chicago';
  });

  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  beforeEach(() => {
    localStorage.clear();
    tasks.length = 0;
    vi.useFakeTimers({ toFake: ['Date'] });
    // 10:00 AM Central on Tuesday 2026-11-10.
    vi.setSystemTime(new Date('2026-11-10T16:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it.each([
    ['2026-11-09', 'border-l-destructive'],
    ['2026-11-10', 'border-l-destructive'],
    ['2026-11-11', 'border-l-warning'],
    ['2026-11-17', 'border-l-warning'],
    ['2026-11-18', 'border-l-border'],
  ])('gives a task due %s the %s border', (dueDate, expected) => {
    render(<TaskRow task={makeTask('Task', dueDate)} onToggleDone={vi.fn()} onDelete={vi.fn()} />);
    expect(row('Task')).toHaveClass(expected);
  });

  it('sorts tomorrow after today, and overdue first', () => {
    tasks.push(
      makeTask('Tomorrow', '2026-11-11'),
      makeTask('Today', '2026-11-10'),
      makeTask('Yesterday', '2026-11-09')
    );
    render(<TasksTab shows={[]} clubIds={[]} />);
    const titles = screen
      .getAllByTestId('task-card')
      .map(card => card.querySelector('p')?.textContent);
    expect(titles).toEqual(['Yesterday', 'Today', 'Tomorrow']);
    // Today is not yet overdue.
    expect(screen.getByText('Overdue. Due Nov 9')).toBeInTheDocument();
    expect(screen.getByText('Due Nov 10')).toBeInTheDocument();
  });
});
