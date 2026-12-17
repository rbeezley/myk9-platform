/**
 * MYK9-229 / MYK9-3108 — what the exhibitor actually reads at checkout.
 *
 * Assertions are on rendered output, never on the source: the point of the
 * feature is the number a person sees, and a source grep would certify a line
 * that renders nothing.
 */

import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { PlatformFeeSplitLines } from './PlatformFeeSplitLines';
import { calculatePlatformFeeCents, type PlatformFeeRates } from '@/store/cartStore.helpers';

const LIVE: PlatformFeeRates = { percent: 7, flatCents: 0, minCents: 0 };

function cents(text: string): number {
  return Math.round(Number(text.replace('$', '')) * 100);
}

/** The amount printed on the same row as `label`. */
function amountOn(label: string): string {
  const row = screen.getByText(label).parentElement;
  return row?.lastElementChild?.textContent ?? '';
}

describe('PlatformFeeSplitLines', () => {
  it('shows two plain top-level lines and no combined service fee line', () => {
    render(<PlatformFeeSplitLines subtotalCents={2500} rates={LIVE} />);

    expect(amountOn('myK9Show fee')).toBe('$0.67');
    expect(amountOn('Card processing')).toBe('$1.08');
    expect(screen.queryByText(/Service fee/)).not.toBeInTheDocument();
    expect(screen.queryByText(/about/)).not.toBeInTheDocument();
    expect(screen.queryByText(/approximate/i)).not.toBeInTheDocument();
  });

  // MYK9-3179 (C16): the two lines say they are the online service fee named earlier, under a
  // label with no amount of its own, and the refund rule is body text, not fine print.
  it('groups the two lines under an amount-free "Online service fee" label', () => {
    render(<PlatformFeeSplitLines subtotalCents={2500} rates={LIVE} />);

    const label = screen.getByText('Online service fee:');
    expect(label.textContent).not.toMatch(/\$/);
    const group = screen.getByRole('group', { name: 'Online service fee:' });
    expect(group).toHaveTextContent('myK9Show fee');
    expect(group).toHaveTextContent('Card processing');
    expect(screen.getByText(/A refund returns entry fees/)).toHaveClass('text-sm');
  });

  // Totals equality: the two lines are the fee the charge uses, for any rates.
  it.each([
    { subtotalCents: 2500, rates: LIVE },
    { subtotalCents: 18000, rates: LIVE },
    { subtotalCents: 50000, rates: LIVE },
    { subtotalCents: 2500, rates: { percent: 7, flatCents: 30, minCents: 250 } },
    { subtotalCents: 2500, rates: { percent: 12.5, flatCents: 40, minCents: 0 } },
    { subtotalCents: 100, rates: LIVE },
    { subtotalCents: 50000, rates: { percent: 2, flatCents: 0, minCents: 0 } },
  ])('adds up to calculatePlatformFeeCents for %j', ({ subtotalCents, rates }) => {
    render(<PlatformFeeSplitLines subtotalCents={subtotalCents} rates={rates} />);

    const shown = cents(amountOn('myK9Show fee')) + cents(amountOn('Card processing'));
    expect(shown).toBe(calculatePlatformFeeCents(subtotalCents, rates));
  });

  // Pinned by hand, not by calling the same calculation: 12.5% of $25 + 40c is
  // $3.53, and Stripe's 2.9% + 30c on the $28.53 charged is $1.13.
  it('charges the configured rate, not a compiled-in 7%, with fixed expected amounts', () => {
    const rates: PlatformFeeRates = { percent: 12.5, flatCents: 40, minCents: 0 };
    render(<PlatformFeeSplitLines subtotalCents={2500} rates={rates} />);

    expect(calculatePlatformFeeCents(2500, rates)).toBe(353);
    expect(amountOn('Card processing')).toBe('$1.13');
    expect(amountOn('myK9Show fee')).toBe('$2.40');
  });

  it('says what each line is, who keeps it, and that the club keeps the entry fees', () => {
    render(<PlatformFeeSplitLines subtotalCents={2500} rates={LIVE} />);

    expect(screen.getByText(/Card processing pays for taking your card/)).toHaveTextContent(
      'Stripe’s standard rate (2.9% + $0.30)'
    );
    expect(screen.getByText(/myK9Show fee is what myK9Show keeps/)).toBeInTheDocument();
    expect(screen.getByText(/receives 100% of the entry fees/i)).toBeInTheDocument();
  });

  it('states the refund rule and links its exceptions to /fees', () => {
    render(<PlatformFeeSplitLines subtotalCents={2500} rates={LIVE} />);

    expect(screen.getByText(/A refund returns entry fees, not these two fees/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /how our fees work/i })).toHaveAttribute(
      'href',
      '/fees'
    );
  });

  it('keeps the cart concise: no long explanation, but the refund rule stays', () => {
    render(<PlatformFeeSplitLines subtotalCents={2500} rates={LIVE} showExplanation={false} />);

    expect(screen.queryByText(/Card processing pays for/)).not.toBeInTheDocument();
    expect(screen.getByText(/A refund returns entry fees/)).toBeInTheDocument();
  });

  it('says so when card processing takes the whole fee, instead of a bare $0.00', () => {
    render(<PlatformFeeSplitLines subtotalCents={100} rates={LIVE} />);

    expect(amountOn('Card processing')).toBe('$0.07');
    expect(amountOn('myK9Show fee')).toBe('$0.00');
    expect(screen.getByText(/takes the whole fee here/i)).toBeInTheDocument();
    // $0.07 is not 2.9% + $0.30 of the charge, so the rate is not claimed.
    expect(screen.getByText(/Card processing pays for taking your card/)).not.toHaveTextContent(
      /standard rate/
    );
  });

  // The clamp binds at EVERY size below ~3%, so the note must not blame size.
  it('explains a $0.00 myK9Show fee on a LARGE cart without calling it small', () => {
    render(
      <PlatformFeeSplitLines
        subtotalCents={50000}
        rates={{ percent: 2, flatCents: 0, minCents: 0 }}
      />
    );

    expect(amountOn('Card processing')).toBe('$10.00');
    expect(amountOn('myK9Show fee')).toBe('$0.00');
    const note = screen.getByText(/takes the whole fee here/i);
    expect(note.textContent).not.toMatch(/small/i);
  });

  it('renders nothing when no fee is charged', () => {
    const { container } = render(
      <PlatformFeeSplitLines
        subtotalCents={2500}
        rates={{ percent: 0, flatCents: 0, minCents: 0 }}
      />
    );

    expect(container).toBeEmptyDOMElement();
  });
});
