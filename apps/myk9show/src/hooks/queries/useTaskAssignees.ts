import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';

export interface TaskClub {
  id: string;
  name: string;
}

export interface TaskPerson {
  clubId: string;
  id: string;
  name: string;
}

/**
 * The clubs whose tasks the signed-in person manages, and who in each can be
 * given a task. An RPC because a secretary cannot read other people's roles.
 */
export function useTaskAssignees(clubIds: string[]) {
  return useQuery({
    queryKey: ['task-assignees', clubIds],
    enabled: clubIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('list_task_assignees', { p_club_ids: clubIds });
      if (error) throw error;
      const clubs = new Map<string, TaskClub>();
      const people: TaskPerson[] = [];
      for (const row of data ?? []) {
        clubs.set(row.club_id, { id: row.club_id, name: row.club_name });
        // A club with no active staff still returns its name, with no person.
        if (row.person_id) {
          people.push({ clubId: row.club_id, id: row.person_id, name: row.person_name });
        }
      }
      return { clubs: [...clubs.values()], people };
    },
  });
}
