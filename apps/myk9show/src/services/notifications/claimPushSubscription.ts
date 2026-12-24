import { clearPushReleaseOwed, readPushReleaseStamp } from '@/pushReleaseFlag';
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
export async function claimPushSubscription(data: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}): Promise<{ error: { message: string } | null }> {
  // `undefined`: storage would not say, so this claim settles nothing.
  const owedBefore = await readPushReleaseStamp().catch(() => undefined);
  const result = await (supabase as unknown as PushSubscriptionRpc).rpc(
    'claim_my_push_subscription',
    { p_endpoint: data.endpoint, p_p256dh: data.keys.p256dh, p_auth: data.keys.auth }
  );
  // MYK9-3545: the subscription is this account's now, so nothing is owed.
  // A sign-out that landed while this claim was in flight keeps its guard.
  if (!result.error && owedBefore) {
    const owedNow = await readPushReleaseStamp().catch(() => undefined);
    if (owedNow === owedBefore) await clearPushReleaseOwed().catch(() => undefined);
  }
  return result;
}
