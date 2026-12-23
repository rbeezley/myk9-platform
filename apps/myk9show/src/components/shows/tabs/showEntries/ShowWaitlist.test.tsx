import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fromPartial } from '@total-typescript/shoehorn';
import { render } from '@/test/utils/testUtils';
import type { WaitListEntry } from '@/types/waitlist-types';

const mocks = vi.hoisted(() => ({
  entries: [] as unknown[],
  error: null as Error | null,
  decline: vi.fn(),
}));

vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({ profile: { id: 'exhibitor-1' }, isLoading: false }),
}));
vi.mock('@/hooks/queries/useMyWaitlistEntries', () => {
  const idle = { mutate: vi.fn(), isPending: false, isError: false, error: null };
  return {
    useMyWaitlistEntries: () => ({
      entries: mocks.entries,
      isLoading: false,
      error: mocks.error,
      withdraw: idle,
      startPayment: idle,
      decline: { ...idle, mutate: mocks.decline },
      refetchWaitlistOffers: vi.fn(),
    }),
  };
});

import { ShowWaitlist } from './ShowWaitlist';

const place = (overrides: Partial<WaitListEntry>) =>
  fromPartial<WaitListEntry>({
    id: 'w-1',
    showId: 'show-1',
    showName: 'Heartland Classic',
    className: 'Interior Master',
    dogName: 'Willow',
    position: 1,
    status: 'offered',
    joinedVia: 'online',
    offerExpiresAt: '2099-01-20T22:00:00Z',
    trialTimezone: 'America/Chicago',
    promotedEntryId: 'entry-9',
    ...overrides,
  });

describe('ShowWaitlist (MYK9-3365)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.entries = [];
    mocks.error = null;
  });

  it('sends payment to My Shows and declines here, after asking', async () => {
    mocks.entries = [place({})];
    render(<ShowWaitlist showId="show-1" />);

    expect(
      screen.getByRole('link', { name: 'Review price and pay for Willow, Interior Master' })
    ).toHaveAttribute('href', '/exhibitor/entries?waitlistOffer=w-1');

    await userEvent.click(
      screen.getByRole('button', { name: 'Decline the spot for Willow, Interior Master' })
    );
    expect(mocks.decline).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Give up spot' }));
    expect(mocks.decline).toHaveBeenCalledWith('w-1');
  });

  it('offers nothing to pay once the claim time has passed', () => {
    mocks.entries = [place({ offerExpiresAt: '2020-01-01T00:00:00Z' })];
    render(<ShowWaitlist showId="show-1" />);

    expect(screen.queryByRole('link', { name: /Review price and pay/ })).not.toBeInTheDocument();
  });

  it("lists only this show's places", () => {
    mocks.entries = [place({ showId: 'show-2', status: 'waiting' })];
    render(<ShowWaitlist showId="show-1" />);

    expect(screen.queryByText('Willow')).not.toBeInTheDocument();
  });

  it('says saved places are unconfirmed when the refresh fails, and offers a retry', () => {
    mocks.entries = [place({ status: 'waiting' })];
    mocks.error = new Error('offline');
    render(<ShowWaitlist showId="show-1" />);

    expect(screen.getByText("We couldn't load your waitlist places")).toBeInTheDocument();
    expect(screen.getByText('Willow')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
