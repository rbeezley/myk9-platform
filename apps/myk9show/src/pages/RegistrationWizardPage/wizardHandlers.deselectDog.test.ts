/**
 * MYK9-2860: unticking a dog on Step 1 prunes its picks, handlers and deferrals through the
 * handler the dog step calls, not just through the pure helpers.
 */
import { describe, expect, it, vi } from 'vitest';
import { createWizardHandlers } from './wizardHandlers';
import type { RegistrationWizardState } from './useRegistrationWizardState';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';
import { makeHandlerKey } from '@/types/show-registration-types';

vi.mock('./submitPaymentStep', () => ({ submitPaymentStep: vi.fn() }));
vi.mock('@/lib/notifications', () => ({
  notifications: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const selection = (dogId: string): ClassSelectionData =>
  ({ dogId, selectedClasses: [{ classId: 'c1' }] }) as unknown as ClassSelectionData;
const handler = { handlerName: 'Sally' } as unknown as HandlerInfo;

describe('handleDogSelectionChange (MYK9-2860)', () => {
  it('drops the unticked dog from class picks, handlers and deferrals', async () => {
    const setClassSelections = vi.fn();
    const setHandlerAssignments = vi.fn();
    const setHandlerClashDeferred = vi.fn();
    const setRegistrationData = vi.fn();
    const state = {
      setClassSelections,
      setHandlerAssignments,
      setHandlerClashDeferred,
      setRegistrationData,
    } as unknown as RegistrationWizardState;

    await createWizardHandlers(state).handleDogSelectionChange(['zuzu']);

    const apply = <T>(setter: ReturnType<typeof vi.fn>, prev: T): T =>
      (setter.mock.calls[0]![0] as (p: T) => T)(prev);
    expect(apply(setClassSelections, [selection('doire'), selection('zuzu')])).toEqual([
      selection('zuzu'),
    ]);
    expect(
      Object.keys(
        apply(setHandlerAssignments, {
          [makeHandlerKey('doire', 'c1')]: handler,
          [makeHandlerKey('zuzu', 'c1')]: handler,
        })
      )
    ).toEqual([makeHandlerKey('zuzu', 'c1')]);
    expect(apply(setHandlerClashDeferred, ['doire+zuzu>doire', 'zuzu+zuzu>zuzu'])).toEqual([
      'zuzu+zuzu>zuzu',
    ]);
  });
});
