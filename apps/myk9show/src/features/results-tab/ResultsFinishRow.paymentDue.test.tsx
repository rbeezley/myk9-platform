import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';

import { NO_FLAGS } from '@/features/show-closeout/flaggedPullsTestUtils';
import type { PaymentDueRead } from '@/features/show-closeout/paymentDue';
import type { SyncableTrial } from '@/store/trial-store-types';
import { render } from '@/test/utils/testUtils';
import { ResultsFinishRow } from './ResultsFinishRow';

const TRIALS = [
  { id: 'trial-1', showId: 'show-1', registryId: 'AKC' },
] as unknown as SyncableTrial[];

function renderList(paymentDue: PaymentDueRead) {
  render(
    <ResultsFinishRow
      showId="show-1"
      trials={TRIALS}
      rows={[]}
      entries={[]}
      entriesTrusted
      flaggedPulls={NO_FLAGS}
      paymentDue={paymentDue}
      entriesReadable
    />
  );
  return within(screen.getByRole('region', { name: 'Finish the show' }));
}

describe('Finish the show: entry forms that owe money (MYK9-2552)', () => {
  it('links the line to the Entries list filtered to the forms with payment due', () => {
    const list = renderList({ status: 'read', formCount: 3 });
    expect(list.getByRole('link', { name: '3 entry forms still owe money' })).toHaveAttribute(
      'href',
      '/shows/show-1/entries?mode=review&attention=accepted&payment=pending'
    );
  });

  it('is not listed when nothing is owed', () => {
    const list = renderList({ status: 'read', formCount: 0 });
    expect(list.queryByText(/still owe/)).not.toBeInTheDocument();
  });

  it('says it could not check, as plain text, when payments were not read', () => {
    const list = renderList({ status: 'failed' });
    expect(list.getByText('Could not check payments')).toBeInTheDocument();
    expect(list.queryByRole('link', { name: /payments/ })).not.toBeInTheDocument();
  });
});
