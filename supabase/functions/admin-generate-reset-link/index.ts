import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

import { handle } from '../_shared/http/handler.ts';
import { MYK9SHOW_ORIGINS } from '../_shared/http/cors.ts';
import { sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import {
  generateResetLinkHandler,
  type GenerateResetLinkRequest,
} from './generateResetLinkHandler.ts';

const SITE_URL = Deno.env.get('SITE_URL') || 'https://myk9-platform-myk9show.vercel.app';
const FROM_EMAIL = 'myK9Show <notifications@myk9show.com>';

handle<GenerateResetLinkRequest>({ auth: 'jwt', origins: MYK9SHOW_ORIGINS }, ctx =>
  generateResetLinkHandler(ctx, {
    resendApiKey: Deno.env.get('RESEND_API_KEY'),
    siteUrl: SITE_URL,
    fromEmail: FROM_EMAIL,
    sendEmail: sendResendEmailWithRetry,
  })
);
