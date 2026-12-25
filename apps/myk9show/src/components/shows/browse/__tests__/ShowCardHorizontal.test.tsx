import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { ShowCardHorizontal, ShowCardHorizontalSkeleton } from '../ShowCardHorizontal';
import type { Show } from '@/types/show-types';

// Helper to create a minimal Show for testing
function createMockShow(overrides: Partial<Show> = {}): Show {
  return {
    id: 'show-1',
    name: 'Spring Agility Trial',
    organization: 'Agility',
    startDate: '2026-04-15',
    endDate: '2026-04-17',
    location: 'Denver, CO',
    status: 'upcoming',
    events: ['Agility', 'Rally'],
    source: 'myK9Show',
    entryOpenDate: '2026-03-01',
    entryCloseDate: '2026-04-10',
    onlineEntriesEnabled: true,
    preEntryFee: '30',
    clubId: 'club-1',
    clubName: 'Rocky Mountain Agility Club',
    clubAddress: '123 Main St',
    clubEmail: 'info@rmac.org',
    logoUrl: '',
    coverImageUrl: '',
    accentColor: '',
    assignedJudges: [],
    stats: [],
    trials: [
      {
        id: 't1',
        name: 'Saturday Trial',
        date: '2026-04-15',
        trialNumber: '1',
        status: 'upcoming',
      },
      { id: 't2', name: 'Sunday Trial', date: '2026-04-16', trialNumber: '2', status: 'upcoming' },
    ],
    ...overrides,
  };
}

