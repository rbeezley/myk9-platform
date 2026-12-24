/** The server side of a push subscription, for the signed-in account. */
import { supabase } from '@/services/database/supabaseClient';

/** The claim RPC is newer than the generated `Database` types; narrow it here. */
interface PushSubscriptionRpc {
  rpc: (
    functionName: string,
    args: Record<string, unknown>
  ) => PromiseLike<{ error: { message: string } | null }>;
}

/**
 * Claims this device's endpoint for the signed-in auth user. Goes through a
 * SECURITY DEFINER RPC because the endpoint may still belong to another account
 * that used this browser, and RLS would refuse a direct upsert onto that row.
 */
export function claimPushSubscription(data: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}) {
  return (supabase as unknown as PushSubscriptionRpc).rpc('claim_my_push_subscription', {
    p_endpoint: data.endpoint,
    p_p256dh: data.keys.p256dh,
    p_auth: data.keys.auth,
  });
}

/**
 * The account-level opt-out the server senders honour: null when the account has
 * no preference row, undefined when it could not be read.
 */
export async function serverPushEnabled(userId: string): Promise<boolean | null | undefined> {
  const { data, error } = await supabase
    .from('notification_preferences')
    .select('push_enabled')
    .eq('auth_user_id', userId)
    .maybeSingle();
  if (error) return undefined;
  if (!data) return null;
  return data.push_enabled ?? null;
}
