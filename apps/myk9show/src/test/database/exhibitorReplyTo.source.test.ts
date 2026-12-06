import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// MYK9-2802: the exhibitor senders that are bare Deno entry points (no handler to call from a
// unit test) must read the show's secretary_email and pass it through the one shared helper.
const repoRoot = resolve(__dirname, '../../../../..');
const source = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

describe('exhibitor emails set reply_to through secretaryReplyTo', () => {
  it('the mail-in and secretary-keyed receipt', () => {
    const text = source('supabase/functions/send-registration-email/index.ts');
    expect(text).toContain("from '../_shared/secretaryReplyTo.ts'");
    expect(text).toContain('...secretaryReplyTo(show?.secretary_email)');
    expect(text).toContain('secretary_email, cc_secretary_on_exhibitor_emails');
  });

  it('the card-payment receipt from the Stripe webhook', () => {
    const text = source('apps/myk9show/supabase/functions/stripe-webhook/index.ts');
    expect(text).toContain("from '../_shared/secretaryReplyTo.ts'");
    expect(text).toContain('...secretaryReplyTo(show.secretary_email)');
    expect(text).toMatch(/zip_code, secretary_email'/);
  });

  it('the full confirmation, and the reminder that shares its send', () => {
    const text = source('supabase/functions/send-confirmation-email/index.ts');
    expect(text).toContain("from '../_shared/secretaryReplyTo.ts'");
    expect(text).toContain('...secretaryReplyTo(secretaryEmail)');
    expect(text).toMatch(/const SHOW_SELECT =\s*'[^']*\bsecretary_email\b/);
  });

  it('the two function roots carry the same helper', () => {
    expect(source('apps/myk9show/supabase/functions/_shared/secretaryReplyTo.ts')).toBe(
      source('supabase/functions/_shared/secretaryReplyTo.ts')
    );
  });
});
