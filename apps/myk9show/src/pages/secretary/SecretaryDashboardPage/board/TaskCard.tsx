import { useDraggable } from '@dnd-kit/core';
import { GripVertical, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { SecretaryTask } from '../types';
import { dueLine, type TaskStatus } from './boardModel';
import { TaskMoveMenu } from './TaskMoveMenu';

export interface TaskCardActions {
  isPhone: boolean;
  showName: (showId: string | null) => string;
  assigneeName: (task: SecretaryTask) => string;
  onEdit: (task: SecretaryTask) => void;
  onMove: (id: string, status: TaskStatus) => void;
  onDelete: (id: string) => void;
}

export function TaskCard({ task, ...actions }: TaskCardActions & { task: SecretaryTask }) {
  const { isPhone, showName, assigneeName, onEdit, onMove, onDelete } = actions;
  const { listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    disabled: isPhone,
  });
  const due = dueLine(task, new Date());

  return (
    <li
      ref={setNodeRef}
      data-testid="task-card"
      className={cn(
        'rounded-lg border border-border bg-card p-3',
        isDragging && 'relative z-10 shadow-lg'
      )}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
    >
      <div className="flex items-start gap-2">
        {!isPhone && (
          // Mouse and touch only: the Move button is the keyboard route.
          <span
            {...listeners}
            data-testid="task-grip"
            aria-hidden="true"
            className="-ml-1 flex h-11 w-6 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground"
          >
            <GripVertical className="h-4 w-4" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-medium text-foreground">{task.title}</p>
          <p className="mt-1">
            <span className="inline-block rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {showName(task.showId)}
            </span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Assigned to: {assigneeName(task)}</p>
          <p
            className={cn(
              'mt-0.5 text-xs',
              due.overdue ? 'font-medium text-destructive' : 'text-muted-foreground'
            )}
          >
            {due.text}
          </p>
        </div>
      </div>
      <div className="mt-2 flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          className="min-h-11 gap-2"
          aria-label={`Edit "${task.title}"`}
          onClick={() => onEdit(task)}
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
          Edit
        </Button>
        <TaskMoveMenu task={task} isPhone={isPhone} onMove={onMove} onDelete={onDelete} />
      </div>
    </li>
  );
}
