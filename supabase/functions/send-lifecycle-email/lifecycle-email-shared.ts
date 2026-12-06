import {
  BRANDED_EMAIL_LINK_STYLE,
  brandedEmail,
  brandedEmailCallout,
} from '../_shared/brandedEmail.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import { secretaryReplyTo } from '../_shared/secretaryReplyTo.ts';
import {
  resolveSecretaryEmail,
  type SecretaryLookupClient,
} from '../_shared/resolveSecretaryEmail.ts';
import { requireEmailLogWrite } from '../_shared/emailLog.ts';
import { storeEmailContent, type EmailContentClient } from '../_shared/emailLogContent.ts';

/** My Shows deep link that anchors on the show (`SELECTED_SHOW_PARAM`). */
export function myShowsEntriesUrl(showId: string): string {
  return `https://myk9show.com/exhibitor/entries?show=${showId}`;
}

/** Types and database/provider helpers shared by the generic send and the number-needed step. */
export interface SendLifecycleEmailPayload {
  action?: 'preview' | 'save_ready' | 'send' | 'send_registration_number_needed' | 'drain_auto';
  show_id?: string;
  job_ids?: string[];
  step_type?: string;
  recipient_scope?: string;
  entry_id?: string | null;
  enrollment_id?: string | null;
  recipient_email?: string | null;
  recipient_name?: string | null;
  idempotency_key?: string;
  /** send_registration_number_needed: one id per preview, stable across its retries. */
  request_id?: string;
  correction_for_job_id?: string | null;
  due_at?: string;
  subject?: string;
  body?: string;
  secretary_note?: string;
}

export interface QueryResult<T = unknown> {
  data: T | null;
  error: unknown;
}

interface Query<T = unknown> extends PromiseLike<QueryResult<T>> {
  select(columns: string): Query<T>;
  eq(column: string, value: unknown): Query<T>;
  in(column: string, values: readonly unknown[]): Query<T>;
  order(column: string, options?: { ascending?: boolean }): Query<T>;
  insert(values: unknown): Query<T>;
  update(values: unknown): Query<T>;
  single(): Promise<QueryResult<T>>;
}

export interface LifecycleEmailSupabaseClient {
  from(table: string): Query;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<QueryResult<unknown>>;
}

export interface SendLifecycleEmailDeps {
  fetch: typeof fetch;
  resendApiKey?: string | null;
  fromEmail?: string;
}

export interface LifecycleEmailJobRow {
  id: string;
  show_id: string;
  step_type: string;
  status: string;
  recipient_email: string | null;
  recipient_name: string | null;
  subject: string | null;
  body: string | null;
  secretary_note: string | null;
  rendered_subject: string | null;
  rendered_body: string | null;
  rendered_secretary_note: string | null;
  email_log_id: string | null;
  idempotency_key: string;
  entry_id: string | null;
  /** Set on a correction email; its step type is the original decision's, not the new status. */
  correction_for_job_id?: string | null;
  /** MYK9-2124: sent only by the automatic drain. */
  auto_send?: boolean | null;
}

export interface EmailLogRow {
  id: string;
  resend_message_id?: string | null;
  status?: string | null;
  created_at?: string | null;
}

export interface PersonRecipientRow {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
}

interface DogOwnerRow {
  owner_id: string | null;
}

export function getErrorMessage(error: unknown): string | null {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === 'string' ? message : null;
  }
  return null;
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}

export async function fetchDogOwner(
  supabase: LifecycleEmailSupabaseClient,
  dogId: string
): Promise<PersonRecipientRow | null> {
  const { data: dog, error: dogError } = (await supabase
    .from('dogs')
    .select('owner_id')
    .eq('id', dogId)
    .single()) as QueryResult<DogOwnerRow>;

  if (dogError) throw new HttpError(500, 'Failed to load lifecycle email dog');
  if (!dog?.owner_id) return null;

  const { data: owner, error: ownerError } = (await supabase
    .from('people')
    .select('first_name, last_name, email')
    .eq('id', dog.owner_id)
    .single()) as QueryResult<PersonRecipientRow>;

  if (ownerError) throw new HttpError(500, 'Failed to load lifecycle email recipient');
  return owner ?? null;
}

export function formatPersonName(person: PersonRecipientRow | null): string | null {
  const name = [person?.first_name, person?.last_name].filter(Boolean).join(' ').trim();
  return name || null;
}

export async function fetchJobs(
  supabase: LifecycleEmailSupabaseClient,
  showId: string,
  jobIds: string[]
): Promise<LifecycleEmailJobRow[]> {
  const { data, error } = (await supabase
    .from('show_lifecycle_email_jobs')
    .select(
      'id, show_id, step_type, status, recipient_email, recipient_name, subject, body, secretary_note, rendered_subject, rendered_body, rendered_secretary_note, email_log_id, idempotency_key, entry_id, correction_for_job_id, auto_send'
    )
    .eq('show_id', showId)
    .in('id', jobIds)) as QueryResult<LifecycleEmailJobRow[]>;
  if (error) throw new HttpError(500, 'Failed to load lifecycle email jobs');
  return (data ?? []).filter(job => job.status === 'ready' || job.status === 'failed');
}

export async function findExistingDelivery(
  supabase: LifecycleEmailSupabaseClient,
  jobId: string
): Promise<EmailLogRow | null> {
  const { data } = (await supabase
    .from('email_log')
    .select('id, resend_message_id, status, created_at')
    .eq('related_id', jobId)
    .in('status', ['sent', 'delivered'])
    .order('created_at', { ascending: false })) as QueryResult<EmailLogRow[]>;
  return data?.[0] ?? null;
}

export interface EmailText {
  subject: string;
  body: string;
  secretaryNote: string;
}

