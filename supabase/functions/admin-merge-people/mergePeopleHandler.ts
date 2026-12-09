// supabase/functions/admin-merge-people/mergePeopleHandler.ts
//
// MYK9-2885. Checks a site admin and a fresh step-up, then calls public.person_merge_run with
// the service role. That function does the whole merge in one transaction, including turning
// off the other sign-in, so nothing here can leave a merge half done. The emails go out after
// it commits; a failed email is reported back, never rolled back.

import type { HandlerCtx } from '../_shared/http/handler.ts';
import { HttpError } from '../_shared/http/responses.ts';
import type { ResendEmailRequestInit } from '../_shared/resendEmail.ts';
import { applyActiveRoleValidity, rolesInclude } from '../_shared/roleValidity.ts';
import { STEP_UP_REQUIRED_CODE, stepUpRefusal } from '../_shared/stepUpReauth.ts';
import { buildMergeEmailHtml, MERGE_EMAIL_SUBJECT, MERGE_EMAIL_TYPE } from './mergeEmail.ts';

export interface MergePeopleRequest {
  /** 'undo' undoes the merge named by mergeId (MYK9-2886); anything else runs a merge. */
  action?: 'merge' | 'undo';
  keptPersonId?: string;
  mergedPersonId?: string;
  mergeId?: string;
  reason: string;
}

export interface MergeDeps {
  resendApiKey: string | undefined;
  siteUrl: string;
  fromEmail: string;
  sendEmail: (init: ResendEmailRequestInit) => Promise<Response>;
}

interface MergeRunResult {
  merge_id: string;
  kept_person_id: string;
  kept_sign_in_email: string | null;
  notify_emails: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface UndoResult {
  merge_id: string;
  merged_person_id: string;
  restored: number;
  left_in_place: unknown[];
  added_since?: unknown[];
  sign_in_restored: boolean;
}

/** Maps the database's refusals to answers the sheet can show. */
function refusal(error: { code?: string; message?: string; hint?: string }): HttpError {
  if (error.hint === 'merge_switched_off') return new HttpError(409, 'merge_switched_off');
  if (error.hint === 'merge_blocked') return new HttpError(409, error.message ?? 'merge_blocked');
  if (error.hint === 'reason_required')
    return new HttpError(400, error.message ?? 'reason_required');
  if (error.code === '42501') return new HttpError(403, 'Only a site admin can merge people.');
  console.error('person_merge_run failed', { code: error.code });
  return new HttpError(500, 'The merge did not run. Nothing was changed.');
}

/** The undo's refusals (MYK9-2886). */
function undoRefusal(error: { code?: string; message?: string; hint?: string }): HttpError {
  if (error.hint === 'undo_blocked') return new HttpError(409, error.message ?? 'undo_blocked');
  if (error.hint === 'undo_done') return new HttpError(409, 'This merge was already undone.');
  if (error.hint === 'undo_not_found') return new HttpError(404, 'That merge was not found.');
  if (error.hint === 'reason_required')
    return new HttpError(400, error.message ?? 'reason_required');
  if (error.code === '42501') return new HttpError(403, 'Only a site admin can undo a merge.');
  console.error('person_merge_undo failed', { code: error.code });
  return new HttpError(500, 'The undo did not run. Nothing was changed.');
}

/** Undoes one merge (MYK9-2886). No email: the undo screen tells the admin what stayed. */
async function undoMerge(
  supabase: HandlerCtx<MergePeopleRequest>['supabase'],
  body: MergePeopleRequest,
  callerPersonId: string
) {
  const mergeId = typeof body.mergeId === 'string' ? body.mergeId : '';
  const undoReason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!UUID.test(mergeId)) {
    throw new HttpError(400, 'Pick the merge to undo.');
  }
  if (!undoReason || undoReason.length > 1000) {
    throw new HttpError(400, 'Say why this merge is being undone.');
  }
  const { data: undone, error: undoError } = await supabase.rpc('person_merge_undo', {
    p_merge_id: mergeId,
    p_actor_person_id: callerPersonId,
    p_reason: undoReason,
  });
  if (undoError) {
    throw undoRefusal(undoError);
  }
  const result = undone as UndoResult;
  return {
    ok: true,
    mergeId: result.merge_id,
    mergedPersonId: result.merged_person_id,
    restored: result.restored,
    leftInPlace: result.left_in_place ?? [],
    addedSince: result.added_since ?? [],
    signInRestored: result.sign_in_restored,
  };
}

