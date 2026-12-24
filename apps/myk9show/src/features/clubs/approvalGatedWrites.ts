/**
 * MYK9-3435: two writes a club waiting for approval cannot make. Each screen asks the server
 * the same question its write asks, so a role on one approved club does not offer what
 * another role would be refused.
 *
 * True for a viewer who never waits (not a secretary or club admin, or a site admin): their
 * own role checks decide. For the rest it is the server's last answer: nothing is offered
 * before a first yes, and a recheck that fails or cannot run keeps it, so an open form and
 * what was typed in it stay. These answers only shape the screen; the server refuses the
 * write itself.
 */
import { useQuery } from '@tanstack/react-query';
import { useAuthContext } from '@/hooks/useAuthContext';
import { supabase } from '@/lib/supabase';
import { mayWaitForDirectory } from './directoryWaitsForApproval';

async function ask(call: PromiseLike<{ data: boolean | null; error: unknown }>): Promise<boolean> {
  const { data, error } = await call;
  if (error) throw error;
  return data === true;
}

/** `replace_judge_qualifications` and the table's policies: `has_role('secretary')`. */
const judgeQualifications = () => ask(supabase.rpc('has_role', { role_name: 'secretary' }));

/** The `clubs_insert` policy: `is_trial_secretary() OR is_club_admin()`. */
const addClub = async () => {
  const answers = await Promise.all([
    ask(supabase.rpc('is_trial_secretary')),
    ask(supabase.rpc('is_club_admin')),
  ]);
  return answers.some(Boolean);
};

function useServerAllows(write: string, question: () => Promise<boolean>): boolean {
  const { userWithRoles } = useAuthContext();
  const enabled = mayWaitForDirectory(userWithRoles?.roles);
  const { data } = useQuery({
    queryKey: ['approval-gated-write', write, userWithRoles?.id ?? null],
    queryFn: question,
    enabled,
    retry: false,
    // Always ask again: approval can arrive, or be revoked, while the app is open.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
  return !enabled || data === true;
}

export function useMayWriteJudgeQualifications(): boolean {
  return useServerAllows('judge-qualifications', judgeQualifications);
}

export function useMayAddClub(): boolean {
  return useServerAllows('add-club', addClub);
}
