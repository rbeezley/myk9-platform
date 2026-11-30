import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { EmailStatusIcon } from '@/components/entries/EmailStatusIcon';

describe('EmailStatusIcon', () => {
  it('renders nothing when status is undefined', () => {
    const { container } = render(<EmailStatusIcon status={undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders green checkmark for delivered', () => {
    render(<EmailStatusIcon status="delivered" />);
    expect(screen.getByTitle('Email delivered')).toBeInTheDocument();
  });

  it('renders yellow clock for sent', () => {
    render(<EmailStatusIcon status="sent" />);
    expect(screen.getByTitle('Email sent, awaiting delivery')).toBeInTheDocument();
  });

  it('renders red warning for bounced', () => {
    render(<EmailStatusIcon status="bounced" />);
    expect(screen.getByTitle(/bounced/i)).toBeInTheDocument();
  });

  it('renders red warning for failed with error tooltip', () => {
    render(<EmailStatusIcon status="failed" errorMessage="Invalid address" />);
    expect(screen.getByTitle(/failed.*invalid address/i)).toBeInTheDocument();
  });

  describe('no address on file', () => {
    it('shows a quiet neutral mark, not a failure', () => {
      const { container } = render(
        <EmailStatusIcon status="failed" errorMessage="missing_recipient" onResend={vi.fn()} />
      );
      expect(screen.getByTitle('No email address on file')).toBeInTheDocument();
      expect(screen.getByText('No email address on file')).toHaveClass('sr-only');
      expect(container.textContent).not.toContain('missing_recipient');
      expect(container.querySelector('.text-destructive')).toBeNull();
      expect(container.querySelector('.text-warning')).toBeNull();
      expect(container.querySelector('.text-muted-foreground')).not.toBeNull();
    });

    // The no-address row stays the newest one until another send is tried, so Resend is the
    // only way to send the confirmation once the secretary adds an address.
    it('keeps Resend, so a confirmation can go out once an address is added', async () => {
      const onResend = vi.fn();
      render(
        <EmailStatusIcon status="failed" errorMessage="missing_recipient" onResend={onResend} />
      );
      await userEvent.click(screen.getByRole('button', { name: 'Resend' }));
      expect(onResend).toHaveBeenCalledTimes(1);
    });

    it('reads the reason the same way with stray whitespace around it', () => {
      const { container } = render(
        <EmailStatusIcon status="failed" errorMessage={' missing_recipient\n'} />
      );
      expect(screen.getByTitle('No email address on file')).toBeInTheDocument();
      expect(container.querySelector('.text-destructive')).toBeNull();
    });
  });

  describe('real failures', () => {
    it('keeps the red mark and Resend for a failed send with an address', async () => {
      const onResend = vi.fn();
      const { container } = render(
        <EmailStatusIcon status="failed" errorMessage="email_delivery_error" onResend={onResend} />
      );
      expect(container.querySelector('.text-destructive')).not.toBeNull();
      expect(
        screen.getByTitle('Email failed: the email service could not send it')
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Resend' }));
      expect(onResend).toHaveBeenCalledTimes(1);
    });

    it('keeps free-text provider messages as they are', () => {
      render(<EmailStatusIcon status="failed" errorMessage="Invalid address" />);
      expect(screen.getByTitle('Email failed: Invalid address')).toBeInTheDocument();
    });

    it.each(['failed', 'bounced'])('never prints an unknown code for %s', status => {
      const { container } = render(
        <EmailStatusIcon status={status} errorMessage="some_unknown_code" />
      );
      expect(container.textContent).not.toContain('some_unknown_code');
      expect(
        screen.getByTitle(status === 'failed' ? 'Email failed' : 'Email bounced')
      ).toBeInTheDocument();
    });

    it('translates a bounced code too', () => {
      const { container } = render(
        <EmailStatusIcon status="bounced" errorMessage="provider_http_500" />
      );
      expect(container.textContent).not.toContain('provider_http_500');
      expect(screen.getByTitle('Email bounced: the email service refused it')).toBeInTheDocument();
    });

    it.each([
      ['email_not_configured', 'email sending is not set up'],
      ['recipient_unresolved', 'no recipient could be found'],
      ['recipient_unavailable', 'no recipient could be found'],
      ['provider_http_422', 'the email service refused it'],
    ])('says %s in plain words', (code, words) => {
      const { container } = render(<EmailStatusIcon status="failed" errorMessage={code} />);
      expect(screen.getByTitle(`Email failed: ${words}`)).toBeInTheDocument();
      expect(container.textContent).not.toContain(code);
    });
  });
});
