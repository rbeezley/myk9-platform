import { useState } from 'react';
import { DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { SecretaryTask } from '../types';
import type { TaskCardActions } from './TaskCard';
import { TaskColumn } from './TaskColumn';
import { COLUMNS, COMPLETED_VISIBLE_DAYS, columnTasks, type TaskStatus } from './boardModel';

interface TaskBoardProps {
  /** Already filtered by show and search. */
  tasks: SecretaryTask[];
  /** Completed tasks folded away for age. */
  oldCount: number;
  showOld: boolean;
  onToggleOld: () => void;
  onAdd: (() => void) | null;
  card: TaskCardActions;
}

export function TaskBoard({ tasks, oldCount, showOld, onToggleOld, onAdd, card }: TaskBoardProps) {
  const [phoneColumn, setPhoneColumn] = useState<TaskStatus>('todo');
  // The distance keeps a plain click on the grip from starting a drag.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!over) return;
    const status = over.id as TaskStatus;
    const task = tasks.find(t => t.id === active.id);
    if (task && task.status !== status) card.onMove(task.id, status);
  }

  const columns = card.isPhone ? COLUMNS.filter(c => c.status === phoneColumn) : COLUMNS;

  return (
    <>
      {card.isPhone ? (
        <div role="tablist" aria-label="Task columns" className="mb-2 grid grid-cols-3 gap-1">
          {COLUMNS.map(column => (
            <button
              key={column.status}
              type="button"
              role="tab"
              aria-selected={phoneColumn === column.status}
              onClick={() => setPhoneColumn(column.status)}
              className={cn(
                'min-h-11 rounded-md border px-1 text-sm font-medium',
                phoneColumn === column.status
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border text-foreground'
              )}
            >
              {column.label} {columnTasks(tasks, column.status).length}
            </button>
          ))}
        </div>
      ) : (
        <p className="mb-2 text-xs text-muted-foreground">
          Drag a card to another column, or press Move. Both do the same thing.
        </p>
      )}
      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <div className={cn('grid gap-3', !card.isPhone && 'grid-cols-3 items-start')}>
          {columns.map(column => (
            <TaskColumn
              key={column.status}
              status={column.status}
              label={column.label}
              tasks={columnTasks(tasks, column.status)}
              card={card}
              footer={
                column.status === 'todo' && onAdd ? (
                  <Button type="button" variant="outline" className="min-h-11" onClick={onAdd}>
                    Add a task
                  </Button>
                ) : column.status === 'done' && oldCount > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-auto min-h-11 whitespace-normal"
                    onClick={onToggleOld}
                  >
                    {showOld
                      ? `Hide tasks finished more than ${COMPLETED_VISIBLE_DAYS} days ago`
                      : `Show tasks finished more than ${COMPLETED_VISIBLE_DAYS} days ago (${oldCount})`}
                  </Button>
                ) : null
              }
            />
          ))}
        </div>
      </DndContext>
    </>
  );
}
