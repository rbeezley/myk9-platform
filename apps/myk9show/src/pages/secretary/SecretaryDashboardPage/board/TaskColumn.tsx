import { useDroppable } from '@dnd-kit/core';
import { cn } from '@/lib/utils';
import type { SecretaryTask } from '../types';
import { TaskCard, type TaskCardActions } from './TaskCard';
import type { TaskStatus } from './boardModel';

interface TaskColumnProps {
  status: TaskStatus;
  label: string;
  tasks: SecretaryTask[];
  card: TaskCardActions;
  footer?: React.ReactNode;
}

export function TaskColumn({ status, label, tasks, card, footer }: TaskColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: status });

  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-lg bg-muted/40 p-2',
        isOver && 'ring-2 ring-primary'
      )}
    >
      {!card.isPhone && (
        <h3 className="px-1 text-sm font-semibold text-foreground">
          {label} <span className="font-normal text-muted-foreground">{tasks.length}</span>
        </h3>
      )}
      {tasks.length === 0 ? (
        <p className="px-1 py-3 text-center text-sm text-muted-foreground">Nothing here.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {tasks.map(task => (
            <TaskCard key={task.id} task={task} {...card} />
          ))}
        </ul>
      )}
      {footer}
    </section>
  );
}
