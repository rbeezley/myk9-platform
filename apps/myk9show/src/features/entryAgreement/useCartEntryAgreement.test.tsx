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
import {
  AGREEMENT_CARRY_MS,
  carriedAgreement,
  forgetRecordedAgreement,
  rememberRecordedAgreement,
} from './agreementCarryOver';

type Items = Parameters<typeof useCartEntryAgreement>[2];

function Harness({ items }: { items: Items }) {
  const { section, record } = useCartEntryAgreement('show-1', 'UKC', items, 'user-1');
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
  forgetRecordedAgreement();
});

const fromWizard = {
  acceptanceId: 'wizard-tick',
  agreementText: 'Wording.',
  acceptedAt: '2027-01-02T02:55:20.000Z',
  userId: 'user-1',
  showId: 'show-1',
  dogIds: ['dog-1', 'dog-3'],
};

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

  // MYK9-3920: a class filled at the wizard's Pay and sent her here; she agreed seconds ago.
  it('reuses the agreement the entry form just recorded, under the same acceptance id', async () => {
    rememberRecordedAgreement({ ...fromWizard, recordedAtMs: Date.now() });
    render(<Harness items={[{ dog_id: 'dog-1', entry_id: null }]} />);
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Pay' }));
    expect(screen.getByRole('status')).toHaveTextContent('go on');
    expect(mocks.record).toHaveBeenCalledWith({
      acceptanceId: 'wizard-tick',
      acceptedAt: '2027-01-02T02:55:20.000Z',
      showId: 'show-1',
      dogIds: ['dog-1'],
      method: 'online',
      agreementText: 'Wording.',
    });
  });

  it('asks again for a dog the recorded agreement did not cover', async () => {
    rememberRecordedAgreement({ ...fromWizard, recordedAtMs: Date.now() });
    render(<Harness items={[{ dog_id: 'dog-2', entry_id: null }]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Pay' }));
    expect(screen.getByRole('status')).toHaveTextContent(CART_AGREEMENT_UNTICKED_MESSAGE);
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('keeps her untick: a carried agreement never comes back once she clears the box', async () => {
    rememberRecordedAgreement({ ...fromWizard, recordedAtMs: Date.now() });
    render(<Harness items={[{ dog_id: 'dog-1', entry_id: null }]} />);
    await userEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Pay' }));
    expect(screen.getByRole('status')).toHaveTextContent(CART_AGREEMENT_UNTICKED_MESSAGE);
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it('forgets the carried agreement for the tab once she clears the box', async () => {
    rememberRecordedAgreement({ ...fromWizard, recordedAtMs: Date.now() });
    const { unmount } = render(<Harness items={[{ dog_id: 'dog-1', entry_id: null }]} />);
    await userEvent.click(screen.getByRole('checkbox'));
    unmount();
    expect(carriedAgreement('user-1', 'show-1', 'Wording.', ['dog-1'], Date.now())).toBeUndefined();
    render(<Harness items={[{ dog_id: 'dog-1', entry_id: null }]} />);
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
  });

  it('asks again at Pay once the carried agreement has run past its time on an open page', async () => {
    const start = Date.now();
    rememberRecordedAgreement({ ...fromWizard, recordedAtMs: start });
    render(<Harness items={[{ dog_id: 'dog-1', entry_id: null }]} />);
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start + AGREEMENT_CARRY_MS + 1);
    try {
      await userEvent.click(screen.getByRole('button', { name: 'Pay' }));
      expect(screen.getByRole('status')).toHaveTextContent(CART_AGREEMENT_UNTICKED_MESSAGE);
      expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
      expect(mocks.record).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });
});
