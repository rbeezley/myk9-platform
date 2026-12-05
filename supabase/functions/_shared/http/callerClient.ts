// A Supabase client that acts as the request's caller (their bearer JWT, the anon key), for
// RPCs such as can_manage_show that read auth.uid(). The envelope's own client is service-role.
// Deno-only (npm: import): handlers take the client as an argument so their tests stay Node.

import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

import type { CallerRpcClient } from '../showStaffAuthz.ts';

export function createCallerClient(req: Request): CallerRpcClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
