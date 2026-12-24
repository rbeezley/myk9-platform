import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { PersonSummary } from './PersonSummary';
import * as hooks from './usePersonSummary';

// Waitlist places have their own read and test (PersonWaitlist.test.tsx).
vi.mock('./PersonWaitlist', () => ({ PersonWaitlist: () => null }));

vi.mock('./usePersonSummary', async importOriginal => {
  const actual = await importOriginal<typeof import('./usePersonSummary')>();
  return {
    ...actual,
    usePersonDogs: vi.fn(),
    usePersonEntries: vi.fn(),
    usePersonMoney: vi.fn(),
    usePersonEmails: vi.fn(),
    usePersonTickets: vi.fn(),
  };
});

const done = (data: unknown) => ({
  data,
  error: null,
  isPending: false,
  isError: false,
  refetch: vi.fn(),
});
const failed = () => ({
  data: undefined,
  error: new Error('boom'),
  isPending: false,
  isError: true,
  refetch: vi.fn(),
});

const group = {
  show: { id: 'show-1', name: 'Fall Classic', startDate: '2026-10-01' },
  entryCount: 2,
  statusCounts: [{ status: 'confirmed', count: 2 }],
};

function mockAll(overrides: Record<string, unknown> = {}) {
  vi.mocked(hooks.usePersonDogs).mockReturnValue(
    (overrides.dogs ??
      done({ dogs: [{ id: 'd1', name: 'Rex', breed: 'Beagle' }], capped: false })) as never
  );
  vi.mocked(hooks.usePersonEntries).mockReturnValue(
    (overrides.entries ?? done({ groups: [group], entryCount: 2, capped: false })) as never
  );
  vi.mocked(hooks.usePersonMoney).mockReturnValue(
    (overrides.money ?? {
      ...done({ forms: 1, collected: 60, refunded: 10, net: 50, outstanding: 0 }),
      omitted: 0,
    }) as never
  );
  vi.mocked(hooks.usePersonEmails).mockReturnValue(
    (overrides.emails ?? { ...done([]), omitted: 0, hasEmail: true }) as never
  );
  vi.mocked(hooks.usePersonTickets).mockReturnValue(
    (overrides.tickets ?? done({ hasAccount: true, tickets: [], errors: [] })) as never
  );
}

const ui = () => <PersonSummary personId="p1" email="pat@example.com" />;

describe('PersonSummary (MYK9-2400)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // MYK9-3500: shows.start_date is midnight UTC, which west of UTC is the evening before.
  it("shows the show's own date in a US time zone", () => {
    const originalTz = process.env.TZ;
    process.env.TZ = 'America/Chicago';
    try {
      const show = { ...group.show, startDate: '2026-12-25T00:00:00+00:00' };
      mockAll({ entries: done({ groups: [{ ...group, show }], entryCount: 2, capped: false }) });
      render(ui());
      expect(screen.getByText(/Dec 25, 2026/)).toBeInTheDocument();
    } finally {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    }
  });

  it('summarizes each section and links to the page that owns it', () => {
    mockAll();
    render(ui());
    expect(screen.getByText('Rex')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open entries' })).toHaveAttribute(
      'href',
      '/shows/show-1/entries'
    );
    expect(screen.getByText('$60.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Support Inbox/ })).toHaveAttribute(
      'href',
      '/admin/support'
    );
    expect(screen.getByRole('link', { name: 'Open email delivery' })).toHaveAttribute(
      'href',
      '/secretary/messages?showId=show-1&view=email'
    );
  });

  it('says a section could not load instead of showing "none"', () => {
    mockAll({ tickets: failed() });
    render(ui());
    expect(screen.getAllByRole('alert').length).toBe(2); // tickets and errors share the read
    expect(screen.queryByText('No tickets.')).not.toBeInTheDocument();
    expect(screen.queryByText(/No errors captured/)).not.toBeInTheDocument();
  });

  it('does not report no entries when the dog list failed', () => {
    mockAll({ dogs: failed(), entries: { ...done(undefined), isPending: true } });
    render(ui());
    expect(screen.queryByText('No entries yet.')).not.toBeInTheDocument();
    expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(2);
  });

  it('names a known fact when the person has no sign-in account or email', () => {
    mockAll({
      tickets: done({ hasAccount: false, tickets: [], errors: [] }),
      emails: { ...done(undefined), omitted: 0, hasEmail: false },
    });
    render(ui());
    expect(screen.getByText('No sign-in account, so no tickets.')).toBeInTheDocument();
    expect(
      screen.getByText('No email address on file, so no emails were sent.')
    ).toBeInTheDocument();
  });

  // MYK9-3501: the status says who is waiting on whom.
  it('says a waiting ticket is waiting on their reply', () => {
    const ticket = {
      id: 't1',
      subject: 'Where is my entry?',
      status: 'waiting',
      createdAt: '2026-11-01T12:00:00Z',
    };
    mockAll({ tickets: done({ hasAccount: true, tickets: [ticket], errors: [] }) });
    render(ui());
    expect(screen.getByText(/Waiting on their reply/)).toBeInTheDocument();
  });

  it('lists captured errors with a link to their ticket', () => {
    mockAll({
      tickets: {
        ...done({
          hasAccount: true,
          tickets: [],
          errors: [
            { message: 'Entry not found', timestamp: '2026-11-01T00:00:00Z', ticketId: 't9' },
          ],
        }),
      },
    });
    render(ui());
    expect(screen.getByRole('link', { name: 'Entry not found' })).toHaveAttribute(
      'href',
      '/admin/support?ticketId=t9'
    );
  });

  it('retries the failed dog list, not the entries, from the payments section', () => {
    const dogs = failed();
    mockAll({ dogs, entries: { ...done(undefined), isPending: true } });
    render(ui());
    const retry = screen.getAllByRole('button', { name: 'Try again' });
    retry.forEach(button => button.click());
    expect(dogs.refetch).toHaveBeenCalled();
    expect(vi.mocked(hooks.usePersonEntries).mock.results[0]?.value.refetch).not.toHaveBeenCalled();
  });
});
