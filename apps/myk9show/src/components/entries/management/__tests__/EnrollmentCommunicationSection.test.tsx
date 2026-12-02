import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { EnrollmentCommunicationSection } from '../EnrollmentCommunicationSection';

vi.mock('@/features/email-delivery-history', () => ({
  ExhibitorEmailHistory: ({
    recipientEmails,
    registrationId,
  }: {
    recipientEmails: string[];
    registrationId?: string;
  }) => (
    <p>
      History for {recipientEmails.join(', ')}
      {registrationId ? ` filtered to ${registrationId}` : ''}
    </p>
  ),
}));

function renderSection(exhibitorEmail: string) {
  const onEmail = vi.fn();
  render(
    <EnrollmentCommunicationSection
      lastDecisionEmailedAt={undefined}
      canSendDecisionEmail
      onEmail={onEmail}
      showId="show-1"
      recipients={[{ name: 'Sally Owner', email: exhibitorEmail.trim() || null }]}
    />
  );
  return { onEmail };
}

describe('EnrollmentCommunicationSection', () => {
  // MYK9-2483: a mail-in exhibitor with no address was offered a send that could not arrive.
  it.each(['', '   '])('offers no email and says why when no address is on file (%j)', email => {
    renderSection(email);

    expect(screen.queryByRole('button', { name: 'Email Exhibitor' })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'This exhibitor has no email address on file, so no confirmation was sent. Give them their confirmation another way.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/History for/)).not.toBeInTheDocument();
  });

  it('still says why when the decision email is not offered for other reasons', () => {
    render(
      <EnrollmentCommunicationSection
        lastDecisionEmailedAt={undefined}
        canSendDecisionEmail={false}
        onEmail={vi.fn()}
        showId={undefined}
        recipients={[{ name: null, email: null }]}
      />
    );

    expect(screen.getByText(/no email address on file/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Email Exhibitor' })).not.toBeInTheDocument();
  });

  it('keeps Email Exhibitor and the delivery history when an address is on file', () => {
    const { onEmail } = renderSection('sally@example.com');

    screen.getByRole('button', { name: 'Email Exhibitor' }).click();
    expect(onEmail).toHaveBeenCalledTimes(1);
    expect(screen.getByText('History for sally@example.com')).toBeInTheDocument();
    expect(screen.queryByText(/no email address on file/)).not.toBeInTheDocument();
  });

  // MYK9-2506: a form with dogs of two owners keeps one history across both owners' addresses.
  it('shows one history for the form and says which owner has no address', () => {
    render(
      <EnrollmentCommunicationSection
        lastDecisionEmailedAt={undefined}
        canSendDecisionEmail
        onEmail={vi.fn()}
        showId="show-1"
        recipients={[
          { name: 'Owen Owner', email: 'owen@example.com' },
          { name: 'Olive Other', email: 'olive@example.com' },
          { name: 'Nora Noaddress', email: null },
        ]}
      />
    );

    expect(screen.getByRole('button', { name: 'Email Exhibitor' })).toBeInTheDocument();
    expect(screen.getAllByText(/^History for/)).toHaveLength(1);
    expect(screen.getByText('History for owen@example.com, olive@example.com')).toBeInTheDocument();
    expect(screen.getByText(/Nora Noaddress has no email address on file/)).toBeInTheDocument();
  });

  // MYK9-2599: one Resend for the form, whatever the history shows.
  it('offers one Resend confirmation for the form with its registration id', async () => {
    const onResend = vi.fn();
    const { user } = render(
      <EnrollmentCommunicationSection
        lastDecisionEmailedAt={undefined}
        canSendDecisionEmail
        onEmail={vi.fn()}
        showId="show-1"
        recipients={[{ name: 'Sally Owner', email: 'sally@example.com' }]}
        resend={{ registrationId: 'reg-1', onResend, disabled: false }}
      />
    );

    const buttons = screen.getAllByRole('button', { name: 'Resend confirmation' });
    expect(buttons).toHaveLength(1);
    await user.click(buttons[0] as HTMLElement);
    expect(onResend).toHaveBeenCalledWith('reg-1');
  });

  it('offers no Resend without a resend prop or without an address', () => {
    const { unmount } = render(
      <EnrollmentCommunicationSection
        lastDecisionEmailedAt={undefined}
        canSendDecisionEmail
        onEmail={vi.fn()}
        showId="show-1"
        recipients={[{ name: 'Sally Owner', email: 'sally@example.com' }]}
      />
    );
    expect(screen.queryByRole('button', { name: 'Resend confirmation' })).not.toBeInTheDocument();
    unmount();
    render(
      <EnrollmentCommunicationSection
        lastDecisionEmailedAt={undefined}
        canSendDecisionEmail
        onEmail={vi.fn()}
        showId="show-1"
        recipients={[{ name: 'Sally Owner', email: null }]}
        resend={{ registrationId: 'reg-1', onResend: vi.fn(), disabled: false }}
      />
    );
    expect(screen.queryByRole('button', { name: 'Resend confirmation' })).not.toBeInTheDocument();
  });

  it('disables the Resend while one is in flight', () => {
    render(
      <EnrollmentCommunicationSection
        lastDecisionEmailedAt={undefined}
        canSendDecisionEmail
        onEmail={vi.fn()}
        showId={undefined}
        recipients={[{ name: 'Sally Owner', email: 'sally@example.com' }]}
        resend={{ registrationId: 'reg-1', onResend: vi.fn(), disabled: true }}
      />
    );
    expect(screen.getByRole('button', { name: 'Resend confirmation' })).toBeDisabled();
  });

  // MYK9-2599: the receipt filter needs the form's id even on a card with no resend handler.
  it('hands the form registration id to the history without a resend prop', () => {
    render(
      <EnrollmentCommunicationSection
        lastDecisionEmailedAt={undefined}
        canSendDecisionEmail
        onEmail={vi.fn()}
        showId="show-1"
        recipients={[{ name: 'Sally Owner', email: 'sally@example.com' }]}
        registrationId="reg-1"
      />
    );

    expect(screen.getByText('History for sally@example.com filtered to reg-1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resend confirmation' })).not.toBeInTheDocument();
  });
});
