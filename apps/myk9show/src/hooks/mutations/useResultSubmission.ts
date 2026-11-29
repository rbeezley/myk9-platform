/**
 * useResultSubmission — React Query mutation and query hooks for the
 * result_submissions table.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

// Submission status. `sent` = emailed from the app via the send-results edge
// function; `submitted` = the secretary filed results through the org's portal
// (or another method) and is recording it here — no email is sent and the XML
// payload may be absent. Both mean "results are in to the org" for readiness
// rollups. The DB column is a bare TEXT with no CHECK constraint (migration
// 126), so this union is the only contract — keep it the source of truth.
export type ResultSubmissionStatus = 'pending' | 'sent' | 'submitted' | 'failed';

export interface ResultSubmissionInsert {
  show_id: string;
  trial_id?: string | null;
  organization: string;
  sport_type: string;
  xml_payload?: string | null;
  status?: ResultSubmissionStatus;
}

export interface ResultSubmissionRow {
  id: string;
  show_id: string;
  trial_id: string | null;
  organization: string;
  sport_type: string;
  submitted_at: string;
  submitted_by: string | null;
  xml_payload: string | null;
  status: ResultSubmissionStatus;
  /**
   * Set when a "Mark as submitted" record was undone (MYK9-2432), with who (`people.id`) and why.
   * The row stays in the history, but the results are NOT in: every readiness reader skips it
   * through `isWithdrawnSubmission`.
   */
  withdrawn_at: string | null;
  withdrawn_by: string | null;
  withdrawn_reason: string | null;
}

// ---------------------------------------------------------------------------
// Query keys
// ---------------------------------------------------------------------------

export const resultSubmissionKeys = {
  byShow: (showId: string) => ['result_submissions', 'show', showId] as const,
};

// ---------------------------------------------------------------------------
// Mutation — insert a new submission record
// ---------------------------------------------------------------------------

async function insertSubmission(input: ResultSubmissionInsert): Promise<ResultSubmissionRow> {
  const { data, error } = await supabase.from('result_submissions').insert(input).select().single();

  if (error) throw new Error(`Failed to record submission: ${error.message}`);
  return data as ResultSubmissionRow;
}

export function useResultSubmission(showId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: insertSubmission,
    // The caller awaits this immediately after the results email has already
    // reached the registry, so it must SETTLE rather than park. With the
    // default 'online' networkMode an offline mutation pauses indefinitely and
    // the send button stayed on "Sending..." forever after a successful send.
    // 'always' lets the write fail fast, which the caller reports as "sent, but
    // we couldn't log it" -- a true statement it can act on.
    networkMode: 'always',
    onSuccess: () => {
      if (showId) {
        queryClient.invalidateQueries({ queryKey: resultSubmissionKeys.byShow(showId) });
      }
    },
  });
}

// ---------------------------------------------------------------------------
// Mutation — undo a "Mark as submitted" record, keeping it with a reason
// ---------------------------------------------------------------------------

export interface WithdrawSubmissionInput {
  submissionId: string;
  reason: string;
}

/** SQLSTATEs `withdraw_result_submission` raises with a plain-language message. */
const WITHDRAW_REFUSAL_CODES = new Set(['42501', '22023', '55000']);

async function withdrawSubmission(input: WithdrawSubmissionInput): Promise<void> {
  // Online-only RPC: the server checks the caller may record submissions for the show, refuses a
  // blank reason, and records who and when (`withdraw_result_submission`).
  const { error } = await supabase.rpc('withdraw_result_submission', {
    p_submission_id: input.submissionId,
    p_reason: input.reason,
  });
  if (error) {
    // The function's own refusals are written for the secretary; anything else (offline, a
    // timeout) is not, so it gets a plain sentence instead.
    throw new Error(
      WITHDRAW_REFUSAL_CODES.has(error.code ?? '')
        ? error.message
        : 'Check your connection and try again.'
    );
  }
}

export function useWithdrawResultSubmission(showId?: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: withdrawSubmission,
    // Offline, a paused mutation would leave the dialog on "Undoing..." forever; fail fast so the
    // dialog can say the record could not be undone.
    networkMode: 'always',
    onSuccess: () => {
      if (showId) {
        void queryClient.invalidateQueries({ queryKey: resultSubmissionKeys.byShow(showId) });
      }
    },
  });
}

// ---------------------------------------------------------------------------
// Query — fetch submission history for a show
// ---------------------------------------------------------------------------

async function fetchSubmissions(showId: string): Promise<ResultSubmissionRow[]> {
  const { data, error } = await supabase
    .from('result_submissions')
    .select('*')
    .eq('show_id', showId)
    .order('submitted_at', { ascending: false });

  if (error) throw new Error(`Failed to load submissions: ${error.message}`);
  return (data ?? []) as ResultSubmissionRow[];
}

export function useResultSubmissions(showId: string) {
  return useQuery({
    queryKey: resultSubmissionKeys.byShow(showId),
    queryFn: () => fetchSubmissions(showId),
    enabled: Boolean(showId),
  });
}
