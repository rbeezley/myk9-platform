import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { DevicePayment } from '../deskPaymentDevice';
import { ShowDeskPaymentsOnDevice } from '../ShowDeskPaymentsOnDevice';
import { ShowDeskUnsentPaymentsLine } from '../ShowDeskUnsentPaymentsLine';

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  account: vi.fn(),
  checkRefusedPayment: vi.fn(),
  ledgerHas: vi.fn(),
}));

vi.mock('../deskPaymentDevice', () => ({
  DESK_PAYMENTS_CHANGED_EVENT: 'myk9:desk-payments-changed',
  deviceAccount: mocks.account,
  readDeskPaymentsOnDevice: mocks.read,
  announceDeskPaymentsChanged: vi.fn(),
}));
vi.mock('../sendDeskPayment', () => ({
  checkRefusedPayment: mocks.checkRefusedPayment,
  removeSavedPayment: vi.fn(),
  refusalText: (error: string | undefined) => error ?? '',
}));
vi.mock('@/services/database/show-payments', () => ({
  ledgerHasClientPayment: mocks.ledgerHas,
}));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: { retryFailedMutation: vi.fn() },
}));

function payment(overrides: Partial<DevicePayment> = {}): DevicePayment {
  return {
    mutationId: 'm1',
    clientPaymentId: 'pay-1',
    enrollmentId: 'form-1',
    entryId: undefined,
    entryNotSaved: false,
    showId: 'show-1',
    ownerId: 'user-1',
    state: 'waiting',
    errorCode: undefined,
    error: undefined,
    amount: 25,
    method: 'cash',
    receivedOn: '2026-09-17',
    reference: null,
    ...overrides,
  };
}

describe('payments saved on this device, show-wide (MYK9-2480)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.account.mockReturnValue('user-1');
    mocks.checkRefusedPayment.mockResolvedValue('not-recorded');
  });

  it("lists this show's payments with whose form it is and a link to that form", async () => {
    mocks.read.mockResolvedValue([
      payment(),
      payment({ mutationId: 'm2', enrollmentId: 'form-2', state: 'stopped', method: 'check' }),
      payment({ mutationId: 'm3', ownerId: 'user-2' }),
      payment({ mutationId: 'm4', showId: 'show-2' }),
    ]);
    render(
      <ShowDeskPaymentsOnDevice
        showId="show-1"
        payerByForm={new Map([['form-1', 'Jane Mitchell']])}
      />
    );

    expect(await screen.findByText('Payments saved on this device')).toBeInTheDocument();
    expect(screen.getByText(/1 payment waiting to send, 1 payment not sending\./)).toBeVisible();
    expect(screen.getByTestId('desk-payment-waiting')).toHaveTextContent(
      'Jane Mitchell: Cash $25, received Sep 17.'
    );
    // A form whose entries did not load (or are gone) is still listed.
    expect(screen.getByTestId('desk-payment-stopped')).toHaveTextContent(
      'Entry form: Check $25, received Sep 17.'
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
    const links = screen.getAllByRole('link', { name: 'Open the entry form' });
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      '/shows/show-1/entries?registration=form-1',
      '/shows/show-1/entries?registration=form-2',
    ]);
    expect(screen.getByTestId('desk-payment-others')).toHaveTextContent(
      '1 payment saved on this device by another account'
    );
  });

  it('offers Remove for a refused payment only after the ledger says it was never recorded', async () => {
    let answer: (value: string) => void = () => {};
    mocks.checkRefusedPayment.mockReturnValue(
      new Promise(resolve => {
        answer = resolve;
      })
    );
    mocks.read.mockResolvedValue([
      payment({ state: 'refused', errorCode: '22023', error: 'This show was deleted.' }),
    ]);
    render(<ShowDeskPaymentsOnDevice showId="show-1" />);

    expect(await screen.findByTestId('desk-payment-refusal-checking')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    await act(async () => answer('not-recorded'));
    expect(await screen.findByRole('button', { name: 'Remove' })).toBeVisible();
  });

  it('says the device could not be read, never nothing', async () => {
    mocks.read.mockRejectedValue(new Error('IndexedDB closed'));
    render(<ShowDeskPaymentsOnDevice showId="show-1" />);
    expect(await screen.findByTestId('desk-payments-unreadable')).toHaveTextContent(
      'could not be read'
    );
  });

  it('shows nothing when this show has no saved payments', async () => {
    mocks.read.mockResolvedValue([payment({ showId: 'show-2' })]);
    const { container } = render(<ShowDeskPaymentsOnDevice showId="show-1" />);
    await waitFor(() => expect(mocks.read).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe('Show Desk line for payments saved on this device (MYK9-2480)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.account.mockReturnValue('user-1');
  });

  it('counts every saved payment for the show and links to Close the show', async () => {
    mocks.read.mockResolvedValue([
      payment(),
      payment({ mutationId: 'm2', ownerId: 'user-2' }),
      payment({ mutationId: 'm3', showId: 'show-2' }),
    ]);
    render(<ShowDeskUnsentPaymentsLine showId="show-1" />);
    expect(await screen.findByTestId('show-desk-unsent-payments')).toHaveTextContent(
      '2 payments saved on this device are not confirmed.'
    );
    expect(screen.getByRole('link', { name: 'See payments' })).toHaveAttribute(
      'href',
      '/shows/show-1/results?step=close'
    );
  });

  it('follows the queue: the line goes once the payment is sent', async () => {
    mocks.read.mockResolvedValue([payment()]);
    render(<ShowDeskUnsentPaymentsLine showId="show-1" />);
    expect(await screen.findByTestId('show-desk-unsent-payments')).toBeVisible();
    mocks.read.mockResolvedValue([]);
    act(() => {
      window.dispatchEvent(new Event('replication:upload-complete'));
    });
    await waitFor(() => expect(screen.queryByTestId('show-desk-unsent-payments')).toBeNull());
  });

  it('says so when the device cannot be read', async () => {
    mocks.read.mockRejectedValue(new Error('IndexedDB closed'));
    render(<ShowDeskUnsentPaymentsLine showId="show-1" />);
    expect(await screen.findByTestId('show-desk-unsent-payments')).toHaveTextContent(
      'could not be read'
    );
  });
});
