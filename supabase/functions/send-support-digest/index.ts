import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

import { handle } from '../_shared/http/handler.ts';
import { requireFunctionSecret } from '../_shared/functionSecret.ts';
import { runWithSupabase } from './run.ts';

/**
 * send-support-digest: the weekly list of questions that came in without an answer (MYK9-2398).
 *
 * Server-to-server only, called by pg_cron on Mondays. Shares `PACKET_CRON_SECRET` with the other
 * cron functions: same kind of caller, same trust boundary.
 */
handle<Record<string, never>>(
  {
    auth: 'none',
    beforeBody: req => requireFunctionSecret(req, 'PACKET_CRON_SECRET'),
  },
  async ({ supabase }) => await runWithSupabase(supabase)
);