function renderCard(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

// The fixtures are dated in 2026 and the card drops the year only for the current one, so the
// clock is fixed inside the period the fixtures describe.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-01T12:00:00'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('ShowCardHorizontal', () => {
  // MYK9-3587: Managing opens on cards on a phone, where the table's Status column named a draft.
  it('names a draft when the list asks for it, and only a draft', () => {
    const { rerender } = renderCard(
      <ShowCardHorizontal show={createMockShow({ status: 'draft' })} markDraft />
    );
    expect(screen.getByText('Draft')).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <ShowCardHorizontal show={createMockShow({ status: 'published' })} markDraft />
      </MemoryRouter>
    );
    expect(screen.queryByText('Draft')).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <ShowCardHorizontal show={createMockShow({ status: 'draft' })} />
      </MemoryRouter>
    );
    expect(screen.queryByText('Draft')).not.toBeInTheDocument();
  });

  // MYK9-519: "Enter a show" from Dog Details lands on /shows?dogId=... The
  // card is the default browse hop, so it must carry the context onward or the
  // wizard has nothing to preselect.
  it('carries an entry dog context from the browse URL into the show link', () => {
    render(
      <MemoryRouter initialEntries={['/shows?dogId=dog-1']}>
        <ShowCardHorizontal show={createMockShow()} />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: /view spring agility trial/i })).toHaveAttribute(
      'href',
      '/shows/show-1?dogId=dog-1'
    );
  });

  it('leaves the ordinary browse link alone with no dog context', () => {
    renderCard(<ShowCardHorizontal show={createMockShow()} />);
    expect(screen.getByRole('link', { name: /view spring agility trial/i })).toHaveAttribute(
      'href',
      '/shows/show-1'
    );
  });

  it('renders show title, club name, and location', () => {
    renderCard(<ShowCardHorizontal show={createMockShow()} />);

    expect(screen.getByText('Spring Agility Trial')).toBeInTheDocument();
    expect(screen.getByText('Rocky Mountain Agility Club')).toBeInTheDocument();
    expect(screen.getByText('Denver, CO')).toBeInTheDocument();
  });

  it('renders DateCircle with correct dates', () => {
    renderCard(<ShowCardHorizontal show={createMockShow()} />);

    expect(screen.getByText('APR')).toBeInTheDocument();
    expect(screen.getByText('15')).toBeInTheDocument();
  });

  it('renders the shared compact show date range', () => {
    renderCard(
      <ShowCardHorizontal
        show={createMockShow({ startDate: '2026-08-01', endDate: '2026-08-03' })}
      />
    );

    expect(screen.getByText('Aug 1–3, 2026')).toBeInTheDocument();
  });

  it('renders discipline tags from show.events via getTypeBadge', () => {
    renderCard(
      <ShowCardHorizontal show={createMockShow({ events: ['Agility', 'Rally', 'Obedience'] })} />
    );

    // getTypeBadge renders in uppercase
    expect(screen.getByText('RALLY')).toBeInTheDocument();
    expect(screen.getByText('OBEDIENCE')).toBeInTheDocument();
  });

  it('renders organization badge', () => {
    renderCard(<ShowCardHorizontal show={createMockShow({ organization: 'Agility' })} />);

    expect(screen.getByText('AGILITY')).toBeInTheDocument();
  });

  it('renders entry status badge', () => {
    renderCard(
      <ShowCardHorizontal
        show={createMockShow({ entryOpenDate: '2026-01-01', entryCloseDate: '2027-12-31' })}
      />
    );

    expect(screen.getByText('Accepting Entries')).toBeInTheDocument();
  });

  it('does not advertise entry when an accepting show has trials but no classes', () => {
    renderCard(
      <ShowCardHorizontal
        show={createMockShow({
          entryOpenDate: '2026-01-01',
          entryCloseDate: '2027-12-31',
          trials: [
            {
              id: 't1',
              name: 'Saturday Trial',
              date: '2026-04-15',
              trialNumber: '1',
              status: 'upcoming',
              classes: [],
            },
          ],
        })}
      />
    );

    expect(screen.getByText('Classes Not Ready')).toBeInTheDocument();
    expect(screen.queryByText('Accepting Entries')).not.toBeInTheDocument();
  });

  it('renders a personalized submitted badge for logged-in users with open entries', () => {
    renderCard(
      <ShowCardHorizontal
        show={createMockShow({ entryOpenDate: '2026-01-01', entryCloseDate: '2027-12-31' })}
        userHasEntries
      />
    );

    expect(screen.getByText('Entry Submitted')).toBeInTheDocument();
    expect(screen.queryByText('Accepting Entries')).not.toBeInTheDocument();
  });

  it('renders the card as a named show details link', () => {
    renderCard(<ShowCardHorizontal show={createMockShow({ id: 'show-abc' })} />);

    expect(screen.getByRole('link', { name: /view spring agility trial/i })).toHaveAttribute(
      'href',
      '/shows/show-abc'
    );
  });

  it('shows checkbox when onToggleSelect provided', () => {
    renderCard(<ShowCardHorizontal show={createMockShow()} onToggleSelect={vi.fn()} />);

    expect(
      screen.getByRole('checkbox', { name: /select spring agility trial/i })
    ).toBeInTheDocument();
  });

  it('does not show checkbox when onToggleSelect is not provided', () => {
    renderCard(<ShowCardHorizontal show={createMockShow()} />);

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('applies ring-2 when isSelected is true', () => {
    renderCard(
      <ShowCardHorizontal show={createMockShow()} isSelected={true} onToggleSelect={vi.fn()} />
    );

    expect(screen.getByTestId('show-card').className).toContain('ring-2');
  });

  it('does not apply selection ring when isSelected is false', () => {
    renderCard(<ShowCardHorizontal show={createMockShow()} isSelected={false} />);

    expect(screen.getByTestId('show-card').className).not.toContain('ring-ring');
  });

  it('handles show with empty events array (no crash)', () => {
    expect(() => {
      renderCard(<ShowCardHorizontal show={createMockShow({ events: [] })} />);
    }).not.toThrow();

    expect(screen.getByText('Spring Agility Trial')).toBeInTheDocument();
  });

  it('handles show with 0 trials', () => {
    expect(() => {
      renderCard(<ShowCardHorizontal show={createMockShow({ trials: [] })} />);
    }).not.toThrow();

    expect(screen.getByText('Spring Agility Trial')).toBeInTheDocument();
  });

  it('renders entry fee with currency formatting', () => {
    renderCard(<ShowCardHorizontal show={createMockShow({ preEntryFee: '30' })} />);
    expect(screen.getByText('$30.00')).toBeInTheDocument();
  });

  it('does not render fee when preEntryFee is empty', () => {
    renderCard(<ShowCardHorizontal show={createMockShow({ preEntryFee: '' })} />);
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });
});

