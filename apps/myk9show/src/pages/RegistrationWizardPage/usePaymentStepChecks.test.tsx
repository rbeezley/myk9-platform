/**
 * MYK9-3666: Payment asks again what Classes and the save ask, so a dog taken out here, or one
 * still being sent, never leads to a waitlist place or a refused payment nobody chose.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { staffLimitsFromServer } from '@/features/registration/entryCapacity';
import type { ClassSelectionData, FullClassChoice } from '@/types/show-registration-types';
import {
  CARD_DOG_UNSENT_MESSAGE,
  FORM_MONEY_DOG_UNSENT_MESSAGE,
  WAITLIST_DOG_UNSENT_MESSAGE,
} from './saveEntryOnDevice';

const mocks = vi.hoisted(() => ({
  unsentDog: vi.fn(),
  staffCapacity: vi.fn(),
  availability: vi.fn(),
  triggerSync: vi.fn(),
  sendUnsentDogs: vi.fn(),
  online: vi.fn(),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: mocks.online }));
vi.mock('@/features/registration/entrySaveTarget', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/registration/entrySaveTarget')>()),
  useHasUnsentDog: (dogs: string[], enabled: boolean) => enabled && mocks.unsentDog(dogs),
}));
vi.mock('./saveEntryOnDevice', async importOriginal => ({
  ...(await importOriginal<typeof import('./saveEntryOnDevice')>()),
  sendUnsentDogs: mocks.sendUnsentDogs,
}));
vi.mock('@/hooks/queries/useStaffCapacity', () => ({ useStaffCapacity: mocks.staffCapacity }));
vi.mock('@/hooks/useClassAvailability', () => ({ useClassAvailability: mocks.availability }));
vi.mock(
  '@/components/shows/RegistrationWorkflow/ClassSelectionStep.fullChoice',
  async original => ({
    ...(await original<
      typeof import('@/components/shows/RegistrationWorkflow/ClassSelectionStep.fullChoice')
    >()),
    useDeviceAvailability: () => undefined,
  })
);

import { CARD_OFFLINE_REASON, usePaymentStepChecks } from './usePaymentStepChecks';

const line = (dogId: string, fullClassChoice?: FullClassChoice): ClassSelectionData => ({
  dogId,
  trialId: 't1',
  selectedClasses: [{ classId: 'c1', fullClassChoice }],
});
const serverSays = ({ left = 1, waitlist = true, isFetching = false } = {}) => ({
  isLoading: false,
  isFetching,
  capacity: {
    limits: staffLimitsFromServer([
      { class_id: 'c1', class_remaining: left, class_full: left === 0 },
    ] as unknown as Parameters<typeof staffLimitsFromServer>[0]),
    waitlistClassIds: new Set(waitlist ? ['c1'] : []),
  },
});
const TWO_DOGS = [line('d1'), line('d2', 'waitlist')];

type Params = Parameters<typeof usePaymentStepChecks>[0];
const setup = (overrides: Partial<Params> = {}) => {
  const initialProps: Params = {
    showId: 's1',
    workflowMode: 'secretary_new',
    onPaymentStep: true,
    drawEntry: false,
    classSelections: TWO_DOGS,
    selectedDogs: ['d1', 'd2'],
    paymentMethod: 'check',
    savesOnDevice: false,
    entryAttempt: { current: null },
    triggerSync: mocks.triggerSync,
    ...overrides,
  };
  return { initialProps, ...renderHook(usePaymentStepChecks, { initialProps }) };
};

describe('usePaymentStepChecks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.online.mockReturnValue(true);
    mocks.unsentDog.mockReturnValue(false);
    // One spot left in the class.
    mocks.staffCapacity.mockReturnValue(serverSays());
    mocks.availability.mockReturnValue({
      classes: [{ classId: 'c1', isFull: false, waitlistCount: 0, allowsWaitlist: true }],
    });
  });

  it('asks again when the dog in the last spot is taken out and one is on the waitlist', () => {
    const { result, rerender, initialProps } = setup();
    expect(result.current.fullChoiceUnanswered).toBe(false);
    rerender({ ...initialProps, classSelections: [TWO_DOGS[1]!] });
    expect(result.current.fullChoiceUnanswered).toBe(true);
  });

  it('counts only the dogs still selected', () => {
    const { result } = setup({ selectedDogs: ['d2'] });
    expect(result.current.fullChoiceUnanswered).toBe(true);
  });

  it('asks nothing of an entry that may already be saved: it is sent again as it was', () => {
    mocks.unsentDog.mockReturnValue(true);
    const { result } = setup({
      classSelections: [TWO_DOGS[1]!],
      paymentMethod: 'credit_card',
      entryAttempt: { current: { contentKey: 'k', submissionId: 'x', mayBeSaved: true } },
    });
    expect(result.current).toEqual({
      fullChoiceUnanswered: false,
      checkingClasses: false,
      needsServerReason: null,
    });
  });

  it('is off for an exhibitor and away from Payment', () => {
    const off = {
      fullChoiceUnanswered: false,
      checkingClasses: false,
      needsServerReason: null,
    };
    const alone = { classSelections: [TWO_DOGS[1]!] };
    expect(setup({ ...alone, workflowMode: 'exhibitor' }).result.current).toEqual(off);
    expect(setup({ ...alone, onPaymentStep: false }).result.current).toEqual(off);
  });

  it('tells an exhibitor with no connection that a card needs one', () => {
    mocks.online.mockReturnValue(false);
    const card = { workflowMode: 'exhibitor' as const, paymentMethod: 'credit_card' as const };
    expect(setup(card).result.current.needsServerReason).toBe(CARD_OFFLINE_REASON);
    expect(setup({ ...card, paymentMethod: 'check' }).result.current.needsServerReason).toBeNull();
    expect(setup({ ...card, onPaymentStep: false }).result.current.needsServerReason).toBeNull();
  });

  it.each([
    ['credit_card' as const, [line('d1')], CARD_DOG_UNSENT_MESSAGE],
    ['form_money' as const, [line('d1')], FORM_MONEY_DOG_UNSENT_MESSAGE],
    ['check' as const, TWO_DOGS, WAITLIST_DOG_UNSENT_MESSAGE],
    ['check' as const, [line('d1')], null],
  ])('with a dog still being sent, %s: says why and sends the dog', (method, lines, reason) => {
    mocks.unsentDog.mockReturnValue(true);
    const { result } = setup({ paymentMethod: method, classSelections: lines });
    expect(result.current.needsServerReason).toBe(reason);
    expect(mocks.sendUnsentDogs).toHaveBeenCalledWith(
      { showId: 's1', triggerSync: mocks.triggerSync },
      lines
    );
  });

  it('a dog whose last class was taken out holds nothing back', () => {
    mocks.unsentDog.mockImplementation((dogs: string[]) => dogs.includes('d2'));
    const { result } = setup({
      paymentMethod: 'credit_card',
      classSelections: [line('d1'), { ...line('d2'), selectedClasses: [] }],
    });
    expect(result.current.needsServerReason).toBeNull();
  });

  it('asks again when the waitlist has closed since, whatever the older class list says', () => {
    mocks.staffCapacity.mockReturnValue(serverSays({ left: 0, waitlist: false }));
    expect(setup({ classSelections: [TWO_DOGS[1]!] }).result.current.fullChoiceUnanswered).toBe(
      true
    );
    mocks.staffCapacity.mockReturnValue(serverSays({ left: 0 }));
    expect(setup({ classSelections: [TWO_DOGS[1]!] }).result.current.fullChoiceUnanswered).toBe(
      false
    );
  });

  it('waits for the server to be asked again', () => {
    mocks.staffCapacity.mockReturnValue(serverSays({ isFetching: true }));
    expect(setup().result.current.checkingClasses).toBe(true);
  });

  it('with every dog sent, a card is no question', () => {
    const { result } = setup({ paymentMethod: 'credit_card' });
    expect(result.current.needsServerReason).toBeNull();
    expect(mocks.sendUnsentDogs).not.toHaveBeenCalled();
  });
});
