/**
 * The drain for automatic lifecycle email jobs (MYK9-2124, docs/plan-automatic-email-jobs.md).
 *
 * pg_cron calls `drain_auto` every five minutes. The database claims the due, automatic jobs
 * (claim_due_auto_email_jobs: a lease and a fresh attempt_id per job), and this module sends
 * each one: render at SEND time, one provider call under the job's idempotency key, one
 * attempt row, one email_log row (with the show, so Delivery history lists it), then the job
 * is marked sent. Only the attempt that holds the job's attempt_id may record its outcome.
 *
 *   interrupted after the provider accepted   the next drain finds the attempt's
 *                                             resend_message_id and marks the job sent
 *                                             without a second send
 *   provider refused                          attempt recorded, the job waits out a growing
 *                                             delay (5 min, 15 min, 1 h, 3 h); the fifth
 *                                             refusal ends the job at `failed`, which stays
 *                                             visible in Delivery history
 *   show unpublished, or no live entry left   the job is skipped
 *   judge_changed (MYK9-2125)                 same drain; the email names each class whose judge
 *                                             changed, rendered at send time. A class with no
 *                                             judge named yet is told as "not named yet"
 *   entry_changed (MYK9-2126)                 same drain; the email lists what the secretary changed
 *                                             on the person's own entries, as it stands at send time.
 *                                             Producers make these jobs `held` so a sender deployed
 *                                             before this one never mails them as show_changed; the
 *                                             drain releases them (held to ready) before it claims
 *   pulled_out (MYK9-2001)                    same drain, same `held` rule: "you are out" after the
 *                                             exhibitor's own Pull or Withdraw. It issues and
 *                                             schedules nothing and promises no amount or date.
 *   refund_denied (MYK9-2249)                 same drain and `held` rule; also sent after closeout
 *   show_cancelled (MYK9-2127)                same drain, same `held` release; sent only while the show
 *                                             is still cancelled and the person still has an entry
 *   results_available (MYK9-2426)             five quiet minutes after the show's last release; sent
 *                                             while the show is live or completed and the person
 *                                             still has an entry. A row converted from the manual
 *                                             Review is reconciled against an earlier delivery
 */
import {
  resolveSecretaryEmail,
  type SecretaryLookupClient,
} from '../_shared/resolveSecretaryEmail.ts';
import {
  deliverViaResend,
  findExistingDelivery,
  getErrorMessage,
  insertAttempt,
  insertEmailLog,
  type LifecycleEmailJobRow,
  type LifecycleEmailSupabaseClient,
  type SendLifecycleEmailDeps,
} from './lifecycle-email-shared.ts';
import {
  loadAttempts,
  loadSentDelivery,
  loadShow,
  personHasLiveEntry,
  resolveCurrentEmail,
  stepIsEnabled,
} from './lifecycle-email-autoSend.reads.ts';
import { planJudgeChangedEmail, renderJudgeChangedEmail } from './lifecycle-email-judgeChanged.ts';
import { planEntryChangedEmail, renderEntryChangedEmail } from './lifecycle-email-entryChanged.ts';
import { isCancelledShow, renderShowCancelledEmail } from './lifecycle-email-showCancelled.ts';
import { planPulledOutEmail, renderPulledOutEmail } from './lifecycle-email-pullOut.ts';
import { buildRefundDeniedEmail, showHearsDenial } from './lifecycle-email-refundDenied.ts';
import { isPublishedShow, renderShowChangedEmail } from './lifecycle-email-showChanged.ts';
import {
  renderResultsAvailableEmail,
  showHearsResults,
} from './lifecycle-email-resultsAvailable.ts';

export const AUTO_SEND_BATCH_SIZE = 25;
/** Jobs a producer makes `held`, for a sender deployed before this one never to mail them wrongly. */
const HELD_STEP_TYPES = ['entry_changed', 'show_cancelled', 'pulled_out', 'refund_denied'];
/** Steps the secretary cannot switch off: a change or a pulling-out email is never held back. */
const ALWAYS_ON_STEP_TYPES = HELD_STEP_TYPES;
/** Longer than the function's wall-clock cap, so an attempt cannot still run once its lease ends. */
export const AUTO_SEND_LEASE_MS = 10 * 60 * 1000;
export const AUTO_SEND_MAX_FAILED_ATTEMPTS = 5;
/** One invocation keeps claiming batches until nothing is due or this much wall clock is spent. */
export const AUTO_SEND_TIME_BUDGET_MS = 60_000;
/**
 * How long a job waits after its 1st, 2nd, 3rd and 4th refusal. It is held through retry_at
 * (MYK9-2347), so neither this run's loop nor an earlier cron run takes it sooner.
 */