export type ProviderResult = { ok: true; messageId: string | null } | { ok: false; error: string };

/**
 * Where a reply to this show's email goes (MYK9-2802), read on the server: the show's
 * secretary_email, else its named secretary. A failed read never fails the send: it goes out with
 * no reply-to (a throw part-way could repeat what already went out).
 */
export async function loadSecretaryEmail(
  supabase: LifecycleEmailSupabaseClient,
  showId: string
): Promise<string | null> {
  const { data, error } = (await supabase
    .from('shows')
    .select('secretary_email')
    .eq('id', showId)
    .single()) as QueryResult<{ secretary_email: string | null }>;
  if (error && !data) console.error('secretary_lookup_failed: sending without a reply-to');
  return resolveSecretaryEmail(
    supabase as unknown as SecretaryLookupClient,
    showId,
    data?.secretary_email
  );
}

/**
 * One provider call under the job's Idempotency-Key. Never throws for a delivery failure. A reply
 * goes to the show's secretary (MYK9-2802); `secretaryEmail` is required so no caller forgets it.
 */
export async function deliverViaResend(
  deps: SendLifecycleEmailDeps,
  job: LifecycleEmailJobRow,
  text: EmailText,
  secretaryEmail: string | null
): Promise<ProviderResult> {
  let response: Response;
  try {
    response = await sendResendEmailWithRetry(
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${deps.resendApiKey}`,
          'Idempotency-Key': job.idempotency_key,
        },
        body: JSON.stringify({
          from: deps.fromEmail ?? 'myK9Show <notifications@myk9show.com>',
          to: job.recipient_email,
          subject: text.subject,
          html: renderHtmlEmail(text.subject, text.body, text.secretaryNote),
          ...secretaryReplyTo(secretaryEmail),
        }),
      },
      { fetchImpl: deps.fetch }
    );
  } catch {
    return { ok: false, error: 'email_delivery_error' };
  }
  if (!response.ok) {
    await response.text();
    return { ok: false, error: `provider_http_${response.status}` };
  }
  const resend = (await response.json()) as { id?: string };
  return { ok: true, messageId: resend.id ?? null };
}

export async function insertEmailLog(
  args: { supabase: LifecycleEmailSupabaseClient; job: LifecycleEmailJobRow },
  resendMessageId: string | null,
  status: string,
  errorMessage: string | null,
  text?: EmailText
): Promise<string | undefined> {
  const { data, error } = (await args.supabase
    .from('email_log')
    .insert({
      recipient_email: args.job.recipient_email,
      email_type: 'show_lifecycle_email',
      related_id: args.job.id,
      resend_message_id: resendMessageId,
      status,
      error_message: errorMessage,
      show_id: args.job.show_id,
    })
    .select('id')
    .single()) as QueryResult<EmailLogRow>;
  requireEmailLogWrite(error, 'send-lifecycle-email');
  // MYK9-2115: keep what was sent (or would have been) for the show's delivery history.
  if (text) {
    await storeEmailContent(
      args.supabase as unknown as EmailContentClient,
      data?.id,
      text.subject,
      renderHtmlEmail(text.subject, text.body, text.secretaryNote)
    );
  }
  return data?.id;
}

export async function insertAttempt(
  args: {
    supabase: LifecycleEmailSupabaseClient;
    job: LifecycleEmailJobRow;
    userId: string | null;
  },
  emailLogId: string | null | undefined,
  resendMessageId: string | null,
  status: string,
  errorMessage: string | null
) {
  await args.supabase.from('show_lifecycle_email_attempts').insert({
    job_id: args.job.id,
    email_log_id: emailLogId,
    resend_message_id: resendMessageId,
    status,
    error_message: errorMessage,
    attempted_by: args.userId,
  });
}

export function renderHtmlEmail(subject: string, body: string, secretaryNote: string): string {
  const note = secretaryNote
    ? brandedEmailCallout(
        `<p style="margin:0 0 4px;font-weight:600;">From the show secretary</p>${paragraphs(secretaryNote)}`
      )
    : '';
  return brandedEmail({
    title: escapeHtml(subject),
    preview: previewLine(body),
    body: `${paragraphs(body)}${note}`,
  });
}

/** A paragraph that is only a greeting, e.g. "Hi Jamie," or "Hi there,". */
const GREETING = /^(hi|hello|dear)\b[^.!?]*,$/i;

/**
 * The first real paragraph of the message (skipping the "Hi Jamie," greeting every
 * lifecycle email opens with) as one line of at most 110 characters, escaped.
 */
function previewLine(body: string): string {
  const first =
    body
      .split(/\n{2,}/)
      .map(p => p.replace(/\s+/g, ' ').trim())
      .find(p => p && !GREETING.test(p)) ?? '';
  return escapeHtml(first.length > 110 ? `${first.slice(0, 109).trimEnd()}…` : first);
}

function paragraphs(value: string): string {
  return value
    .split(/\n{2,}/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(
      line =>
        `<p style="margin:0 0 12px;line-height:1.6;">${linkify(escapeHtml(line)).replace(/\n/g, '<br>')}</p>`
    )
    .join('');
}

/** Our own links (already HTML-escaped) become anchors; the plain text keeps the bare URL. */
function linkify(escaped: string): string {
  return escaped.replace(/https:\/\/myk9show\.com\/[^\s<]*/g, match => {
    // Sentence punctuation (and the &amp; of an escaped ampersand is kept) is not part of the link.
    const url = match.replace(/(?:[).,;:!?]|&(?:quot|#039);)+$/, '');
    return `<a href="${url}" style="${BRANDED_EMAIL_LINK_STYLE}">${url}</a>${match.slice(url.length)}`;
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
