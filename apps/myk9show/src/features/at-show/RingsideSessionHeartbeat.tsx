import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { getExistingSubscription } from '@myk9/notifications';
import { useAuthContext } from '@/hooks/useAuthContext';
import { supabase } from '@/lib/supabase';
import { asBackgroundRead } from '@/services/database/requestScheduler/backgroundRead';
import { logger } from '@/utils/logger';
import { startHeartbeatLoop, type HeartbeatLoop } from '@/utils/heartbeatLoop';
import { deriveRingsideRoleFromClaim } from '@/store/ringsideGrantStore';
import { readDogFavoriteArmbands } from './ringsideDogFavorites';
import { getAccountUserId } from './dogFavoritesSync';
import {
  handleRingsidePasscodeRevoked,
  isPasscodeRegeneratedError,
  revokeRingsidePasscodeAccess,
} from './ringsidePasscodeRevocation';

const HEARTBEAT_MS = 30_000;
/** A heartbeat pending this long is hung; the next tick may start a new one (MYK9-3222). */
const STALE_AFTER_MS = 60_000;
/** Longest wait between heartbeats while the database keeps failing. */
const MAX_BACKOFF_MS = 120_000;
/** Consecutive failed presence writes before the refusal is reported (once). */
const FAILURES_BEFORE_REPORT = 3;

const NOT_ENTERED_MESSAGE = 'account is not entered in exactly one active ringside show';

/** Refusals and connectivity failures that are normal, so they never count toward a report. */
function isExpectedPresenceFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (isPasscodeRegeneratedError(error)) return true;
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  if (e.code === '42501' && e.message === NOT_ENTERED_MESSAGE) return true;
  // No HTTP/db code: the request never got an answer (offline, DNS, aborted).
  return !e.code && /failed to fetch|network|load failed|aborted/i.test(String(e.message ?? ''));
}

/**
 * A real answer from the server that is a refusal, not a failure: it must not trigger backoff.
 * Offline, aborted and network errors are NOT answers, so they back off even though they are
 * "expected" (no warning) (MYK9-3222).
 */
function isServerAnswer(error: unknown): boolean {
  if (isPasscodeRegeneratedError(error)) return true;
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  return e.code === '42501' && e.message === NOT_ENTERED_MESSAGE;
}

/** PostgREST errors are plain objects, so lift the useful fields into the log metadata. */
function describeError(error: unknown): Record<string, unknown> {
  if (!error || typeof error !== 'object') return {};
  const { code, message, details } = error as Record<string, unknown>;
  return {
    ...(code !== undefined ? { code } : {}),
    ...(message !== undefined ? { message } : {}),
    ...(details ? { details } : {}),
  };
}

/**
 * True only for a signed-in, non-anonymous account whose session carries no ringside passcode
 * claim. The server helper `ringside_claim_generation_current` returns NULL for exactly that
 * identity, so the call can never revoke anything for it (MYK9-3222). Anything unknown (no
 * user yet, anonymous, or a passcode claim) is NOT confirmed and keeps checking. Client state
 * only decides whether to skip an advisory call; the server still enforces every revocation.
 */
function isConfirmedNonPasscodeAccount(
  user: { is_anonymous?: boolean; app_metadata?: unknown } | null | undefined
): boolean {
  if (!user || user.is_anonymous !== false) return false;
  const kind = (user.app_metadata as { kind?: unknown } | undefined)?.kind;
  return kind !== 'ringside_passcode';
}

