// supabase/functions/admin-merge-people/index.ts
// Merge two records for the same person (MYK9-2885). site_admin + step-up only.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

import { handle } from '../_shared/http/handler.ts';
import { MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import { mergePeopleHandler, type MergePeopleRequest } from './mergePeopleHandler.ts';

const SITE_URL = Deno.env.get('SITE_URL') || 'https://myk9-platform-myk9show.vercel.app';
const FROM_EMAIL = 'myK9Show <notifications@myk9show.com>';

handle<MergePeopleRequest>({ auth: 'jwt', origins: MYK9SHOW_ORIGINS }, ctx =>
  mergePeopleHandler(ctx, {
    resendApiKey: Deno.env.get('RESEND_API_KEY'),
    siteUrl: SITE_URL,
    fromEmail: FROM_EMAIL,
    sendEmail: sendResendEmailWithRetry,
  })
);
