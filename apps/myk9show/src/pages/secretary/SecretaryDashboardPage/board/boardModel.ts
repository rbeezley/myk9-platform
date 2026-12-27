import { subDays } from 'date-fns';
import { formatMonthDay } from '@/lib/format/dates';
import { getUrgency, parseDateOnly } from '../taskDates';
import type { CreateTaskInput, SecretaryTask, UpdateTaskInput } from '../types';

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

/**
 * What an edit actually changed. A field left alone is not sent, so saving a
 * new title cannot undo what someone else changed meanwhile. A new club brings
 * its show and assignee with it: neither means anything in the old one.
 */
export function changedFields(task: SecretaryTask, values: CreateTaskInput): UpdateTaskInput {
  const changes: UpdateTaskInput = {};
  const clubChanged = values.clubId !== task.clubId;
  if (values.title !== task.title) changes.title = values.title;
  if ((values.dueDate ?? null) !== (task.dueDate ?? null)) changes.dueDate = values.dueDate ?? null;
  if (clubChanged || values.showId !== task.showId) changes.showId = values.showId;
  if (clubChanged) changes.clubId = values.clubId;
  if (clubChanged || (values.assigneeId ?? null) !== (task.assigneeId ?? null)) {
    changes.assigneeId = values.assigneeId ?? null;
  }
  return changes;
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
