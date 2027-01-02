// =====================================================
// Supabase Edge Function: validate-passcode
// =====================================================
// Purpose: Server-side passcode validation with rate limiting
//
// Security Features:
// - Sign-in limits per device and per network (MYK9-3439), with a secretary override
// - Server-side passcode validation (bypasses client-side checks)
// - Attempt logging for forensic analysis
//
// This function replaces direct client-side database queries for auth.
//
// Validation strategy (post-Phase-0):
// Calls `attempt_passcode_sign_in`, which limits, records and runs
// `validate_passcode(p_code)` in one transaction. The latter looks up the passcode's
// HMAC-SHA256 hash (with Vault-stored pepper) in `public.show_passcodes`
// and returns `{show_id, role}` on match. The RPC also joins through
// `public.shows` and filters `deleted_at IS NULL`, so soft-deleted shows
// are excluded server-side.
//
// History: the previous revision of this file bridged the new RPC with a
// legacy UUID-derivation scan to support shows that pre-dated the
// `show_passcodes` table. Migration `20260526013506_show_passcodes_backfill`
// populated `show_passcodes` for every existing show, so the legacy
// fallback is now dead code and has been removed.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getCorsHeaders } from './cors.ts';
import { getClientIP, getNetworkKey } from './clientIP.ts';
import { handlePauseAction, isPauseAction } from './pauseActions.ts';
import { attemptSignIn, parseDeviceId } from './signInGate.ts';
import { readJudgeName } from './judgeName.ts';

interface ValidateRequest {
  passcode?: string;
  deviceId?: string;
  /** A secretary asking about, or lifting, a sign-in pause for `showId`. */
  action?: string;
  showId?: string;
}

type Role = 'admin' | 'judge' | 'steward' | 'exhibitor';

interface ShowData {
  showId: string;
  showName: string;
  clubName: string;
  showDate: string;
  licenseKey: string;
  org: string;
  competition_type: string;
  /** MYK9-3705: the judge a per-judge code belongs to, for the join screen. */
  judgeName?: string;
}

interface ShowRow {
  id: string;
  name: string;
  start_date: string;
  organization: string | null;
  is_nationals: boolean | null;
}

