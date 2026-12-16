import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitPaymentStep } from './submitPaymentStep';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';

const submitShowRegistrationMock = vi.hoisted(() => vi.fn());
const submitRegistrationCartCheckoutMock = vi.hoisted(() => vi.fn());
const submitDrawEntryIfRequiredMock = vi.hoisted(() => vi.fn());
const saveExhibitorNoteDraftMock = vi.hoisted(() => vi.fn());
const notificationErrorMock = vi.hoisted(() => vi.fn());

vi.mock('./sendSubmittedEntryEmail', async importOriginal => ({
  ...(await importOriginal<typeof import('./sendSubmittedEntryEmail')>()),
  sendSubmittedEntryEmail: vi.fn(),
}));
vi.mock('@/features/registration/submitShowRegistration', () => ({
  submitShowRegistration: submitShowRegistrationMock,
}));
vi.mock('@/features/registration/registrationCartCheckout', () => ({
  submitRegistrationCartCheckout: submitRegistrationCartCheckoutMock,
}));
vi.mock('@/features/registration/submitOfflineLateEntry', () => ({
  submitOfflineLateEntry: vi.fn(),
}));
vi.mock('./submitDrawEntry', () => ({
  submitDrawEntryIfRequired: submitDrawEntryIfRequiredMock,
}));
vi.mock('@/features/exhibitor-notes/exhibitorNoteDraftStore', () => ({
  saveExhibitorNoteDraft: saveExhibitorNoteDraftMock,
}));
vi.mock('@/lib/notifications', () => ({
  notifications: { error: notificationErrorMock, warning: vi.fn() },
}));

import { makeContextAndOrder } from './submitPaymentStep.testHelpers';

/** MYK9-3095: the exhibitor's note to the secretary is saved before anything is filed or paid. */
describe('submitPaymentStep saves the note to the secretary first (MYK9-3095)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    saveExhibitorNoteDraftMock.mockResolvedValue(undefined);
    submitDrawEntryIfRequiredMock.mockResolvedValue(false);
    submitShowRegistrationMock.mockResolvedValue({
      aborted: false,
      registrationNumber: 'REG-1',
      armbandAssignments: [],
      armbandFailures: [],
    });
    submitRegistrationCartCheckoutMock.mockResolvedValue({ kind: 'redirecting' });
  });

  it.each([
    ['an entry paid by check', 'check' as const, submitShowRegistrationMock],
    ['a card checkout', 'credit_card' as const, submitRegistrationCartCheckoutMock],
  ])(
    '%s: the note is saved for this sign-in and show before the entry is sent',
    async (_l, method, sender) => {
      const order: string[] = [];
      saveExhibitorNoteDraftMock.mockImplementation(async () => {
        order.push('note');
      });
      sender.mockImplementation(async () => {
        order.push('send');
        return method === 'credit_card'
          ? { kind: 'redirecting' }
          : {
              aborted: false,
              registrationNumber: 'REG-1',
              armbandAssignments: [],
              armbandFailures: [],
            };
      });
      const { ctx } = makeContextAndOrder({ paymentMethod: method });

      await submitPaymentStep(ctx);

      expect(saveExhibitorNoteDraftMock).toHaveBeenCalledWith('user-1', 'show-1');
      expect(order.slice(0, 2)).toEqual(['note', 'send']);
    }
  );

  it('a random-draw entry saves the note before the draw request is filed', async () => {
    const order: string[] = [];
    saveExhibitorNoteDraftMock.mockImplementation(async () => {
      order.push('note');
    });
    submitDrawEntryIfRequiredMock.mockImplementation(async () => {
      order.push('draw');
      return true;
    });
    const { ctx } = makeContextAndOrder({ paymentMethod: 'credit_card', drawEntry: true });

    await submitPaymentStep(ctx);

    expect(order).toEqual(['note', 'draw']);
    expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
  });

  it('a note that cannot be saved stops the entry and says why', async () => {
    const message = 'We could not save your note to the secretary.';
    saveExhibitorNoteDraftMock.mockRejectedValue(new PlainEntryError(message));
    const { ctx } = makeContextAndOrder({ paymentMethod: 'credit_card' });

    await submitPaymentStep(ctx);

    expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
    expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    expect(notificationErrorMock).toHaveBeenCalledWith(message);
  });

  it('a staff entry never saves a note as the exhibitor', async () => {
    const { ctx } = makeContextAndOrder({ currentWorkflowMode: 'secretary_new' });

    await submitPaymentStep(ctx);

    expect(saveExhibitorNoteDraftMock).not.toHaveBeenCalled();
  });
});
