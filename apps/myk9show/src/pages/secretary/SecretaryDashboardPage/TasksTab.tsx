import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import {
  useSecretaryTasks,
  useCreateTask,
  useUpdateTask,
  useDeleteTask,
} from '@/hooks/queries/useSecretaryTasks';
import { useTaskAssignees, type TaskClub } from '@/hooks/queries/useTaskAssignees';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ListFilterBar, ListResultLine } from '@/components/list-toolkit';
import { TASK_COPY } from '@/features/show-workbench/taskErrorCopy';
import type { CreateTaskInput, SecretaryTask } from './types';
import {
  ALL_SHOWS,
  NO_SHOW,
  changedFields,
  filterTasks,
  isOldCompleted,
  type TaskStatus,
} from './board/boardModel';
import { TaskBoard } from './board/TaskBoard';
import { TaskFormDialog, type TaskShow } from './board/TaskFormDialog';

// Reserve vertical space while the tasks query is in flight so deferred-load
// shifts don't push the rest of the page down.
// INTENT: prevent CLS on /secretary/dashboard — see PR "perf(shows): reserve
// layout space for deferred panels (CLS)".
export const TASKS_TAB_RESERVED_MIN_HEIGHT_PX = 280;

interface TasksTabProps {
  shows: Array<TaskShow & { clubName?: string }>;
  /** Clubs the person may manage; the server narrows these to the ones they do. */
  clubIds: string[];
}

export function TasksTab({ shows, clubIds }: TasksTabProps) {
  const [showFilter, setShowFilter] = useState<string>(ALL_SHOWS);
  const [search, setSearch] = useState('');
  const [showOld, setShowOld] = useState(false);
  // `null` closed, `'new'` adding, otherwise the task being edited.
  const [editing, setEditing] = useState<SecretaryTask | 'new' | null>(null);
  const isPhone = useMediaQuery('(max-width: 767px)');
  const { userWithRoles } = useAuthContext();
  const myPersonId = userWithRoles?.databaseUserId;

  const { data: tasks = [], isLoading, isError, refetch } = useSecretaryTasks();
  const { data: team } = useTaskAssignees(clubIds);
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();

  // Without the team list (offline, or it failed) a task can still go to a show's club.
  const clubs = useMemo<TaskClub[]>(() => {
    if (team) return team.clubs;
    const byId = new Map(shows.map(s => [s.clubId, { id: s.clubId, name: s.clubName ?? 'Club' }]));
    return [...byId.values()];
  }, [team, shows]);
  const people = team?.people ?? [];

  const matching = filterTasks(tasks, showFilter, search);
  const now = new Date();
  const recent = matching.filter(t => !isOldCompleted(t, now));
  const searching = search.trim() !== '';
  // A search looks through everything, however old.
  const visible = showOld || searching ? matching : recent;

  const canAdd = clubs.length > 0;

  function showName(showId: string | null): string {
    if (!showId) return 'No show';
    return shows.find(s => s.id === showId)?.name ?? 'Another show';
  }

  function assigneeName(task: SecretaryTask): string {
    if (!task.assigneeId) return 'Nobody yet';
    // Staff of this task's club: someone may have left it and still serve another.
    const person = people.find(p => p.id === task.assigneeId && p.clubId === task.clubId);
    const you = task.assigneeId === myPersonId ? ' (you)' : '';
    if (person) return `${person.name}${you}`;
    if (you) return 'You';
    return team ? 'Someone no longer on this team' : 'Someone';
  }

  function move(id: string, status: TaskStatus) {
    updateTask.mutate({ id, update: { status } });
  }

  function remove(id: string) {
    deleteTask.mutate(id, { onError: () => toast.error(TASK_COPY.deleteFailed) });
  }

  function save(values: CreateTaskInput) {
    if (editing === 'new') {
      createTask.mutate(values, {
        onSuccess: () => setEditing(null),
        onError: () => toast.error(TASK_COPY.addKeptFailed),
      });
    } else if (editing) {
      const update = changedFields(editing, values);
      // A show or assignee was picked for the club on screen; refuse it if the task has left.
      const scoped = 'showId' in update || 'assigneeId' in update;
      if (Object.keys(update).length > 0) {
        updateTask.mutate({
          id: editing.id,
          update,
          ...(scoped && { expectedClubId: editing.clubId }),
        });
      }
      setEditing(null);
    }
  }

  return (
    <>
      <div className="mb-3 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ListFilterBar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search tasks"
            fields={[
              {
                kind: 'options',
                key: 'show',
                label: 'Show',
                allLabel: 'All shows',
                value: showFilter === ALL_SHOWS ? null : showFilter,
                options: [
                  ...shows.map(s => ({ value: s.id, label: s.name })),
                  { value: NO_SHOW, label: 'No show' },
                ],
                onChange: value => setShowFilter(value ?? ALL_SHOWS),
              },
            ]}
          />
          {canAdd && (
            <Button type="button" className="min-h-11 gap-2" onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add task
            </Button>
          )}
        </div>
        <ListResultLine
          ready={!isLoading && !isError}
          shown={visible.length}
          total={tasks.length}
          noun={['task', 'tasks']}
          filtered={searching || showFilter !== ALL_SHOWS || visible.length < matching.length}
          onShowAll={() => {
            setSearch('');
            setShowFilter(ALL_SHOWS);
            setShowOld(true);
          }}
        />
      </div>

      {isError ? (
        <div className="flex items-center justify-between rounded border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
          <span className="text-destructive">{TASK_COPY.loadMineFailed}</span>
          <button
            type="button"
            onClick={() => refetch()}
            className="min-h-11 font-medium text-destructive underline hover:opacity-80"
          >
            Try again
          </button>
        </div>
      ) : isLoading ? (
        <div
          data-testid="tasks-tab-skeleton"
          className="flex flex-col gap-2"
          style={{ minHeight: `${TASKS_TAB_RESERVED_MIN_HEIGHT_PX}px` }}
          // role="status" permits `aria-label` here — a bare <div> is `generic`,
          // which forbids naming attrs (axe `aria-prohibited-attr`) — and is the
          // right semantics for a loading region (implicit aria-live="polite").
          role="status"
          aria-busy="true"
          aria-label="Loading tasks"
        >
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : (
        <TaskBoard
          tasks={visible}
          oldCount={searching ? 0 : matching.length - recent.length}
          showOld={showOld}
          onToggleOld={() => setShowOld(v => !v)}
          onAdd={canAdd ? () => setEditing('new') : null}
          card={{
            isPhone,
            showName,
            assigneeName,
            onEdit: setEditing,
            onMove: move,
            onDelete: remove,
          }}
        />
      )}

      {editing && (
        <TaskFormDialog
          task={editing === 'new' ? null : editing}
          shows={shows}
          clubs={clubs}
          people={people}
          initialShowId={showFilter === ALL_SHOWS || showFilter === NO_SHOW ? null : showFilter}
          pending={createTask.isPending}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
