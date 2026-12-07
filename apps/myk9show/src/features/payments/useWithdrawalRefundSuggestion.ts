/**
 * Computes the SUGGESTED voluntary-withdrawal refund for an entry from the
 * policy that was snapshotted onto it at payment time (Phase 3b) — not the live
 * club/show policy, so a later policy edit can't change what the exhibitor
 * agreed to. The suggestion is advisory; the secretary always overrides (D5).
 *
 * Reference time ("before or after the refund cutoff?") = the entry's actual
 * withdrawal time (entries.withdrawn_at, stamped by a DB trigger when the entry
 * first transitions into a give-up status — 'withdrawn' (the voluntary
 * withdrawal path) or 'scratched' (the day-of pull)), falling back to now when
 * unavailable (e.g. a legacy entry withdrawn before that column existed). NOT
 * updated_at — that is bumped on every write and would misjudge the cutoff.
 *
 * MYK9-2441: the snapshot lives on the money root, but a moved-up dog's
 * withdrawal is stamped on the destination row. `withdrawnEntryId` names that
 * row, and its withdrawn_at is the one judged. stripe-refund-entry reads the
 * same row (after checking it descends from the root), so the amount
 * prefilled here is the amount the server will accept.
 *
 * See docs/plan-refund-policy-withdrawal.md (Phase 4, D5).
 */

import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import {
  resolveWithdrawalRefundCents,
  type WithdrawalPolicy,
  type WithdrawalRefundReason,
} from './withdrawalPolicy';
import { getTrialTimezone } from '@/features/registries';

export interface WithdrawalRefundSuggestion {
  /** A policy was captured at payment → show the disclosure + drive the pre-fill. */
  hasPolicy: boolean;
  refundCents: number;
  retainedCents: number;
  /** Prose-only / unset policy → don't auto-select; the secretary decides. */
  requiresManual: boolean;
  reason: WithdrawalRefundReason;
  policy: WithdrawalPolicy | null;
}

export function useWithdrawalRefundSuggestion(
  entryId: string | null | undefined,
  entryFeeCents: number,
  enabled = true,
  withdrawnEntryId?: string | null
) {
  const readsOtherRow = !!withdrawnEntryId && withdrawnEntryId !== entryId;
  return useQuery<WithdrawalRefundSuggestion>({
    queryKey: [
      'withdrawal-refund-suggestion',
      entryId,
      readsOtherRow ? withdrawnEntryId : null,
      entryFeeCents,
    ],
    enabled: enabled && !!entryId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('entries')
        .select('withdrawal_policy_snapshot, withdrawn_at, trials(timezone)')
        .eq('id', entryId as string)
        .single();
      if (error) throw error;

      const row = data as unknown as Record<string, unknown>;
      const snapshot = (row.withdrawal_policy_snapshot ?? null) as WithdrawalPolicy | null;

      const rawTrial = row.trials;
      const trial = (Array.isArray(rawTrial) ? rawTrial[0] : rawTrial) as {
        timezone?: string | null;
      } | null;
      const timeZone = getTrialTimezone(trial);

      let withdrawnAt = (row.withdrawn_at as string | null) ?? null;
      if (readsOtherRow) {
        const { data: withdrawnRow, error: withdrawnError } = await supabase
          .from('entries')
          .select('withdrawn_at')
          .eq('id', withdrawnEntryId as string)
          .single();
        if (withdrawnError) throw withdrawnError;
        withdrawnAt =
          (withdrawnRow as { withdrawn_at?: string | null } | null)?.withdrawn_at ?? null;
      }
      if (!withdrawnAt) {
        return {
          hasPolicy: snapshot !== null,
          refundCents: entryFeeCents,
          retainedCents: 0,
          requiresManual: true,
          reason: snapshot === null ? 'no_policy' : 'manual_review',
          policy: snapshot,
        };
      }
      const asOf = new Date(withdrawnAt);
      if (Number.isNaN(asOf.getTime())) {
        return {
          hasPolicy: snapshot !== null,
          refundCents: entryFeeCents,
          retainedCents: 0,
          requiresManual: true,
          reason: snapshot === null ? 'no_policy' : 'manual_review',
          policy: snapshot,
        };
      }

      const result = resolveWithdrawalRefundCents(snapshot, entryFeeCents, asOf, timeZone);
      return {
        hasPolicy: snapshot !== null,
        refundCents: result.refundCents,
        retainedCents: result.retainedCents,
        requiresManual: result.requiresManual,
        reason: result.reason,
        policy: snapshot,
      };
    },
  });
}
