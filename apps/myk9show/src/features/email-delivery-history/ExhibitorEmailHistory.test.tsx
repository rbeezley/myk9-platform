import { screen } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { ExhibitorEmailHistory } from './ExhibitorEmailHistory';
import type { EmailDeliveryHistoryPage } from './api';

const { mockFetch, mockFetchContent } = vi.hoisted(() => ({
  mockFetch: vi.fn<(...args: never[]) => Promise<EmailDeliveryHistoryPage>>(),
  mockFetchContent:
    vi.fn<(...args: never[]) => Promise<{ subject: string; html: string } | null>>(),
}));

vi.mock('./api', async importOriginal => {
  const actual = await importOriginal<typeof import('./api')>();
  return {
    ...actual,
    fetchShowEmailDeliveryHistory: mockFetch,
    fetchShowEmailContent: mockFetchContent,
  };
});

const base = {
  show_id: 'show-1',
  lifecycle_step_type: null,
  related_id: null,
  recipient_name: 'Jamie Handler',
  recipient_email: 'jamie@example.com',
  status_updated_at: null,
  failure_summary: 'The recipient mail server rejected this email.',
};
const bounced = {
  ...base,
  id: 'log-1',
  source_kind: 'registration_confirmation',
  attempted_at: '2026-11-20T12:00:00Z',
  delivery_status: 'bounced',
};
const delivered = {
  ...base,
  id: 'log-2',
  source_kind: 'waitlist_notification',
  attempted_at: '2026-11-19T12:00:00Z',
  delivery_status: 'delivered',
  failure_summary: null,
};