export function RingsideSessionHeartbeat({ children }: { children: ReactNode }) {
  const { showId } = useParams<{ showId: string }>();
  const location = useLocation();
  const { user } = useAuthContext();
  // Presence rule (MYK9-2033): the only reader of ringside_sessions presence is
  // send-targeted-message, which selects role = 'exhibitor' rows. A passcode
  // (anonymous) session whose claim is judge, steward or admin is never read and
  // the server refuses its upsert with 403, so it skips presence. A signed-in
  // account always heartbeats: the server writes an exhibitor row only when the
  // account is entered in exactly one active show, so a judge who also shows a
  // dog keeps push suppression. The revocation check below still runs.
  const claimRole = deriveRingsideRoleFromClaim(user, showId);
  const sendsPresence = claimRole === null || claimRole === 'exhibitor';
  const skipGenerationCheck = isConfirmedNonPasscodeAccount(user);
  const failures = useRef({ count: 0, reported: false });
  const userId = getAccountUserId(user);
  const route = `${location.pathname}${location.search}`;
  const inAtShow = route.startsWith('/at-show');
  // The latest route rides in a ref so navigating inside a show reuses the same loop (and its
  // in-flight guard and backoff) instead of restarting it (MYK9-3222).
  const routeRef = useRef(route);
  const loopRef = useRef<HeartbeatLoop | null>(null);

  useEffect(() => {
    if (!showId || !inAtShow) return;
    const heartbeatShowId = showId;
    let cancelled = false;
    let endpoint: string | null = null;

    function recordFailure(error: unknown) {
      if (isExpectedPresenceFailure(error)) return;
      const state = failures.current;
      state.count += 1;
      if (state.count < FAILURES_BEFORE_REPORT || state.reported) return;
      state.reported = true;
      logger.warn(
        'Ringside presence heartbeat keeps failing',
        'ringside-heartbeat',
        { consecutiveFailures: state.count, showId: heartbeatShowId, ...describeError(error) },
        error instanceof Error ? error : undefined
      );
    }

    /**
     * One heartbeat. Resolves true for a real server answer (including the expected refusals),
     * false for a transport or server failure (offline, aborted, 5xx), which drives the backoff,
     * and null when nothing was attempted.
     */
    async function heartbeat(): Promise<boolean | null> {
      if (document.visibilityState !== 'visible') return null;
      const subscription = sendsPresence ? await getExistingSubscription() : null;
      endpoint = subscription?.endpoint ?? null;
      if (cancelled) return null;

      // J1.3 — a device that denied notifications has no push endpoint, so it
      // never reaches upsert_ringside_session and would miss the revocation
      // signal. Do a lightweight, push-independent generation check: the helper
      // returns FALSE only for a STALE ringside_passcode claim (NULL when there
      // is no claim, TRUE when current), so we revoke on FALSE alone.
      if (!endpoint) {
        // A confirmed ordinary account has no passcode claim, so the helper can only return
        // NULL. Skip the round trip (MYK9-3222); a device with a push endpoint still presences.
        if (skipGenerationCheck) return null;
        const { data: generationCurrent, error: generationError } = await asBackgroundRead(
          supabase.rpc('ringside_claim_generation_current')
        );
        if (!cancelled && generationCurrent === false) revokeRingsidePasscodeAccess();
        return !generationError || isServerAnswer(generationError);
      }

      // SA-011: the passcode is NEVER sent here. A passcode caller is a signed-in
      // anonymous session whose forge-proof app_metadata claim (minted + IP-rate-
      // limited by the validate-passcode edge function) rides on the JWT that
      // supabase.rpc attaches automatically; upsert_ringside_session authorizes on
      // that claim. Re-sending the raw passcode would reopen the brute-force path.
      const { error } = await asBackgroundRead(
        supabase.rpc('upsert_ringside_session', {
          p_passcode_or_null: '',
          p_subscription_endpoint: endpoint,
          p_favorited_armbands: readDogFavoriteArmbands(heartbeatShowId, userId).map(String),
          p_route: routeRef.current,
        })
      );

      // J1.3 — if the secretary regenerated passcodes, this stale claim is now
      // rejected. Surface "access revoked — re-enter code" and route back to
      // sign-in instead of silently retrying every 30s. Other errors are
      // best-effort (no toast) but a persistent run is reported once.
      if (error) {
        handleRingsidePasscodeRevoked(error);
        recordFailure(error);
        return isServerAnswer(error);
      }
      failures.current = { count: 0, reported: false };
      return true;
    }

    const loop = startHeartbeatLoop({
      run: () =>
        heartbeat().catch((error: unknown) => {
          recordFailure(error);
          return false;
        }),
      baseMs: HEARTBEAT_MS,
      maxMs: MAX_BACKOFF_MS,
      staleAfterMs: STALE_AFTER_MS,
    });
    loopRef.current = loop;

    const clearPresence = () => {
      if (!endpoint) return;
      // Supabase RPC builders are lazy: they only send once awaited or chained, so a bare
      // `void` never dispatches the request (MYK9-3227). Best-effort: a failure is ignored.
      // Tagged like the other presence calls so it queues in the background lane, not behind
      // the screen the user is opening.
      void Promise.resolve(
        asBackgroundRead(
          supabase.rpc('clear_ringside_session_presence', {
            p_subscription_endpoint: endpoint,
            p_show_id: heartbeatShowId,
          })
        )
      ).catch(() => {});
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') clearPresence();
      // Back in the foreground: check at once (revocation matters), unless one is pending.
      else loop.kick({ ignoreBackoff: true });
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      loop.stop();
      loopRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearPresence();
    };
  }, [showId, inAtShow, userId, sendsPresence, skipGenerationCheck]);

  // A route change inside the show reports the new route now, but through the same loop, so it
  // never stacks on a pending request and honours backoff while the database struggles.
  useEffect(() => {
    routeRef.current = route;
    loopRef.current?.kick();
  }, [route]);

  return <>{children}</>;
}
