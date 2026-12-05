/**
 * Test-only stand-in for the caller's `can_manage_show` RPC (MYK9-2633).
 *
 * The four send functions no longer decide who is staff on a show; they ask the database and
 * obey the answer. `SHOW_RULE_CASES` is the issue's list of people with the answer the
 * database gives each one, proven against real SQL by
 * supabase/tests/myk9_2633_send_functions_show_rule_test.sql. Each function's test runs every
 * case through its own handler, so a function that stops asking (or asks about the wrong
 * show, or ignores a "no") fails by name.
 */
import type { CallerRpcClient } from '../showStaffAuthz.ts';

export const SHOW_RULE_CASES = [
  { who: "the club's secretary", allowed: true },
  { who: 'the club admin, granted for another show of the club (R3-a)', allowed: true },
  { who: 'a site admin', allowed: true },
  { who: 'a secretary of another club', allowed: false },
  { who: 'an expired grant', allowed: false },
  { who: 'a secretary pinned to this one show (R3-b)', allowed: false },
] as const;

export interface ShowRuleCall {
  fn: string;
  args: Record<string, unknown>;
}

/** A caller client whose `can_manage_show` answers `answer`; records every call. */
export function showRuleClient(answer: boolean | { error: unknown } = true): CallerRpcClient & {
  calls: ShowRuleCall[];
} {
  const calls: ShowRuleCall[] = [];
  return {
    calls,
    rpc(fn, args) {
      calls.push({ fn, args });
      if (fn !== 'can_manage_show') {
        return Promise.resolve({ data: null, error: { message: `unexpected rpc ${fn}` } });
      }
      if (typeof answer === 'object') return Promise.resolve({ data: null, error: answer.error });
      return Promise.resolve({ data: answer, error: null });
    },
  };
}
