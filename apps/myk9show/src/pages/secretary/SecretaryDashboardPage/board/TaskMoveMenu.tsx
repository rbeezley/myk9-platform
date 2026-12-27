import { useState } from 'react';
import { ArrowRight, Trash2 } from 'lucide-react';
import { RowActionMenu } from '@/components/ui/RowActionMenu';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import type { SecretaryTask } from '../types';
import { COLUMNS, type TaskStatus } from './boardModel';

interface TaskMoveMenuProps {
  task: SecretaryTask;
  isPhone: boolean;
  onMove: (id: string, status: TaskStatus) => void;
  onDelete: (id: string) => void;
}

/** A menu beside the card on a computer, a bottom sheet with large buttons on a phone. */
export function TaskMoveMenu({ task, isPhone, onMove, onDelete }: TaskMoveMenuProps) {
  const [open, setOpen] = useState(false);
  const targets = COLUMNS.filter(column => column.status !== task.status);

  if (!isPhone) {
    return (
      <RowActionMenu
        triggerLabel="Move"
        triggerClassName="border border-border"
        actions={[
          ...targets.map(column => ({
            id: column.status,
            label: `Move to ${column.label}`,
            icon: <ArrowRight className="h-4 w-4" aria-hidden="true" />,
            onSelect: () => onMove(task.id, column.status),
          })),
          {
            id: 'delete',
            label: 'Delete',
            icon: <Trash2 className="h-4 w-4" aria-hidden="true" />,
            variant: 'destructive' as const,
            onSelect: () => onDelete(task.id),
          },
        ]}
      />
    );
  }

  return (
    <>
      <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(true)}>
        Move
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom">
          <SheetHeader>
            <SheetTitle>{task.title}</SheetTitle>
            <SheetDescription>Move this task or delete it.</SheetDescription>
          </SheetHeader>
          <div className="mt-4 flex flex-col gap-2">
            {targets.map(column => (
              <Button
                key={column.status}
                type="button"
                className="min-h-12"
                onClick={() => {
                  setOpen(false);
                  onMove(task.id, column.status);
                }}
              >
                Move to {column.label}
              </Button>
            ))}
            <Button
              type="button"
              variant="outline"
              className="min-h-12 text-destructive"
              onClick={() => {
                setOpen(false);
                onDelete(task.id);
              }}
            >
              Delete
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="min-h-12"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
