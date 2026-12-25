import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import { HttpError } from '../_shared/http/responses.ts';
import { recordEmailLog, type EmailAttempt } from '../_shared/trialPacket/emailLog.ts';
import { sendTrialPacketEmail, TrialPacketProviderError } from '../_shared/trialPacket/email.ts';
import { buildFollowAlertHtml, buildFollowAlertSubject, type FollowAlert } from './email.ts';
import { showPlace, type ShowPlaceFields } from './when.ts';

const FROM_EMAIL = 'myK9Show <notifications@myk9show.com>';
/** One run sends at most this many; the next run (10 minutes later) takes the rest. */
const BATCH = 100;

export interface ClaimedAlert extends FollowAlert {
  authUserId: string;
}

export interface RunDeps {
  /** Claims due (show, follower) pairs. A claim is the only permission to send. */
  claim: (limit: number) => Promise<ClaimedAlert[]>;
  /** The follower's current address; null when the account has none (nothing to send). */
  addressFor: (authUserId: string) => Promise<string | null>;
  sendEmail: typeof sendTrialPacketEmail;
  /** Marks the alert sent, so no later run claims it. */
  finish: (showId: string, authUserId: string) => Promise<void>;
  logAttempt: (showId: string, attempt: EmailAttempt) => Promise<void>;
  apiKey: string;
  appOrigin: string;
}

export interface RunSummary {
  sent: number;
  noAddress: number;
  failed: number;
}

export async function runClubFollowAlerts(deps: RunDeps): Promise<RunSummary> {
  const summary: RunSummary = { sent: 0, noAddress: 0, failed: 0 };
  const claimed = await deps.claim(BATCH);

  for (const alert of claimed) {
    // One follower failing must not stop the rest of the run.
    try {
      const recipient = await deps.addressFor(alert.authUserId);
      if (!recipient) {
        // Nobody to tell. Close the alert: a later run would find the same empty address.
        await deps.finish(alert.showId, alert.authUserId);
        summary.noAddress += 1;
        continue;
      }
      try {
        const messageId = await deps.sendEmail({
          apiKey: deps.apiKey,
          // Show and follower: a replay of this claim can never produce a second message.
          idempotencyKey: `club-follow-alert-${alert.showId}-${alert.authUserId}`,
          from: FROM_EMAIL,
          recipient,
          subject: buildFollowAlertSubject(alert),
          html: buildFollowAlertHtml(alert, deps.appOrigin),
          tags: [{ name: 'myk9_email_type', value: 'club_follow_alert' }],
        });
        if (!messageId) {
          await deps.logAttempt(alert.showId, {
            recipient,
            messageId: null,
            error: 'provider_no_message_id',
          });
          summary.failed += 1;
          continue;
        }
        await deps.logAttempt(alert.showId, { recipient, messageId, error: null });
        // The mail is gone. A failed stamp must not throw: the claim stays and the 3-attempt cap and the
        // provider's idempotency key stop a repeat.
        await deps.finish(alert.showId, alert.authUserId);
        summary.sent += 1;
      } catch (error) {
        const status = error instanceof TrialPacketProviderError ? error.status : null;
        console.error('send-club-follow-alerts: send failed', { showId: alert.showId, status });
        await deps.logAttempt(alert.showId, {
          recipient,
          messageId: null,
          error:
            status === null || status === 'network_error'
              ? 'email_delivery_error'
              : `provider_http_${status}`,
        });
        summary.failed += 1;
      }
    } catch (error) {
      console.error('send-club-follow-alerts: alert failed', { showId: alert.showId, error });
      summary.failed += 1;
    }
  }
  return summary;
}

interface ClaimRow {
  show_id: string;
  show_name: string;
  club_name: string;
  auth_user_id: string;
  unsubscribe_token: string;
  closes_at: string | null;
  tz: string;
  start_date: string | null;
  end_date: string | null;
}

/**
 * Adds each show's town to its claimed alerts, in one read (the claim does not return it). A failed
 * read is not a failed alert: entries are open either way, so the email goes without the place.
 */
export async function withPlaces(
  supabase: SupabaseClient,
  alerts: ClaimedAlert[]
): Promise<ClaimedAlert[]> {
  if (alerts.length === 0) return alerts;
  const { data, error } = await supabase
    .from('shows')
    .select('id, location, city, state')
    .in('id', [...new Set(alerts.map(alert => alert.showId))]);
  if (error) {
    console.error('send-club-follow-alerts: place lookup failed', { code: error.code });
    return alerts;
  }
  const places = new Map(
    ((data ?? []) as (ShowPlaceFields & { id: string })[]).map(row => [row.id, showPlace(row)])
  );
  return alerts.map(alert => ({ ...alert, place: places.get(alert.showId) ?? null }));
}

/** Production wiring: the service-role client, the environment and the real clock. */
export async function runWithSupabase(supabase: SupabaseClient): Promise<RunSummary> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) throw new HttpError(503, 'Email service not configured.');
  return await runClubFollowAlerts({
    claim: async limit => {
      const { data, error } = await supabase.rpc('claim_club_follow_alerts', { p_limit: limit });
      if (error) {
        console.error('send-club-follow-alerts: claim failed', { code: error.code });
        throw new HttpError(500, 'Failed to claim alerts.');
      }
      const alerts = ((data ?? []) as ClaimRow[]).map(row => ({
        showId: row.show_id,
        showName: row.show_name,
        clubName: row.club_name,
        authUserId: row.auth_user_id,
        unsubscribeToken: row.unsubscribe_token,
        closesAt: row.closes_at,
        timeZone: row.tz,
        startDate: row.start_date,
        endDate: row.end_date,
        place: null,
      }));
      return await withPlaces(supabase, alerts);
    },
    addressFor: async authUserId => {
      const { data, error } = await supabase
        .from('people')
        .select('email')
        .eq('auth_user_id', authUserId)
        .is('deleted_at', null)
        .limit(1)
        .maybeSingle();
      // A failed lookup is not "no address": throw so the claim is retried, not closed.
      if (error) throw error;
      return (data as { email: string | null } | null)?.email?.trim() || null;
    },
    sendEmail: sendTrialPacketEmail,
    finish: async (showId, authUserId) => {
      const { error } = await supabase.rpc('finish_club_follow_alert', {
        p_show_id: showId,
        p_auth_user_id: authUserId,
        p_sent: true,
      });
      if (error) console.error('send-club-follow-alerts: could not stamp sent_at', { showId });
    },
    logAttempt: (showId, attempt) =>
      recordEmailLog(supabase, [attempt], {
        emailType: 'club_follow_alert',
        // No show_id: the show activity report lists every email logged for a show with its recipient, and a
        // follower who never entered is not the show's business. related_id still ties the row to the show.
        showId: null,
        relatedId: showId,
      }),
    apiKey,
    appOrigin: Deno.env.get('SITE_URL') || 'https://myk9show.com',
  });
}
