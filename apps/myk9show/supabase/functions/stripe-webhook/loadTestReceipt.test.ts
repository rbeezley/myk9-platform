import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOAD_EXHIBITOR_EMAILS } from '../../../src/test/load/loadExhibitors';
import { rushEmail } from '../../../src/test/load/loadEntryRush';
import { isLoadTestReceipt } from './loadTestReceipt';

const test = { livemode: false };

describe('load-test receipts (MYK9-3377)', () => {
  it('skips every account the load tests create, in test mode', () => {
    const accounts = [...LOAD_EXHIBITOR_EMAILS, rushEmail(1), rushEmail(400)];
    for (const email of [...accounts, 'load-secretary-1@myk9t.com']) {
      expect(isLoadTestReceipt(test, email)).toBe(true);
    }
  });

  it('never skips a live payment', () => {
    expect(isLoadTestReceipt({ livemode: true }, rushEmail(1))).toBe(false);
  });

  it('never skips another address', () => {
    for (const email of [
      'exhibitor@myk9t.com',
      'rush-exhibitor-001@example.com',
      'load-exhibitor-01@myk9t.com.example.com',
      'xrush-exhibitor-001@myk9t.com',
    ]) {
      expect(isLoadTestReceipt(test, email)).toBe(false);
    }
  });

  it('is asked before the receipt is sent', () => {
    const sender = readFileSync(
      resolve(process.cwd(), 'supabase/functions/stripe-webhook/sendEntryConfirmation.ts'),
      'utf8'
    );
    const check = sender.indexOf('if (isLoadTestReceipt(session, person.email)) return true;');
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(sender.indexOf('await sendResendEmailWithRetry('));
  });
});
