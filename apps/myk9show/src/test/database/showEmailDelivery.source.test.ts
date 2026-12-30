import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readStripeWebhookSource } from '../utils/stripeWebhookSource';

const repoRoot = resolve(__dirname, '../../../../..');

function source(path: string): string {
  return readFileSync(resolve(repoRoot, path), 'utf8');
}

const classifiedProductionResendWriters = {
  'apps/myk9show/supabase/functions/_shared/alertAdmin.ts': 'platform-operator',
  // The payout cron's club money emails send from this shared module (MYK9-1986).
  'apps/myk9show/supabase/functions/_shared/clubMoneyEmails.ts': 'club-finance',
  'apps/myk9show/supabase/functions/stripe-webhook/sendEntryConfirmation.ts': 'show-owned',
  // MYK9-2559: the admin reset link is emailed, never returned; both admin sends share one helper.
  'supabase/functions/_shared/adminAuthEmail.ts': 'platform-account',
  'supabase/functions/admin-generate-reset-link/index.ts': 'platform-account',
  // The handler sends through _shared/adminAuthEmail.ts and no longer names the Resend
  // sender itself, so it is not a writer here; the "remains platform-scoped" rows still read it.
  'supabase/functions/admin-invite-user/index.ts': 'platform-account',
  // MYK9-2885: the notice that two records were merged goes to the person's own addresses.
  'supabase/functions/admin-merge-people/index.ts': 'platform-account',
  'supabase/functions/_shared/trialPacket/email.ts': 'show-owned',
  // MYK9-3816: an urgent alert no phone received goes to the platform alert inbox.
  'supabase/functions/page-operator/index.ts': 'platform-operator',
  'supabase/functions/push-trigger-support-message/index.ts': 'platform-support',
  'supabase/functions/push-trigger-waitlist/index.ts': 'show-owned',
  'supabase/functions/send-access-request-emails/worker.ts': 'platform-account',
  'supabase/functions/send-auth-email/delivery.ts': 'platform-account',
  'supabase/functions/send-confirmation-email/index.ts': 'show-owned',
  'supabase/functions/send-email/index.ts': 'mixed-entry-decision-and-platform',
  'supabase/functions/send-lifecycle-email/lifecycle-email-shared.ts': 'show-owned',
  'supabase/functions/send-registration-email/index.ts': 'show-owned',
  'supabase/functions/send-results/index.ts': 'show-owned',
  'supabase/functions/send-targeted-message/emailDelivery.ts': 'show-owned',
} as const;

function discoverProductionResendWriters(): string[] {
  const writers: string[] = [];
  const visit = (relativeDirectory: string) => {
    for (const entry of readdirSync(resolve(repoRoot, relativeDirectory), {
      withFileTypes: true,
    })) {
      const relativePath = `${relativeDirectory}/${entry.name}`;
      if (entry.isDirectory()) {
        visit(relativePath);
      } else if (
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.test.ts') &&
        entry.name !== 'resendEmail.ts' &&
        source(relativePath).includes('sendResendEmailWithRetry')
      ) {
        writers.push(relativePath);
      }
    }
  };

  visit('apps/myk9show/supabase/functions');
  visit('supabase/functions');
  return writers.sort();
}

