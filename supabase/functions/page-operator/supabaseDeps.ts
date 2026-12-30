// The database half of PageOperatorDeps, over page-operator's service-role client
// (MYK9-2402). The lease (claim_operator_page / finish_operator_page) and the recipients
// are RPCs; the due rule is in SQL, not here. Deno-free, so the tests drive it with the
// real supabase-js client and a stubbed fetch: the RPC calls are exercised through the
// worker's own client, not only from SQL ("Details settled in review").

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import { loadPushSubscriptions } from '../_shared/pushFanout.ts';
import type { ClaimedAlert, PageOperatorDeps, PageResultWrite } from './pageOperator.ts';

type DatabaseDeps = Pick<
  PageOperatorDeps,
  | 'verifyUser'
  | 'claimPage'
  | 'finishPage'
  | 'listRecipients'
  | 'listSubscriptions'
  | 'deleteSubscriptions'
  | 'showName'
  | 'insertTest'
  | 'saveTest'
>;

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

/** finish_operator_page's arguments: an omitted field goes as NULL, which keeps the column. */
export function finishArgs(alertId: string, leaseToken: string, write: PageResultWrite) {
  return {
    p_alert_id: alertId,
    p_lease_token: leaseToken,
    p_page_state: write.page_state ?? null,
    p_paged_at: write.paged_at ?? null,
    p_reminded_at: write.reminded_at ?? null,
    p_page_detail: write.page_detail ?? null,
    // Sent only when set, so a database without the column still takes every other write.
    ...(write.emailed_at ? { p_emailed_at: write.emailed_at } : {}),
  };
}

export function createDatabaseDeps(supabase: SupabaseClient): DatabaseDeps {
  return {
    verifyUser: async token => {
      const { data, error } = await supabase.auth.getUser(token);
      return error || !data?.user ? null : data.user.id;
    },
    claimPage: async (alertId, mode) => {
      const { data, error } = await supabase.rpc('claim_operator_page', {
        p_alert_id: alertId,
        p_mode: mode,
      });
      if (error) fail('page claim failed', error);
      const row = ((data ?? []) as ClaimedAlert[])[0];
      return row && typeof row.lease_token === 'string' ? row : null;
    },
    finishPage: async (alertId, leaseToken, write) => {
      const { data, error } = await supabase.rpc(
        'finish_operator_page',
        finishArgs(alertId, leaseToken, write)
      );
      if (error) fail('page result write failed', error);
      return data === true;
    },
    listRecipients: async () => {
      const { data, error } = await supabase.rpc('operator_page_recipients');
      if (error) fail('recipient lookup failed', error);
      const ids = ((data ?? []) as Array<{ auth_user_id?: unknown }>)
        .map(row => row.auth_user_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0);
      return [...new Set(ids)];
    },
    listSubscriptions: userIds => loadPushSubscriptions(supabase, userIds),
    deleteSubscriptions: async endpoints => {
      const { error } = await supabase
        .from('push_subscriptions')
        .delete()
        .in('endpoint', endpoints);
      if (error) console.error('page-operator: expired subscription cleanup failed', error.message);
    },
    showName: async showId => {
      const { data, error } = await supabase
        .from('shows')
        .select('name')
        .eq('id', showId)
        .is('deleted_at', null)
        .maybeSingle();
      if (error) return null;
      const name = (data as { name?: unknown } | null)?.name;
      return typeof name === 'string' ? name : null;
    },
    insertTest: async userId => {
      const { data, error } = await supabase
        .from('operator_page_tests')
        .insert({ user_id: userId })
        .select('id')
        .single();
      if (error || !data) fail('test record failed', error ?? { message: 'no row' });
      return (data as { id: string }).id;
    },
    saveTest: async (id, counts) => {
      const { error } = await supabase.from('operator_page_tests').update(counts).eq('id', id);
      if (error) console.error('page-operator: test counts not recorded', error.message);
    },
  };
}

/** SHA-256 of the endpoint, first 16 bytes as hex: a stable key that is not the URL. */
export async function hashEndpoint(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(digest).slice(0, 16))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}
