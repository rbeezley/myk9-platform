import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitPaymentStep } from './submitPaymentStep';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';

const submitShowRegistrationMock = vi.hoisted(() => vi.fn());
const submitRegistrationCartCheckoutMock = vi.hoisted(() => vi.fn());
const submitOfflineLateEntryMock = vi.hoisted(() => vi.fn());
const notificationErrorMock = vi.hoisted(() => vi.fn());
const notificationWarningMock = vi.hoisted(() => vi.fn());
const sendSubmittedEntryEmailMock = vi.hoisted(() => vi.fn());

vi.mock('./sendSubmittedEntryEmail', async importOriginal => ({
  ...(await importOriginal<typeof import('./sendSubmittedEntryEmail')>()),
  sendSubmittedEntryEmail: sendSubmittedEntryEmailMock,
}));

vi.mock('@/features/registration/submitShowRegistration', () => ({
  submitShowRegistration: submitShowRegistrationMock,
}));

vi.mock('@/features/registration/registrationCartCheckout', () => ({
  submitRegistrationCartCheckout: submitRegistrationCartCheckoutMock,
}));

vi.mock('@/features/registration/submitOfflineLateEntry', () => ({
  submitOfflineLateEntry: submitOfflineLateEntryMock,
}));

vi.mock('@/lib/notifications', () => ({
  notifications: {
    error: notificationErrorMock,
    warning: notificationWarningMock,
  },
}));

import { makeContextAndOrder } from './submitPaymentStep.testHelpers';

/** MYK9-3064: the exhibitor's waiver ticks are recorded before anything is filed or paid. */
describe('submitPaymentStep records club waivers first (MYK9-3064)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
  ])('%s: acceptances are recorded before the entry is sent', async (_label, method, sender) => {
    const order: string[] = [];
    const recordWaiverAcceptances = vi.fn(async () => {
      order.push('record');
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
    const { ctx } = makeContextAndOrder({ paymentMethod: method, recordWaiverAcceptances });

    await submitPaymentStep(ctx);

    expect(order.slice(0, 2)).toEqual(['record', 'send']);
  });

  it('a refused acceptance stops the entry and says why', async () => {
    const message = 'The club changed Grounds rules while you were entering.';
    const refreshWaivers = vi.fn();
    const { ctx } = makeContextAndOrder({
      paymentMethod: 'credit_card',
      recordWaiverAcceptances: vi.fn(async () => {
        throw new PlainEntryError(message);
      }),
      refreshWaivers,
    });

    await submitPaymentStep(ctx);

    expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
    expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    expect(notificationErrorMock).toHaveBeenCalledWith(message);
    // Codex PR 5286: any refusal reloads the list, so a new waiver asks for its tick here.
    expect(refreshWaivers).toHaveBeenCalledTimes(1);
  });

  it('an exhibitor records her follow tick right after the acceptances and before anything is sent; staff never do', async () => {
    const order: string[] = [];
    const recordWaiverAcceptances = vi.fn(async () => {
      order.push('record');
    });
    const followHostingClub = vi.fn(async () => {
      order.push('tick');
    });
    submitShowRegistrationMock.mockImplementation(async () => {
      order.push('send');
      return {
        aborted: false,
        registrationNumber: 'REG-1',
        armbandAssignments: [],
        armbandFailures: [],
      };
    });
    const { ctx } = makeContextAndOrder({
      paymentMethod: 'check',
      recordWaiverAcceptances,
      followHostingClub,
    });
    await submitPaymentStep(ctx);
    expect(order.slice(0, 3)).toEqual(['record', 'tick', 'send']);

    const staffTick = vi.fn();
    const { ctx: staffCtx } = makeContextAndOrder({
      paymentMethod: 'check',
      currentWorkflowMode: 'secretary_new',
      followHostingClub: staffTick,
    });
    await submitPaymentStep(staffCtx);
    expect(staffTick).not.toHaveBeenCalled();
  });

  it("a staff entry records the desk's paper waivers before it files anything (part 3b)", async () => {
    const order: string[] = [];
    const recordWaiverAcceptances = vi.fn(async () => {
      order.push('record');
    });
    submitShowRegistrationMock.mockImplementation(async () => {
      order.push('send');
      return {
        aborted: false,
        registrationNumber: 'REG-1',
        armbandAssignments: [],
        armbandFailures: [],
      };
    });
    const { ctx } = makeContextAndOrder({
      currentWorkflowMode: 'secretary_new',
      paymentMethod: 'check',
      recordWaiverAcceptances,
    });

    await submitPaymentStep(ctx);

    expect(recordWaiverAcceptances).toHaveBeenCalledTimes(1);
    expect(order.slice(0, 2)).toEqual(['record', 'send']);
  });

  it('a refused paper waiver stops a staff entry before it is filed', async () => {
    const message = 'This show needs club waivers, and paper waivers can only be recorded online.';
    const { ctx } = makeContextAndOrder({
      currentWorkflowMode: 'secretary_new',
      paymentMethod: 'check',
      recordWaiverAcceptances: vi.fn(async () => {
        throw new PlainEntryError(message);
      }),
    });

    await submitPaymentStep(ctx);

    expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    expect(notificationErrorMock).toHaveBeenCalledWith(message);
  });
});