export const AUTO_SEND_RETRY_DELAYS_MS = [
  5 * 60 * 1000,
  15 * 60 * 1000,
  60 * 60 * 1000,
  3 * 60 * 60 * 1000,
];

interface ClaimedJob {
  job_id: string;
  attempt_id: string;
  show_id: string;
  step_type: string;
  recipient_person_id: string | null;
  recipient_email: string | null;
  recipient_name: string | null;
  idempotency_key: string;
  due_at: string;
}

export type AutoSendOutcome = 'sent' | 'reconciled' | 'retry' | 'failed' | 'skipped' | 'error';

export interface DrainAutoResult {
  claimed: number;
  sent: number;
  reconciled: number;
  retry: number;
  failed: number;
  skipped: number;
  errors: number;
}

export async function drainAutoEmailJobs(args: {
  deps: SendLifecycleEmailDeps;
  supabase: LifecycleEmailSupabaseClient;
  now?: () => Date;
  timeBudgetMs?: number;
}): Promise<DrainAutoResult> {
  const now = args.now ?? (() => new Date());
  const budgetMs = args.timeBudgetMs ?? AUTO_SEND_TIME_BUDGET_MS;
  const startedAt = now().getTime();
  const result: DrainAutoResult = {
    claimed: 0,
    sent: 0,
    reconciled: 0,
    retry: 0,
    failed: 0,
    skipped: 0,
    errors: 0,
  };
  if (!args.deps.resendApiKey) throw new Error('Email service not configured');

  // MYK9-2126, MYK9-2127, MYK9-2001: this sender can send these, so it frees the jobs the producers held.
  const released = await args.supabase
    .from('show_lifecycle_email_jobs')
    .update({ status: 'ready' })
    .in('step_type', HELD_STEP_TYPES)
    .eq('status', 'held');
  // A failed release leaves them held for the next drain; it must not stop the other emails.
  if (released.error) console.error('drain_auto: release failed', getErrorMessage(released.error));

  // Batch after batch until nothing is due or the time budget is spent; whatever is left is
  // claimed by the next run, five minutes later.
  for (;;) {
    const { data, error } = await args.supabase.rpc('claim_due_auto_email_jobs', {
      p_limit: AUTO_SEND_BATCH_SIZE,
      p_lease_until: new Date(now().getTime() + AUTO_SEND_LEASE_MS).toISOString(),
    });
    if (error) {
      console.error('drain_auto: claim failed', getErrorMessage(error));
      throw new Error('Failed to claim automatic emails');
    }

    const jobs = (Array.isArray(data) ? data : []) as ClaimedJob[];
    if (jobs.length === 0) break;
    result.claimed += jobs.length;
    for (const job of jobs) {
      let outcome: AutoSendOutcome;
      try {
        outcome = await processClaimedJob({ ...args, job, now });
      } catch (err) {
        // The lease is left to expire: the next drain after it claims the job again.
        console.error('drain_auto: job left for the next drain', job.job_id, getErrorMessage(err));
        outcome = 'error';
      }
      if (outcome === 'error') result.errors += 1;
      else result[outcome] += 1;
    }
    if (now().getTime() - startedAt >= budgetMs) break;
  }
  return result;
}

