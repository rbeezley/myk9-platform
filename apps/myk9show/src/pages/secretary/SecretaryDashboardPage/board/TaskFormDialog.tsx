import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { TaskClub, TaskPerson } from '@/hooks/queries/useTaskAssignees';
import type { CreateTaskInput, SecretaryTask } from '../types';
import { NO_SHOW } from './boardModel';

export interface TaskShow {
  id: string;
  name: string;
  clubId: string;
}

interface TaskFormDialogProps {
  /** Null when adding. */
  task: SecretaryTask | null;
  shows: TaskShow[];
  clubs: TaskClub[];
  people: TaskPerson[];
  /** Preselected show for a new task (the board's show filter). */
  initialShowId: string | null;
  pending: boolean;
  onSave: (values: CreateTaskInput) => void;
  /** Editing only. */
  onDelete?: (() => void) | undefined;
  onClose: () => void;
}

const FIELD = 'min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm';

export function TaskFormDialog({
  task,
  shows,
  clubs,
  people,
  initialShowId,
  pending,
  onSave,
  onDelete,
  onClose,
}: TaskFormDialogProps) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [showId, setShowId] = useState(task ? task.showId : initialShowId);
  const [pickedClubId, setPickedClubId] = useState(task?.clubId ?? clubs[0]?.id ?? '');
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId ?? '');
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '');

  // A task belongs to its show's club; only a task with no show has a club to choose.
  const show = shows.find(s => s.id === showId);
  const clubId = show?.clubId ?? (showId && task ? task.clubId : pickedClubId || clubs[0]?.id);
  const clubPeople = people.filter(p => p.clubId === clubId);
  // Someone who has left the team stays selected until the club changes.
  const departed =
    assigneeId !== '' &&
    !clubPeople.some(p => p.id === assigneeId) &&
    assigneeId === task?.assigneeId &&
    clubId === task.clubId;
  const assignee = departed || clubPeople.some(p => p.id === assigneeId) ? assigneeId : '';
  const canSave = title.trim() !== '' && Boolean(clubId) && !pending;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSave || !clubId) return;
    onSave({
      title: title.trim(),
      showId,
      clubId,
      assigneeId: assignee || null,
      dueDate: dueDate || null,
    });
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{task ? 'Edit task' : 'Add a task'}</DialogTitle>
          <DialogDescription>
            Everyone who manages the club can see and change its tasks.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Task
            <input
              autoFocus
              value={title}
              onChange={e => setTitle(e.target.value)}
              className={FIELD}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Show
            <select
              value={showId ?? NO_SHOW}
              onChange={e => setShowId(e.target.value === NO_SHOW ? null : e.target.value)}
              className={FIELD}
            >
              <option value={NO_SHOW}>No show</option>
              {showId && !show && <option value={showId}>Another show</option>}
              {shows.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {!showId && clubs.length > 1 && (
            <label className="flex flex-col gap-1 text-sm font-medium">
              Club
              <select
                value={clubId}
                onChange={e => setPickedClubId(e.target.value)}
                className={FIELD}
              >
                {clubs.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm font-medium">
            Assigned to
            <select
              value={assignee}
              onChange={e => setAssigneeId(e.target.value)}
              className={FIELD}
            >
              <option value="">Nobody yet</option>
              {departed && <option value={assigneeId}>Someone no longer on this team</option>}
              {clubPeople.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Due date
            <input
              type="date"
              value={dueDate}
              onChange={e => setDueDate(e.target.value)}
              className={FIELD}
            />
          </label>
          <DialogFooter className="gap-2">
            {/* INTENT: far left, apart from Save, as trials and classes have it. */}
            {onDelete && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11 gap-2 border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive sm:mr-auto"
                onClick={onDelete}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Delete task
              </Button>
            )}
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="min-h-11" disabled={!canSave}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
