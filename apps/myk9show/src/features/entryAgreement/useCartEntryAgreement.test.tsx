import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { render, screen } from '@/test/utils/testUtils';

const mocks = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock('@/hooks/queries/useOrganizationAgreement', () => ({
  useOrganizationAgreement: () => ({
    data: { agreement_text: 'Wording.' },
    isSuccess: true,
    isPlaceholderData: false,
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('./entryAgreementRecord', () => ({ recordEntryAgreement: mocks.record }));

import { CART_AGREEMENT_UNTICKED_MESSAGE, useCartEntryAgreement } from './useCartEntryAgreement';

type Items = Parameters<typeof useCartEntryAgreement>[2];

function Harness({ items }: { items: Items }) {
  const { section, record } = useCartEntryAgreement('show-1', 'UKC', items);
  const [stop, setStop] = useState('not asked');
  return (
    <>
      {section}
      <button type="button" onClick={() => void record().then(r => setStop(r ?? 'go on'))}>
        Pay
      </button>
      <output>{stop}</output>
    </>
  );
}

beforeEach(() => {
  mocks.record.mockReset().mockResolvedValue(undefined);
});

describe('useCartEntryAgreement (MYK9-3832)', () => {
  it('holds payment until she ticks, then records the new lines’ dogs', async () => {
    render(
      <Harness
        items={[
          { dog_id: 'dog-1', entry_id: null },
          { dog_id: 'dog-2', entry_id: 'entry-already-submitted' },
        ]}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Pay' }));
    expect(screen.getByRole('status')).toHaveTextContent(CART_AGREEMENT_UNTICKED_MESSAGE);
    expect(mocks.record).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Pay' }));
    expect(screen.getByRole('status')).toHaveTextContent('go on');
    expect(mocks.record).toHaveBeenCalledWith({
      acceptanceId: expect.any(String),
      acceptedAt: expect.any(String),
      showId: 'show-1',
      dogIds: ['dog-1'],
      method: 'online',
      agreementText: 'Wording.',
    });
  });

  it('asks nothing when every line already has an entry', async () => {
    render(<Harness items={[{ dog_id: 'dog-2', entry_id: 'entry-1' }]} />);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Pay' }));
    expect(screen.getByRole('status')).toHaveTextContent('go on');
  });
});
