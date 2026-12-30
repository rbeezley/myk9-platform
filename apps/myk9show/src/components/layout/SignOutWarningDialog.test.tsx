import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { readRingAlertsOff } from '@/services/notifications/ringAlertsOffNotice';
import { SignOutWarningDialog } from './SignOutWarningDialog';
import type { SignOutWarningContext } from './signOutGuard';

function renderDialog(context: SignOutWarningContext) {
  return render(<SignOutWarningDialog context={context} onCancel={vi.fn()} onConfirm={vi.fn()} />);
}

describe('SignOutWarningDialog (MYK9-2013)', () => {
  it.each(['unsent', 'staff-online', 'offline'] as const)(
    'names the unsent count in the %s mode',
    mode => {
      renderDialog({ mode, unsent: { scores: 2, otherChanges: 0 } });
      expect(screen.getByRole('alertdialog', { name: '2 scores not sent' })).toBeInTheDocument();
      expect(screen.getByText(/keep this phone on and connected/)).toBeInTheDocument();
    }
  );

  it('keeps the offline lockout line next to the count', () => {
    renderDialog({ mode: 'offline', unsent: { scores: 1, otherChanges: 0 } });
    expect(
      screen.getByText(/cannot sign back in until you have internet again/)
    ).toBeInTheDocument();
  });

  it('says the phone could not be checked when the read failed', () => {
    renderDialog({ mode: 'unsent', unsent: null });
    expect(screen.getByRole('alertdialog', { name: 'Sign out?' })).toBeInTheDocument();
    expect(screen.getByText(/could not be checked/)).toBeInTheDocument();
  });

  it('puts the ring alerts line inside the offline guard and marks it told (MYK9-3817)', () => {
    localStorage.clear();
    renderDialog({ mode: 'offline', unsent: null, alertsOn: true });
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      'Ring alerts will stop on this device until you sign in again.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sign out anyway' }));
    expect(readRingAlertsOff()).toBe('told');
  });

  it('says nothing about ring alerts when they are off', () => {
    renderDialog({ mode: 'offline', unsent: null });
    expect(screen.queryByText(/Ring alerts/)).not.toBeInTheDocument();
  });

  it('keeps the staff wording when nothing is unsent', () => {
    renderDialog({ mode: 'staff-online', unsent: { scores: 0, otherChanges: 0 } });
    expect(screen.getByText('Sign out before a show?')).toBeInTheDocument();
    expect(screen.queryByText(/not sent/)).not.toBeInTheDocument();
  });
});
