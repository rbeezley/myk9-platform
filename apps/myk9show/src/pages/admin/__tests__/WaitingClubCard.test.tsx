import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { WaitingClubCard } from '../WaitingClubCard';
import { buildRequesterMailto } from '../waitingClubMailto';
import type { WaitingClubRow } from '../waitingClubRows';

vi.mock('@/hooks/queries/useClubRegistryNumbers', () => ({
  useClubRegistryNumbers: () => ({ data: undefined, isError: false, isPending: false }),
}));

function makeRow(name: string): WaitingClubRow {
  return {
    key: 'req-1',
    clubId: 'club-1',
    name,
    createdAt: null,
    clubDeleted: false,
    clubNumbers: {},
    request: {
      id: 'req-1',
      requesterPersonId: 'person-1',
      requesterName: 'Pat Handler',
      requesterEmail: 'pat@example.com',
      requestedClubName: name,
      requestedClubWebsite: null,
      requestNote: null,
      clubNumbers: {},
      status: 'pending',
      approvedClubId: null,
      createdClubId: 'club-1',
      createdAt: '2026-12-01T12:00:00Z',
      reviewNote: null,
    },
  };
}

describe('WaitingClubCard requester email', () => {
  it('links the email to a mailto with the club name in the subject', () => {
    render(
      <WaitingClubCard
        row={makeRow('Pine Ridge Dog Club')}
        onApprove={vi.fn()}
        onDecline={vi.fn()}
      />
    );
    const link = screen.getByRole('link', { name: 'pat@example.com' });
    expect(link).toHaveAttribute(
      'href',
      'mailto:pat@example.com?subject=Your%20myK9Show%20club%20request%3A%20Pine%20Ridge%20Dog%20Club'
    );
  });

  it('encodes & and ? in the club name so the subject stays whole', () => {
    render(
      <WaitingClubCard
        row={makeRow('Scent & Seek? Club')}
        onApprove={vi.fn()}
        onDecline={vi.fn()}
      />
    );
    const href = screen.getByRole('link', { name: 'pat@example.com' }).getAttribute('href');
    expect(href).toBe(
      'mailto:pat@example.com?subject=Your%20myK9Show%20club%20request%3A%20Scent%20%26%20Seek%3F%20Club'
    );
    expect(new URL(href ?? '').searchParams.get('subject')).toBe(
      'Your myK9Show club request: Scent & Seek? Club'
    );
  });
});

describe('WaitingClubCard missing email', () => {
  it('shows the fallback label as plain text with no email link', () => {
    const row = makeRow('Pine Ridge Dog Club');
    if (row.request) row.request.requesterEmail = 'No email on file';
    render(<WaitingClubCard row={row} onApprove={vi.fn()} onDecline={vi.fn()} />);
    expect(screen.getByText(/No email on file/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /No email on file/ })).not.toBeInTheDocument();
  });
});

describe('buildRequesterMailto', () => {
  it('returns null for an address that is not usable', () => {
    expect(buildRequesterMailto('No email on file', 'Club')).toBeNull();
    expect(buildRequesterMailto('', 'Club')).toBeNull();
  });

  it('encodes reserved characters in the recipient so it decodes to the displayed address', () => {
    const href = buildRequesterMailto('a%20b?c#d@example.com', 'Club') ?? '';
    expect(href).toBe(
      'mailto:a%2520b%3Fc%23d@example.com?subject=Your%20myK9Show%20club%20request%3A%20Club'
    );
    const recipient = href.slice('mailto:'.length, href.indexOf('?subject='));
    expect(decodeURIComponent(recipient)).toBe('a%20b?c#d@example.com');
  });

  it('encodes the subject with encodeURIComponent', () => {
    expect(buildRequesterMailto('a@b.co', 'A&B?')).toBe(
      'mailto:a@b.co?subject=Your%20myK9Show%20club%20request%3A%20A%26B%3F'
    );
  });
});
