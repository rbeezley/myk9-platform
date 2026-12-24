import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { QuickInfoCards } from '../QuickInfoCards';
import type { Show } from '@/types/show-types';

const feeQuery = vi.hoisted(() => ({ state: 'ready' as 'loading' | 'unavailable' | 'ready' }));

vi.mock('@/hooks/queries/usePlatformFeeRates', () => ({
  usePlatformFeeRatesQuery: () => ({
    rates: feeQuery.state === 'ready' ? { percent: 7, flatCents: 0, minCents: 0 } : null,
    state: feeQuery.state,
  }),
}));

const isoDay = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

const baseShow: Partial<Show> = {
  startDate: '2026-05-01T08:00:00Z',
  endDate: '2026-05-02T17:00:00Z',
  entryCloseDate: '2026-04-15T23:59:00Z',
  preEntryFee: '$15.00',
  dayOfShowFee: '$20.00',
  acceptsDayOfEntries: true,
  location: 'Dogtown Park',
  clubName: 'Happy Paws Club',
  onlineEntriesEnabled: true,
};

describe('QuickInfoCards — payment methods', () => {
  it('promotes entries close instead of repeating show date and host club', () => {
    render(<QuickInfoCards show={baseShow as Show} />);
    expect(screen.getByText('Entries Closed')).toBeInTheDocument();
    expect(screen.getByText(/^Apr 15 at 11:59 PM/)).toBeInTheDocument();
    expect(screen.queryByText('Date')).not.toBeInTheDocument();
    expect(screen.queryByText('Host Club')).not.toBeInTheDocument();
  });

  it('renders the Card badge', () => {
    render(<QuickInfoCards show={baseShow as Show} />);
    expect(screen.getByText('Card')).toBeInTheDocument();
  });

  it('renders no Card badge while how the show takes entries is not known yet', () => {
    // A partial or stale row: the fee note and the Enter button are withheld too.
    render(<QuickInfoCards show={{ ...baseShow, onlineEntriesEnabled: undefined } as Show} />);
    expect(screen.queryByText('Card')).not.toBeInTheDocument();
  });

  it('does not render Check badge when acceptCheckPayments is false', () => {
    render(<QuickInfoCards show={{ ...baseShow, acceptCheckPayments: false } as Show} />);
    expect(screen.queryByText('Check')).not.toBeInTheDocument();
  });

  it('renders Check badge when acceptCheckPayments is true', () => {
    render(<QuickInfoCards show={{ ...baseShow, acceptCheckPayments: true } as Show} />);
    expect(screen.getByText('Check')).toBeInTheDocument();
  });

  it('does not render Cash badge when acceptCashPayments is false', () => {
    render(<QuickInfoCards show={{ ...baseShow, acceptCashPayments: false } as Show} />);
    expect(screen.queryByText('Cash')).not.toBeInTheDocument();
  });

  it('renders Cash badge when acceptCashPayments is true', () => {
    render(<QuickInfoCards show={{ ...baseShow, acceptCashPayments: true } as Show} />);
    expect(screen.getByText('Cash')).toBeInTheDocument();
  });

  it('renders Card, Check, and Cash when both flags are true', () => {
    render(
      <QuickInfoCards
        show={{ ...baseShow, acceptCheckPayments: true, acceptCashPayments: true } as Show}
      />
    );
    expect(screen.getByText('Card')).toBeInTheDocument();
    expect(screen.getByText('Check')).toBeInTheDocument();
    expect(screen.getByText('Cash')).toBeInTheDocument();
  });

  it('renders the Payment Methods label', () => {
    render(<QuickInfoCards show={baseShow as Show} />);
    expect(screen.getByText('Payment Methods')).toBeInTheDocument();
  });
});

