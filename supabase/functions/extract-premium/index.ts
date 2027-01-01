/** MYK9-3040: read an uploaded premium and propose values. Saves nothing from the file. */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { PDFDocument } from 'npm:pdf-lib@1.17.1';

import { createCallerClient } from '../_shared/http/callerClient.ts';
import { handle } from '../_shared/http/handler.ts';
import { MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { readPremiumWithModel } from './model.ts';
import { PremiumRefusal, runReadPremium, type RefusalCode } from './run.ts';

interface ReadPremiumPayload {
  club_id?: unknown;
  pdf_base64?: unknown;
}

handle<ReadPremiumPayload>(
  { auth: 'jwt', origins: MYK9SHOW_ORIGINS },
  async ({ req, body, user, supabase }) => {
    if (!user) throw new HttpError(401, 'Unauthorized');
    if (user.is_anonymous) throw new HttpError(403, 'not_allowed', 'not_allowed');
    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) throw new HttpError(500, 'Server misconfigured');

    const userClient = createCallerClient(req);

    try {
      return await runReadPremium(
        { clubId: body.club_id, pdfBase64: body.pdf_base64 },
        {
          async mayManageClub(clubId) {
            const checks = await Promise.all([
              userClient.rpc('is_club_admin', { check_club_id: clubId }),
              userClient.rpc('is_trial_secretary', { check_club_id: clubId }),
              userClient.rpc('is_site_admin', {}),
            ]);
            // Fail closed: a check that errored has authorized nobody.
            return checks.every(c => !c.error) && checks.some(c => c.data === true);
          },
          async countPages(bytes) {
            return (await PDFDocument.load(bytes)).getPageCount();
          },
          async reserve(clubId) {
            const { data, error } = await supabase.rpc('reserve_premium_import', {
              p_auth_user_id: user.id,
              p_club_id: clubId,
            });
            const row = Array.isArray(data) ? data[0] : null;
            if (error || !row) throw new Error(`reservation failed: ${error?.message}`);
            return row.attempt_id
              ? { attemptId: row.attempt_id as string }
              : { refused: row.refusal as RefusalCode };
          },
          readWithModel: pdfBase64 => readPremiumWithModel(pdfBase64, apiKey),
          async markFinished(attemptId, succeeded) {
            const { error } = await supabase
              .from('premium_import_attempts')
              .update({ outcome: succeeded ? 'succeeded' : 'failed' })
              .eq('id', attemptId);
            // She has her reading either way; the club total just misses one.
            if (error)
              console.error('extract-premium: could not record the outcome', error.message);
          },
        }
      );
    } catch (error) {
      if (error instanceof PremiumRefusal) {
        throw new HttpError(error.status, error.code, error.code);
      }
      throw error;
    }
  }
);
