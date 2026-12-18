import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestQueryClient } from '@/test/utils/testUtils';
import type { WaitlistWaiting } from '@/features/waiting-for-you/waitlistWaiting';
import { WaitlistSpotChoice } from '../WaitlistSpotChoice';
import { useWaitlistSpotDismissalStore } from '../waitlistSpotDismissalStore';

const mocks = vi.hoisted(() => ({
  offer: vi.fn(),
  retry: vi.fn(),
  online: true,
  hours: 48 as number | null,
}));

vi.mock('@/features/waiting-for-you', () => ({
  offerWaitlistSpot: mocks.offer,
  retryWaitlistPaymentLink: mocks.retry,
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => mocks.online }));
vi.mock('@/components/shows/waitListSettingsQuery', () => ({
  waitListSettingsQueryOptions: (showId: string) => ({
    queryKey: ['waitlist-settings', showId],
    queryFn: async () => ({
      config: { waitlistPaymentDeadlineHours: mocks.hours },
      autoOffer: false,
      allowWaitlists: true,
    }),
  }),
}));

type Spot = WaitlistWaiting['openSpots'][number];

const SPOT: Spot = {
  classId: 'c1',
  className: 'Novice A',
  trialId: 't1',
  nextDogName: 'Biscuit',
  nextEntryId: 'w1',
  nextJoinedVia: 'online',
};

const TRIAL_LABELS = new Map([
  ['t1', 'Trial 1 · Sat, Oct 10'],
  ['t2', 'Trial 2 · Sun, Oct 11'],
]);

const waiting = (spots: Partial<Spot>[] = [SPOT]): WaitlistWaiting => ({
  count: spots.length,
  runOut: [],
  openSpots: spots.map(spot => ({ ...SPOT, ...spot })),
});

function renderCard(props: Partial<Parameters<typeof WaitlistSpotChoice>[0]> = {}) {
  const client = createTestQueryClient();
  const view = (extra: Partial<Parameters<typeof WaitlistSpotChoice>[0]> = {}) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <WaitlistSpotChoice
          showId="show-1"
          waitlist={waiting()}
          timeZone="America/New_York"
          trialLabelById={TRIAL_LABELS}
          closedBlock={null}
          {...props}
          {...extra}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const utils = render(view());
  return { ...utils, again: (extra: Parameters<typeof view>[0]) => utils.rerender(view(extra)) };
}

beforeEach(() => {
  mocks.offer.mockReset();
  mocks.offer.mockResolvedValue({ promotedEntryId: 'p1', paymentLink: 'created' });
  mocks.retry.mockReset();
  mocks.online = true;
  mocks.hours = 48;
  useWaitlistSpotDismissalStore.setState({ dismissed: new Set() });
});

