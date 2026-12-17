import { beforeEach, describe, expect, it, vi } from 'vitest';
import { offerWaitlistSpot, retryWaitlistPaymentLink } from '../offerWaitlistSpot';

const mocks = vi.hoisted(() => ({
  promote: vi.fn(),
  message: vi.fn(),
  invoke: vi.fn(),
  warning: vi.fn(),
  linkMessage: vi.fn(),
}));

vi.mock('@/services/database/waitlists', () => ({
  promoteWaitlistEntry: mocks.promote,
  sendWaitlistOfferMessage: mocks.message,
}));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: mocks.invoke } } }));
vi.mock('sonner', () => ({ toast: { warning: mocks.warning } }));
vi.mock('@/services/LoggingService', () => ({ logger: { error: vi.fn() } }));
vi.mock('@/components/entries/management/paymentLinkMessages', () => ({
  readPaymentLinkServerMessage: mocks.linkMessage,
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.promote.mockResolvedValue('promoted-1');
  mocks.message.mockResolvedValue('sent');
  mocks.invoke.mockResolvedValue({ data: { url: 'https://pay.example/1' }, error: null });
  mocks.linkMessage.mockResolvedValue(null);
});

describe('offerWaitlistSpot', () => {
  it('promotes the waiting entry, makes the payment link for the promoted entry, and tells the exhibitor with it', async () => {
    await offerWaitlistSpot({ showId: 'show-1', waitlistEntryId: 'w1', joinedVia: 'online' });
    expect(mocks.promote).toHaveBeenCalledWith('w1');
    expect(mocks.invoke).toHaveBeenCalledWith(
      'stripe-payment-link',
      expect.objectContaining({ body: expect.objectContaining({ entry_ids: ['promoted-1'] }) })
    );
    expect(mocks.message).toHaveBeenCalledWith('w1', 'https://pay.example/1');
    expect(mocks.warning).not.toHaveBeenCalled();
  });

  it('makes no payment link for a dog entered by mail', async () => {
    await offerWaitlistSpot({ showId: 'show-1', waitlistEntryId: 'w1', joinedVia: 'mail_in' });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.message).toHaveBeenCalledWith('w1', null);
  });

  it('throws the server’s refusal and sends nothing else', async () => {
    mocks.promote.mockRejectedValue(new Error('refused'));
    await expect(
      offerWaitlistSpot({ showId: 'show-1', waitlistEntryId: 'w1', joinedVia: 'online' })
    ).rejects.toThrow('refused');
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it('still offers, and warns, when the payment link cannot be made', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: new Error('down') });
    await offerWaitlistSpot({ showId: 'show-1', waitlistEntryId: 'w1', joinedVia: 'online' });
    expect(mocks.warning).toHaveBeenCalledWith(
      expect.stringContaining('payment link could not be created')
    );
    expect(mocks.message).toHaveBeenCalledWith('w1', null);
  });

  it('warns that an exhibitor with no account must be told another way', async () => {
    mocks.message.mockResolvedValue('no_account');
    await offerWaitlistSpot({ showId: 'show-1', waitlistEntryId: 'w1', joinedVia: 'online' });
    expect(mocks.warning).toHaveBeenCalledWith(expect.stringContaining('no app account yet'));
  });

  it('reports how the payment link ended, so the card can keep a failure on screen (S5)', async () => {
    const ok = await offerWaitlistSpot({
      showId: 'show-1',
      waitlistEntryId: 'w1',
      joinedVia: 'online',
    });
    expect(ok).toEqual({ promotedEntryId: 'promoted-1', paymentLink: 'created' });
    const mail = await offerWaitlistSpot({
      showId: 'show-1',
      waitlistEntryId: 'w1',
      joinedVia: 'mail_in',
    });
    expect(mail.paymentLink).toBe('not_needed');
    mocks.invoke.mockResolvedValue({ data: null, error: new Error('down') });
    const failed = await offerWaitlistSpot({
      showId: 'show-1',
      waitlistEntryId: 'w1',
      joinedVia: 'online',
    });
    expect(failed).toEqual({ promotedEntryId: 'promoted-1', paymentLink: 'failed' });
  });
});

describe('retryWaitlistPaymentLink', () => {
  it('makes the link for the already promoted entry and sends it, without promoting again', async () => {
    const result = await retryWaitlistPaymentLink({
      showId: 'show-1',
      waitlistEntryId: 'w1',
      promotedEntryId: 'promoted-1',
    });
    expect(result).toBeNull();
    expect(mocks.promote).not.toHaveBeenCalled();
    expect(mocks.message).toHaveBeenCalledWith('w1', 'https://pay.example/1');
  });

  it('returns the words for a failure and sends nothing', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: new Error('down') });
    const result = await retryWaitlistPaymentLink({
      showId: 'show-1',
      waitlistEntryId: 'w1',
      promotedEntryId: 'promoted-1',
    });
    expect(result).toContain('payment link could not be created');
    expect(mocks.message).not.toHaveBeenCalled();
  });
});
