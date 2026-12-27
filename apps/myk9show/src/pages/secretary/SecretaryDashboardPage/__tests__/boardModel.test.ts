import { describe, it, expect } from 'vitest';
import {
  ALL_SHOWS,
  NO_SHOW,
  changedFields,
  columnTasks,
  dueLine,
  filterTasks,
  isOldCompleted,
} from '../board/boardModel';
import type { SecretaryTask } from '../types';

function task(id: string, over: Partial<SecretaryTask> = {}): SecretaryTask {
  return {
    id,
    clubId: 'club-1',
    showId: null,
    title: id,
    status: 'todo',
    createdBy: 'me',
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
    ...over,
  };
}

const ids = (tasks: SecretaryTask[]) => tasks.map(t => t.id);

describe('filterTasks', () => {
  const tasks = [
    task('Call vet', { showId: 's1' }),
    task('Order ribbons', { showId: 's2' }),
    task('Dues'),
  ];

  it('narrows by show, by no show, and by title', () => {
    expect(ids(filterTasks(tasks, 's1', ''))).toEqual(['Call vet']);
    expect(ids(filterTasks(tasks, NO_SHOW, ''))).toEqual(['Dues']);
    expect(ids(filterTasks(tasks, ALL_SHOWS, ' RIBB '))).toEqual(['Order ribbons']);
  });
});

describe('isOldCompleted', () => {
  const now = new Date('2027-01-20T12:00:00Z');

  it('is true only for a task finished more than 14 days ago', () => {
    const done = (completedAt: string) => task('a', { status: 'done', completedAt });
    expect(isOldCompleted(done('2027-01-05T12:00:00Z'), now)).toBe(true);
    expect(isOldCompleted(done('2027-01-07T12:00:00Z'), now)).toBe(false);
    expect(isOldCompleted(task('b', { completedAt: '2026-01-01T00:00:00Z' }), now)).toBe(false);
  });
});

describe('columnTasks', () => {
  it('orders open tasks by due date with undated last', () => {
    const tasks = [
      task('none'),
      task('later', { dueDate: '2027-03-01' }),
      task('soon', { dueDate: '2027-02-01' }),
    ];
    expect(ids(columnTasks(tasks, 'todo'))).toEqual(['soon', 'later', 'none']);
  });

  it('orders completed tasks newest first', () => {
    const tasks = [
      task('old', { status: 'done', completedAt: '2027-01-01T00:00:00Z' }),
      task('new', { status: 'done', completedAt: '2027-01-09T00:00:00Z' }),
    ];
    expect(ids(columnTasks(tasks, 'done'))).toEqual(['new', 'old']);
  });
});

describe('dueLine', () => {
  const now = new Date(2027, 0, 20, 10);

  it('says overdue only for an open task past its date', () => {
    expect(dueLine(task('a', { dueDate: '2027-01-19' }), now)).toEqual({
      text: 'Overdue. Due Jan 19',
      overdue: true,
    });
    expect(dueLine(task('b'), now).text).toBe('No due date');
    expect(
      dueLine(
        task('c', { status: 'done', dueDate: '2027-01-01', completedAt: '2027-01-02T18:00:00Z' }),
        now
      )
    ).toEqual({ text: 'Finished Jan 2', overdue: false });
  });
});

describe('changedFields', () => {
  const before = task('a', { showId: 's1', assigneeId: 'me', dueDate: '2027-02-01' });
  const same = {
    title: 'a',
    showId: 's1',
    clubId: 'club-1',
    assigneeId: 'me',
    dueDate: '2027-02-01',
  };

  it('sends only what was edited', () => {
    expect(changedFields(before, same)).toEqual({});
    expect(changedFields(before, { ...same, title: 'b' })).toEqual({ title: 'b' });
    expect(changedFields(before, { ...same, showId: null })).toEqual({ showId: null });
  });

  it('sends show and assignee along with a new club', () => {
    expect(changedFields(before, { ...same, showId: 's2', clubId: 'club-2' })).toEqual({
      showId: 's2',
      clubId: 'club-2',
      assigneeId: 'me',
    });
  });
});