describe('ExhibitorEmailHistory (MYK9-2403)', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockFetchContent.mockReset();
  });

  it('asks the history for this exhibitor on this show only', async () => {
    mockFetch.mockResolvedValue({ rows: [delivered], nextCursor: null });
    render(<ExhibitorEmailHistory showId="show-1" recipientEmails={[' Jamie@Example.com ']} />);

    await screen.findByText('Waitlist notification');
    expect(mockFetch).toHaveBeenCalledWith(
      expect.objectContaining({ showId: 'show-1', recipientEmail: 'jamie@example.com' })
    );
  });

  it('lists each email with its plain type, status, and a next step for a bounce', async () => {
    mockFetch.mockResolvedValue({ rows: [bounced, delivered], nextCursor: null });
    render(<ExhibitorEmailHistory showId="show-1" recipientEmails={['jamie@example.com']} />);

    expect(await screen.findByText('Receipt')).toBeInTheDocument();
    expect(screen.getByText('Waitlist notification')).toBeInTheDocument();
    expect(screen.getByText('Delivered')).toBeInTheDocument();
    expect(screen.getByText('Needs attention')).toBeInTheDocument();
    expect(
      screen.getByText('This didn’t arrive. The address may be wrong: check it with the exhibitor.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Review this email' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'View email' })).toHaveLength(2);
  });

  it('says what to do for a failed send and for a spam complaint', async () => {
    mockFetch.mockResolvedValue({
      rows: [
        { ...bounced, id: 'log-3', delivery_status: 'failed' },
        { ...bounced, id: 'log-4', delivery_status: 'complained' },
      ],
      nextCursor: null,
    });
    render(<ExhibitorEmailHistory showId="show-1" recipientEmails={['jamie@example.com']} />);

    expect(
      await screen.findByText(
        'This couldn’t be sent. Check the address with the exhibitor, then send it again.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The exhibitor marked this as spam. Reach them another way before sending more.'
      )
    ).toBeInTheDocument();
  });

  it('opens the stored email with the existing viewer', async () => {
    mockFetch.mockResolvedValue({ rows: [delivered], nextCursor: null });
    mockFetchContent.mockResolvedValue({ subject: 'Spot opened', html: '<p>Hi</p>' });
    const { user } = render(
      <ExhibitorEmailHistory showId="show-1" recipientEmails={['jamie@example.com']} />
    );

    await user.click(await screen.findByRole('button', { name: 'View email' }));

    const frame = await screen.findByTitle('Email preview');
    expect(frame.getAttribute('srcdoc')).toContain('<p>Hi</p>');
    expect(mockFetchContent).toHaveBeenCalledWith(expect.objectContaining({ emailLogId: 'log-2' }));
  });

  it("lists this form's receipt and not another form's", async () => {
    mockFetch.mockResolvedValue({
      rows: [
        { ...bounced, id: 'log-own', related_id: 'reg-1' },
        { ...bounced, id: 'log-other', related_id: 'reg-2', attempted_at: '2026-11-21T12:00:00Z' },
        delivered,
      ],
      nextCursor: null,
    });
    render(
      <ExhibitorEmailHistory
        showId="show-1"
        recipientEmails={['jamie@example.com']}
        registrationId="reg-1"
      />
    );

    await screen.findByText('Waitlist notification');
    expect(screen.getAllByText('Receipt')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'View email' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Resend confirmation' })).not.toBeInTheDocument();
  });

  it('still lists a receipt with no related id on a card that has a registration id', async () => {
    mockFetch.mockResolvedValue({
      rows: [{ ...bounced, id: 'log-null', related_id: null }, delivered],
      nextCursor: null,
    });
    render(
      <ExhibitorEmailHistory
        showId="show-1"
        recipientEmails={['jamie@example.com']}
        registrationId="reg-1"
      />
    );

    await screen.findByText('Waitlist notification');
    expect(screen.getAllByText('Receipt')).toHaveLength(1);
  });

  it('names the address on each row only when the history covers several', async () => {
    mockFetch.mockImplementation(async (args: never) =>
      (args as { recipientEmail: string }).recipientEmail === 'jamie@example.com'
        ? { rows: [delivered], nextCursor: null }
        : { rows: [{ ...bounced, recipient_email: 'olive@example.com' }], nextCursor: null }
    );
    const { unmount } = render(
      <ExhibitorEmailHistory
        showId="show-1"
        recipientEmails={['jamie@example.com', 'olive@example.com']}
      />
    );
    await screen.findByText('Waitlist notification');
    expect(screen.getByText(/jamie@example\.com/)).toBeInTheDocument();
    expect(screen.getByText(/olive@example\.com/)).toBeInTheDocument();
    unmount();

    mockFetch.mockReset();
    mockFetch.mockResolvedValue({ rows: [delivered], nextCursor: null });
    render(<ExhibitorEmailHistory showId="show-1" recipientEmails={['jamie@example.com']} />);
    await screen.findByText('Waitlist notification');
    expect(screen.queryByText(/jamie@example\.com/)).not.toBeInTheDocument();
  });

  it('offers "Show more", never "No emails sent", when filtering empties a page with more behind it', async () => {
    mockFetch.mockResolvedValueOnce({
      rows: [{ ...bounced, related_id: 'reg-2' }],
      nextCursor: { createdAt: '2026-11-20T12:00:00Z', id: 'log-1' },
    });
    mockFetch.mockResolvedValueOnce({
      rows: [{ ...bounced, id: 'log-own', related_id: 'reg-1' }],
      nextCursor: null,
    });
    const { user } = render(
      <ExhibitorEmailHistory
        showId="show-1"
        recipientEmails={['jamie@example.com']}
        registrationId="reg-1"
      />
    );

    const more = await screen.findByRole('button', { name: 'Show more' });
    expect(screen.queryByText(/No emails sent/)).not.toBeInTheDocument();
    await user.click(more);
    expect(await screen.findByText('Receipt')).toBeInTheDocument();
  });

  it('says none when filtering empties the only page', async () => {
    mockFetch.mockResolvedValue({
      rows: [{ ...bounced, related_id: 'reg-2' }],
      nextCursor: null,
    });
    render(
      <ExhibitorEmailHistory
        showId="show-1"
        recipientEmails={['jamie@example.com']}
        registrationId="reg-1"
      />
    );
    expect(await screen.findByText(/No emails sent to jamie@example.com/)).toBeInTheDocument();
  });

  it('says there are none only when the server answered with none', async () => {
    mockFetch.mockResolvedValue({ rows: [], nextCursor: null });
    render(<ExhibitorEmailHistory showId="show-1" recipientEmails={['jamie@example.com']} />);

    expect(
      await screen.findByText('No emails sent to jamie@example.com for this show yet.')
    ).toBeInTheDocument();
  });

  it('says it needs a connection offline, never "no emails"', async () => {
    mockFetch.mockResolvedValue({ rows: [delivered], nextCursor: null });
    onlineManager.setOnline(false);
    try {
      render(<ExhibitorEmailHistory showId="show-1" recipientEmails={['jamie@example.com']} />);

      expect(await screen.findByText(/Delivery status needs a connection/)).toBeInTheDocument();
      expect(screen.queryByText(/No emails sent/)).not.toBeInTheDocument();
      expect(mockFetch).not.toHaveBeenCalled();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('says it needs a connection when the read fails, with a retry', async () => {
    mockFetch.mockRejectedValue(new Error('network'));
    render(<ExhibitorEmailHistory showId="show-1" recipientEmails={['jamie@example.com']} />);

    expect(
      await screen.findByText('Delivery status needs a connection and isn’t available right now.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText(/No emails sent/)).not.toBeInTheDocument();
  });

  it('does not read anything for an exhibitor with no address', () => {
    const { container } = render(
      <ExhibitorEmailHistory showId="show-1" recipientEmails={['  ']} />
    );

    expect(container).toBeEmptyDOMElement();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  // MYK9-2506: one form, two dog owners: one history across both addresses, one copy of each.
  it("reads one history across the form's owner addresses", async () => {
    mockFetch.mockImplementation(async (args: never) =>
      (args as { recipientEmail: string }).recipientEmail === 'jamie@example.com'
        ? { rows: [delivered], nextCursor: null }
        : { rows: [{ ...bounced, recipient_email: 'olive@example.com' }], nextCursor: null }
    );
    render(
      <ExhibitorEmailHistory
        showId="show-1"
        recipientEmails={['jamie@example.com', ' Olive@Example.com ', 'JAMIE@example.com']}
      />
    );

    expect(await screen.findByText('Waitlist notification')).toBeInTheDocument();
    expect(screen.getAllByRole('list', { name: 'Emails sent to this exhibitor' })).toHaveLength(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.objectContaining({ recipientEmail: 'olive@example.com' })
    );
  });
});
