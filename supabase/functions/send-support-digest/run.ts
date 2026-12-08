import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import { HttpError } from '../_shared/http/responses.ts';
import {
  buildDigestHtml,
  buildDigestSubject,
  buildSupportDigest,
  type DigestMiss,
  type DigestTicket,
} from '../_shared/support/digest.ts';
import { sendTrialPacketEmail } from '../_shared/trialPacket/email.ts';
import { getSiteAdminRecipients } from '../push-trigger-support-message/recipients.ts';

const FROM_EMAIL = 'myK9Show <notifications@myk9show.com>';
/** AskQ misses are kept this long, then deleted by the run that follows. */
export const MISS_RETENTION_DAYS = 90;
const SEND_TIMEZONE = 'America/Chicago';

export interface RunDeps {
  loadTickets: (since: Date, until: Date) => Promise<DigestTicket[]>;
  loadMisses: (since: Date, until: Date) => Promise<DigestMiss[]>;
  purgeMisses: (before: Date) => Promise<void>;
  recipients: () => Promise<string[]>;
  sendEmail: typeof sendTrialPacketEmail;
  apiKey: string;
  appOrigin: string;
  now: Date;
}

export type RunSummary =
  | { status: 'skipped'; reason: 'not_monday_8am_central' }
  | { status: 'no_recipients' }
  | { status: 'sent'; sent: number; failed: number; rows: number };

interface ChicagoParts {
  weekday: string;
  hour: number;
  date: string;
}

function chicagoParts(at: Date): ChicagoParts {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: SEND_TIMEZONE,
      weekday: 'short',
      hour: '2-digit',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(at)
      .map(part => [part.type, part.value])
  );
  return {
    weekday: parts.weekday ?? '',
    hour: Number(parts.hour),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/** pg_cron fires at 13:00 and 14:00 UTC; only the run that is 8 AM Monday in Chicago sends. */
export function isSendTime(now: Date): boolean {
  const { weekday, hour } = chicagoParts(now);
  return weekday === 'Mon' && hour === 8;
}

/**
 * 8 AM Central on the Monday a week before `sendTime`. Subtracting 168 hours would be off by an
 * hour across a daylight-saving change (a gap in the fall, an overlap in the spring).
 */
export function previousDigestStart(sendTime: Date): Date {
  const [year, month, day] = chicagoParts(sendTime).date.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const targetDate = new Date(Date.UTC(year, month - 1, day - 7)).toISOString().slice(0, 10);
  // 8 AM Central is 13:00 or 14:00 UTC; take the one that reads 8 AM Central on that date.
  for (const utcHour of [13, 14]) {
    const candidate = new Date(`${targetDate}T${String(utcHour).padStart(2, '0')}:00:00Z`);
    const parts = chicagoParts(candidate);
    if (parts.date === targetDate && parts.hour === 8) return candidate;
  }
  throw new Error(`No 8 AM Central instant on ${targetDate}`);
}

export async function runSupportDigest(deps: RunDeps): Promise<RunSummary> {
  if (!isSendTime(deps.now)) return { status: 'skipped', reason: 'not_monday_8am_central' };

  const since = previousDigestStart(deps.now);
  const [tickets, misses] = await Promise.all([
    deps.loadTickets(since, deps.now),
    deps.loadMisses(since, deps.now),
  ]);
  const digest = buildSupportDigest(tickets, misses);

  const recipients = await deps.recipients();
  if (recipients.length === 0) {
    console.error('send-support-digest: no site admin with an email address');
    return { status: 'no_recipients' };
  }

  const sendDate = chicagoParts(deps.now).date;
  const weekLabel = chicagoParts(since).date;
  const subject = buildDigestSubject(digest, weekLabel);
  const html = buildDigestHtml(digest, weekLabel, `${deps.appOrigin}/admin/support`);

  let sent = 0;
  let failed = 0;
  for (const recipient of recipients) {
    try {
      const messageId = await deps.sendEmail({
        apiKey: deps.apiKey,
        // One digest per recipient per Monday: a double cron run is a provider replay, not a
        // second email.
        idempotencyKey: `support-digest-${sendDate}-${recipient.toLowerCase()}`,
        from: FROM_EMAIL,
        recipient,
        subject,
        html,
        tags: [{ name: 'myk9_email_type', value: 'support_digest' }],
      });
      if (messageId) sent += 1;
      else failed += 1;
    } catch (error) {
      console.error('send-support-digest: send failed', error);
      failed += 1;
    }
  }

  // Purge only after the digest has gone, so a failed week still has its data on retry.
  if (sent > 0) {
    const cutoff = new Date(deps.now.getTime() - MISS_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    await deps.purgeMisses(cutoff).catch(error => {
      console.error('send-support-digest: purge failed', error);
    });
  }

  return { status: 'sent', sent, failed, rows: digest.rows.length };
}

/** Production wiring: the service-role client, the environment and the real clock. */
export async function runWithSupabase(supabase: SupabaseClient): Promise<RunSummary> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) throw new HttpError(503, 'Email service not configured.');

  return await runSupportDigest({
    loadTickets: async (since, until) => {
      const { data, error } = await supabase
        .from('support_tickets')
        .select('subject, question_tag')
        .not('question_tag', 'is', null)
        .gte('question_tagged_at', since.toISOString())
        .lt('question_tagged_at', until.toISOString())
        .limit(1000);
      if (error) throw new HttpError(500, 'Failed to load tagged tickets.');
      return (data ?? []).map(row => ({
        subject: String(row.subject),
        questionTag: String(row.question_tag),
      }));
    },
    loadMisses: async (since, until) => {
      const { data, error } = await supabase
        .from('askq_unanswered_questions')
        .select('question, route')
        .gte('created_at', since.toISOString())
        .lt('created_at', until.toISOString())
        .limit(1000);
      if (error) throw new HttpError(500, 'Failed to load AskQ misses.');
      return (data ?? []).map(row => ({
        question: String(row.question),
        route: typeof row.route === 'string' ? row.route : null,
      }));
    },
    purgeMisses: async before => {
      const { error } = await supabase
        .from('askq_unanswered_questions')
        .delete()
        .lt('created_at', before.toISOString());
      if (error) throw new Error('Failed to purge old AskQ misses.');
    },
    recipients: async () => {
      const admins = await getSiteAdminRecipients(supabase);
      return [
        ...new Set(
          admins
            .map(admin => admin.email?.trim())
            .filter((e): e is string => !!e && e.includes('@'))
        ),
      ];
    },
    sendEmail: sendTrialPacketEmail,
    apiKey,
    appOrigin: Deno.env.get('SITE_URL') || 'https://myk9show.com',
    now: new Date(),
  });
}
