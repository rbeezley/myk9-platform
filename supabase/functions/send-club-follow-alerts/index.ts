import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

import { handle } from '../_shared/http/handler.ts';
import { requireFunctionSecret } from '../_shared/functionSecret.ts';
import { runWithSupabase } from './run.ts';

/**
 * send-club-follow-alerts: one email to each exhibitor who follows a club, when that club's show opens
 * for entries (MYK9-3069). Server-to-server only, called every 10 minutes by pg_cron. Shares
 * `PACKET_CRON_SECRET` with the packet and registry-deadline functions: same caller, same trust boundary.
 */
handle<Record<string, never>>(
  {
    auth: 'none',
    beforeBody: req => requireFunctionSecret(req, 'PACKET_CRON_SECRET'),
  },
  async ({ supabase }) => await runWithSupabase(supabase)
);