async function processClaimedJob(args: {
  deps: SendLifecycleEmailDeps;
  supabase: LifecycleEmailSupabaseClient;
  job: ClaimedJob;
  now: () => Date;
}): Promise<AutoSendOutcome> {
  const { supabase, job } = args;
  const row: LifecycleEmailJobRow = {
    id: job.job_id,
    show_id: job.show_id,
    step_type: job.step_type,
    status: 'ready',
    recipient_email: job.recipient_email,
    recipient_name: job.recipient_name,
    subject: null,
    body: null,
    secretary_note: null,
    rendered_subject: null,
    rendered_body: null,
    rendered_secretary_note: null,
    email_log_id: null,
    idempotency_key: job.idempotency_key,
    entry_id: null,
  };
  const ctx = { supabase, job: row, userId: null };

  const attempts = await loadAttempts(supabase, job.job_id);

  // A provider-accepted send whose outcome was never recorded: finish it, never send again.
  const accepted = attempts.find(attempt => attempt.resend_message_id);
  if (accepted) {
    const existing = await findExistingDelivery(supabase, job.job_id);
    const emailLogId =
      accepted.email_log_id ??
      existing?.id ??
      (await insertEmailLog(ctx, accepted.resend_message_id, 'sent', null));
    await finishJob(args, { status: 'sent', emailLogId: emailLogId ?? null });
    return 'reconciled';
  }
  // MYK9-2426: a results job converted from the manual Review may have gone out by hand.
  if (job.step_type === 'results_available') {
    // A failed read throws: the lease runs out and the next drain tries again.
    const delivered = await loadSentDelivery(supabase, job.job_id);
    if (delivered) {
      await finishJob(args, { status: 'sent', emailLogId: delivered.id });
      return 'reconciled';
    }
  }

  // Only refusals since the job last became due count: a retry or a new edit starts afresh.
  const failedBefore = attempts.filter(
    attempt =>
      attempt.status === 'failed' && Date.parse(attempt.attempted_at) >= Date.parse(job.due_at)
  ).length;
  if (failedBefore >= AUTO_SEND_MAX_FAILED_ATTEMPTS) {
    await finishJob(args, { status: 'failed' });
    return 'failed';
  }

  const show = await loadShow(supabase, job.show_id);
  // A cancel email goes only while the show is still cancelled (MYK9-2127), a results email also
  // once it is completed (MYK9-2426); the others only while published.
  const showFits =
    job.step_type === 'show_cancelled'
      ? isCancelledShow(show ?? { status: null })
      : job.step_type === 'refund_denied'
        ? show !== null && showHearsDenial(show)
        : job.step_type === 'results_available'
          ? show !== null && showHearsResults(show)
          : show !== null && isPublishedShow(show);
  // MYK9-3435: approval can be revoked after a show is published.
  if (!show || !showFits || !show.clubs?.authorized_at || !job.recipient_person_id) {
    await finishJob(args, { status: 'skipped' });
    return 'skipped';
  }
  // The address on the job is a snapshot from when it was queued: send to the person's
  // CURRENT one, and skip when they have none now.
  const currentEmail = await resolveCurrentEmail(supabase, job.recipient_person_id);
  if (!currentEmail) {
    console.warn('drain_auto: skipped, the recipient has no email now', job.job_id);
    await finishJob(args, { status: 'skipped' });
    return 'skipped';
  }
  row.recipient_email = currentEmail;
  // The secretary may switch the step off during the quiet minutes: honour it at send time.
  // An entry change, a cancel and the pulling-out emails have no switch (MYK9-2126, MYK9-2127, MYK9-2001): the
  // secretary cannot hold one back.
  if (
    !ALWAYS_ON_STEP_TYPES.includes(job.step_type) &&
    !(await stepIsEnabled(supabase, job.show_id, job.step_type))
  ) {
    await finishJob(args, { status: 'skipped' });
    return 'skipped';
  }

  let text: { subject: string; body: string };
  if (job.step_type === 'judge_changed') {
    // MYK9-2125: still a recipient means a live entry in a class whose judge really changed.
    const plan = await planJudgeChangedEmail({
      supabase,
      jobId: job.job_id,
      showId: job.show_id,
      personId: job.recipient_person_id,
      now: args.now(),
    });
    if (plan.kind === 'skip') {
      await finishJob(args, { status: 'skipped' });
      return 'skipped';
    }
    text = renderJudgeChangedEmail({
      showId: job.show_id,
      showName: show.name,
      recipientName: job.recipient_name,
      registryId: plan.registryId,
      changes: plan.changes,
    });
  } else if (job.step_type === 'show_cancelled' || job.step_type === 'results_available') {
    // MYK9-2127, MYK9-2426: skipped when every entry of this person was pulled or withdrawn meanwhile.
    if (!(await personHasLiveEntry(supabase, job.show_id, job.recipient_person_id))) {
      await finishJob(args, { status: 'skipped' });
      return 'skipped';
    }
    const render =
      job.step_type === 'show_cancelled' ? renderShowCancelledEmail : renderResultsAvailableEmail;
    text = render({ showId: job.show_id, showName: show.name, recipientName: job.recipient_name });
  } else if (job.step_type === 'entry_changed') {
    // MYK9-2126: told only what still stands on the person's own entries.
    const plan = await planEntryChangedEmail({
      supabase,
      jobId: job.job_id,
      showId: job.show_id,
      personId: job.recipient_person_id,
    });
    if (plan.kind === 'skip') {
      await finishJob(args, { status: 'skipped' });
      return 'skipped';
    }
    text = renderEntryChangedEmail({
      showId: job.show_id,
      showName: show.name,
      recipientName: job.recipient_name,
      lines: plan.lines,
    });
  } else if (job.step_type === 'pulled_out') {
    // MYK9-2001: told only what still stands on the person's own entries.
    const plan = await planPulledOutEmail({
      supabase,
      jobId: job.job_id,
      showId: job.show_id,
      personId: job.recipient_person_id,
    });
    if (plan.kind === 'skip') {
      await finishJob(args, { status: 'skipped' });
      return 'skipped';
    }
    text = renderPulledOutEmail({
      showId: job.show_id,
      showName: show.name,
      recipientName: job.recipient_name,
      lines: plan.lines,
      moneyNote: plan.moneyNote,
    });
  } else if (job.step_type === 'refund_denied') {
    // MYK9-2249: told only while the denial and its reason still stand on the entry.
    const built = await buildRefundDeniedEmail({
      supabase,
      jobId: job.job_id,
      showId: job.show_id,
      personId: job.recipient_person_id,
      showName: show.name,
      recipientName: job.recipient_name,
    });
    if (built.kind === 'skip') {
      await finishJob(args, { status: 'skipped' });
      return 'skipped';
    }
    text = built.text;
  } else {
    if (!(await personHasLiveEntry(supabase, job.show_id, job.recipient_person_id))) {
      await finishJob(args, { status: 'skipped' });
      return 'skipped';
    }
    text = renderShowChangedEmail({ show, recipientName: job.recipient_name });
  }
  const delivery = await deliverViaResend(
    args.deps,
    row,
    { ...text, secretaryNote: '' },
    await resolveSecretaryEmail(
      supabase as unknown as SecretaryLookupClient,
      job.show_id,
      show.secretary_email
    )
  );

  if (!delivery.ok) {
    if (failedBefore + 1 >= AUTO_SEND_MAX_FAILED_ATTEMPTS) {
      // The last refusal is one Delivery history line: the log row, with the attempt tied to it.
      const emailLogId = await insertEmailLog(ctx, null, 'failed', delivery.error, {
        ...text,
        secretaryNote: '',
      });
      await insertAttempt(ctx, emailLogId ?? null, null, 'failed', delivery.error);
      await finishJob(args, {
        status: 'failed',
        emailLogId: emailLogId ?? null,
        rendered: text,
      });
      return 'failed';
    }
    await insertAttempt(ctx, null, null, 'failed', delivery.error);
    const released = await releaseLease({ ...args, refusals: failedBefore + 1 });
    // A newer job for the same person took this one's changes, and this one is skipped.
    return released === 'superseded' ? 'skipped' : 'retry';
  }

  // Record the provider's acceptance FIRST: if anything after this is interrupted, the next
  // drain finds the message id and finishes the job without sending again.
  await insertAttempt(ctx, null, delivery.messageId, 'sent', null);
  const emailLogId = await insertEmailLog(ctx, delivery.messageId, 'sent', null, {
    ...text,
    secretaryNote: '',
  });
  await finishJob(args, { status: 'sent', emailLogId: emailLogId ?? null, rendered: text });
  return 'sent';
}

