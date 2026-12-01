/**
 * MYK9-2440: the one PermissionGuard reads database permissions only, so the
 * mail-in payment choices and the status panel show for a staff role only when
 * that role holds the codes. This runs the REAL guard (only `useRBAC` is faked)
 * against the grants the live database holds, read 2026-11-27 after migration
 * 20261127174700_myk9_2440_admin_registration_grants:
 *
 *   select r.name, p.code from role_permissions rp
 *   join roles r on r.id = rp.role_id join permissions p on p.id = rp.permission_id
 *   where r.name in ('secretary','club_admin','site_admin') and p.code like 'registration:%';
 *
 * An exhibitor with no registration grants is the control: the same render
 * hides every guarded control, so a pass is not the guard rendering children
 * unconditionally.
 */
import React from 'react';
import { render, screen } from '@/test/utils/testUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makePaymentResolution } from '@/test/utils/paymentResolution';
import { SecretaryPaymentManagement } from '../PaymentStep/SecretaryPaymentManagement';
import { PaymentStep } from '../PaymentStep';
import { PaymentMethodSelector } from '../PaymentStep/PaymentMethodSelector';
import { RegistrationManagementPanel } from '../RegistrationManagementPanel';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';

const LIVE_REGISTRATION_GRANTS: Record<string, string[]> = {
  secretary: [
    'registration:assign_armbands',
    'registration:bulk_operations',
    'registration:create_exhibitor',
    'registration:manage_payments',
    'registration:manage_status',
    'registration:mark_payment',
    'registration:override_fees',
    'registration:register_any',
    'registration:view_all_dogs',
  ],
  club_admin: [
    'registration:manage_status',
    'registration:mark_payment',
    'registration:override_fees',
    'registration:view_all_dogs',
  ],
  site_admin: [
    'registration:manage_status',
    'registration:mark_payment',
    'registration:override_fees',
    'registration:view_all_dogs',
  ],
  exhibitor: [],
};

const rbac = vi.hoisted(() => ({ role: 'secretary', grants: null as string[] | null }));

vi.mock('@/hooks/useRBAC', () => ({
  useRBAC: () => ({
    hasPermission: (code: string) =>
      (rbac.grants ?? LIVE_REGISTRATION_GRANTS[rbac.role] ?? []).includes(code),
    userRoles: [{ is_active: true, expires_at: null, role: { name: rbac.role } }],
    isLoading: false,
  }),
}));
vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({ dogs: [{ id: 'dog-1', callName: 'Buddy' }] }),
}));
vi.mock('@/hooks/useEntryWindowTimezone', () => ({
  useEntryWindowTimezone: () => ({
    timeZone: 'America/New_York',
    isReady: true,
    isUnavailable: false,
  }),
}));

function renderStaffChoices(canUseDeskPaymentActions = true) {
  return render(
    <PaymentStep
      staffWorkflow
      paymentResolution={makePaymentResolution({
        paymentMethod: '',
        cardCheckoutAvailable: false,
        isOnBehalf: true,
        canUseDeskPaymentActions,
      })}
      selectedDogs={['dog-1']}
      paymentMethod=""
      onPaymentMethodChange={vi.fn()}
      onPaymentDetailsChange={vi.fn()}
      getPaymentDetails={() => ({})}
    />
  );
}

function renderStatusPanel(allowManage = true) {
  return render(
    <RegistrationManagementPanel
      allowManage={allowManage}
      registrationNumber="R-1"
      selectedDogs={['dog-1']}
      classSelectionsCount={1}
      totalFees={30}
      entryStatus={EntryStatus.PENDING}
      paymentStatus={PaymentStatus.PENDING}
      paymentMethod="check"
      armbandAssignments={[]}
    />
  );
}

const STAFF = ['secretary', 'club_admin', 'site_admin'];

