import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import type { WaitListEntry } from '@/types/waitlist-types';
import { PersonWaitlist } from './PersonWaitlist';
import * as hooks from './usePersonWaitlist';

vi.mock('./usePersonWaitlist', async importOriginal => {
  const actual = await importOriginal<typeof import('./usePersonWaitlist')>();
  return { ...actual, usePersonWaitlist: vi.fn() };
});

const result = (overrides: Record<string, unknown>) =>
  ({ data: undefined, error: null, isPending: false, refetch: vi.fn(), ...overrides }) as never;

const place = (overrides: Partial<WaitListEntry> = {}): WaitListEntry => ({
  id: 'w1',
  classId: 'c1',
  className: 'Containers Novice A',
  showName: 'Spring Scent',
  showId: 's1',
  exhibitorId: 'e1',
  exhibitorName: 'Pat Doe',
  dogId: null,
  dogName: 'Pepper',
  handlerId: null,
  position: 3,
  status: 'waiting',
  joinedVia: 'online',
  offeredAt: null,
  offerExpiresAt: null,
  trialTimezone: 'America/Chicago',
  trialDate: '2027-03-06',
  promotedEntryId: null,
  createdAt: '2026-12-01T00:00:00Z',
  ...overrides,
});

const ui = () => (
  <PersonWaitlist personId="p1" dogIds={['d1']} dogsError={null} onRetryDogs={vi.fn()} />
);

describe('PersonWaitlist (MYK9-2399)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists places with a link to the show waitlist', () => {
    vi.mocked(hooks.usePersonWaitlist).mockReturnValue(
      result({ data: [place(), place({ id: 'w2', showId: null, dogName: 'Juno' })] })
    );
    render(ui());
    expect(screen.getByText(/Pepper · Containers Novice A/)).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: 'Open waitlist' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', expect.stringContaining('s1'));
  });

  it('says the read failed instead of showing none', () => {
    vi.mocked(hooks.usePersonWaitlist).mockReturnValue(result({ error: new Error('boom') }));
    render(ui());
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('Not waiting on any class.')).not.toBeInTheDocument();
  });

  it('shows the dog list failure and retries the dog list', () => {
    vi.mocked(hooks.usePersonWaitlist).mockReturnValue(result({ isPending: true }));
    const onRetryDogs = vi.fn();
    render(
      <PersonWaitlist
        personId="p1"
        dogIds={undefined}
        dogsError={new Error('dogs failed')}
        onRetryDogs={onRetryDogs}
      />
    );
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(onRetryDogs).toHaveBeenCalled();
  });

  it('shows an empty section plainly', () => {
    vi.mocked(hooks.usePersonWaitlist).mockReturnValue(result({ data: [] }));
    render(ui());
    expect(screen.getByText('Not waiting on any class.')).toBeInTheDocument();
  });
});

describe('describeWaitlistPlace: My Shows rules', () => {
  const now = new Date('2027-02-01T12:00:00Z');
  it('gives the waiting number', () => {
    expect(hooks.describeWaitlistPlace(place(), now)).toBe('waiting, number 3');
  });
  it('gives a mail-in offer no deadline, whatever timestamp it carries', () => {
    const entry = place({
      status: 'offered',
      joinedVia: 'mail_in',
      offerExpiresAt: '2027-01-01T00:00:00Z',
    });
    expect(hooks.describeWaitlistPlace(entry, now)).toBe(
      'offered a spot, club holding it until paid'
    );
  });
  it('gives an open online offer its deadline in the trial zone', () => {
    const entry = place({ status: 'offered', offerExpiresAt: '2027-02-02T20:00:00Z' });
    // Intl puts a narrow no-break space before AM/PM.
    expect(hooks.describeWaitlistPlace(entry, now)).toMatch(
      /^offered a spot, claim by Tue, Feb 2, 2:00\sPM CST$/
    );
  });
  it('does not call an elapsed online offer open', () => {
    const entry = place({ status: 'offered', offerExpiresAt: '2027-01-31T00:00:00Z' });
    expect(hooks.describeWaitlistPlace(entry, now)).toBe('offer time has passed, being checked');
  });
});

describe('checkingPollInterval', () => {
  const now = new Date('2027-02-01T12:00:00Z');
  it('polls while an online offer is being checked, and stops once settled', () => {
    const checking = place({ status: 'offered', offerExpiresAt: '2027-01-31T00:00:00Z' });
    expect(hooks.checkingPollInterval([place(), checking], now)).toBe(30_000);
    expect(hooks.checkingPollInterval([place()], now)).toBe(false);
    expect(hooks.checkingPollInterval(undefined, now)).toBe(false);
  });
});