describe('WaitlistSpotChoice', () => {
  it('asks about the next dog in line, with the offer first and the waitlist link kept', () => {
    renderCard();
    expect(
      screen.getByText('A spot opened in Novice A (Trial 1 · Sat, Oct 10). Next in line: Biscuit')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual([
      'Offer to Biscuit',
      'Not now',
    ]);
    expect(screen.getByRole('link', { name: 'Open waitlist' })).toHaveAttribute(
      'href',
      expect.stringContaining('/shows/show-1/entries')
    );
  });

  it('asks once, naming the email and the payment window, before anything is sent', async () => {
    renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    expect(
      screen.getByText(/emails the exhibitor and gives them 48 hours to pay/)
    ).toBeInTheDocument();
    expect(mocks.offer).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Offer to Biscuit' })).toBeInTheDocument();
    expect(mocks.offer).not.toHaveBeenCalled();
  });

  it('uses the show’s own payment window', async () => {
    mocks.hours = 24;
    renderCard();
    await waitFor(() => expect(screen.getByTestId('waitlist-spot-card')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    await waitFor(() => expect(screen.getByText(/gives them 24 hours to pay/)).toBeInTheDocument());
  });

  it('says no payment link is sent for a dog entered by mail', async () => {
    renderCard({ waitlist: waiting([{ nextJoinedVia: 'mail_in' }]) });
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    expect(screen.getByText(/entered by mail, so no payment link is sent/)).toBeInTheDocument();
  });

  it('Send offer makes the offer for that waiting entry, and keeps a sent line once the spot is gone', async () => {
    const view = renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    expect(mocks.offer).toHaveBeenCalledWith({
      showId: 'show-1',
      waitlistEntryId: 'w1',
      joinedVia: 'online',
    });
    // The spot leaves the list once it is offered; the card must not vanish under the result.
    view.again({ waitlist: { count: 0, runOut: [], openSpots: [] } });
    expect(await screen.findByText('Offer sent to Biscuit')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByTestId('waitlist-spot-sent')).toBeNull();
  });

  it('keeps "payment link failed" with the deadline and a retry, never "The exhibitor was emailed" (S5)', async () => {
    mocks.offer.mockResolvedValue({ promotedEntryId: 'p1', paymentLink: 'failed' });
    mocks.retry.mockResolvedValue(null);
    const view = renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    view.again({ waitlist: { count: 0, runOut: [], openSpots: [] } });
    const card = await screen.findByTestId('waitlist-spot-link-failed');
    expect(card).toHaveTextContent('Spot held for Biscuit, payment link failed');
    expect(card).toHaveTextContent(/offer ends .*(AM|PM)/);
    expect(card).not.toHaveTextContent('The exhibitor was emailed');
    await userEvent.click(screen.getByRole('button', { name: 'Try payment link again' }));
    expect(mocks.retry).toHaveBeenCalledWith({
      showId: 'show-1',
      waitlistEntryId: 'w1',
      promotedEntryId: 'p1',
    });
    // The link made, the card becomes the ordinary sent line.
    expect(await screen.findByText('Offer sent to Biscuit')).toBeInTheDocument();
    expect(screen.queryByTestId('waitlist-spot-link-failed')).toBeNull();
  });

  it('keeps a failed-link card when another class is offered afterwards, with its own error (S5)', async () => {
    mocks.offer
      .mockResolvedValueOnce({ promotedEntryId: 'p1', paymentLink: 'failed' })
      .mockResolvedValueOnce({ promotedEntryId: 'p2', paymentLink: 'created' });
    const spots = [
      SPOT,
      { ...SPOT, classId: 'c2', className: 'Open B', nextDogName: 'Pip', nextEntryId: 'w2' },
    ];
    const view = renderCard({ waitlist: waiting(spots) });
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    view.again({ waitlist: waiting([spots[1]!]) });
    await screen.findByTestId('waitlist-spot-link-failed');
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Pip' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    view.again({ waitlist: { count: 0, runOut: [], openSpots: [] } });
    expect(await screen.findByText('Offer sent to Pip')).toBeInTheDocument();
    expect(screen.getByTestId('waitlist-spot-link-failed')).toHaveTextContent('Biscuit');
  });

  it('a failed retry says why and keeps the retry', async () => {
    mocks.offer.mockResolvedValue({ promotedEntryId: 'p1', paymentLink: 'failed' });
    mocks.retry.mockResolvedValue('Spot offered, but the payment link could not be created.');
    const view = renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    view.again({ waitlist: { count: 0, runOut: [], openSpots: [] } });
    await screen.findByTestId('waitlist-spot-link-failed');
    await userEvent.click(screen.getByRole('button', { name: 'Try payment link again' }));
    expect(await screen.findByText(/payment link could not be created/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try payment link again' })).toBeEnabled();
  });

  it('tells her when the offer fails and keeps the question', async () => {
    mocks.offer.mockRejectedValue(new Error('boom'));
    renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    expect(await screen.findByText(/couldn't finish offering this spot/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Offer to Biscuit' })).toBeEnabled();
  });

  it('shows the database’s own reason when it refuses on purpose', async () => {
    mocks.offer.mockRejectedValue({
      code: '22023',
      message: 'That trial has already taken place.',
    });
    renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    expect(await screen.findByText(/That trial has already taken place\./)).toBeInTheDocument();
  });

  it('disables the offer offline and says why, keeping the link', () => {
    mocks.online = false;
    renderCard();
    expect(screen.getByRole('button', { name: 'Offer to Biscuit' })).toBeDisabled();
    expect(screen.getByText(/You're offline\. Offers need a connection\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open waitlist' })).toBeInTheDocument();
  });

  it('disables the offer on a closed show with the show’s reason', () => {
    renderCard({ closedBlock: 'This show is closed.' });
    expect(screen.getByRole('button', { name: 'Offer to Biscuit' })).toBeDisabled();
    expect(screen.getByText('This show is closed.')).toBeInTheDocument();
  });

  it('blocks Send offer when the connection drops on the confirmation step, then sends once after reconnect', async () => {
    const view = renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    mocks.online = false;
    view.again({});
    expect(screen.getByRole('button', { name: 'Send offer' })).toBeDisabled();
    expect(screen.getByText(/You're offline\. Offers need a connection\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    expect(mocks.offer).not.toHaveBeenCalled();
    mocks.online = true;
    view.again({});
    await userEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    expect(mocks.offer).toHaveBeenCalledTimes(1);
  });

  it('blocks Send offer when the show closes on the confirmation step, and Cancel still works', async () => {
    const view = renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    view.again({ closedBlock: 'This show is closed.' });
    expect(screen.getByRole('button', { name: 'Send offer' })).toBeDisabled();
    expect(screen.getByText(/This show is closed\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Offer to Biscuit' })).toBeInTheDocument();
    expect(mocks.offer).not.toHaveBeenCalled();
  });

  it('Not now puts the question away, but a different dog in line asks again', async () => {
    const view = renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByTestId('waitlist-spot-card')).toBeNull();
    view.again({ waitlist: waiting([{ nextEntryId: 'w2', nextDogName: 'Rex' }]) });
    expect(screen.getByText(/Next in line: Rex/)).toBeInTheDocument();
  });

  it('names the trial, since a show repeats a class across trials', () => {
    renderCard({ waitlist: waiting([{ trialId: 't2' }]) });
    expect(screen.getByText(/Novice A \(Trial 2 · Sun, Oct 11\)/)).toBeInTheDocument();
  });

  it('drops the confirmation when the dog in line changes, so it never offers to a different dog', async () => {
    const view = renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    expect(screen.getByTestId('waitlist-spot-confirm')).toBeInTheDocument();
    view.again({ waitlist: waiting([{ nextEntryId: 'w2', nextDogName: 'Scout' }]) });
    expect(screen.queryByTestId('waitlist-spot-confirm')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Offer to Scout' })).toBeInTheDocument();
    expect(mocks.offer).not.toHaveBeenCalled();
  });

  it('keeps the sent line beside the next question when another class still has a spot', async () => {
    const view = renderCard({
      waitlist: waiting([SPOT, { classId: 'c2', className: 'Open B', nextEntryId: 'w9' }]),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Offer to Biscuit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send offer' }));
    view.again({ waitlist: waiting([{ classId: 'c2', className: 'Open B', nextEntryId: 'w9' }]) });
    expect(await screen.findByText('Offer sent to Biscuit')).toBeInTheDocument();
    expect(screen.getByTestId('waitlist-spot-card')).toBeInTheDocument();
  });

  it('shows nothing without a spot, or without a dog to offer it to', () => {
    const { container } = renderCard({ waitlist: waiting([{ nextEntryId: null }]) });
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing while the waitlist is not known', () => {
    const { container } = renderCard({ waitlist: null });
    expect(container).toBeEmptyDOMElement();
  });

  it('says how many classes have a spot when several do', () => {
    renderCard({
      waitlist: waiting([{}, { classId: 'c2', className: 'Advanced A', nextEntryId: 'w3' }]),
    });
    expect(screen.getByText(/1 of 2 classes with a spot/)).toBeInTheDocument();
  });
});