serve(async req => {
  const corsHeaders = getCorsHeaders(req.headers.get('origin'));

  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // Only accept POST
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    // Initialize Supabase client with service role
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const json = (body: unknown, status: number) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });

    // Parse request body
    const body: ValidateRequest = await req.json();
    const { passcode } = body;
    const clientIP = getClientIP(req);
    const network = getNetworkKey(clientIP);

    if (isPauseAction(body.action)) {
      const authorization = req.headers.get('Authorization') ?? '';
      const callerClient = createClient(
        Deno.env.get('SUPABASE_URL') ?? '',
        Deno.env.get('SUPABASE_ANON_KEY') ?? '',
        { global: { headers: { Authorization: authorization } } }
      );
      const response = await handlePauseAction({
        action: body.action,
        showId: body.showId,
        network,
        getUserId: async () => {
          const token = authorization.replace(/^Bearer /, '').trim();
          if (!token) return null;
          const { data, error } = await supabaseClient.auth.getUser(token);
          return !error && data.user && data.user.is_anonymous !== true ? data.user.id : null;
        },
        canManage: async showId =>
          await callerClient.rpc('can_manage_passcode_pause', { p_show_id: showId }),
        serviceRpc: async (name, args) => await supabaseClient.rpc(name, args),
        logError: (message, error) => console.error(`[Auth] ${message}`, error),
      });
      return json(response.body, response.status);
    }

    if (!passcode || typeof passcode !== 'string') {
      return json({ error: 'Passcode is required' }, 400);
    }

    const userAgent = (req.headers.get('user-agent') || 'unknown').slice(0, 300);

    console.log(`[Auth] Login attempt from IP: ${clientIP ?? 'unresolved'}`);

    const gate = await attemptSignIn({
      network,
      letter: passcode.trim().slice(0, 1).toLowerCase(),
      attempt: async () =>
        await supabaseClient.rpc('attempt_passcode_sign_in', {
          p_code: passcode.toLowerCase(),
          p_network: network,
          p_device_id: parseDeviceId(body.deviceId),
          p_user_agent: userAgent,
        }),
      persistAlert: async alert => {
        const { error } = await supabaseClient.from('operator_alerts').insert(alert);
        if (error && error.code !== '23505') throw error;
      },
      logError: (message, error) => console.error(`[Auth] ${message}`, error),
    });

    if (gate.kind === 'response') {
      return json(gate.body, gate.status);
    }

    // The passcode check already ran inside attempt_passcode_sign_in.
    let matchedShow: ShowRow | null = null;
    let matchedRole: Role | null = null;
    // J1.3 — the passcode GENERATION (show_passcodes.created_at) the code was
    // valid for, returned ATOMICALLY by validate_passcode. Stamping this (rather
    // than a separate follow-up SELECT) closes the validate-then-read race: if a
    // regeneration lands after validation, we stamp the OLD generation → the DB
    // tier revokes the claim (fail closed), never the reverse.
    let matchedGeneration: string | null = null;
    // MYK9-1950 — the judge a per-judge code belongs to (NULL for every other role). Stamped into
    // the claim as ringside_person_id so the DB scopes the judge's writes to their own classes.
    let matchedPersonId: string | null = null;

    const { attempt } = gate;

    if (attempt.outcome === 'ok' && attempt.show_id && attempt.role) {
      // Look up the show's display fields for the success response. The
      // `deleted_at` filter is defense-in-depth — validate_passcode already
      // excludes soft-deletes.
      const { data: showRow, error: showErr } = await supabaseClient
        .from('shows')
        .select('id, name, start_date, organization, is_nationals')
        .eq('id', attempt.show_id)
        .is('deleted_at', null)
        .maybeSingle();

      if (showErr) {
        // The passcode is valid but the show's display fields did not load. Say so as a
        // server fault, not as a bad code.
        console.error('[Auth] Show lookup error after successful match:', showErr);
        return json({ error: 'Database error' }, 500);
      }
      if (showRow) {
        matchedShow = showRow as ShowRow;
        matchedRole = attempt.role;
        matchedGeneration = attempt.passcode_generation;
        matchedPersonId = attempt.person_id;
      }
    }

    // If no match, return auth failure
    if (!matchedShow || !matchedRole) {
      console.log(`[Auth] Invalid passcode from IP ${clientIP ?? 'unresolved'}`);

      return json(
        {
          error: 'invalid_passcode',
          message: 'Invalid passcode. Please check and try again.',
          remaining_attempts: attempt.remaining_attempts,
        },
        401
      );
    }

    // ---------------------------------------------------------------------
    // Phase C — mint the ringside claim onto an ANONYMOUS caller's session.
    //
    // A passcode user (no account) signs in anonymously client-side first, so
    // this request carries that anon user's JWT as the Authorization bearer.
    // We stamp the SERVER-VALIDATED (show, role) into their app_metadata; the
    // client then refreshes its session so the reissued JWT carries the claim,
    // which the A+B DB tier (view + ringside_update_entry) authorizes on.
    //
    // SECURITY:
    //  * app_metadata is settable ONLY by the service role — forge-proof. The
    //    user cannot set it themselves; the DB reads app_metadata exclusively.
    //  * show_id / ringside_role come from `matchedShow`/`matchedRole` (the RPC
    //    result), NEVER from the request body — a caller cannot widen scope.
    //  * We stamp ONLY anonymous callers. A real account that enters a passcode
    //    keeps its account session untouched (its access is auth.uid()-based +
    //    a client-only UI grant) — we must NEVER write ringside claims into a
    //    real account's app_metadata.
    //  * Merge (don't clobber) existing app_metadata; set the explicit
    //    kind='ringside_passcode' marker the DB tier requires.
    // ---------------------------------------------------------------------
    let sessionStamped = false;
    const authHeader = req.headers.get('Authorization');
    const bearer = authHeader?.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : null;
    // The anon publishable key is also a (user-less) JWT sent on unauthenticated
    // calls; getUser returns no user for it, so we simply skip stamping then.
    if (bearer) {
      const { data: userData, error: userErr } = await supabaseClient.auth.getUser(bearer);
      const caller = userData?.user;
      if (!userErr && caller?.is_anonymous === true) {
        // J1.3 — stamp the passcode GENERATION so the claim can be revoked when
        // the secretary regenerates codes. show_passcodes.created_at is bumped in
        // place on every regenerate_show_passcodes call (the row id is stable), so
        // it is a monotonic generation marker. The ringside RPCs + read view
        // re-look-up the current created_at and reject/narrow a claim whose stamped
        // generation no longer matches. matchedGeneration was returned ATOMICALLY by
        // validate_passcode (same row that matched the hash) — no separate SELECT,
        // no validate-then-read race.
        if (!matchedGeneration) {
          // Fail closed: without the generation marker the DB tier would reject
          // every write/heartbeat as a stale claim, so a "success" here would lie.
          console.error('[Auth] validate_passcode returned no generation for claim');
          return new Response(JSON.stringify({ error: 'session_error' }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }

        const { error: stampErr } = await supabaseClient.auth.admin.updateUserById(caller.id, {
          app_metadata: {
            ...(caller.app_metadata ?? {}),
            kind: 'ringside_passcode',
            show_id: matchedShow.id,
            ringside_role: matchedRole,
            passcode_generation: matchedGeneration,
            // Explicit null clears a stale judge id when the same session later enters a
            // non-judge code; the DB tier reads an empty value as "no judge".
            ringside_person_id: matchedPersonId,
          },
        });
        if (stampErr) {
          // Fail closed for the anon path: without the claim the user can read
          // nothing and score nothing, so surfacing success would be a lie.
          console.error('[Auth] Failed to stamp ringside claim on anon session:', stampErr);
          return new Response(JSON.stringify({ error: 'session_error' }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
        sessionStamped = true;
        console.log(`[Auth] Stamped ringside_passcode claim (role=${matchedRole}) on anon session`);
      }
    }

    // MYK9-3705: name the judge on the join screen. Told only to a holder of that judge's code,
    // and never a reason to refuse: without it the screen reads "Join the show".
    const judgeName =
      matchedRole === 'judge' && matchedPersonId
        ? await readJudgeName(async () =>
            supabaseClient
              .from('people')
              .select('first_name, last_name')
              .eq('id', matchedPersonId)
              .is('deleted_at', null)
              .maybeSingle()
          )
        : null;

    // Success! Return show data
    console.log(`[Auth] Successful login for show: ${matchedShow.id.substring(0, 8)}...`);

    const showData: ShowData = {
      showId: matchedShow.id,
      showName: matchedShow.name,
      clubName: '',
      showDate: matchedShow.start_date,
      licenseKey: matchedShow.id,
      org: matchedShow.organization || '',
      // Nationals-vs-Regular routing context. Ringside consumers
      // (packages/ringside isNationalsCompetition) match the substring
      // 'national', so emit 'Nationals' / 'Regular' from shows.is_nationals
      // (added by migration 20260615160000 for placement finalization).
      competition_type: matchedShow.is_nationals ? 'Nationals' : 'Regular',
      ...(judgeName ? { judgeName } : {}),
    };

    return new Response(
      JSON.stringify({
        success: true,
        role: matchedRole,
        showData,
        // True iff this request carried an anonymous session that we stamped
        // with the ringside claim. The client uses it to decide whether to
        // refresh the session before routing to /at-show.
        sessionStamped,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error: any) {
    // Log the full error server-side; do NOT leak internal error text (DB
    // structure, field names, stack hints) to the client.
    console.error('[Auth] Edge Function error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

console.log('validate-passcode Edge Function loaded');
