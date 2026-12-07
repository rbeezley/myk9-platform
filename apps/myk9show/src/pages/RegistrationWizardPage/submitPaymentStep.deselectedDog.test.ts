/**
 * MYK9-2860: whatever reaches submit, a dog no longer selected on Step 1 is never filed or billed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitPaymentStep } from './submitPaymentStep';
import type { ClassSelectionData } from '@/types/show-registration-types';
import { makeContextAndOrder } from './submitPaymentStep.testHelpers';

const submitShowRegistrationMock = vi.hoisted(() => vi.fn());

vi.mock('@/features/registration/submitShowRegistration', () => ({
  submitShowRegistration: submitShowRegistrationMock,
}));
vi.mock('@/features/registration/registrationCartCheckout', () => ({
  submitRegistrationCartCheckout: vi.fn(),
}));
vi.mock('@/features/registration/submitOfflineLateEntry', () => ({
  submitOfflineLateEntry: vi.fn(),
}));
vi.mock('@/lib/notifications', () => ({
  notifications: { error: vi.fn(), warning: vi.fn() },
}));

const selection = (dogId: string): ClassSelectionData =>
  ({ dogId, selectedClasses: [{ classId: 'class-1' }] }) as unknown as ClassSelectionData;

describe('submitPaymentStep with a deselected dog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    submitShowRegistrationMock.mockResolvedValue({
      aborted: false,
      registrationNumber: 'REG-1',
      armbandAssignments: [],
      armbandFailures: [],
    });
  });

  it('files only the dog still selected', async () => {
    const { ctx } = makeContextAndOrder({
      classSelections: [selection('doire'), selection('zuzu')],
      selectedDogIds: new Set(['zuzu']),
    });
    await submitPaymentStep(ctx);
    expect(submitShowRegistrationMock).toHaveBeenCalledWith(
      expect.objectContaining({ classSelections: [selection('zuzu')] })
    );
  });
});