describe('staff roles keep the mail-in payment and status controls (MYK9-2440)', () => {
  beforeEach(() => {
    rbac.role = 'secretary';
    rbac.grants = null;
  });

  it.each(STAFF)('%s sees Check received, Cash received and Paid by a club or group', role => {
    rbac.role = role;
    renderStaffChoices();
    expect(screen.getByRole('button', { name: /^Check received/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Cash received/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Paid by a club or group/ })).toBeInTheDocument();
  });

  it.each(STAFF)('%s sees the secretary and group payment options', role => {
    rbac.role = role;
    render(
      <PaymentMethodSelector
        paymentMethod=""
        onPaymentMethodChange={vi.fn()}
        acceptedMethods={{ check: true, cash: true }}
        allowDeskPayment
      />
    );
    expect(screen.getByText('Secretary Payment (Already Received)')).toBeInTheDocument();
    expect(screen.getByText('Group/Club Payment')).toBeInTheDocument();
  });

  it.each(STAFF)('%s sees the registration status panel', role => {
    rbac.role = role;
    renderStatusPanel();
    expect(screen.getByText('Registration Management')).toBeInTheDocument();
  });

  it.each(STAFF)('%s holding the codes at ANOTHER club sees none of the paid choices', role => {
    rbac.role = role;
    const choices = renderStaffChoices(false);
    expect(screen.queryByRole('button', { name: /^Check received/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cash received/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Paid by a club or group/ })
    ).not.toBeInTheDocument();
    choices.unmount();

    const selector = render(
      <PaymentMethodSelector
        paymentMethod=""
        onPaymentMethodChange={vi.fn()}
        acceptedMethods={{ check: true, cash: true }}
        allowDeskPayment={false}
      />
    );
    expect(screen.queryByText('Secretary Payment (Already Received)')).not.toBeInTheDocument();
    expect(screen.queryByText('Group/Club Payment')).not.toBeInTheDocument();
    selector.unmount();

    renderStatusPanel(false);
    expect(screen.queryByText('Registration Management')).not.toBeInTheDocument();
  });

  // The wizard's selection clears (and submit sees nothing) when the person may not use it.
  function renderHolding(
    heldMethod: 'secretary_paid' | 'waived',
    grants: { canMarkPayment: boolean; canOverrideFees: boolean },
    onThisShow = true
  ) {
    const onPaymentMethodClear = vi.fn();
    render(
      <PaymentStep
        staffWorkflow
        paymentResolution={makePaymentResolution({
          paymentMethod: heldMethod,
          cardCheckoutAvailable: false,
          isOnBehalf: true,
          canUseDeskPaymentActions: onThisShow,
          ...grants,
        })}
        selectedDogs={['dog-1']}
        paymentMethod={heldMethod}
        onPaymentMethodChange={vi.fn()}
        onPaymentMethodClear={onPaymentMethodClear}
        onPaymentDetailsChange={vi.fn()}
        getPaymentDetails={() => ({})}
      />
    );
    return onPaymentMethodClear;
  }

  it('a wrong-club staffer does not keep the secretary_paid default selected (MYK9-2520)', () => {
    const clear = renderHolding(
      'secretary_paid',
      { canMarkPayment: true, canOverrideFees: true },
      false
    );
    expect(clear).toHaveBeenCalled();
    expect(
      screen.queryByText('Choose whether a check or cash came with this entry.')
    ).not.toBeInTheDocument();
  });

  it('override_fees without mark_payment does not keep secretary_paid selected', () => {
    const clear = renderHolding('secretary_paid', { canMarkPayment: false, canOverrideFees: true });
    expect(clear).toHaveBeenCalled();
  });

  it('mark_payment without override_fees does not keep waived selected', () => {
    const clear = renderHolding('waived', { canMarkPayment: true, canOverrideFees: false });
    expect(clear).toHaveBeenCalled();
  });

  it('the matching grant keeps its method', () => {
    expect(
      renderHolding('secretary_paid', { canMarkPayment: true, canOverrideFees: false })
    ).not.toHaveBeenCalled();
  });

  it('the secretary-paid hint needs the mark_payment code, not just override_fees', () => {
    rbac.grants = ['registration:override_fees'];
    render(
      <SecretaryPaymentManagement paymentMethod="secretary_paid" onPaymentMethodChange={vi.fn()} />
    );
    expect(screen.queryByText(/Now choose cash or check/)).not.toBeInTheDocument();
  });

  it('the desk card gives each shortcut only to the code that guards it (MYK9-2520)', () => {
    rbac.grants = ['registration:mark_payment'];
    const paidOnly = render(
      <SecretaryPaymentManagement paymentMethod="" onPaymentMethodChange={vi.fn()} />
    );
    expect(screen.getByRole('button', { name: /Paid by cash or check/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Make free/ })).not.toBeInTheDocument();
    paidOnly.unmount();

    rbac.grants = ['registration:override_fees'];
    render(<SecretaryPaymentManagement paymentMethod="" onPaymentMethodChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Make free/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Paid by cash or check/ })).not.toBeInTheDocument();
  });

  it('an exhibitor with no registration grants sees none of them', () => {
    rbac.role = 'exhibitor';
    const choices = renderStaffChoices();
    expect(screen.queryByRole('button', { name: /^Check received/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cash received/ })).not.toBeInTheDocument();
    choices.unmount();

    const selector = render(
      <PaymentMethodSelector
        paymentMethod=""
        onPaymentMethodChange={vi.fn()}
        acceptedMethods={{ check: true, cash: true }}
      />
    );
    expect(screen.queryByText('Secretary Payment (Already Received)')).not.toBeInTheDocument();
    expect(screen.queryByText('Group/Club Payment')).not.toBeInTheDocument();
    selector.unmount();

    renderStatusPanel();
    expect(screen.queryByText('Registration Management')).not.toBeInTheDocument();
  });
});