describe('ShowCardHorizontalSkeleton', () => {
  it('renders without crashing', () => {
    expect(() => {
      render(<ShowCardHorizontalSkeleton />);
    }).not.toThrow();
  });

  it('has animate-pulse class', () => {
    const { container } = render(<ShowCardHorizontalSkeleton />);
    const pulsingElements = container.querySelectorAll('.animate-pulse');
    expect(pulsingElements.length).toBeGreaterThan(0);
  });
});

// MYK9-2986: long names, clubs and addresses wrap on a phone instead of being
// cut off, so the city at the end of the address stays visible.
describe('ShowCardHorizontal wrapping', () => {
  it('shows the whole location, including the city and state, as typed', () => {
    const location = '100 Dog Show Rd, Heartland Fairgrounds, Topeka, KS 66601';
    renderCard(<ShowCardHorizontal show={createMockShow({ location })} />);
    expect(screen.getByTestId('show-place').textContent).toBe(location);
  });

  it('lets the show name, club and location wrap instead of truncating', () => {
    renderCard(<ShowCardHorizontal show={createMockShow()} />);
    expect(screen.getByRole('heading', { level: 3 })).not.toHaveClass('truncate');
    expect(screen.getByText('Rocky Mountain Agility Club')).not.toHaveClass('truncate');
    expect(screen.getByTestId('show-place')).not.toHaveClass('truncate');
  });

  it('keeps club, date, place, distance and fee as inline text that wraps as one flow', () => {
    renderCard(<ShowCardHorizontal show={createMockShow()} distanceMiles={125} />);
    const clubDate = screen.getByTestId('show-club-date');
    expect(clubDate.tagName).toBe('P');
    expect(clubDate).toHaveClass('break-words');
    expect(clubDate.textContent).toContain('Rocky Mountain Agility Club');
    expect(clubDate.textContent).toContain('|');
    const place = screen.getByTestId('show-place');
    const line = place.parentElement;
    expect(line?.tagName).toBe('P');
    expect(line).toHaveClass('break-words');
    expect(line).toContainElement(screen.getByTestId('show-distance'));
    // The fee moved to the last row beside the registry and status (MYK9-2989).
    expect(line?.textContent).not.toContain('$30');
  });
});

// MYK9-2989: city and state lead the place line; the full address stays on the detail page.
describe('ShowCardHorizontal place and hierarchy', () => {
  it('shows city and state from the show fields, not the full address', () => {
    renderCard(
      <ShowCardHorizontal
        show={createMockShow({
          location: 'Expo Square, 4145 E 21st St, Tulsa, OK 74114',
          city: 'Tulsa',
          state: 'OK',
        })}
      />
    );
    expect(screen.getByTestId('show-place').textContent).toBe('Tulsa, OK');
  });

  it('falls back to the location text when the city or state is missing', () => {
    renderCard(
      <ShowCardHorizontal
        show={createMockShow({ location: 'Heartland Fairgrounds', city: 'Topeka', state: '' })}
      />
    );
    expect(screen.getByTestId('show-place').textContent).toBe('Heartland Fairgrounds');
  });

  it('puts the fee in the last row with the registry and the entry status', () => {
    renderCard(
      <ShowCardHorizontal
        show={createMockShow({ entryOpenDate: '2026-01-01', entryCloseDate: '2027-12-31' })}
      />
    );
    const row = screen.getByText('$30.00').parentElement;
    expect(row).toContainElement(screen.getByText('AGILITY'));
    expect(row).toContainElement(screen.getByText('Accepting Entries'));
  });

  it('draws the show name at 18 px semibold', () => {
    renderCard(<ShowCardHorizontal show={createMockShow()} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveClass('text-lg', 'font-semibold');
  });

  it('adds the year to the date block for a show in another year', () => {
    renderCard(<ShowCardHorizontal show={createMockShow({ startDate: '2031-04-15' })} />);
    expect(screen.getByText('APR \u201931')).toBeInTheDocument();
  });
});
