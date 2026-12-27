import { describe, expect, it } from 'vitest';
import {
  defaultPaymentForMode,
  resolveRegistrationCapacityGate,
  shouldEnableRegistrationCapacityCheck,
} from './useRegistrationWizardState';

describe('defaultPaymentForMode', () => {
  it('keeps exhibitors on online checkout by default', () => {
    expect(defaultPaymentForMode('exhibitor')).toBe('credit_card');
  });

  it('defaults secretary mail-in mode to recording payment already received', () => {
    expect(defaultPaymentForMode('secretary_new')).toBe('secretary_paid');
  });

  it('leaves non-secretary staff modes explicit', () => {
    expect(defaultPaymentForMode('club_admin')).toBeUndefined();
    expect(defaultPaymentForMode('site_admin')).toBeUndefined();
  });
});

describe('shouldEnableRegistrationCapacityCheck', () => {
  it('checks for exhibitors only', () => {
    expect(shouldEnableRegistrationCapacityCheck('exhibitor')).toBe(true);
    expect(shouldEnableRegistrationCapacityCheck('secretary_new')).toBe(false);
  });

  it('does not let a retained exhibitor error block secretary mode after RBAC resolves', () => {
    const exhibitorState = resolveRegistrationCapacityGate({
      enabled: true,
      isLoading: false,
      error: 'availability unavailable',
      unknownClassCount: 0,
    });
    const secretaryState = resolveRegistrationCapacityGate({
      enabled: false,
      isLoading: false,
      error: 'availability unavailable',
      unknownClassCount: 0,
    });

    expect(exhibitorState.capacityReady).toBe(false);
    expect(secretaryState).toEqual({
      capacityReady: true,
      capacityUnavailable: false,
    });
  });
});
