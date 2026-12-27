import { subDays } from 'date-fns';
import { formatMonthDay } from '@/lib/format/dates';
import { getUrgency, parseDateOnly } from '../taskDates';
import type { SecretaryTask } from '../types';

export type TaskStatus = SecretaryTask['status'];

export const COLUMNS: ReadonlyArray<{ status: TaskStatus; label: string }> = [
  { status: 'todo', label: 'Pending' },
  { status: 'in_progress', label: 'In progress' },
  { status: 'done', label: 'Completed' },
];

/** Finished tasks older than this fold away (owner-approved with the mockup, MYK9-3650). */
export const COMPLETED_VISIBLE_DAYS = 14;

/** Show filter values besides a show id. */
export const ALL_SHOWS = 'all';
export const NO_SHOW = 'none';

export function filterTasks(
  tasks: SecretaryTask[],
  showFilter: string,
  search: string
): SecretaryTask[] {
  const needle = search.trim().toLowerCase();
  return tasks.filter(task => {
    if (showFilter === NO_SHOW && task.showId) return false;
    if (showFilter !== ALL_SHOWS && showFilter !== NO_SHOW && task.showId !== showFilter) {
      return false;
    }
    return !needle || task.title.toLowerCase().includes(needle);
  });
}

export function isOldCompleted(task: SecretaryTask, now: Date): boolean {
  if (task.status !== 'done' || !task.completedAt) return false;
  return new Date(task.completedAt) < subDays(now, COMPLETED_VISIBLE_DAYS);
}

/** Open columns: soonest due first, undated last. Completed: newest finish first. */
export function columnTasks(tasks: SecretaryTask[], status: TaskStatus): SecretaryTask[] {
  const inColumn = tasks.filter(task => task.status === status);
  if (status === 'done') {
    return inColumn.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  }
  return inColumn.sort((a, b) => {
    if (!a.dueDate || !b.dueDate) return Number(!a.dueDate) - Number(!b.dueDate);
    return a.dueDate.localeCompare(b.dueDate);
  });
}

export function dueLine(task: SecretaryTask, now: Date): { text: string; overdue: boolean } {
  if (task.status === 'done') {
    const finished = task.completedAt ? formatMonthDay(new Date(task.completedAt)) : '';
    return { text: finished ? `Finished ${finished}` : 'Finished', overdue: false };
  }
  const due = task.dueDate ? parseDateOnly(task.dueDate) : null;
  if (!due) return { text: 'No due date', overdue: false };
  const overdue = getUrgency(due, now) === 'overdue';
  const label = formatMonthDay(due);
  return { text: overdue ? `Overdue. Due ${label}` : `Due ${label}`, overdue };
}
