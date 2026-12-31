/**
 * MYK9-3137: the Payment step of a late entry taken with no internet. It runs the real agreement
 * hook against the saved device copy and the wizard's own gate. The agreement is shown and must be
 * agreed to; with no saved copy the step stays blocked. It is never skipped.
 */
import React from 'react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useOrganizationAgreement } from '@/hooks/queries/useOrganizationAgreement';
import { saveEntryAgreement } from '@/features/registration/savedEntryAgreement';
import {
  AGREEMENT_MISSING_REASON,
  deriveAgreementGate,
  proceedBlockedReason,
  type ProceedGatingContext,
} from './proceedGating';

const serverCalls = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: () => {
      serverCalls.count += 1;
      throw new Error('the server must not be asked offline');
    },
    auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
  },
}));

const wrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(
    QueryClientProvider,
    { client: new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }) },
    children
  );

/** The Payment step, ready to submit in every way except the agreement. */
const paymentContext = (
  gate: ReturnType<typeof deriveAgreementGate>,
  agreed: boolean
): ProceedGatingContext => ({
  stepId: 'payment',
  selectedDogsCount: 1,
  ownerSelectionOk: true,
  hasSelectedClasses: true,
  entryCount: 1,
  unassignedHandlerCount: 0,
  unansweredHandlerClashCount: 0,
  cartOpenFailed: false,
  totalFees: 25,
  hasPaymentMethod: true,
  needsAgreement: gate.required,
  agreedToEntryAgreement: agreed,
  capacityReady: true,
  entryWindowTimezoneReady: true,
  entryWindowTimezoneUnavailable: false,
  blockedClassCount: 0,
  capacityUnavailable: false,
  agreementUnavailable: gate.unavailable,
  agreementMissing: gate.missing,
  agreementLoadingNow: gate.loadingNow,
});

function useGate(organization: string) {
  const query = useOrganizationAgreement(organization);
  return deriveAgreementGate({
    organization,
    hasAgreement: !!query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isSuccess: query.isSuccess,
    isPlaceholderData: query.isPlaceholderData,
  });
}

describe('late entry Payment step with no internet', () => {
  beforeEach(() => {
    serverCalls.count = 0;
    window.localStorage.clear();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    onlineManager.setOnline(false);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    onlineManager.setOnline(true);
  });

  it('requires the saved agreement to be agreed to before the entry can go on', async () => {
    saveEntryAgreement('AKC', { organization: 'AKC', agreement_text: 'Saved text' });
    const { result } = renderHook(() => useGate('AKC'), { wrapper });

    await waitFor(() => expect(result.current.required).toBe(true));
    expect(proceedBlockedReason(paymentContext(result.current, false))).toBe(
      'Please review and agree to the entry agreement to continue.'
    );
    expect(proceedBlockedReason(paymentContext(result.current, true))).toBeNull();
    expect(serverCalls.count).toBe(0);
  });

  it('stays blocked, never skipped, when this registry was never read on this laptop', async () => {
    const { result } = renderHook(() => useGate('UKC'), { wrapper });

    await waitFor(() => expect(result.current.unavailable).toBe(true));
    expect(proceedBlockedReason(paymentContext(result.current, true))).toContain(
      'could not load the entry agreement'
    );
    expect(serverCalls.count).toBe(0);
  });

  it('blocks a registry whose saved answer is that it has no agreement (MYK9-3827)', async () => {
    saveEntryAgreement('ASCA', null);
    const { result } = renderHook(() => useGate('ASCA'), { wrapper });

    await waitFor(() =>
      expect(result.current).toEqual({
        required: false,
        loadingNow: false,
        unavailable: false,
        missing: true,
      })
    );
    expect(proceedBlockedReason(paymentContext(result.current, true))).toBe(
      AGREEMENT_MISSING_REASON
    );
  });
});
