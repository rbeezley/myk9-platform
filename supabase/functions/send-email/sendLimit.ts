import { HttpError } from '../_shared/http/responses.ts';

/** Sends one account may make in the window. One email goes out per owner, by hand. */
export const SEND_LIMIT = 300;
const WINDOW_MS = 60 * 60 * 1000;

export interface SendLimitClient {
  from(table: 'login_attempts'): {
    insert(row: { ip_address: string; success: boolean }): PromiseLike<{ error: unknown }>;
    select(
      columns: string,
      options: { count: 'exact'; head: true }
    ): {
      eq(
        column: string,
        value: string
      ): {
        gte(column: string, value: string): PromiseLike<{ count: number | null; error: unknown }>;
      };
    };
  };
}

/**
 * MYK9-3474: records this send against the caller and refuses it above the cap.
 *
 * The rows live in the service-only attempts table under a `send-email:` key, which no IP
 * address can collide with; `success: true` keeps them out of the passcode limiter's count.
 * The row is written before the count, so simultaneous calls cannot all slip under the cap.
 *
 * A limiter that cannot be reached lets the send through, as the passcode limiter does: the
 * authorization check still decides who may send, and a secretary is not stranded on show day.
 */
export async function claimSendSlot(args: {
  supabase: SendLimitClient;
  userId: string;
  now?: Date;
}): Promise<void> {
  const key = `send-email:${args.userId}`;
  const since = new Date((args.now ?? new Date()).getTime() - WINDOW_MS).toISOString();

  const { error: insertError } = await args.supabase
    .from('login_attempts')
    .insert({ ip_address: key, success: true });
  if (insertError) {
    console.error('send-email limit: could not record the send', insertError);
    return;
  }

  const { count, error: countError } = await args.supabase
    .from('login_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('ip_address', key)
    .gte('created_at', since);
  if (countError) {
    console.error('send-email limit: could not count recent sends', countError);
    return;
  }

  if ((count ?? 0) > SEND_LIMIT) {
    throw new HttpError(429, 'Too many emails sent. Try again in an hour.', 'rate_limited');
  }
}