export async function mergePeopleHandler(
  { req, body, user, supabase }: HandlerCtx<MergePeopleRequest>,
  deps: MergeDeps
) {
  if (!user) {
    throw new HttpError(401, 'Authentication failed');
  }

  const { data: callerPerson, error: callerError } = await supabase
    .from('people')
    .select('id')
    .eq('auth_user_id', user.id)
    .is('deleted_at', null)
    .single();
  if (callerError || !callerPerson) {
    throw new HttpError(403, 'Caller not found');
  }

  const { data: roles, error: roleError } = await applyActiveRoleValidity(
    supabase.from('user_roles').select('role:roles(name)').eq('user_id', callerPerson.id)
  );
  if (roleError) {
    throw new HttpError(500, 'Failed to verify caller role');
  }
  if (!rolesInclude(roles, 'site_admin')) {
    throw new HttpError(403, 'Unauthorized: requires site_admin role');
  }

  // Merging hands one record's roles, dogs and sign-in to another: a password confirmed in the
  // last five minutes, as for deleting a person (MYK9-1208).
  if (stepUpRefusal(req.headers.get('Authorization') ?? '')) {
    throw new HttpError(403, STEP_UP_REQUIRED_CODE);
  }

  if (body?.action === 'undo') {
    return undoMerge(supabase, body, callerPerson.id);
  }

  const keptPersonId = typeof body?.keptPersonId === 'string' ? body.keptPersonId : '';
  const mergedPersonId = typeof body?.mergedPersonId === 'string' ? body.mergedPersonId : '';
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (!UUID.test(keptPersonId) || !UUID.test(mergedPersonId)) {
    throw new HttpError(400, 'Pick the two records to merge.');
  }
  if (!reason || reason.length > 1000) {
    throw new HttpError(400, 'Say why these records are being merged.');
  }

  const { data, error } = await supabase.rpc('person_merge_run', {
    p_kept_person_id: keptPersonId,
    p_merged_person_id: mergedPersonId,
    p_actor_person_id: callerPerson.id,
    p_reason: reason,
  });
  if (error) {
    throw refusal(error);
  }
  const result = data as MergeRunResult;

  // One plain notice to every address either record held [D3].
  const html = buildMergeEmailHtml({
    signInEmail: result.kept_sign_in_email,
    siteUrl: deps.siteUrl,
  });
  let emailed = 0;
  const failed: string[] = [];
  for (const to of result.notify_emails ?? []) {
    let messageId: string | null = null;
    let sent = false;
    try {
      const response = await deps.sendEmail({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${deps.resendApiKey}`,
          'Idempotency-Key': `person-merge:${result.merge_id}:${to}`,
        },
        body: JSON.stringify({
          from: deps.fromEmail,
          to,
          subject: MERGE_EMAIL_SUBJECT,
          html,
          tags: [{ name: 'myk9_email_type', value: MERGE_EMAIL_TYPE }],
        }),
      });
      sent = response.ok;
      if (sent) {
        const parsed = (await response.json().catch(() => ({}))) as { id?: unknown };
        messageId = typeof parsed.id === 'string' ? parsed.id : null;
      } else {
        console.error('merge notice send failed', response.status);
      }
    } catch (caught) {
      console.error('merge notice send threw', caught instanceof Error ? caught.message : caught);
    }

    if (sent) emailed += 1;
    else failed.push(to);
    const { error: logError } = await supabase.from('email_log').insert({
      recipient_email: to,
      email_type: MERGE_EMAIL_TYPE,
      related_id: result.kept_person_id,
      resend_message_id: messageId,
      status: sent ? 'sent' : 'failed',
    });
    if (logError) {
      console.error('merge notice: could not record in email_log', { code: logError.code });
    }
  }

  return {
    ok: true,
    mergeId: result.merge_id,
    keptPersonId: result.kept_person_id,
    emailed,
    emailFailed: failed,
  };
}