// MYK9-1963: the card service fee is said beside the entry fee, from the same
// rates the Payment step prices with, and only when online entries are on.
describe('QuickInfoCards — service fee line', () => {
  const openShow = { ...baseShow, entryOpenDate: isoDay(-10), entryCloseDate: isoDay(20) } as Show;

  beforeEach(() => {
    feeQuery.state = 'ready';
  });

  it('says the service fee, with a link to how fees work, when online entries are on', () => {
    render(<QuickInfoCards show={openShow} />);
    expect(screen.getByText(/A service fee applies when you pay online\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'How fees work' })).toHaveAttribute('href', '/fees');
  });

  it('says nothing about a fee while how the show takes entries is not known yet', () => {
    render(<QuickInfoCards show={{ ...openShow, onlineEntriesEnabled: undefined } as Show} />);
    expect(screen.queryByText(/service fee/i)).not.toBeInTheDocument();
  });

  it.each(['loading', 'unavailable'] as const)(
    'says nothing about a fee while the rates are %s',
    state => {
      feeQuery.state = state;
      render(<QuickInfoCards show={openShow} />);
      expect(screen.queryByText(/service fee/i)).not.toBeInTheDocument();
    }
  );

  it('says nothing about a fee once the entry window has closed', () => {
    render(
      <QuickInfoCards
        show={{ ...openShow, entryOpenDate: isoDay(-30), entryCloseDate: isoDay(-5) } as Show}
      />
    );
    expect(screen.queryByText(/service fee/i)).not.toBeInTheDocument();
  });

  it('says nothing about a fee in the secretary view of the show', () => {
    render(<QuickInfoCards show={openShow} canManageShow entryCount={3} />);
    expect(screen.queryByText(/service fee/i)).not.toBeInTheDocument();
  });
});

describe('QuickInfoCards — day-of fee (MYK9-2644)', () => {
  it('prints the day-of fee when it is above 0', () => {
    render(<QuickInfoCards show={baseShow as Show} />);
    expect(screen.getByText(/Day of show: \$20\.00/)).toBeInTheDocument();
  });

  it.each(['$0.00', '0', ''])('prints no day-of line, never "$0.00", for %j', dayOfShowFee => {
    render(<QuickInfoCards show={{ ...baseShow, dayOfShowFee } as Show} />);
    expect(screen.queryByText(/Day of show/)).not.toBeInTheDocument();
  });

  it('prints no day-of line on a pre-entry-only show, even with a stored fee (MYK9-3416)', () => {
    render(<QuickInfoCards show={{ ...baseShow, acceptsDayOfEntries: false } as Show} />);
    expect(screen.queryByText(/Day.of.show/i)).not.toBeInTheDocument();
  });
});

// MYK9-3179 (C7): while an exhibitor can enter, the fee cell names the price that applies today.
describe('QuickInfoCards — the price that applies today', () => {
  const openWindow = { entryOpenDate: isoDay(-10), entryCloseDate: isoDay(20) };

  it('shows the pre-entry price and names the day-of price before show day', () => {
    render(<QuickInfoCards show={{ ...baseShow, ...openWindow, startDate: isoDay(25) } as Show} />);
    expect(screen.getByText('$15.00')).toBeInTheDocument();
    expect(screen.getByText('Day-of-show price: $20.00')).toBeInTheDocument();
  });

  it('names no day-of price on an open pre-entry-only show (MYK9-3416)', () => {
    const show = { ...baseShow, ...openWindow, startDate: isoDay(25), acceptsDayOfEntries: false };
    render(<QuickInfoCards show={show as Show} />);
    expect(screen.getByText('$15.00')).toBeInTheDocument();
    expect(screen.queryByText(/Day.of.show/i)).not.toBeInTheDocument();
  });

  it('shows the day-of price, and says so, from the first trial day', () => {
    render(<QuickInfoCards show={{ ...baseShow, ...openWindow, startDate: isoDay(-1) } as Show} />);
    expect(screen.getByText('$20.00')).toBeInTheDocument();
    expect(
      screen.getByText('Day-of-show price, in effect today. The pre-entry price was $15.00.')
    ).toBeInTheDocument();
  });

  it('keeps both prices side by side for the secretary', () => {
    render(
      <QuickInfoCards
        show={
          {
            ...baseShow,
            ...openWindow,
            preEntryFee: '15',
            dayOfShowFee: '20',
            startDate: isoDay(-1),
          } as Show
        }
        canManageShow
        entryCount={3}
      />
    );
    expect(screen.getByText('$15.00')).toBeInTheDocument();
    expect(screen.getByText(/Day of show: \$20\.00/)).toBeInTheDocument();
  });
});

describe('QuickInfoCards — venue cell (MYK9-3463)', () => {
  it('can leave the venue to the page that already shows it', () => {
    render(<QuickInfoCards show={baseShow as Show} showLocation={false} />);
    expect(screen.queryByText('Location')).toBeNull();
    expect(screen.getByText('Payment Methods')).toBeInTheDocument();
  });
});
