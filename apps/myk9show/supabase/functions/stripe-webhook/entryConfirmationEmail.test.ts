// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  renderStripeEntryConfirmationEmail,
  type StripeEntryConfirmationEmailData,
} from './entryConfirmationEmail.ts';

const base: StripeEntryConfirmationEmailData = {
  exhibitorName: 'Ada',
  showName: 'Fall Trial',
  showDate: 'October 3, 2026',
  entries: [{ dogName: 'Rocket', className: 'Novice', classLevel: 'A', entryFee: 2500 }],
  subtotal: 2500,
  serviceFee: 125,
  total: 2625,
  confirmationNumber: 'CONF-1234',
  entriesUrl: 'https://myk9show.com/exhibitor/entries',
};

describe('renderStripeEntryConfirmationEmail', () => {
  it('renders paid totals and escapes exhibitor-controlled values', () => {
    const html = renderStripeEntryConfirmationEmail({
      ...base,
      exhibitorName: '<Ada & Co>',
      entries: [{ dogName: '<Rocket>', className: 'Novice', classLevel: 'A', entryFee: 2500 }],
    });

    expect(html).toContain('&lt;Ada &amp; Co&gt;');
    expect(html).toContain('&lt;Rocket&gt;');
    expect(html).toContain('$25.00');
    expect(html).toContain('$1.25');
    expect(html).toContain('$26.25');
    expect(html).not.toContain('<Ada & Co>');
  });

  it('says Service fee, never Platform fee', () => {
    const html = renderStripeEntryConfirmationEmail(base);
    expect(html).toContain('>Service fee</td>');
    expect(html).not.toContain('Platform fee');
  });

  it("prints the order's confirmation number, never a Stripe session id", () => {
    const html = renderStripeEntryConfirmationEmail(base);
    expect(html).toContain('CONF-1234');
    expect(html).not.toMatch(/Order\s+cs_/);
    expect(html).not.toContain('cs_');
  });

  it('omits the confirmation block when the order has none, rather than minting one', () => {
    const html = renderStripeEntryConfirmationEmail({ ...base, confirmationNumber: null });
    expect(html).not.toContain('Confirmation Number');
  });

  it('links to My Shows and says where the armband will appear', () => {
    const html = renderStripeEntryConfirmationEmail(base);
    expect(html).toContain('href="https://myk9show.com/exhibitor/entries"');
    expect(html).toContain(
      'Your armband number is given when the show secretary accepts your entry.'
    );
    expect(html).toContain('appear next to each dog in My Shows');
  });

  it('names the judge for each class and the street address (MYK9-1999)', () => {
    const html = renderStripeEntryConfirmationEmail({
      ...base,
      showLocation: 'Expo Hall\n1200 Fairgrounds Rd, Springfield, IL 62701',
      entries: [
        { dogName: 'Rocket', className: 'Novice', judgeName: 'Dana Whitlock', entryFee: 2500 },
        { dogName: 'Rocket', className: 'Advanced', judgeName: null, entryFee: 2500 },
      ],
    });
    expect(html).toContain('Judge Dana Whitlock');
    expect(html).toContain('Judge to be announced');
    expect(html).toContain('Expo Hall<br>1200 Fairgrounds Rd, Springfield, IL 62701');
  });

  it('shows the amount charged as the total and names entries the show could not accept', () => {
    const html = renderStripeEntryConfirmationEmail({
      ...base,
      total: 5250,
      refundPendingCents: 2625,
    });
    expect(html).toContain('>Total charged</td>');
    expect(html).toContain('$52.50</td>');
    expect(html).toContain('(refund under review)</td>');
  });

  it('MYK9-2681: an unknown subtotal prints only the amount charged, never Subtotal $0.00', () => {
    const html = renderStripeEntryConfirmationEmail({
      ...base,
      subtotal: null,
      serviceFee: null,
      total: 3210,
    });
    expect(html).not.toContain('>Subtotal</td>');
    expect(html).not.toContain('>Service fee</td>');
    expect(html).not.toContain('$0.00');
    expect(html).toContain('>Total charged</td>');
    expect(html).toContain('$32.10</td>');
  });

  it('has no em dashes in what the exhibitor reads', () => {
    expect(renderStripeEntryConfirmationEmail(base)).not.toContain('—');
  });
});

describe('renderStripeEntryConfirmationEmail preview (MYK9-2654)', () => {
  const preheader = (html: string) =>
    html.match(/<body[^>]*>\s*<div style="display: none[^"]*">(.*?)&#847;/s)?.[1];

  it('previews the show and confirmation number, escaped', () => {
    const html = renderStripeEntryConfirmationEmail({ ...base, showName: 'Fall <Trial>' });
    expect(preheader(html)).toBe(
      'We received your entry for Fall &lt;Trial&gt;. Confirmation CONF-1234.'
    );
  });
});
