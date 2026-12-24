import type { User } from 'npm:@supabase/supabase-js@2.49.1';

import { HttpError } from '../_shared/http/responses.ts';
import { assertClubApproved } from '../_shared/clubApproval.ts';
import { assertShowStaff, type CallerRpcClient } from '../_shared/showStaffAuthz.ts';
import { resolveNamedEntriesOwner, type OwnedEntry } from '../_shared/exhibitorRecipient.ts';
import type { EntryDecisionRecipientSource } from './recipientResolution.ts';

export interface SendEmailAuthData {
  type?: string;
  registrationId?: string;
  /** entry_decision: the address the secretary's dialog addressed (checked, never trusted). */
  to?: unknown;
  /** entry_decision: the entries the email lists; all must be one owner's (MYK9-2506). */
  entries?: Array<{ entryId?: unknown; [field: string]: unknown }>;
}

interface ShowScope {
  id: string;
  club_id: string | null;
  name?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  cc_secretary_on_exhibitor_emails?: boolean | null;
  secretary_email?: string | null;
  clubs?: { authorized_at?: string | null } | null;
}

interface RegistrationRow {
  id: string;
  show?: ShowScope | ShowScope[] | null;
  entries?: OwnedEntry[] | null;
}

interface SupabaseQueryResult<T = unknown> {
  data: T | null;
  error: unknown;
}

interface SupabaseQuery<T = unknown> extends PromiseLike<SupabaseQueryResult<T>> {
  select(columns: string): SupabaseQuery<T>;
  eq(column: string, value: unknown): SupabaseQuery<T>;
  in(column: string, values: readonly unknown[]): SupabaseQuery<T>;
  maybeSingle(): Promise<SupabaseQueryResult<T>>;
}

export interface SendEmailSupabaseClient {
  from(table: string): SupabaseQuery;
  rpc(name: string, args: Record<string, unknown>): Promise<SupabaseQueryResult<unknown>>;
}

function normalizeJoinedShow(show: RegistrationRow['show']): ShowScope | null {
  if (Array.isArray(show)) return show[0] ?? null;
  return show ?? null;
}

/**
 * The supported message type requires a resource-derived recipient (SA-018/SA-019).
 */
export type SendEmailAuthorizationResult = EntryDecisionRecipientSource;

export async function assertSendEmailRateLimit(args: {
  supabase: SendEmailSupabaseClient;
  userId: string;
}): Promise<void> {
  const { data, error } = await args.supabase.rpc('check_login_rate_limit', {
    p_ip_address: args.userId,
  });

  if (error) {
    console.error('send-email rate limit check failed', error);
    // Deliberate show-day availability tradeoff: this mirrors validate-passcode.
    // Abuse blocking must not strand secretaries if the limiter RPC is unhealthy;
    // the authorization check below still gates who can send.
    return;
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    { allowed?: boolean; message?: string; blocked_until?: string } | undefined;

  if (row?.allowed === false) {
    throw new HttpError(429, row.message ?? 'Rate limit exceeded', 'rate_limited');
  }
}

export async function assertSendEmailAuthorization(args: {
  supabase: SendEmailSupabaseClient;
  /** Carries the caller's JWT; the show rule reads auth.uid(). */
  callerClient: CallerRpcClient;
  user: User | { id: string } | undefined;
  data: SendEmailAuthData;
}): Promise<SendEmailAuthorizationResult> {
  if (!args.user) {
    throw new HttpError(401, 'Unauthorized');
  }

  if (args.data.type !== 'entry_decision') {
    throw new HttpError(400, 'Unsupported email type');
  }

  if (!args.data.registrationId) {
    throw new HttpError(400, 'registrationId is required');
  }

  const { data: registration, error: registrationError } = (await args.supabase
    .from('enrollments')
    .select(
      'id, show:shows(id, name, start_date, end_date, club_id, cc_secretary_on_exhibitor_emails, secretary_email, clubs(authorized_at)), entries(id, deleted_at, dog:dogs(owner_id, owner:people!dogs_owner_id_fkey(id, email)))'
    )
    .eq('id', args.data.registrationId)
    .maybeSingle()) as SupabaseQueryResult<RegistrationRow>;

  if (registrationError) {
    throw new HttpError(500, 'Failed to verify email authorization');
  }

  const show = normalizeJoinedShow(registration?.show);
  if (!registration || !show) {
    throw new HttpError(404, 'Registration not found');
  }

  // MYK9-2633: the server's show rule, so the show's club admin may send too.
  await assertShowStaff(args.callerClient, show.id, {
    forbidden: 'Forbidden: show official role required',
    checkFailed: 'Failed to verify email authorization',
  });
  assertClubApproved(show.clubs);

  // MYK9-2506: every listed entry names its entryId, and the list is not empty. A request
  // without ids comes from a tab opened before this change; its body may describe entries the
  // form no longer has, so it is refused and the secretary reloads.
  const listed = args.data.entries ?? [];
  const entryIds = listed.map(entry => entry?.entryId);
  if (listed.length === 0 || entryIds.some(id => typeof id !== 'string' || !id)) {
    throw new HttpError(
      400,
      'This page is out of date. Restart the app and send the email again.',
      'stale_request'
    );
  }

  // MYK9-2506: the recipient is the listed entries' one dog owner, read here, never the body's
  // `to` or the form's handler. Entries of two owners are two emails, never one.
  const owner = resolveNamedEntriesOwner(registration.entries, entryIds as string[]);
  if (owner.kind === 'not_on_form') {
    throw new HttpError(400, 'Entries do not belong to this registration');
  }
  if (owner.kind === 'several_owners') {
    throw new HttpError(400, "One email covers one owner's dogs", 'several_owners');
  }
  // The dialog addressed one owner; if the live owner (or their address) has changed since,
  // its greeting, note and balance were written for someone else, so ask for a reload.
  const addressed = typeof args.data.to === 'string' ? args.data.to.trim().toLowerCase() : '';
  if (owner.email && addressed !== owner.email.trim().toLowerCase()) {
    throw new HttpError(
      400,
      'This page is out of date. Restart the app and send the email again.',
      'stale_request'
    );
  }

  return {
    type: 'entry_decision',
    registration: {
      exhibitorEmail: owner.email,
      show: {
        id: show.id,
        name: show.name?.trim() || 'the show',
        startDate: show.start_date ?? null,
        endDate: show.end_date ?? null,
        ccSecretaryOnExhibitorEmails: show.cc_secretary_on_exhibitor_emails ?? null,
        secretaryEmail: show.secretary_email ?? null,
      },
    },
  };
}
