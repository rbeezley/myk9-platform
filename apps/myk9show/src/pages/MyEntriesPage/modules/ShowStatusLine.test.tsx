import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { PaymentStatus } from '@/types/show-registration-types';
import { render } from '@/test/utils/testUtils';
import { makeClass, makeRow, toOrders } from '@/test/fixtures/myShowsFixtures';
import { ShowStatusLine } from './ShowStatusLine';
import type { ShowMoneyState } from './showMoneyState';

const SETTLED: ShowMoneyState = {
  kind: 'settled',
  amountCents: 0,
  dueDogNames: [],
  paymentHref: null,
  dueOrderIds: [],
};

function renderLine(paymentStatus: PaymentStatus, rowStatus: PaymentStatus) {
  const orders = toOrders([
    makeRow({
      paymentStatus,
      classes: [
        makeClass({ paymentStatus: rowStatus, rawPaymentStatus: PaymentStatus.PAID_ONLINE }),
      ],
    }),
  ]);
  return render(
    <ShowStatusLine
      money={SETTLED}
      orders={orders}
      showId="show-heartland"
      isPastShow={false}
      entryWindowText={null}
    />
  );
}

describe('ShowStatusLine money words (MYK9-3324)', () => {
  it('says Refunded, not Paid, for a cancelled show whose entries were refunded', () => {
    renderLine(PaymentStatus.REFUNDED, PaymentStatus.REFUNDED);
    const status = screen.getByTestId('show-status');
    expect(status).toHaveTextContent(/^Refunded$/);
    expect(screen.queryByText('Paid')).not.toBeInTheDocument();
  });

  it('still says Paid for a paid show', () => {
    renderLine(PaymentStatus.PAID_ONLINE, PaymentStatus.PAID_ONLINE);
    expect(screen.getByText('Paid')).toBeInTheDocument();
  });
});
