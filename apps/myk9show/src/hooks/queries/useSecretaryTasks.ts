import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/services/database/supabaseClient';
import { useAuthContext } from '@/hooks/useAuthContext';
import type { Tables, TablesInsert, TablesUpdate } from '@/types/supabase';
import type {
  SecretaryTask,
  CreateTaskInput,
  UpdateTaskInput,
} from '@/pages/secretary/SecretaryDashboardPage/types';
import { fetchAllPages } from '@/features/lifecycle-emails/pagedRead';
import { TASK_COPY } from '@/features/show-workbench/taskErrorCopy';
import { DELETE_TOAST_MS } from '@/features/delete/deleteUndoToast';
import { showUndoToast } from '@/lib/undoToast';

const TASKS_KEY = 'secretary-tasks';

function toTask(row: Tables<'secretary_tasks'>): SecretaryTask {
  const task: SecretaryTask = {
    id: row.id,
    clubId: row.club_id,
    showId: row.show_id,
    title: row.title,
    status: row.status as SecretaryTask['status'],
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (row.description != null) task.description = row.description;
  if (row.priority != null) task.priority = row.priority as NonNullable<SecretaryTask['priority']>;
  if (row.due_date != null) task.dueDate = row.due_date;
  if (row.assignee_id != null) task.assigneeId = row.assignee_id;
  if (row.completed_at != null) task.completedAt = row.completed_at;
  return task;
}

export function useSecretaryTasks(showIdFilter?: string) {
  return useQuery({
    queryKey: [TASKS_KEY, showIdFilter ?? 'all'],
    queryFn: async () => {
      // Paged: the board reads every task, and one request stops at 1,000 rows without saying so.
      const { data, error } = await fetchAllPages<Tables<'secretary_tasks'>>(() => {
        const query = supabase.from('secretary_tasks').select('*');
        return showIdFilter && showIdFilter !== 'all' ? query.eq('show_id', showIdFilter) : query;
      });
      if (error) throw error;
      return (data ?? []).map(toTask);
    },
  });
}

export function useCreateTask() {
  const qc = useQueryClient();
  const { userWithRoles } = useAuthContext();
  const personId = userWithRoles?.databaseUserId;
  return useMutation({
    mutationFn: async (input: CreateTaskInput) => {
      if (!personId) throw new Error('Not authenticated');
      const payload: TablesInsert<'secretary_tasks'> = {
        club_id: input.clubId,
        show_id: input.showId ?? null,
        title: input.title,
        priority: input.priority ?? null,
        due_date: input.dueDate ?? null,
        assignee_id: input.assigneeId ?? null,
        created_by: personId,
      };
      const { data, error } = await supabase
        .from('secretary_tasks')
        .insert(payload)
        .select()
        .single();
      if (error) throw error;
      return toTask(data);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [TASKS_KEY] }),
  });
}

export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      clubId,
      update,
    }: {
      id: string;
      /**
       * The task's club as the user saw it. Every save is refused if the task
       * has since moved, or can no longer be reached.
       */
      clubId: string;
      update: UpdateTaskInput;
    }) => {
      const payload: TablesUpdate<'secretary_tasks'> = {};
      if (update.title !== undefined) payload.title = update.title;
      if (update.status !== undefined) payload.status = update.status;
      if (update.priority !== undefined) payload.priority = update.priority;
      if (update.dueDate !== undefined) payload.due_date = update.dueDate;
      if (update.assigneeId !== undefined) payload.assignee_id = update.assigneeId;
      if (update.showId !== undefined) payload.show_id = update.showId;
      if (update.clubId !== undefined) payload.club_id = update.clubId;
      const { data, error } = await supabase
        .from('secretary_tasks')
        .update(payload)
        .eq('id', id)
        .eq('club_id', clubId)
        .select('id');
      if (error) throw error;
      // PostgREST calls an update that matched nothing a success.
      if (data.length === 0) throw new Error('This task has moved or is no longer available');
    },
    onMutate: async ({ id, update }) => {
      await qc.cancelQueries({ queryKey: [TASKS_KEY] });
      const previous = qc.getQueriesData<SecretaryTask[]>({ queryKey: [TASKS_KEY] });
      qc.setQueriesData<SecretaryTask[]>({ queryKey: [TASKS_KEY] }, (old = []) =>
        old.map(t =>
          t.id === id
            ? {
                ...t,
                ...(update.title !== undefined && { title: update.title }),
                ...(update.status !== undefined && {
                  status: update.status,
                  // Mirrors the database trigger until the refetch lands.
                  completedAt: update.status === 'done' ? new Date().toISOString() : null,
                }),
                ...(update.priority !== undefined && { priority: update.priority }),
                ...(update.dueDate !== undefined && { dueDate: update.dueDate }),
                ...(update.assigneeId !== undefined && { assigneeId: update.assigneeId }),
                ...(update.showId !== undefined && { showId: update.showId }),
                ...(update.clubId !== undefined && { clubId: update.clubId }),
              }
            : t
        )
      );
      return { previous };
    },
    // Here, not on `mutate`: per-call callbacks are dropped by a second tick or
    // by closing the list, and the box would un-tick with nothing said.
    onError: (_err, _vars, context) => {
      toast.error(TASK_COPY.updateFailed);
      if (context?.previous) {
        context.previous.forEach(([key, data]) => qc.setQueryData(key, data));
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: [TASKS_KEY] }),
  });
}

/**
 * INTENT: a task deleted by mistake comes straight back (MYK9-3707). The delete is
 * a real one, so Undo writes the very row the database returned, same id and all.
 * A finished task is stamped as finished again by the database.
 */
export function useDeleteTask() {
  const qc = useQueryClient();

  async function restore(row: Tables<'secretary_tasks'>) {
    const { error } = await supabase.from('secretary_tasks').insert(row);
    // 23505: it is already back.
    if (error && error.code !== '23505') {
      toast.error(TASK_COPY.restoreFailed(row.title), {
        duration: DELETE_TOAST_MS,
        action: { label: 'Try again', onClick: () => void restore(row) },
      });
      return;
    }
    await qc.invalidateQueries({ queryKey: [TASKS_KEY] });
  }

  return useMutation({
    // `clubId` as the user saw it: a task since moved to another club is left alone.
    mutationFn: async ({ id, clubId }: { id: string; clubId: string }) => {
      const { data, error } = await supabase
        .from('secretary_tasks')
        .delete()
        .eq('id', id)
        .eq('club_id', clubId)
        .select();
      if (error) throw error;
      return data?.[0] ?? null;
    },
    onMutate: async ({ id }) => {
      await qc.cancelQueries({ queryKey: [TASKS_KEY] });
      const previous = qc.getQueriesData<SecretaryTask[]>({ queryKey: [TASKS_KEY] });
      qc.setQueriesData<SecretaryTask[]>({ queryKey: [TASKS_KEY] }, (old = []) =>
        old.filter(t => t.id !== id)
      );
      return { previous };
    },
    // Here, not on `mutate`, so both still run if the list has closed.
    onSuccess: row => {
      // PostgREST calls a delete that matched nothing a success.
      if (!row) {
        toast.error(TASK_COPY.deleteGone);
        return;
      }
      showUndoToast({
        message: `Deleted "${row.title}"`,
        duration: DELETE_TOAST_MS,
        onUndo: () => void restore(row),
      });
    },
    onError: (_err, _vars, context) => {
      toast.error(TASK_COPY.deleteFailed);
      if (context?.previous) {
        context.previous.forEach(([key, data]) => qc.setQueryData(key, data));
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: [TASKS_KEY] }),
  });
}