describe('MYK9-180 show email delivery source contract', () => {
  it.each([
    [
      'registration confirmations',
      'supabase/functions/send-registration-email/index.ts',
      'show_id: registration.show_id',
    ],
    [
      'lifecycle emails',
      'supabase/functions/send-lifecycle-email/lifecycle-email-shared.ts',
      'show_id: args.job.show_id',
    ],
    [
      'manual entry decisions',
      'supabase/functions/send-email/index.ts',
      'show_id: authzResult.registration.show.id',
    ],
    [
      'waitlist notifications',
      'supabase/functions/push-trigger-waitlist/index.ts',
      'show_id: input.showId',
    ],
    [
      'registry results submissions',
      'supabase/functions/send-results/index.ts',
      'show_id: show.id',
    ],
  ] as const)('%s writes canonical show_id', (_name, path, marker) => {
    const contents = source(path);
    expect(contents).toContain("from('email_log')");
    expect(contents).toContain(marker);
  });

  it('records the legacy Stripe confirmation orchestrator against its server-loaded cart show', () => {
    const contents = readStripeWebhookSource();
    expect(contents).toContain("email_type: 'registration_confirmation'");
    expect(contents).toContain('show_id: cart.show_id');
    expect(contents).toContain('sendResendEmailWithRetry');
    expect(contents).not.toContain('/functions/v1/send-email');
  });

  it('fails loudly when registration delivery history cannot be recorded', () => {
    const contents = source('supabase/functions/send-registration-email/index.ts');
    expect(contents.match(/requireEmailLogWrite\(logError/g)).toHaveLength(3);
    expect(contents).toContain("error_message: 'missing_recipient'");
    expect(contents).toContain('recipient_email: null');
  });

  it('full confirmations write canonical show_id (MYK9-1999)', () => {
    expect(source('supabase/functions/send-confirmation-email/index.ts')).toContain(
      'insertEmailLogOnce('
    );
    expect(source('supabase/functions/send-confirmation-email/emailLogOnce.ts')).toContain(
      "from('email_log')"
    );
    const run = source('supabase/functions/send-confirmation-email/entryConfirmationRun.ts');
    expect(run.match(/show_id: show\.id/g)).toHaveLength(2);
  });

  it('records a failed full confirmation when the recipient address is missing', () => {
    const contents = source('supabase/functions/send-confirmation-email/entryConfirmationRun.ts');
    const missingRecipientBlock = contents.slice(
      contents.indexOf('if (!recipient?.email)'),
      contents.indexOf('const claimed = await deps.claim')
    );
    expect(missingRecipientBlock).toContain('deps.markFailed(entryIds)');
    expect(missingRecipientBlock).toContain('recipient_email: null');
    expect(missingRecipientBlock).toContain("error_message: 'missing_recipient'");
    expect(missingRecipientBlock).toContain('failed++');
  });

  it('fails loudly on delivery-history write errors for every root show-owned sender', () => {
    for (const path of [
      'supabase/functions/send-registration-email/index.ts',
      'supabase/functions/send-confirmation-email/index.ts',
      'supabase/functions/send-email/index.ts',
      'supabase/functions/send-lifecycle-email/lifecycle-email-shared.ts',
      'supabase/functions/push-trigger-waitlist/index.ts',
      'supabase/functions/send-results/index.ts',
    ]) {
      expect(source(path), path).toContain('requireEmailLogWrite');
    }
  });

  it('records a failed entry-decision attempt when its recipient is unresolved', () => {
    const contents = source('supabase/functions/send-email/index.ts');
    const missingRecipientBlock = contents.slice(
      contents.indexOf('if (!resolved)'),
      contents.indexOf('recipient = resolved.to')
    );
    expect(missingRecipientBlock).toContain("data.type === 'entry_decision'");
    expect(missingRecipientBlock).toContain('recipient_email: null');
    expect(missingRecipientBlock).toContain("error_message: 'recipient_unresolved'");
    expect(missingRecipientBlock).toContain('requireEmailLogWrite');
  });

  it('records locally known results-submission configuration failures', () => {
    const contents = source('supabase/functions/send-results/index.ts');
    expect(contents).toContain("error_message: 'registry_destination_unconfigured'");
    expect(contents).toContain("error_message: 'email_not_configured'");
    expect(
      contents.match(/requireEmailLogWrite\(logError, 'send-results'\)/g)?.length
    ).toBeGreaterThanOrEqual(5);
  });

  it('classifies every production Resend writer', () => {
    expect(discoverProductionResendWriters()).toEqual(
      Object.keys(classifiedProductionResendWriters).sort()
    );
  });

  it.each([
    'supabase/functions/send-auth-email/delivery.ts',
    'supabase/functions/push-trigger-support-message/index.ts',
    'supabase/functions/admin-invite-user/index.ts',
    'supabase/functions/admin-invite-user/inviteUserHandler.ts',
    'supabase/functions/admin-merge-people/index.ts',
    'supabase/functions/admin-merge-people/mergePeopleHandler.ts',
    'apps/myk9show/supabase/functions/_shared/alertAdmin.ts',
    'apps/myk9show/supabase/functions/cron-process-payouts/index.ts',
    'apps/myk9show/supabase/functions/cron-process-payouts/processShow.ts',
    'apps/myk9show/supabase/functions/_shared/clubMoneyEmails.ts',
  ])('%s remains platform-scoped', path => {
    const contents = source(path);
    expect(contents).not.toContain("email_type: 'registration_confirmation'");
    expect(contents).not.toContain("email_type: 'show_lifecycle_email'");
    expect(contents).not.toContain("email_type: 'waitlist_notification'");
    expect(contents).not.toContain("email_type: 'registry_results_submission'");
  });

  it('keeps the RPC as the only app read surface for delivery history', () => {
    const page = source('apps/myk9show/src/features/messages/pages/SecretaryMessagesPage.tsx');
    expect(page).toContain('DeliveryHistory');
    expect(page).not.toContain("from('email_log')");
  });
});

describe('MYK9-1692 show message email history', () => {
  it('the latest history function definition lists show_message in allowlist, map and scope', () => {
    const contents = source(
      'supabase/migrations/20261104181900_myk9_1692_show_message_email_history.sql'
    );
    expect(contents).toContain("WHEN 'show_message' THEN 'show_message'");
    expect(contents).toContain("'show_message'\n      )");
    expect(contents).toContain("WHEN 'show_message' THEN true");
    expect(contents).toContain('SECURITY DEFINER');
    expect(contents).toContain("SET search_path = ''");
  });
});