/** Compare-and-set on attempt_id: an abandoned attempt finishing late changes nothing. */
async function finishJob(
  args: { supabase: LifecycleEmailSupabaseClient; job: ClaimedJob; now: () => Date },
  outcome: {
    status: 'sent' | 'failed' | 'skipped';
    emailLogId?: string | null;
    rendered?: { subject: string; body: string };
  }
) {
  const at = args.now().toISOString();
  const { error } = await args.supabase
    .from('show_lifecycle_email_jobs')
    .update({
      status: outcome.status,
      ...(outcome.status === 'sent' ? { sent_at: at } : {}),
      ...(outcome.status === 'skipped' ? { skipped_at: at } : {}),
      ...(outcome.emailLogId ? { email_log_id: outcome.emailLogId } : {}),
      ...(outcome.rendered
        ? { rendered_subject: outcome.rendered.subject, rendered_body: outcome.rendered.body }
        : {}),
      attempt_id: null,
      claimed_until: null,
    })
    .eq('id', args.job.job_id)
    .eq('attempt_id', args.job.attempt_id);
  if (error) throw new Error('Failed to record the email outcome');
}

/**
 * Free the attempt and the lease, and keep the job waiting out the retry delay in retry_at, so
 * no loop pass takes it again (MYK9-2347: claimed_until on a ready job is only a live lease). If a
 * newer job for the same person waits (an edit during this send), the RPC gives it this job's
 * changes and skips this one. Compare-and-set on attempt_id, like finishJob.
 */
async function releaseLease(args: {
  supabase: LifecycleEmailSupabaseClient;
  job: ClaimedJob;
  now: () => Date;
  refusals: number;
}): Promise<'released' | 'superseded' | 'stale'> {
  const delay =
    AUTO_SEND_RETRY_DELAYS_MS[Math.min(args.refusals, AUTO_SEND_RETRY_DELAYS_MS.length) - 1];
  const { data, error } = await args.supabase.rpc('release_refused_auto_email_job', {
    p_job_id: args.job.job_id,
    p_attempt_id: args.job.attempt_id,
    p_retry_at: new Date(args.now().getTime() + delay).toISOString(),
  });
  if (error) throw new Error('Failed to release the email lease');
  return data === 'superseded' || data === 'stale' ? data : 'released';
}
