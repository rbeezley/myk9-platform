import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { renderStripeEntryConfirmationEmail } from '../../../apps/myk9show/supabase/functions/stripe-webhook/entryConfirmationEmail.ts';
import { buildRegistrationEmailHtml } from '../send-registration-email/registrationEmailHtml.ts';
import { RECEIPT_VENUE_TO_BE_ANNOUNCED } from './entryReceiptBody.ts';
import { VENUE_TO_BE_ANNOUNCED } from './showPublicFacts.ts';

const APP_SHARED = resolve(__dirname, '../../../apps/myk9show/supabase/functions/_shared');

const entriesUrl = 'https://myk9show.com/exhibitor/entries';

const card = (over: Partial<Parameters<typeof renderStripeEntryConfirmationEmail>[0]> = {}) =>
  renderStripeEntryConfirmationEmail({
    exhibitorName: 'Ada',
    showName: 'Fall Trial',
    showDate: 'October 3, 2026',
    showLocation: 'Expo Hall\n1200 Fairgrounds Rd',
    entries: [
      {
        dogName: 'Rocket',
        className: 'Novice',
        classLevel: 'A',
        judgeName: 'Dana',
        entryFee: 2500,
      },
    ],
    subtotal: 2500,
    serviceFee: 125,
    total: 2625,
    confirmationNumber: 'CONF-1234',
    entriesUrl,
    ...over,
  });

const check = (over: Partial<Parameters<typeof buildRegistrationEmailHtml>[0]> = {}) =>
  buildRegistrationEmailHtml({
    firstName: 'Ada',
    confirmationNumber: 'CONF-1234',
    showName: 'Fall Trial',
    showDates: 'October 3, 2026',
    showLocation: 'Expo Hall\n1200 Fairgrounds Rd',
    entries: [{ dogName: 'Rocket', className: 'Novice', judgeName: 'Dana' }],
    subtotal: 3000,
    total: 3000,
    paymentMethod: 'check',
    entriesUrl,
    ...over,
  });

describe('entryReceiptBody (MYK9-2653)', () => {
  it('is byte-identical in both deploy trees', () => {
    const root = readFileSync(resolve(__dirname, 'entryReceiptBody.ts'), 'utf8');
    const app = readFileSync(resolve(APP_SHARED, 'entryReceiptBody.ts'), 'utf8');
    expect(app).toBe(root);
  });

  it('lays out the card and check receipts the same way', () => {
    for (const html of [card(), check()]) {
      expect(html).toContain('>Entry received</h1>');
      expect(html).toContain('>Confirmation number</p>');
      expect(html).toContain('background-color: #f9fafb; border-radius: 6px; padding: 16px;');
      expect(html).toContain('Expo Hall<br>1200 Fairgrounds Rd');
      expect(html).toContain('>Your Entries</h2>');
      expect(html).toContain('Judge Dana');
      expect(html).toContain('>Subtotal</td>');
      expect(html).toMatch(/text-align: right;">\$\d+\.\d\d<\/td>/);
      expect(html).toContain('See your entries in My Shows');
      expect(html).toContain('Questions? Contact the show secretary.');
      expect(html).toContain('Your armband number is given when the show secretary accepts');
    }
  });

  it('prints the card figures exactly: fee, subtotal, service fee, total charged, refund pending', () => {
    const html = card({ total: 5250, refundPendingCents: 2625 });
    expect(html).toContain('>Subtotal</td>');
    expect(html).toMatch(/>Subtotal<\/td>\s*<td[^>]*>\$25\.00<\/td>/);
    expect(html).toMatch(/>Service fee<\/td>\s*<td[^>]*>\$1\.25<\/td>/);
    expect(html).toMatch(
      />Entries the show could not accept \(refund under review\)<\/td>\s*<td[^>]*>\$26\.25<\/td>/
    );
    expect(html).toMatch(/>Total charged<\/td>\s*<td[^>]*>\$52\.50<\/td>/);
    expect(html).toMatch(/text-align: right; vertical-align: top;">\$25\.00<\/td>/);
    expect(html).toContain('we have your paid entries for');
  });

  it('prints the check figures exactly: subtotal, discount, total, payee line, armband', () => {
    const html = check({
      subtotal: 3000,
      discount: 500,
      total: 2500,
      payAtShow: 'check',
      clubName: 'Oak Valley Kennel Club',
      entries: [{ dogName: 'Rocket', className: 'Novice', armband: '142' }],
    });
    expect(html).toMatch(/>Subtotal<\/td>\s*<td[^>]*>\$30\.00<\/td>/);
    expect(html).toMatch(/>Discount<\/td>\s*<td[^>]*>-\$5\.00<\/td>/);
    expect(html).toMatch(/>Total<\/td>\s*<td[^>]*>\$25\.00<\/td>/);
    expect(html).toContain('Pay at the show: check payable to Oak Valley Kennel Club.');
    expect(html).toContain('#142');
    expect(html).not.toContain('Service fee');
    expect(html).not.toContain('Total charged');
    expect(html).toContain('we have your entry for');
  });
});

describe('a show with no venue yet (MYK9-2635)', () => {
  it('says "Venue to be announced" on the card and the pay-at-show receipt alike', () => {
    expect(card({ showLocation: undefined })).toContain('Venue to be announced');
    expect(check({ showLocation: '' })).toContain('Venue to be announced');
  });

  it('uses the wording every other surface prints', () => {
    expect(RECEIPT_VENUE_TO_BE_ANNOUNCED).toBe(VENUE_TO_BE_ANNOUNCED);
  });
});

describe('the armband note (MYK9-3553)', () => {
  const NOTE = 'Your armband number is given when the show secretary accepts your entry.';
  const accepted = (dogName: string, armband: string, className = 'Novice') => ({
    dogName,
    className,
    armband,
    decision: 'accepted' as const,
  });

  it('says an accepted entry is accepted and names the number', () => {
    const html = check({
      entries: [accepted('Lucky', '109', 'Interior'), accepted('Lucky', '109', 'Exterior')],
    });
    expect(html).toContain("Your entry is accepted. Lucky's armband number is 109.");
    expect(html).not.toContain(NOTE);
  });

  it('names each dog and its number', () => {
    const html = check({ entries: [accepted('Lucky', '109'), accepted('Bella', '110')] });
    expect(html).toContain(
      "Your entry is accepted. Lucky's armband number is 109 and Bella's is 110."
    );
    const three = check({
      entries: [accepted('Lucky', '109'), accepted('Bella', '110'), accepted('Max', '111')],
    });
    expect(three).toContain("Lucky's armband number is 109, Bella's is 110, and Max's is 111.");
  });

  it('keeps the later note when any entry still waits', () => {
    const html = check({
      entries: [accepted('Lucky', '109'), { dogName: 'Bella', className: 'Novice' }],
    });
    expect(html).toContain(NOTE);
    expect(html).not.toContain('Your entry is accepted');
    expect(html).toContain('#109');
  });

  it('claims nothing when an entry will not run', () => {
    const html = check({
      entries: [
        accepted('Lucky', '109'),
        { dogName: 'Bella', className: 'Novice', decision: 'removed' },
      ],
    });
    expect(html).not.toContain(NOTE);
    expect(html).not.toContain('Your entry is accepted');
  });
});
