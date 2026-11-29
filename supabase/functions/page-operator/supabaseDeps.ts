// The database half of PageOperatorDeps, over page-operator's service-role client
// (MYK9-2402). Deno-free, so the tests drive it with the real supabase-js client and a
// stubbed fetch: the recipient lookup is exercised through the worker's own client, not
// only from SQL ("Details settled in review").

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import { loadPushSubscriptions } from '../_shared/pushFanout.ts';
import type { AlertPatch, PageOperatorDeps, UrgentAlert } from './pageOperator.ts';

export const URGENT_ALERT_COLUMNS =
  'id, urgent, page_kind, page_show_id, page_state, page_attempts, page_detail, paged_at, reminded_at, resolved_at';

type DatabaseDeps = Pick<
  PageOperatorDeps,
  | 'verifyUser'
  | 'loadAlert'
  | 'claimAttempt'
  | 'claimReminder'
  | 'saveAlert'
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

export function createDatabaseDeps(supabase: SupabaseClient): DatabaseDeps {
  return {
    verifyUser: async token => {
      const { data, error } = await supabase.auth.getUser(token);
      return error || !data?.user ? null : data.user.id;
    },
    loadAlert: async id => {
      const { data, error } = await supabase
        .from('operator_alerts')
        .select(URGENT_ALERT_COLUMNS)
        .eq('id', id)
        .maybeSingle();
      if (error) fail('alert read failed', error);
      return (data as UrgentAlert | null) ?? null;
    },
    claimAttempt: async (id, expectedAttempts) => {
      const { data, error } = await supabase
        .from('operator_alerts')
        .update({ page_attempts: expectedAttempts + 1 })
        .eq('id', id)
        .eq('page_attempts', expectedAttempts)
        .is('resolved_at', null)
        .select('id');
      if (error) fail('attempt claim failed', error);
      return (data ?? []).length > 0;
    },
    claimReminder: async (id, at) => {
      const { data, error } = await supabase
        .from('operator_alerts')
        .update({ reminded_at: at })
        .eq('id', id)
        .is('reminded_at', null)
        .is('resolved_at', null)
        .select('id');
      if (error) fail('reminder claim failed', error);
      return (data ?? []).length > 0;
    },
    saveAlert: async (id, patch: AlertPatch) => {
      const { error } = await supabase.from('operator_alerts').update(patch).eq('id', id);
      if (error) fail('alert update failed', error);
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
