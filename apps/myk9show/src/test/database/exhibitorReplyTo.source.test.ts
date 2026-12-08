import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readStripeWebhookSource } from '../utils/stripeWebhookSource';

// MYK9-2802: the exhibitor senders that are bare Deno entry points (no handler to call from a
// unit test) must read the show's secretary_email and pass it through the one shared helper.
const repoRoot = resolve(__dirname, '../../../../..');
const source = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

describe('exhibitor emails set reply_to through secretaryReplyTo', () => {
  it('the mail-in and secretary-keyed receipt', () => {
    const text = source('supabase/functions/send-registration-email/index.ts');
    expect(text).toContain("from '../_shared/secretaryReplyTo.ts'");
    expect(text).toContain('...secretaryReplyTo(');
    expect(text).toContain('show?.secretary_email');
    expect(text).toContain('resolveSecretaryEmail(');
    expect(text).toContain('secretary_email, cc_secretary_on_exhibitor_emails');
  });

  it('the card-payment receipt from the Stripe webhook', () => {
    const text = readStripeWebhookSource();
    expect(text).toContain("from '../_shared/secretaryReplyTo.ts'");
    expect(text).toContain('...secretaryReplyTo(');
    expect(text).toContain('show.secretary_email');
    expect(text).toContain('resolveSecretaryEmail(');
    expect(text).toMatch(/zip_code, secretary_email'/);
  });

  it('the full confirmation, and the reminder that shares its send', () => {
    const text = source('supabase/functions/send-confirmation-email/index.ts');
    expect(text).toContain("from '../_shared/secretaryReplyTo.ts'");
    expect(text).toContain('...secretaryReplyTo(secretaryEmail)');
    expect(text).toMatch(/const SHOW_SELECT =\s*'[^']*\bsecretary_email\b/);
  });

  it('the entry-decision email and the waitlist notification', () => {
    const decision = source('supabase/functions/send-email/index.ts');
    expect(decision).toContain('...secretaryReplyTo(');
    expect(decision).toContain('resolveSecretaryEmail(');
    const waitlist = source('supabase/functions/push-trigger-waitlist/index.ts');
    expect(waitlist).toContain('...secretaryReplyTo(secretaryEmail)');
    expect(waitlist).toContain('resolveSecretaryEmail(');
  });

  it('the two function roots carry the same helpers', () => {
    for (const file of ['secretaryReplyTo.ts', 'resolveSecretaryEmail.ts']) {
      expect(source(`apps/myk9show/supabase/functions/_shared/${file}`)).toBe(
        source(`supabase/functions/_shared/${file}`)
      );
    }
  });
});
